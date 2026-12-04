/*
 * ============================================================================
 *  Animations  -  outil hôte Simi-ni (ExtendScript, ES3)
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
 *  par ses paramètres (siminiAnim, siminiRecipe), pas par son commentaire.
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

    var S  = $.global.SIMINI;
    var ae = S.ae;

    var TOOL_NAME = 'Animations';
    var MARK      = '// Simi-ni Animations';
    var PREFIX_IN  = 'Simi-ni In · ';
    var PREFIX_OUT = 'Simi-ni Out · ';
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
        reveal: { file: 'SiminiReveal.ffx', match: 'Pseudo/SIMINI Reveal' },
        bounce: { file: 'SiminiBounce.ffx', match: 'Pseudo/SIMINI Bounce' },
        pop:    { file: 'SiminiPop.ffx',    match: 'Pseudo/SIMINI Pop' }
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
            ? '    if (k && k.siminiAnim == "out") { d = L.outPoint - m.time; p = d > 0 ? 1 - (time - m.time) / d : 1; }'
            : '    if (k && k.siminiAnim == "in") { d = m.time - L.inPoint; p = d > 0 ? (time - L.inPoint) / d : 1; }';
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
            '    if (!k || (k.siminiAnim != "in" && k.siminiAnim != "out")) continue;',
            '    rc = String(k.siminiRecipe);',
            '    if (!NAMES[rc]) continue;',
            '    if (k.siminiAnim == "in") { d = m.time - L.inPoint; p = d > 0 ? (time - L.inPoint) / d : 1; }',
            '    else { d = L.outPoint - m.time; p = d > 0 ? 1 - (time - m.time) / d : 1; }',
            '    p = Math.max(0, Math.min(1, p));',
            '    nm = "Simi-ni " + (k.siminiAnim == "in" ? "In" : "Out") + " · " + NAMES[rc];',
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

    function result(summary, rep) {
        var text = summary;
        if (rep.skipped.length > 0) text += ' · ' + rep.skipped.length + ' ignoré(s)';
        if (rep.done > 0) text += ' · Ctrl+Z pour annuler';
        return { report: rep, status: status(text, (rep.skipped.length > 0 || rep.done === 0) ? 'warn' : 'ok') };
    }

    // ------------------------------------------------------------------------
    //  Dans After Effects
    // ------------------------------------------------------------------------
    //  Ajouter une propriété à un groupe peut invalider les références déjà prises sur
    //  ce groupe : chaque accès repart du calque (animatorOf, selectorOf).

    function isText(layer) {
        return typeof TextLayer !== 'undefined' && layer instanceof TextLayer;
    }

    function scaleOf(layer) {
        if (typeof CameraLayer !== 'undefined' && layer instanceof CameraLayer) return null;
        if (typeof LightLayer !== 'undefined' && layer instanceof LightLayer) return null;
        if (layer.hasVideo === false) return null;
        var tr = null;
        try { tr = layer.property('ADBE Transform Group'); } catch (e) { tr = null; }
        return tr ? tr.property('ADBE Scale') : null;
    }

    function animatorsOf(layer) {
        return layer.property('ADBE Text Properties').property('ADBE Text Animators');
    }
    function animatorOf(layer, name) { return animatorsOf(layer).property(name); }
    function selectorOf(layer, name) { return animatorOf(layer, name).property('ADBE Text Selectors').property(1); }

    function markersOf(layer) {
        var mk = null;
        try { mk = layer.property('ADBE Marker'); } catch (e) { mk = null; }
        return mk;
    }

    /** Paramètres Simi-ni d'un marqueur de calque, ou null. */
    function markerInfo(mk, index) {
        var prm = null;
        try { prm = mk.keyValue(index).getParameters(); } catch (e) { prm = null; }
        return (prm && isDirection(prm.siminiAnim)) ? prm : null;
    }

    /** Rang du marqueur Simi-ni de ce sens sur le calque, ou 0. */
    function findMarker(layer, direction) {
        var mk = markersOf(layer);
        if (!mk) return 0;
        for (var i = 1; i <= mk.numKeys; i++) {
            var prm = markerInfo(mk, i);
            if (prm && prm.siminiAnim === direction) return i;
        }
        return 0;
    }

    /** Pose le marqueur du sens voulu. Un marqueur Simi-ni du même sens garde sa place (la durée réglée). */
    function setMarker(layer, direction, recipeId, time, frameDuration) {
        var mk = markersOf(layer);
        if (!mk) throw new Error('calque sans marqueurs');
        var index = findMarker(layer, direction), t = time, i, guard = 0;
        if (index) {
            t = mk.keyTime(index);
            mk.removeKey(index);
        } else {
            // ne pas écraser un marqueur déjà présent à cet instant : se décaler d'une image vers l'intérieur
            var step = (direction === 'out') ? frameDuration : -frameDuration;
            for (i = 1; i <= mk.numKeys && guard < 50; i++) {
                if (Math.abs(mk.keyTime(i) - t) < frameDuration / 4) { t += step; i = 0; guard++; }
            }
        }
        var mv = new MarkerValue(direction === 'out' ? 'Simi-ni Out' : 'Simi-ni In');
        mv.setParameters({ siminiAnim: direction, siminiRecipe: recipeId });
        mk.setValueAtTime(t, mv);
    }

    /** Reste-t-il un marqueur Simi-ni d'une recette Pop sur le calque ? */
    function hasPopMarker(layer) {
        var mk = markersOf(layer);
        if (!mk) return false;
        for (var i = 1; i <= mk.numKeys; i++) {
            var prm = markerInfo(mk, i);
            if (prm && RECIPES[prm.siminiRecipe] && RECIPES[prm.siminiRecipe].engine === 'pop') return true;
        }
        return false;
    }

    /** Enlève ce que l'outil a posé dans ce sens. Rend true si quelque chose a été enlevé. */
    function removeDirection(layer, direction, keepMarker) {
        var removed = false, i, group;
        if (isText(layer)) {
            group = animatorsOf(layer);
            for (i = group.numProperties; i >= 1; i--) {
                if (directionOfName(animatorsOf(layer).property(i).name) === direction) {
                    animatorsOf(layer).property(i).remove();
                    removed = true;
                }
            }
        }
        var fx = layer.property('ADBE Effect Parade');
        if (fx) {
            for (i = fx.numProperties; i >= 1; i--) {
                var e = layer.property('ADBE Effect Parade').property(i);
                if (String(e.matchName).substring(0, 13) === 'Pseudo/SIMINI' && directionOfName(e.name) === direction) {
                    e.remove();
                    removed = true;
                }
            }
        }
        var index = findMarker(layer, direction);
        if (index && !keepMarker) {
            markersOf(layer).removeKey(index);
            removed = true;
        }
        var scale = scaleOf(layer);
        if (scale && scale.canSetExpression && isOurs(scale.expression) && !hasPopMarker(layer)) {
            scale.expression = '';
            removed = true;
        }
        return removed;
    }

    /** Pose l'effet de réglages du moteur (préréglage .ffx), puis lui donne son nom. */
    function addControls(comp, layer, engine, name) {
        var preset = PRESETS[engine];
        if (!presetDir) throw new Error('préréglage introuvable (chemin inconnu)');
        var file = new File(presetDir + preset.file);
        if (!file.exists) throw new Error('préréglage introuvable : ' + preset.file);
        // applyPreset vise les calques sélectionnés : on isole la sélection sur ce calque, puis on la rétablit.
        var saved = comp.selectedLayers, i;
        for (i = 0; i < saved.length; i++) saved[i].selected = false;
        layer.selected = true;
        try {
            layer.applyPreset(file);
        } finally {
            layer.selected = false;
            for (i = 0; i < saved.length; i++) saved[i].selected = true;
        }
        var fx = layer.property('ADBE Effect Parade');
        for (i = fx.numProperties; i >= 1; i--) {
            var e = fx.property(i);
            if (e.matchName === preset.match && directionOfName(e.name) === null) {
                e.name = name;
                return;
            }
        }
        throw new Error('l\'effet de réglages n\'a pas été ajouté');
    }

    /** Animateur de texte nommé, avec l'état de départ des lettres. */
    function addAnimator(layer, name, start) {
        animatorsOf(layer).addProperty('ADBE Text Animator').name = name;
        function add(matchName, value) {
            animatorOf(layer, name).property('ADBE Text Animator Properties').addProperty(matchName).setValue(value);
        }
        if (start.opacity !== undefined)  add('ADBE Text Opacity', start.opacity);
        if (start.position !== undefined) add('ADBE Text Position 3D', [start.position[0], start.position[1], 0]);
        if (start.scale !== undefined)    add('ADBE Text Scale 3D', [start.scale, start.scale, 100]);
        if (start.rotation !== undefined) add('ADBE Text Rotation', start.rotation);
        if (start.tracking !== undefined) add('ADBE Text Tracking Amount', start.tracking);
    }

    function setExpression(prop, text) {
        prop.expression = text;
        prop.expressionEnabled = true;
    }

    function buildReveal(layer, recipe, direction, name) {
        addAnimator(layer, name, recipe.start);
        animatorOf(layer, name).property('ADBE Text Selectors').addProperty('ADBE Text Selector');
        var adv = function () { return selectorOf(layer, name).property('ADBE Text Range Advanced'); };
        adv().property('ADBE Text Range Type2').setValue(2);   // caractères hors espaces
        adv().property('ADBE Text Range Shape').setValue(2);   // rampe montante
        var ease = recipe.start.easeHigh;
        if (ease) {
            // en sortie (mode Soustraire), le lissage passe du haut au bas
            var side = (direction === 'out') ? 'ADBE Text Levels Min Ease' : 'ADBE Text Levels Max Ease';
            adv().property(side).setValue(ease);
            setExpression(adv().property(side), revealEaseSource(name));
        }
        setExpression(selectorOf(layer, name).property('ADBE Text Percent Offset'), revealOffsetSource(direction, name));
        var mode = adv().property('ADBE Text Selector Mode');
        if (mode.canSetExpression) setExpression(mode, revealModeSource(direction, name));
        else mode.setValue(direction === 'out' ? 2 : 1);
    }

    function buildBounce(layer, recipe, direction, name) {
        addAnimator(layer, name, recipe.start);
        animatorOf(layer, name).property('ADBE Text Selectors').addProperty('ADBE Text Expressible Selector');
        try { selectorOf(layer, name).property('ADBE Text Range Type2').setValue(2); } catch (e) {}   // caractères hors espaces
        setExpression(selectorOf(layer, name).property('ADBE Text Expressible Amount'), bounceAmountSource(direction, name));
    }

    function buildPop(layer) {
        var scale = scaleOf(layer);
        if (!isOurs(scale.expression)) setExpression(scale, popScaleSource());
    }

    /** Pose une recette sur un calque ; lève une erreur lisible si le calque est refusé. */
    function applyToLayer(comp, layer, recipeId, direction, frames) {
        var recipe = RECIPES[recipeId];
        if (layer.locked) throw new Error('calque verrouillé');
        if (recipe.engine === 'pop') {
            var scale = scaleOf(layer);
            if (!scale || !scale.canSetExpression) throw new Error('calque sans échelle');
            if (scale.expression !== '' && !isOurs(scale.expression)) throw new Error('l\'échelle porte déjà une expression');
        } else if (!isText(layer)) {
            throw new Error('pas un calque de texte');
        }
        var name = effectName(direction, recipeId);
        removeDirection(layer, direction, true);
        addControls(comp, layer, recipe.engine, name);
        if (recipe.engine === 'reveal') buildReveal(layer, recipe, direction, name);
        else if (recipe.engine === 'bounce') buildBounce(layer, recipe, direction, name);
        else buildPop(layer);
        var seconds = durationSeconds(recipeId, frames, comp.frameDuration);
        setMarker(layer, direction, recipeId, markerTime(direction, layer.inPoint, layer.outPoint, seconds), comp.frameDuration);
    }

    var MSG_NO_LAYER = 'Aucun calque sélectionné : sélectionne des calques dans la timeline';

    var api = {
        init: function () {
            return { report: null, status: status(MSG_START, 'info') };
        },

        /** Pose une animation sur les calques sélectionnés. args : { recipe, direction: 'in' | 'out', frames? }. */
        apply: function (args) {
            var comp = ae.getActiveComp();
            if (!comp) return error(MSG_NO_COMP);
            var recipeId = String((args && args.recipe) || '');
            if (!RECIPES.hasOwnProperty(recipeId)) return warn('Animation inconnue : ' + recipeId);
            var direction = (args && args.direction === 'out') ? 'out' : 'in';
            var frames = args ? args.frames : null;
            var layers = comp.selectedLayers;
            if (layers.length === 0) return warn(MSG_NO_LAYER);
            var rep = { done: 0, skipped: [] };
            ae.undo(TOOL_NAME + ' : ' + RECIPES[recipeId].name, function () {
                for (var i = 0; i < layers.length; i++) {
                    try {
                        applyToLayer(comp, layers[i], recipeId, direction, frames);
                        rep.done++;
                    } catch (e) {
                        rep.skipped.push(layers[i].name + ' : ' + e.message);
                    }
                }
            });
            return result(RECIPES[recipeId].name + ', ' + (direction === 'out' ? 'sortie' : 'entrée') + ' : ' +
                          S.plural(rep.done, 'calque animé', 'calques animés'), rep);
        },

        /** Retire des calques sélectionnés tout ce que l'outil a posé (entrée et sortie). */
        remove: function () {
            var comp = ae.getActiveComp();
            if (!comp) return error(MSG_NO_COMP);
            var layers = comp.selectedLayers;
            if (layers.length === 0) return warn(MSG_NO_LAYER);
            var rep = { done: 0, skipped: [] };
            ae.undo(TOOL_NAME + ' : retirer', function () {
                for (var i = 0; i < layers.length; i++) {
                    try {
                        if (layers[i].locked) throw new Error('calque verrouillé');
                        var a = removeDirection(layers[i], 'in', false);
                        var b = removeDirection(layers[i], 'out', false);
                        if (a || b) rep.done++;
                    } catch (e) {
                        rep.skipped.push(layers[i].name + ' : ' + e.message);
                    }
                }
            });
            if (rep.done === 0 && rep.skipped.length === 0) return warn('Aucune animation Simi-ni sur la sélection');
            return result('Animations retirées de ' + S.plural(rep.done, 'calque', 'calques'), rep);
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
