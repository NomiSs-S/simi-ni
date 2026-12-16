/*
 * ============================================================================
 *  Contrôle de méthode  -  cœur hôte Simi-ni (ExtendScript, ES3)
 * ============================================================================
 *
 *  Vérifie qu'une composition suit les règles de Simon, celles qui se lisent
 *  dans le projet sans regarder l'image (retours sur KIABI_84, 08/12/2026 :
 *  « plein de méthode pas appliquée ») :
 *  - pas de solide (un calque de forme à la bonne taille, un calque d'effets pour assombrir) ;
 *  - une vidéo n'est jamais étirée ni en mélange d'images (un rush court se boucle) ;
 *  - un asset du client (outro, intro, baseline) ne change jamais de vitesse ;
 *  - ce qui ne s'importe jamais (habillage Reels, maquette) n'est pas dans la comp ;
 *  - ce qui doit s'animer (bloc prix…) est animé ;
 *  - le son des rushs est coupé quand une voix ou une musique est posée ;
 *  - la voix n'est pas coupée par la fin du film ; la durée est celle du brief ;
 *  - pas d'erreur d'expression, de métrage manquant, de texte vide, de calque éteint oublié.
 *  Appelé par Claude Code (check_method), jamais par une vue : lecture seule.
 *  Le cœur (api._core.checkLayers) est pur : il juge des descriptions de calques
 *  (readLayer les tire d'After) et des règles passées par l'appel.
 *  Contraintes : ES3, jamais === entre deux calques, UTF-8 avec BOM.
 * ============================================================================
 */
