/*
 * ============================================================================
 *  Animations  -  outil hôte SIMING (ExtendScript, ES3)
 * ============================================================================
 *
 *  Pose une animation d'entrée ou de sortie sur les calques sélectionnés.
 *  Neuf recettes sur trois moteurs :
 *  - Révélé (texte) : sélecteur de plage dont le décalage va de -100 à 100 ;
 *  - Rebond (texte) : sélecteur par expression, chaque lettre dépasse puis se pose ;
 *  - Pop (calque)   : expression sur l'échelle, qui multiplie la valeur existante.
 *
 *  Chaque animation tient en trois choses sur le calque : un animateur de texte (ou
 *  l'expression d'échelle), un effet de réglages (pseudo-effet posé par préréglage .ffx,
 *  voir tools/make-ffx.js) et un marqueur de calque. Le marqueur donne la fin de
 *  l'entrée ou le début de la sortie : le déplacer change la durée. Il est reconnu
 *  par ses paramètres (simingAnim, simingRecipe), pas par son commentaire.
 *
 *  Les expressions sont les nôtres. Elles ne lèvent jamais d'erreur : marqueur ou effet
 *  absent, elles rendent l'état normal ou les valeurs d'origine.
 *  Les constantes des rebonds sont PROVISOIRES (à ajuster sur des mesures).
 *
 *  Spec : docs/superpowers/specs/2026-11-23-animations-design.md
 *  Contraintes : ES3, jamais === entre deux calques, UTF-8 avec BOM.
 * ============================================================================
 */