(function () {

    var S  = $.global.SIMINI;
    var ae = S.ae;

    var MAX_WALK      = 3000;  // propriétés lues au plus par calque (expressions, clés)
    var MAX_DEPTH     = 8;     // profondeur des groupes de propriétés
    var MAX_INSIDE    = 200;   // calques lus au plus dans une précomposition (est-elle animée ?)
    var SPEED_EPS     = 0.02;  // vitesse de remappage tolérée autour de ×1 et de 0
    var DEFAULT_VOICE = ['voix', 'voice'];

    var core = {};

    // ------------------------------------------------------------------------
    //  Petits outils
    // ------------------------------------------------------------------------

    function hasValue(v) { return v !== undefined && v !== null && v !== ''; }

    function round3(n) { return Math.round(n * 1000) / 1000; }

    /** Minuscules sans accents, espaces simples : « Kiabi Overlay » et « kiabi  overlay » se valent. */
    function fold(s) {
        var t = String(s === undefined || s === null ? '' : s).toLowerCase();
        var from = 'àâäáãåçéèêëíìîïñóòôöõúùûüýÿœæ';
        var to   = 'aaaaaaceeeeiiiinooooouuuuyyoa';
        var out = '';
        for (var i = 0; i < t.length; i++) {
            var c = t.charAt(i), k = -1;
            for (var j = 0; j < from.length; j++) { if (from.charAt(j) === c) { k = j; break; } }
            out += k >= 0 ? to.charAt(k) : c;
        }
        return out.replace(/[\s_\-]+/g, ' ').replace(/^ | $/g, '');
    }

    /** La chaîne h contient-elle n ? (sans String.indexOf, refusé par le test de syntaxe) */
    function contains(h, n) { return n !== '' && h.split(n).length > 1; }

    /** Liste de motifs (texte ou tableau de textes), repliés ; vide si rien. */
    function patterns(v) {
        var list = [];
        if (!hasValue(v)) return list;
        if (typeof v === 'string') v = [v];
        // Un tableau venu d'un autre contexte (JSON du pont, tests) n'est pas « instanceof Array » : on lit sa longueur.
        if (typeof v !== 'object' || typeof v.length !== 'number') return list;
        for (var i = 0; i < v.length; i++) {
            var p = fold(v[i]);
            if (p !== '') list.push(p);
        }
        return list;
    }

    /** Le premier motif contenu dans l'un des noms, ou null. */
    function matchAny(names, pats) {
        for (var i = 0; i < pats.length; i++) {
            for (var j = 0; j < names.length; j++) {
                if (hasValue(names[j]) && contains(fold(names[j]), pats[i])) return pats[i];
            }
        }
        return null;
    }

    function namesOf(d) { return [d.name, d.sourceName]; }

    function secondsText(t) {
        var s = String(round3(t)).replace('.', ',');
        return s + ' s';
    }

    // ------------------------------------------------------------------------
    //  Le jugement (pur)
    // ------------------------------------------------------------------------

    /** Vitesses des segments d'un remappage [[temps, valeur]…] : pente entre deux clés. */
    function remapSpeeds(keys) {
        var out = [];
        if (!keys) return out;
        for (var i = 0; i + 1 < keys.length; i++) {
            var dt = keys[i + 1][0] - keys[i][0];
            if (dt > 0) out.push((keys[i + 1][1] - keys[i][1]) / dt);
        }
        return out;
    }

    /** Une vitesse de remappage permise pour un asset du client : ×1 ou image tenue. */
    function clientSpeedOk(v) {
        return Math.abs(v - 1) <= SPEED_EPS || Math.abs(v) <= SPEED_EPS;
    }

    var VIDEO_KINDS = { video: true };

    /**
     * Juge une composition.
     * comp : { id, name, frameDuration, workAreaStart, workAreaDuration, duration }
     * layers : descriptions (readLayer) ; rules : { duration, forbidden, clientAssets, animated, voice }.
     * Rend { errors, warnings, infos, totals }, chaque ligne { code, layer: { id, name } | null, text }.
     */
    core.checkLayers = function (comp, layers, rules) {
        var r = rules || {};
        var errors = [], warnings = [], infos = [];
        var forbidden = patterns(r.forbidden);
        var clientAssets = patterns(r.clientAssets);
        var animated = patterns(r.animated);
        var voice = hasValue(r.voice) ? patterns(r.voice) : patterns(DEFAULT_VOICE);
        var frame = comp.frameDuration > 0 ? comp.frameDuration : 1 / 25;
        var waStart = Number(comp.workAreaStart) || 0;
        var waEnd = waStart + (Number(comp.workAreaDuration) || Number(comp.duration) || 0);

        function line(list, code, d, text) {
            list.push({ code: code, layer: d ? { id: d.id, name: d.name } : null, text: text });
        }

        // Une voix ou une musique posée : le son des rushs doit être coupé.
        var soundtrack = false;
        for (var a = 0; a < layers.length; a++) {
            if (layers[a].kind === 'audio' && layers[a].audio) { soundtrack = true; break; }
        }

        var animatedSeen = {};
        var bySource = {};

        for (var i = 0; i < layers.length; i++) {
            var d = layers[i];
            var names = namesOf(d);

            var bad = matchAny(names, forbidden);
            if (bad) {
                line(errors, 'forbidden-layer', d, '« ' + d.name + ' » ne doit pas être dans le film (règle : « ' + bad + ' » ne s\'importe jamais). Retire le calque et son métrage.');
            }

            if (d.kind === 'solid') {
                line(errors, 'solid', d, '« ' + d.name + ' » est un solide : pose un calque de forme à la bonne taille (un calque d\'effets pour assombrir ou flouter).');
            }

            if (d.missing) {
                line(errors, 'missing-footage', d, 'Le métrage de « ' + d.name + ' » est manquant.');
            }

            var isClient = matchAny(names, clientAssets);
            if (isClient) {
                var speeds = remapSpeeds(d.remap);
                var badSpeed = null;
                for (var s = 0; s < speeds.length; s++) { if (!clientSpeedOk(speeds[s])) { badSpeed = speeds[s]; break; } }
                if (Math.abs(d.stretch - 100) > 0.01 || badSpeed !== null) {
                    line(errors, 'client-asset-speed', d, '« ' + d.name + ' » est un asset du client : il ne change jamais de vitesse (' +
                        (badSpeed !== null ? 'remappage à ×' + round3(badSpeed) : 'étirement ' + round3(d.stretch) + ' %') +
                        '). Trop long : coupe-le par la fin ; trop court : tiens sa dernière image.');
                }
            } else if (VIDEO_KINDS[d.kind] && Math.abs(d.stretch - 100) > 0.01) {
                line(errors, 'stretch', d, '« ' + d.name + ' » est étiré à ' + round3(d.stretch) + ' % : une vidéo reste à 100 %. Un rush trop court se boucle (remappage sur un passage propre, puis loopOut("pingpong")), un ralenti léger passe par le remappage.');
            }

            if (VIDEO_KINDS[d.kind] && d.frameBlending) {
                line(errors, 'frame-blending', d, '« ' + d.name + ' » est en mélange d\'images : fond fantôme. Coupe le mélange et boucle le rush proprement.');
            }

            if (soundtrack && d.kind === 'video' && d.audio) {
                line(errors, 'rush-audio', d, 'Le son de « ' + d.name + ' » est allumé alors qu\'une voix ou une musique est posée : coupe l\'audio du rush.');
            }

            if (d.exprErrors && d.exprErrors.length) {
                line(errors, 'expression-error', d, 'Expression en erreur dans « ' + d.name + ' » : ' + d.exprErrors.slice(0, 5).join(', ') + '.');
            }

            if (d.kind === 'text' && d.textEmpty && d.enabled) {
                line(warnings, 'text-empty', d, 'Le texte « ' + d.name + ' » est vide : retire-le ou remplis-le.');
            }

            if (!d.enabled && !d.isMatte && !d.guide && d.kind !== 'audio' && d.kind !== 'nullLayer') {
                line(warnings, 'hidden-layer', d, '« ' + d.name + ' » est éteint : un reste d\'essai ? Retire-le avant la V1, ou dis pourquoi il reste.');
            }

            if (d.kind === 'audio' && d.audio && matchAny(names, voice) && waEnd > 0 && d.outPoint > waEnd + frame / 2 && d.inPoint < waEnd) {
                line(warnings, 'voice-cut', d, 'La voix « ' + d.name + ' » dépasse la fin du film (' + secondsText(d.outPoint) + ' pour une fin à ' +
                    secondsText(waEnd) + ') : vérifie que la dernière phrase n\'est pas coupée en plein mot.');
            }

            if (waEnd > 0 && (d.outPoint <= waStart || d.inPoint >= waEnd) && d.kind !== 'nullLayer' && d.kind !== 'camera' && d.kind !== 'light') {
                line(infos, 'outside-work-area', d, '« ' + d.name + ' » est hors de la zone de travail (' + secondsText(d.inPoint) + ' à ' + secondsText(d.outPoint) + ').');
            }

            var want = matchAny(names, animated);
            if (want) {
                animatedSeen[want] = true;
                if (!d.animated && !d.animatedInside && !d.parentAnimated) {
                    line(errors, 'not-animated', d, '« ' + d.name + ' » doit s\'animer (fiche du client : entrée, vie pendant, sortie) ; rien ne bouge, ni lui, ni son parent, ni son contenu.');
                }
            }

            // Un même métrage posé en plusieurs morceaux qui se suivent : un seul calque qui dure.
            if (hasValue(d.sourceId) && (d.kind === 'image' || d.kind === 'video')) {
                var key = 's' + d.sourceId;
                if (!bySource[key]) bySource[key] = [];
                bySource[key].push(d);
            }
        }

        for (var k in bySource) {
            if (!bySource.hasOwnProperty(k)) continue;
            var group = bySource[k];
            if (group.length < 2) continue;
            group.sort(function (x, y) { return x.inPoint - y.inPoint; });
            for (var g = 0; g + 1 < group.length; g++) {
                if (Math.abs(group[g + 1].inPoint - group[g].outPoint) <= frame + 0.0001) {
                    line(warnings, 'split-element', group[g + 1], '« ' + group[g].name + ' » et « ' + group[g + 1].name + ' » posent le même élément bout à bout : un seul calque qui dure (méthode : un élément répété est gardé une fois).');
                }
            }
        }

        if (hasValue(r.duration) && isFinite(Number(r.duration)) && Number(r.duration) > 0) {
            var film = waEnd - waStart;
            if (Math.abs(film - Number(r.duration)) > frame / 2 + 0.0001) {
                line(errors, 'duration', null, 'Le film dure ' + secondsText(film) + ' (zone de travail) au lieu de ' + secondsText(Number(r.duration)) + ' : règle la zone de travail ou le montage sur la durée du brief.');
            }
        }

        for (var w = 0; w < animated.length; w++) {
            if (!animatedSeen[animated[w]]) {
                line(infos, 'animated-absent', null, 'Aucun calque « ' + animated[w] + ' » dans la comp : rien à vérifier pour lui.');
            }
        }

        return {
            errors: errors, warnings: warnings, infos: infos,
            totals: { errors: errors.length, warnings: warnings.length, infos: infos.length, layers: layers.length }
        };
    };

    // ------------------------------------------------------------------------
    //  Lecture d'After (descriptions de calques)
    // ------------------------------------------------------------------------

    function kindOf(layer) {
        var labels = S.getTool('labels');
        try { if (labels && labels._core) return labels._core.layerType(layer); } catch (e) { /* nature inconnue */ }
        return 'other';
    }

    function isGroup(p) {
        try { return typeof p.numProperties === 'number'; } catch (e) { return false; }
    }

    /** Parcourt les propriétés d'un groupe : clés, expressions actives, erreurs d'expression. */
    function walk(group, depth, acc) {
        if (depth > MAX_DEPTH || acc.count > MAX_WALK) return;
        var n = 0;
        try { n = group.numProperties; } catch (e) { return; }
        for (var i = 1; i <= n; i++) {
            if (acc.count > MAX_WALK) return;
            var p = null;
            try { p = group.property(i); } catch (e) { p = null; }
            if (!p) continue;
            acc.count++;
            if (isGroup(p)) { walk(p, depth + 1, acc); continue; }
            try { if (p.numKeys > 1) acc.keys = true; } catch (e) { /* pas de clés */ }
            var on = false;
            try { on = p.expressionEnabled === true && hasValue(p.expression); } catch (e) { on = false; }
            if (on) {
                acc.expr = true;
                var err = '';
                try { err = p.expressionError || ''; } catch (e) { err = ''; }
                if (err !== '') acc.errors.push(String(p.name));
            }
        }
    }

    function layerWalk(layer) {
        var acc = { count: 0, keys: false, expr: false, errors: [] };
        var groups = ['ADBE Transform Group', 'ADBE Mask Parade', 'ADBE Effect Parade', 'ADBE Text Properties', 'ADBE Root Vectors Group'];
        for (var i = 0; i < groups.length; i++) {
            var g = null;
            try { g = layer.property(groups[i]); } catch (e) { g = null; }
            if (g && isGroup(g)) walk(g, 1, acc);
        }
        return acc;
    }

    function sourceOf(layer) {
        try { return layer.source || null; } catch (e) { return null; }
    }

    function remapKeys(layer) {
        var on = false;
        try { on = layer.timeRemapEnabled === true; } catch (e) { on = false; }
        if (!on) return null;
        var p = null;
        try { p = layer.property('ADBE Time Remapping'); } catch (e) { p = null; }
        if (!p) return null;
        var keys = [];
        try {
            for (var i = 1; i <= p.numKeys; i++) keys.push([p.keyTime(i), p.keyValue(i)]);
        } catch (e) { /* clés illisibles */ }
        return keys;
    }

    function textEmpty(layer) {
        try {
            var t = layer.property('ADBE Text Properties').property('ADBE Text Document').value.text;
            return String(t).replace(/[\s ]+/g, '') === '';
        } catch (e) {
            return false;
        }
    }

    /** Une précomposition anime-t-elle quelque chose (un niveau) ? */
    function compAnimated(comp) {
        var n = 0;
        try { n = comp.numLayers; } catch (e) { n = 0; }
        for (var i = 1; i <= n && i <= MAX_INSIDE; i++) {
            var l = null;
            try { l = comp.layer(i); } catch (e) { l = null; }
            if (!l) continue;
            var w = layerWalk(l);
            if (w.keys || w.expr) return true;
        }
        return false;
    }

    /** Description d'un calque, données simples seulement. */
    function readLayer(layer) {
        var kind = kindOf(layer);
        var src = sourceOf(layer);
        var d = {
            id: ae.layerId(layer), index: layer.index, name: String(layer.name), kind: kind,
            sourceName: '', sourceId: null,
            enabled: true, guide: false, isMatte: false,
            inPoint: 0, outPoint: 0, stretch: 100, frameBlending: false, audio: false,
            remap: null, missing: false, animated: false, animatedInside: false, parentAnimated: false,
            exprErrors: [], textEmpty: false
        };
        if (src) {
            try { d.sourceName = String(src.name); } catch (e) { /* sans nom */ }
            try { d.sourceId = src.id; } catch (e) { /* sans id */ }
            try { d.missing = src.footageMissing === true; } catch (e) { /* inconnu */ }
        }
        try { d.enabled = layer.enabled !== false; } catch (e) { /* inconnu */ }
        try { d.guide = layer.guideLayer === true; } catch (e) { /* inconnu */ }
        try { d.isMatte = layer.isTrackMatte === true; } catch (e) { /* inconnu */ }
        try { d.inPoint = round3(layer.inPoint); d.outPoint = round3(layer.outPoint); } catch (e) { /* inconnu */ }
        try { if (isFinite(layer.stretch)) d.stretch = round3(layer.stretch); } catch (e) { /* inconnu */ }
        try {
            if (typeof FrameBlendingType !== 'undefined' && layer.frameBlendingType !== undefined) {
                d.frameBlending = layer.frameBlendingType !== FrameBlendingType.NO_FRAME_BLEND;
            }
        } catch (e) { /* inconnu */ }
        try { d.audio = layer.hasAudio === true && layer.audioEnabled !== false; } catch (e) { /* inconnu */ }
        if (kind === 'audio') {
            try { d.audio = layer.audioEnabled !== false; } catch (e) { d.audio = true; }
        }
        d.remap = remapKeys(layer);
        var w = layerWalk(layer);
        d.animated = w.keys || w.expr;
        d.exprErrors = w.errors;
        if (kind === 'text') d.textEmpty = textEmpty(layer);
        if (kind === 'precomp' && !d.animated && src) d.animatedInside = compAnimated(src);
        // Porté par un nul animé (POSITION, SLIDE) : il bouge aussi.
        try {
            for (var p = layer.parent, guard = 0; p && guard < 20; p = p.parent, guard++) {
                var pw = layerWalk(p);
                if (pw.keys || pw.expr) { d.parentAnimated = true; break; }
            }
        } catch (e) { /* sans parent */ }
        return d;
    }

    function compOf(args) {
        var id = args ? args.compId : null;
        if (!hasValue(id)) {
            var active = ae.getActiveComp();
            if (!active) throw new Error('Aucune composition active : passe compId (voir get_project) ou ouvre une composition');
            return active;
        }
        var comp = ae.findCompById(Number(id));
        if (!comp) throw new Error('Composition introuvable : ' + id);
        return comp;
    }

    /** check_method : lecture seule. */
    function check(args) {
        var a = args || {};
        var comp = compOf(a);
        var layers = [];
        for (var i = 1; i <= comp.numLayers; i++) layers.push(readLayer(comp.layer(i)));
        var info = {
            id: comp.id, name: comp.name, frameDuration: comp.frameDuration, duration: comp.duration,
            workAreaStart: comp.workAreaStart, workAreaDuration: comp.workAreaDuration
        };
        var out = core.checkLayers(info, layers, a);
        out.comp = { id: comp.id, name: comp.name, duration: round3(comp.duration),
                     workArea: [round3(comp.workAreaStart), round3(comp.workAreaStart + comp.workAreaDuration)] };
        out.rules = {
            duration: hasValue(a.duration) ? Number(a.duration) : null,
            forbidden: patterns(a.forbidden), clientAssets: patterns(a.clientAssets), animated: patterns(a.animated),
            voice: hasValue(a.voice) ? patterns(a.voice) : patterns(DEFAULT_VOICE)
        };
        return out;
    }

    var api = { check: check };

    core.fold = fold;
    core.remapSpeeds = remapSpeeds;
    core.readLayer = readLayer;
    api._core = core;

    S.registerTool('method', api);

})();