(function () {

    var S  = $.global.SIMING;
    var ae = S.ae;

    var TOOL_NAME = 'Animations';
    var MARK      = '// SIMING Animations';
    var PREFIX_IN  = 'SIMING In · ';
    var PREFIX_OUT = 'SIMING Out · ';
    var FPS_REF   = 25;   // les durées habituelles sont données en images à 25 i/s

    /** Les recettes, dans l'ordre des boutons. `start` : l'état de départ des lettres. */
    var RECIPE_IDS = ['fade', 'grow', 'bounce', 'bounceUp', 'bounceDown', 'bounceTight', 'bounceSpin', 'popElastic', 'popSoft'];
    var RECIPES = {
        fade:        { name: 'Fondu lettre à lettre',  engine: 'reveal', frames: 20, start: { opacity: 0 } },
        grow:        { name: 'Lettres qui grossissent',     engine: 'reveal', frames: 35, start: { scale: 0, easeHigh: -100 } },
        bounce:      { name: 'Rebond',                      engine: 'bounce', frames: 32, start: { scale: 0 } },
        bounceUp:    { name: 'Rebond du bas',               engine: 'bounce', frames: 32, start: { position: [0, 100], scale: 0 } },
        bounceDown:  { name: 'Rebond du haut',              engine: 'bounce', frames: 32, start: { position: [0, -100], scale: 0 } },
        bounceTight: { name: 'Rebond resserré',        engine: 'bounce', frames: 70, start: { scale: 0, tracking: -26 } },
        bounceSpin:  { name: 'Rebond tournant',             engine: 'bounce', frames: 32, start: { position: [0, 100], rotation: 120, scale: 0 } },
        popElastic:  { name: 'Pop élastique',          engine: 'pop',    frames: 13, start: {} },
        popSoft:     { name: 'Pop doux',                    engine: 'pop',    frames: 18, start: {} }
    };

    /** Le pseudo-effet de chaque moteur (fabriqué par tools/make-ffx.js). */
    var PRESETS = {
        reveal: { file: 'SimingReveal.ffx', match: 'Pseudo/SIMING Reveal' },
        bounce: { file: 'SimingBounce.ffx', match: 'Pseudo/SIMING Bounce' },
        pop:    { file: 'SimingPop.ffx',    match: 'Pseudo/SIMING Pop' }
    };

    var presetDir = null;
    try {
        presetDir = new File($.fileName).parent.parent.fsName + '/presets/';   // host/tools/animations.jsx
    } catch (e0) {
        presetDir = null;
    }

    // ------------------------------------------------------------------------
    //  Fonctions pures
    // ------------------------------------------------------------------------

    function isDirection(direction) { return direction === 'in' || direction === 'out'; }

    /** Durée en secondes : `frames` images de la comp si donné, sinon la durée habituelle. */
    function durationSeconds(recipeId, frames, frameDuration) {
        var n = parseFloat(frames);
        if (n > 0 && frameDuration > 0) return n * frameDuration;
        return RECIPES[recipeId].frames / FPS_REF;
    }

    /** Place du marqueur : fin de l'entrée ou début de la sortie, bornée au calque. */
    function markerTime(direction, inPoint, outPoint, seconds) {
        if (direction === 'out') return Math.max(inPoint, outPoint - seconds);
        return Math.min(outPoint, inPoint + seconds);
    }

    /** Nom de l'effet de réglages et de l'animateur de texte. */
    function effectName(direction, recipeId) {
        return (direction === 'out' ? PREFIX_OUT : PREFIX_IN) + RECIPES[recipeId].name;
    }

    /** 'in', 'out', ou null si le nom n'est pas un des nôtres. */
    function directionOfName(name) {
        var s = String(name || '');
        if (s.substring(0, PREFIX_IN.length) === PREFIX_IN) return 'in';
        if (s.substring(0, PREFIX_OUT.length) === PREFIX_OUT) return 'out';
        return null;
    }

    function isOurs(expression) {
        return String(expression || '').substring(0, MARK.length) === MARK;
    }

    // --- Textes d'expression --------------------------------------------------

    /** p : 0 = état de départ, 1 = état normal. Sans marqueur, ou marqueur hors du calque : 1. */
    function progressLines(direction) {
        var test = (direction === 'out')
            ? '    if (k && k.simingAnim == "out") { d = L.outPoint - m.time; p = d > 0 ? 1 - (time - m.time) / d : 1; }'
            : '    if (k && k.simingAnim == "in") { d = m.time - L.inPoint; p = d > 0 ? (time - L.inPoint) / d : 1; }';
        return [
            'var L = thisLayer, p = 1, i, m, k, d;',
            'try {',
            '  for (i = 1; i <= L.marker.numKeys; i++) {',
            '    m = L.marker.key(i); k = m.parameters;',
            test,
            '  }',
            '} catch (e) { p = 1; }',
            'p = Math.max(0, Math.min(1, p));'
        ];
    }

    /** ctl(rang, valeur d'origine) : un curseur de l'effet, ou sa valeur d'origine s'il manque. */
    function controlLine(name) {
        return 'function ctl(n, dv) { try { return effect("' + name + '")(n).value; } catch (e) { return dv; } }';
    }

    /** « sub » : famille Soustraire (les lettres partent, ou arrivent de la fin). En sortie, c'est l'ordre normal. */
    function familyLine(direction, rank) {
        return (direction === 'out')
            ? 'var sub = !(ctl(' + rank + ', 0) > 0.5);'
            : 'var sub = ctl(' + rank + ', 0) > 0.5;';
    }

    function source(direction, lines) {
        return [MARK + ' · ' + direction].concat(lines).join('\n');
    }

    /** Révélé : décalage du sélecteur de plage. */
    function revealOffsetSource(direction, name) {
        return source(direction, progressLines(direction).concat([
            controlLine(name),
            familyLine(direction, 1),
            'sub ? 100 - 200 * p : -100 + 200 * p;'
        ]));
    }

    /** Révélé : mode du sélecteur (1 Ajouter, 2 Soustraire). */
    function revealModeSource(direction, name) {
        return source(direction, [controlLine(name), familyLine(direction, 1), 'sub ? 2 : 1;']);
    }

    /** Révélé : le lissage change de signe avec « Ordre inverse ». */
    function revealEaseSource(name) {
        return source('ease', [controlLine(name), 'value * (ctl(1, 0) > 0.5 ? -1 : 1);']);
    }

    /** Rebond : valeur du sélecteur par expression, pour la lettre en cours (100 = départ, 0 = normal). */
    function bounceAmountSource(direction, name) {
        return source(direction, progressLines(direction).concat([
            controlLine(name),
            'var n = Math.max(1, textTotal);',
            familyLine(direction, 2),
            'var idx = Math.max(0, Math.min(n - 1, sub ? n - textIndex : textIndex - 1));',
            'var ov = Math.max(0, Math.min(1, ctl(1, 50) / 100));',          // chevauchement des lettres
            'var each = 1 / (1 + (n - 1) * (1 - ov));',                        // part de la durée pour une lettre
            'var q = Math.max(0, Math.min(1, (p - idx * each * (1 - ov)) / each));',
            'var a = q >= 1 ? 0 : 100 * Math.exp(-6 * q) * Math.cos(7.5 * q);', // PROVISOIRE
            '[a, a, a];'
        ]));
    }

    /** Pop : une seule expression sur l'échelle pour l'entrée et la sortie, la recette est lue dans le marqueur. */
    function popScaleSource() {
        var names = [], i, id;
        for (i = 0; i < RECIPE_IDS.length; i++) {
            id = RECIPE_IDS[i];
            if (RECIPES[id].engine === 'pop') names.push(id + ': "' + RECIPES[id].name + '"');
        }
        return [
            MARK + ' · pop',
            'var L = thisLayer, kk = 1, i, m, k, d, p, rc, nm, s0, nb, f;',
            'var NAMES = { ' + names.join(', ') + ' };',
            'function ctl(name, n, dv) { try { return effect(name)(n).value; } catch (e) { return dv; } }',
            'try {',
            '  for (i = 1; i <= L.marker.numKeys; i++) {',
            '    m = L.marker.key(i); k = m.parameters;',
            '    if (!k || (k.simingAnim != "in" && k.simingAnim != "out")) continue;',
            '    rc = String(k.simingRecipe);',
            '    if (!NAMES[rc]) continue;',
            '    if (k.simingAnim == "in") { d = m.time - L.inPoint; p = d > 0 ? (time - L.inPoint) / d : 1; }',
            '    else { d = L.outPoint - m.time; p = d > 0 ? 1 - (time - m.time) / d : 1; }',
            '    p = Math.max(0, Math.min(1, p));',
            '    nm = "SIMING " + (k.simingAnim == "in" ? "In" : "Out") + " · " + NAMES[rc];',
            '    s0 = ctl(nm, 1, 0) / 100;',
            '    nb = Math.max(1, Math.round(ctl(nm, 2, 2)));',
            '    if (p >= 1) f = 1;',
            '    else if (rc == "popElastic") f = 1 - Math.exp(-5 * p) * Math.cos(14 * p);',               // PROVISOIRE
            '    else f = 1 - Math.exp(-6 * p) * Math.cos(Math.PI * (nb + 0.5) * p);',                     // PROVISOIRE
            '    kk *= s0 + (1 - s0) * f;',
            '  }',
            '} catch (e) { kk = 1; }',
            'var v = value, r = [], j;',
            'for (j = 0; j < v.length; j++) r[j] = v[j] * kk;',
            'r;'
        ].join('\n');
    }

    // ------------------------------------------------------------------------
    //  Réponses
    // ------------------------------------------------------------------------

    var MSG_NO_COMP = 'Aucune composition active : ouvre une composition';
    var MSG_START   = 'Sélectionne des calques dans la timeline, puis clique sur une animation';

    function status(text, level) { return { text: text, level: level }; }
    function warn(text) { return { report: null, status: status(text, 'warn') }; }
    function error(text) { return { report: null, status: status(text, 'error') }; }

    var api = {
        init: function () {
            return { report: null, status: status(MSG_START, 'info') };
        }
    };

    api._core = {
        RECIPE_IDS:         RECIPE_IDS,
        RECIPES:            RECIPES,
        PRESETS:            PRESETS,
        durationSeconds:    durationSeconds,
        markerTime:         markerTime,
        effectName:         effectName,
        directionOfName:    directionOfName,
        isOurs:             isOurs,
        revealOffsetSource: revealOffsetSource,
        revealModeSource:   revealModeSource,
        revealEaseSource:   revealEaseSource,
        bounceAmountSource: bounceAmountSource,
        popScaleSource:     popScaleSource,
        presetDir:          function () { return presetDir; }
    };

    S.registerTool('animations', api);
})();
