/*
 * ============================================================================
 *  Mise en page mesurée  -  cœur hôte Simi-ni (ExtendScript, ES3)
 * ============================================================================
 *
 *  Sert à vérifier une déclinaison de format (16:9 -> 1:1…) en mesurant au lieu
 *  de regarder : où se tient chaque calque, à quels instants rien ne bouge.
 *  Appelé par Claude Code (get_scenes, check_layout), jamais par une vue : lecture seule.
 *  - scenes : découpe la comp en scènes (suite de moments où les mêmes textes
 *             sont visibles) et donne pour chaque moment les instants à regarder :
 *             entrée, repos (plages où les textes visibles ne bougent pas, à 2 px
 *             près ; sans texte : où rien ne bouge), sortie.
 *  - check  : contrôle une comp instant par instant (textes hors cadre ou hors
 *             marge) et, avec une comp source, la compare à elle (calque perdu,
 *             fond décollé, couverture perdue, animations aplaties, source retouchée).
 *  Le cœur (api._core) mesure : calque qui compte (isContent), visible à un
 *  instant (visibleAt), mesurable ou non (measurable), boîte en pixels de la comp
 *  (boxAt), nature (kindOf), jumeaux d'une comp à l'autre (twins), empreinte de la
 *  source (fingerprint). Seule trace laissée : $.global.__siminiSourcePrint, mémoire
 *  de session des empreintes (rien n'est écrit dans le projet).
 *  Toute valeur est lue par valueAtTime(t, false) : rien ne dépend de la tête de
 *  lecture ni de la comp active quand compId est donné.
 *  Contraintes : ES3, jamais === entre deux calques, UTF-8 avec BOM.
 * ============================================================================
 */
(function () {

    var S  = $.global.SIMINI;
    var ae = S.ae;

    var MIN_MOMENT   = 0.2;    // un intervalle plus court est fondu dans son voisin (s)
    var MIN_REST     = 0.3;    // durée minimale d'une plage où rien ne bouge (s)
    var MAX_SAMPLES  = 2000;   // échantillons au plus : au-delà, le pas s'élargit
    var MAX_SPANS    = 1000;   // intervalles au plus (moments + coupures de marqueurs), chacun coûte un échantillon
    var STEP_FRAMES  = 2;      // pas par défaut, en images
    var EDGE_FRAMES  = 2;      // entrée = début + 2 images, sortie = fin - 2 images
    var BOX_ROUND    = 2;      // boîtes arrondies à 1 / 2 = 0,5 px
    var EPS          = 0.000001;
    var DEFAULT_BUDGET = 40;   // budgetSeconds : temps réel accordé à scenes et check (s), de 5 à 300
    var MIN_BUDGET     = 5;
    var MAX_BUDGET     = 300;

    /** Cœur exposé aux tests (api._core). `now` (millisecondes) y est remplaçable : les tests du budget
     *  injectent une horloge au lieu d'attendre. */
    var core = {};
    core.now = function () { return (new Date()).getTime(); };

    /** Budget de temps réel d'un appel : { end } en millisecondes de core.now(). */
    function budgetOf(a) {
        var s = clampTo(toNumber(a && a.budgetSeconds, DEFAULT_BUDGET), MIN_BUDGET, MAX_BUDGET);
        return { end: core.now() + s * 1000 };
    }

    function overBudget(b) { return !!b && core.now() > b.end; }

    // ------------------------------------------------------------------------
    //  Petits outils
    // ------------------------------------------------------------------------

    function hasValue(v) { return v !== undefined && v !== null && v !== ''; }

    /** Arrondi à 4 décimales : les secondes rendues restent lisibles (0.08, pas 0.08000000000000002). */
    function round4(n) { return Math.round(n * 10000) / 10000; }

    function toNumber(v, fallback) {
        if (!hasValue(v)) return fallback;
        var n = Number(v);
        return isFinite(n) ? n : fallback;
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

    function frameRateOf(comp) {
        var r = null;
        try { r = comp.frameRate; } catch (e) { r = null; }
        return round4(r || (1 / comp.frameDuration));
    }

    // ------------------------------------------------------------------------
    //  Cœur : ce qui compte, ce qui se voit, ce qui se mesure
    // ------------------------------------------------------------------------

    var NOT_CONTENT = { nullLayer: true, adjustment: true, camera: true, light: true };

    /** 'text' ou la nature rendue par l'outil Libellés (shape, solid, precomp, other…). */
    function kindOf(layer) {
        var labels = S.getTool('labels');
        try { if (labels && labels._core) return labels._core.layerType(layer); } catch (e) { /* nature inconnue */ }
        return 'other';
    }

    /** Le calque porte-t-il quelque chose à voir ? Ni nul, ni repère, ni calque d'effets, ni caméra,
     *  ni lumière, ni calque sans vidéo, ni calque désactivé (l'œil éteint). */
    function isContent(layer) {
        try { return contentOf(layer, kindOf(layer)); } catch (e) { return false; }
    }

    /** isContent, la nature déjà lue. */
    function contentOf(layer, kind) {
        try {
            if (layer.enabled === false) return false;
            if (layer.guideLayer === true) return false;
            if (layer.hasVideo === false) return false;
            return NOT_CONTENT[kind] !== true;
        } catch (e) {
            return false;
        }
    }

    function transformProp(layer, matchName) {
        return layer.property('ADBE Transform Group').property(matchName);
    }

    function opacityAt(layer, t) { return transformProp(layer, 'ADBE Opacity').valueAtTime(t, false); }

    /** Le calque est-il là à l'instant t (entre ses points, opaque, d'échelle non nulle) ? Sans voir s'il compte. */
    function shownAt(layer, t) {
        try {
            if (!(layer.inPoint <= t && t < layer.outPoint)) return false;
        } catch (e) {
            return false;
        }
        return seenAt(layer, t);
    }

    /** Opaque et d'échelle non nulle à l'instant t (sans regarder l'entrée et la sortie). */
    function seenAt(layer, t) {
        try {
            if (!(opacityAt(layer, t) > 0)) return false;
            var sc = transformProp(layer, 'ADBE Scale').valueAtTime(t, false);
            return sc[0] !== 0 && sc[1] !== 0;
        } catch (e) {
            return false;
        }
    }

    function is3D(layer) {
        try { return layer.threeDLayer === true; } catch (e) { return false; }
    }

    /** Ce qui ne dépend pas du temps, lu une seule fois par calque et par appel (scenes, check) :
     *  { layer, id, name, index, inPoint, outPoint, enabled, kind, content, isText, ms (measurable), threeD }. */
    function infoOf(layer, index) {
        var kind = kindOf(layer), enabled = true;
        try { enabled = layer.enabled !== false; } catch (e) { enabled = true; }
        return {
            layer: layer, id: ae.layerId(layer), name: layer.name, index: index,
            inPoint: layer.inPoint, outPoint: layer.outPoint, enabled: enabled,
            kind: kind, content: contentOf(layer, kind), isText: kind === 'text', ms: measurable(layer), threeD: is3D(layer)
        };
    }

    /** Fiches (infoOf) de tous les calques de la comp, de haut en bas. */
    function layerTable(comp) {
        var out = [];
        for (var i = 1; i <= comp.numLayers; i++) out.push(infoOf(comp.layer(i), i));
        return out;
    }

    function inRange(e, t) { return e.inPoint <= t && t < e.outPoint; }

    /** shownAt d'une fiche : l'entrée et la sortie déjà lues. */
    function shownEntryAt(e, t) { return inRange(e, t) && seenAt(e.layer, t); }

    /** boxAt d'une fiche : sa mesurabilité déjà lue. */
    function entryBoxAt(e, t) {
        if (!e.ms.ok) return null;
        try { return ae.layerBox(e.layer, t); } catch (x) { return null; }
    }

    /** Calque qui compte, dans [entrée, sortie[, opacité > 0, échelle non nulle à l'instant t. */
    function visibleAt(layer, t) {
        return isContent(layer) && shownAt(layer, t);
    }

    /** { ok: true } ou { ok: false, why: '3D' | 'précomposition' | 'sans boîte' } : peut-on lui prendre sa boîte ? */
    function measurable(layer) {
        var src = null;
        try { if (layer.threeDLayer) return { ok: false, why: '3D' }; } catch (e0) { /* pas de drapeau 3D */ }
        try { src = layer.source; } catch (e1) { src = null; }
        if (src && src instanceof CompItem) return { ok: false, why: 'précomposition' };
        if (typeof layer.sourceRectAtTime !== 'function') return { ok: false, why: 'sans boîte' };
        return { ok: true };
    }

    /** Boîte visible du calque en pixels de la comp { left, top, right, bottom }, ou null :
     *  non mesurable, boîte vide, erreur d'After (attrapée). */
    function boxAt(layer, t) {
        try {
            if (!measurable(layer).ok) return null;
            return ae.layerBox(layer, t);
        } catch (e) {
            return null;
        }
    }

    // ------------------------------------------------------------------------
    //  Signature d'un calque à un instant : ce qui change quand il bouge
    // ------------------------------------------------------------------------

    function r05(n) { return Math.round(n * BOX_ROUND) / BOX_ROUND; }
    function r01(n) { return Math.round(n * 100) / 100; }

    // Toute la transformation, 3D comprise (un appareil qui tourne sur Y ou recule en Z bouge aussi) ; une propriété
    // absente ou cachée (Orientation d'un calque 2D, Position X sans dimensions séparées) est sautée
    var SIGN_PROPS = ['ADBE Anchor Point', 'ADBE Position', 'ADBE Position_0', 'ADBE Position_1', 'ADBE Position_2', 'ADBE Scale',
                      'ADBE Orientation', 'ADBE Rotate X', 'ADBE Rotate Y', 'ADBE Rotate Z'];

    function signValue(v) {
        if (typeof v === 'number') return String(r01(v));
        if (v !== null && typeof v === 'object' && typeof v.length === 'number') {
            var parts = [];
            for (var i = 0; i < v.length; i++) parts.push(String(r01(v[i])));
            return parts.join(' ');
        }
        return '?';
    }

    /** Transformation entière du calque puis de ses parents, arrondie à 0,01 : pour ce qu'on ne mesure pas. */
    function transformSignature(layer, t) {
        var parts = [], p = layer, guard = 0, i, prop;
        while (p !== null && guard++ < 200) {
            for (i = 0; i < SIGN_PROPS.length; i++) {
                prop = transformPropOrNull(p, SIGN_PROPS[i]);
                if (!prop) continue;
                // une propriété illisible ne vaut que « ? » pour elle : les autres continuent de dire si le calque bouge
                try { parts.push(signValue(prop.valueAtTime(t, false))); } catch (e) { parts.push('?'); }
            }
            p = p.parent;
        }
        return parts.join(',');
    }

    /** Caméra active à l'instant t (la plus haute de la pile, allumée, dans sa durée) : transformation, point ciblé
     *  (le point d'ancrage d'une caméra), zoom ; 'aucune' sans caméra. */
    function cameraSignature(cameras, t) {
        for (var i = 0; i < cameras.length; i++) {
            var c = cameras[i], zoom = '';
            if (!c.enabled || !inRange(c, t)) continue;
            try { zoom = signValue(c.layer.property('ADBE Camera Options Group').property('ADBE Camera Zoom').valueAtTime(t, false)); } catch (e0) { zoom = '?'; }
            try { return c.id + ':' + transformSignature(c.layer, t) + ':z' + zoom; } catch (e1) { return c.id + ':?'; }
        }
        return 'aucune';
    }

    /** État d'un calque à l'instant t : { box, alt, op } ; sans boîte, `alt` = sa transformation (transformSignature). Un calque
     *  mesurable sans boîte à cet instant est noté une fois dans memo.missing ({ id, name, why: 'sans boîte', time }). */
    function layerState(e, t, memo) {
        var box = entryBoxAt(e, t), alt = null, op = 0;
        if (!box) {
            if (e.ms.ok && memo && memo.noBox[e.id] !== true) {
                memo.noBox[e.id] = true;
                memo.missing.push({ id: e.id, name: e.name, why: 'sans boîte', time: round4(t) });
            }
            try { alt = 't' + transformSignature(e.layer, t); } catch (e0) { alt = '?'; }
        }
        try { op = opacityAt(e.layer, t); } catch (e1) { op = 0; }
        return { box: box, alt: alt, op: op };
    }

    /** Signature d'un état : boîte arrondie à 0,5 px (sinon la transformation arrondie) et opacité arrondie à l'unité. */
    function stateSignature(e, s) {
        var geo = s.box ? r05(s.box.left) + ',' + r05(s.box.top) + ',' + r05(s.box.right) + ',' + r05(s.box.bottom) : s.alt;
        return e.id + ':' + geo + ':' + Math.round(s.op);
    }

    // Repos d'un moment avec texte : chaque texte visible garde ses quatre bords à 2 px et son opacité à 2 points de leur
    // valeur au premier échantillon de la plage (calibrage sur la preuve dans After)
    var REST_BOX_SLACK     = 2;
    var REST_OPACITY_SLACK = 2;

    /** Deux relevés des textes regardés (même ordre) restent-ils proches (REST_BOX_SLACK, REST_OPACITY_SLACK) ? Un texte qui
     *  apparaît ou disparaît, ou sans boîte dont la transformation change, casse le repos. */
    function textsStill(a, b) {
        var i, x, y, k, side;
        for (i = 0; i < a.length; i++) {
            x = a[i];
            y = b[i];
            if (x.shown !== y.shown) return false;
            if (!x.shown) continue;
            if (Math.abs(x.op - y.op) > REST_OPACITY_SLACK + EPS) return false;
            if (x.box && y.box) {
                for (k = 0; k < SIDES.length; k++) {
                    side = SIDES[k];
                    if (Math.abs(x.box[side] - y.box[side]) > REST_BOX_SLACK + EPS) return false;
                }
            } else if (x.box || y.box || x.alt !== y.alt) {
                return false;
            }
        }
        return true;
    }

    // ------------------------------------------------------------------------
    //  Lecture de la comp
    // ------------------------------------------------------------------------

    /** Fiches des calques qui comptent et qui touchent [from, to], de haut en bas. */
    function contentEntries(table, from, to) {
        var out = [];
        for (var i = 0; i < table.length; i++) {
            if (table[i].content && table[i].inPoint < to && table[i].outPoint > from) out.push(table[i]);
        }
        return out;
    }

    /** Fiches de la liste qui touchent [from, to] (une plage échantillonnée ne regarde qu'elles). */
    function touching(entries, from, to) {
        var out = [];
        for (var i = 0; i < entries.length; i++) {
            if (entries[i].inPoint <= to && entries[i].outPoint > from) out.push(entries[i]);
        }
        return out;
    }

    /** Fiches des caméras, de haut en bas. */
    function camerasOf(table) {
        var out = [];
        for (var i = 0; i < table.length; i++) if (table[i].kind === 'camera') out.push(table[i]);
        return out;
    }

    /** Instants des marqueurs d'un calque (temps de la comp). */
    function markerTimes(layer) {
        var out = [], mk = null;
        try { mk = layer.property('ADBE Marker'); } catch (e0) { mk = null; }
        if (!mk) return out;
        try {
            for (var i = 1; i <= mk.numKeys; i++) out.push(mk.keyTime(i));
        } catch (e1) { /* marqueurs illisibles : on garde ceux déjà lus */ }
        return out;
    }

    /** Texte affiché par un calque texte à l'instant t. */
    function textOf(layer, t) {
        try {
            var doc = layer.property('ADBE Text Properties').property('ADBE Text Document').valueAtTime(t, false);
            return String(doc.text);
        } catch (e) {
            return '';
        }
    }

    function sortNumbers(list) {
        list.sort(function (a, b) { return a - b; });
        return list;
    }

    /** Coupures triées sans doublon (à EPS près). */
    function uniqueCuts(cuts) {
        sortNumbers(cuts);
        var out = [cuts[0]];
        for (var i = 1; i < cuts.length; i++) {
            if (cuts[i] - out[out.length - 1] > EPS) out.push(cuts[i]);
        }
        return out;
    }

    function clampTo(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

    /** Moments : intervalles entre les entrées et sorties des calques qui comptent, ramenées dans [from, to].
     *  Un intervalle de moins de MIN_MOMENT est fondu dans le précédent ; le premier, dans le suivant. */
    function momentsOf(entries, from, to, minMoment) {
        var cuts = [from, to], i;
        for (i = 0; i < entries.length; i++) {
            cuts.push(clampTo(entries[i].inPoint, from, to), clampTo(entries[i].outPoint, from, to));
        }
        cuts = uniqueCuts(cuts);
        var out = [], carry = null, a, b;
        for (i = 1; i < cuts.length; i++) {
            a = cuts[i - 1];
            b = cuts[i];
            if (b - a < minMoment - EPS) {
                if (out.length) out[out.length - 1].to = b;
                else if (carry === null) carry = a;
                continue;
            }
            out.push({ from: (carry === null) ? a : carry, to: b });
            carry = null;
        }
        if (!out.length) out.push({ from: from, to: to });
        return out;
    }

    // ------------------------------------------------------------------------
    //  Échantillonnage : plages où rien ne bouge
    // ------------------------------------------------------------------------

    function sampleCount(len, step) { return Math.max(1, Math.ceil((len - EPS) / step)); }

    function snapToFrame(t, frameDuration) { return round4(Math.round(t / frameDuration) * frameDuration); }

    /** Ce qui se voit à l'instant t, en un passage sur les calques : { other, texts }. `texts` : un relevé par texte regardé
     *  (`watch` : id -> true), dans l'ordre de la pile, { shown, box, alt, op } ; `other` : signature de tout le reste (une
     *  chaîne, égale tant que rien ne bouge). Un calque 3D visible : la caméra active entre dans `other` (un mouvement de
     *  caméra le fait bouger à l'image). Sans texte regardé, `other` est la signature de tout ce qui se voit. */
    function sceneSample(entries, t, memo, watch) {
        var parts = [], texts = [], any3D = false, e, s, shown;
        for (var i = 0; i < entries.length; i++) {
            e = entries[i];
            shown = shownEntryAt(e, t);
            if (watch[e.id] === true) {
                if (!shown) { texts.push({ shown: false }); continue; }
                s = layerState(e, t, memo);
                s.shown = true;
                texts.push(s);
            } else {
                if (!shown) continue;
                parts.push(stateSignature(e, layerState(e, t, memo)));
            }
            if (e.threeD) any3D = true;
        }
        if (any3D) parts.push('cam:' + cameraSignature(memo.cameras, t));
        return { other: parts.join('|'), texts: texts };
    }

    /** Plages stables de [a, b[, échantillonnées toutes les `step` secondes : { rests, ambient, unproven, last, stopped }.
     *  `watch` (id -> true) : les textes visibles du moment. Avec des textes, une plage est stable tant que chacun reste
     *  proche de son relevé au premier échantillon de la plage (textsStill) ; le reste peut bouger, ambient[i] le dit
     *  pour le repos i. Sans texte : tout ce qui se voit garde la même signature (ambient toujours faux).
     *  Un repos demande au moins deux échantillons stables, et sa durée prouvée (du premier au dernier) d'au moins
     *  MIN_REST ; son instant est le milieu de la plage, ramené dans la partie prouvée. Un pas de plus de MIN_REST / 2 ne
     *  peut rien prouver : unproven. Budget dépassé : arrêt (stopped), `last` = dernier instant lu. */
    function restsIn(entries, a, b, step, frameDuration, memo, budget, watch) {
        var times = [], samples = [], t, k = 0, stopped = false, onTexts = false, id;
        for (id in watch) { if (watch[id] === true) { onTexts = true; break; } }
        for (;;) {
            t = a + k * step;
            if (t >= b - EPS && k > 0) break;
            if (overBudget(budget)) { stopped = true; break; }
            times.push(t);
            samples.push(sceneSample(entries, t, memo, watch));
            k++;
        }
        var unproven = step > MIN_REST / 2 + EPS;
        var out = [], ambient = [], i = 0, j, end, moved;
        while (!unproven && i < times.length) {
            j = i;
            while (j + 1 < times.length && (onTexts ? textsStill(samples[i].texts, samples[j + 1].texts) : samples[j + 1].other === samples[i].other)) j++;
            if (j > i && times[j] - times[i] >= MIN_REST - EPS) {
                end = (j + 1 < times.length) ? times[j + 1] : (stopped ? times[j] : b);
                out.push(clampTo(snapToFrame((times[i] + end) / 2, frameDuration), times[i], times[j]));
                moved = false;
                for (k = i + 1; k <= j && !moved; k++) { if (samples[k].other !== samples[i].other) moved = true; }
                ambient.push(moved);
            }
            i = j + 1;
        }
        return { rests: out, ambient: ambient, unproven: unproven, stopped: stopped, last: stopped ? (times.length ? times[times.length - 1] : a) : b };
    }

    // ------------------------------------------------------------------------
    //  API : scenes
    // ------------------------------------------------------------------------

    /** Marqueurs (triés, sans doublon) des calques visibles en milieu de moment, strictement à l'intérieur du moment. */
    function markerCuts(moment, visibleEntries) {
        var cuts = [], marks, i, k;
        for (i = 0; i < visibleEntries.length; i++) {
            marks = markerTimes(visibleEntries[i].layer);
            for (k = 0; k < marks.length; k++) {
                if (marks[k] > moment.from + EPS && marks[k] < moment.to - EPS) cuts.push(marks[k]);
            }
        }
        return cuts.length ? uniqueCuts(cuts) : cuts;
    }

    /** Sous-intervalles d'un moment, coupés aux instants donnés (à l'intérieur du moment, triés, sans doublon). */
    function spansOf(moment, cuts) {
        var bounds = [moment.from].concat(cuts, [moment.to]), spans = [];
        for (var i = 1; i < bounds.length; i++) spans.push({ from: bounds[i - 1], to: bounds[i] });
        return spans;
    }

    function totalSamples(moments, step) {
        var n = 0, i, k;
        for (i = 0; i < moments.length; i++) {
            for (k = 0; k < moments[i].spans.length; k++) n += sampleCount(moments[i].spans[k].to - moments[i].spans[k].from, step);
        }
        return n;
    }

    function idsKey(list) {
        var ids = [];
        for (var i = 0; i < list.length; i++) ids.push(String(list[i].id));
        return ids.join(',');
    }

    /** `budget` : celui de check quand il appelle scenes (sinon celui de args.budgetSeconds). */
    function scenes(args, budget) {
        var a = args || {};
        var comp = compOf(a);
        var duration = comp.duration;
        var from = clampTo(toNumber(a.from, 0), 0, duration);
        var to = clampTo(toNumber(a.to, duration), 0, duration);
        if (!(to > from + EPS)) throw new Error('Intervalle vide : « from » doit être avant « to » (la comp dure ' + round4(duration) + ' s)');
        var fd = comp.frameDuration;
        var deadline = budget || budgetOf(a);

        var table = layerTable(comp);
        var entries = contentEntries(table, from, to);
        var memo = { cameras: camerasOf(table), noBox: {}, missing: [] };
        // Chaque intervalle coûte au moins un échantillon : au plus MAX_SPANS intervalles (moments + coupures de
        // marqueurs), sinon la limite d'échantillons ne pourrait jamais être tenue. Trop de moments : on élargit
        // la durée minimale d'un moment (elle double, donc la boucle s'arrête quand elle dépasse la comp).
        var capped = false;
        var minMoment = MIN_MOMENT;
        var moments = momentsOf(entries, from, to, minMoment);
        while (moments.length > MAX_SPANS && minMoment < duration) {
            minMoment = minMoment * 2;
            moments = momentsOf(entries, from, to, minMoment);
            capped = true;
        }
        var cutBudget = MAX_SPANS - moments.length;

        // Qui se voit au milieu de chaque moment, quels textes, quelles coupures
        var i, k;
        for (i = 0; i < moments.length; i++) {
            var m = moments[i];
            m.mid = (m.from + m.to) / 2;
            m.visible = [];
            m.texts = [];
            for (k = 0; k < entries.length; k++) {
                if (!shownEntryAt(entries[k], m.mid)) continue;
                m.visible.push(entries[k]);
                if (entries[k].isText) m.texts.push(entries[k]);
            }
            m.textKey = idsKey(m.texts);
            var cuts = markerCuts(m, m.visible);
            if (cuts.length > cutBudget) {          // trop de marqueurs : les derniers ne coupent plus
                cuts = cuts.slice(0, cutBudget);
                capped = true;
            }
            cutBudget -= cuts.length;
            m.spans = spansOf(m, cuts);
        }

        // Pas : 2 images par défaut, élargi au-delà de MAX_SAMPLES échantillons. Sûr de s'arrêter : au plus
        // MAX_SPANS intervalles, et dès que le pas atteint la durée chacun ne coûte plus qu'un échantillon.
        var step = Math.max(0.0001, round4(toNumber(a.step, 0) > 0 ? Number(a.step) : STEP_FRAMES * fd));
        while (totalSamples(moments, step) > MAX_SAMPLES && step < duration) {
            step = Math.ceil(step * 1.05 * 10000) / 10000;
            capped = true;
        }

        // Instants de chaque moment. Budget de temps dépassé : le moment en cours s'arrête au dernier instant lu
        // (until), les suivants ne sont pas annoncés (partial).
        var outMoments = [], partial = false, until = null;
        for (i = 0; i < moments.length; i++) {
            var mo = moments[i], rest = [], ambient = [], ids = [], r, j, unproven = false, watch = {};
            for (k = 0; k < mo.texts.length; k++) watch[mo.texts[k].id] = true;   // les textes visibles du moment portent le repos
            for (k = 0; k < mo.spans.length; k++) {
                r = restsIn(touching(entries, mo.spans[k].from, mo.spans[k].to), mo.spans[k].from, mo.spans[k].to, step, fd, memo, deadline, watch);
                for (j = 0; j < r.rests.length; j++) {
                    rest.push(r.rests[j]);
                    ambient.push(r.ambient[j]);
                }
                if (r.unproven) unproven = true;
                if (r.stopped) { partial = true; until = r.last; mo.to = r.last; break; }
            }
            for (k = 0; k < mo.visible.length; k++) ids.push(mo.visible[k].id);
            var moving = (rest.length === 0);
            if (moving) rest.push(round4(partial ? (mo.from + mo.to) / 2 : mo.mid));
            var instants = {
                entry: round4(Math.min(mo.from + EDGE_FRAMES * fd, mo.to)),
                exit: round4(Math.max(mo.to - EDGE_FRAMES * fd, mo.from)),
                rest: rest
            };
            if (!moving) instants.ambient = ambient;   // vrai : autre chose que les textes bouge pendant ce repos
            instants.moving = moving;
            if (moving && unproven) instants.unproven = true;   // pas trop large pour prouver un repos : rien n'est sûr
            outMoments.push({ from: round4(mo.from), to: round4(mo.to), layers: ids, instants: instants });
            if (partial) { capped = true; break; }
        }

        // Scènes : moments consécutifs qui montrent les mêmes textes
        var out = [];
        for (i = 0; i < outMoments.length; i++) {
            var last = out.length ? out[out.length - 1] : null;
            if (last && last.key === moments[i].textKey) {
                last.moments.push(outMoments[i]);
                last.to = outMoments[i].to;
                continue;
            }
            var texts = [];
            for (k = 0; k < moments[i].texts.length; k++) {
                texts.push({ id: moments[i].texts[k].id, name: moments[i].texts[k].name, text: textOf(moments[i].texts[k].layer, moments[i].mid) });
            }
            out.push({ key: moments[i].textKey, index: out.length + 1, from: outMoments[i].from, to: outMoments[i].to, texts: texts, moments: [outMoments[i]] });
        }
        var result = [];
        for (i = 0; i < out.length; i++) {
            result.push({ index: out[i].index, from: out[i].from, to: out[i].to, texts: out[i].texts, moments: out[i].moments });
        }

        // Ce qu'on ne sait pas mesurer : 3D, précomposition… puis les calques restés sans boîte à un instant lu
        var unmeasured = [];
        for (i = 0; i < entries.length; i++) {
            if (!entries[i].ms.ok) unmeasured.push({ id: entries[i].id, name: entries[i].name, why: entries[i].ms.why });
        }
        for (i = 0; i < memo.missing.length; i++) unmeasured.push(memo.missing[i]);

        var res = {
            comp: { id: comp.id, name: comp.name, width: comp.width, height: comp.height, duration: round4(duration), frameRate: frameRateOf(comp) },
            step: round4(step), capped: capped, partial: partial
        };
        if (partial) res.until = round4(until);
        res.scenes = result;
        res.unmeasured = unmeasured;
        return res;
    }

    // ------------------------------------------------------------------------
    //  Jumeaux : le même calque d'une comp à l'autre
    // ------------------------------------------------------------------------

    /** Table « id du calque de la cible -> calque de la source » : même nom, inPoint égal à une image près ;
     *  des calques de même nom sont mariés dans l'ordre de la pile. Sans jumeau : absent de la table.
     *  `loose` (check) : une seconde passe marie, dans l'ordre de la pile, les calques de même nom restés seuls,
     *  quel que soit leur inPoint (une durée retouchée ne fait pas perdre le jumeau ; timing-moved dit l'écart). */
    function twins(sourceComp, targetComp, loose) {
        var tol = Math.max(sourceComp.frameDuration, targetComp.frameDuration) + EPS;
        var byName = {}, table = {}, i, k, layer, key, list, id, pass;
        for (i = 1; i <= sourceComp.numLayers; i++) {
            layer = sourceComp.layer(i);
            key = 'n' + layer.name;
            if (!byName[key]) byName[key] = [];
            byName[key].push({ layer: layer, used: false });
        }
        for (pass = 0; pass < (loose === true ? 2 : 1); pass++) {
            for (i = 1; i <= targetComp.numLayers; i++) {
                layer = targetComp.layer(i);
                id = ae.layerId(layer);
                list = byName['n' + layer.name];
                if (!list || table[id]) continue;
                for (k = 0; k < list.length; k++) {
                    if (list[k].used || (pass === 0 && Math.abs(list[k].layer.inPoint - layer.inPoint) > tol)) continue;
                    list[k].used = true;
                    table[id] = list[k].layer;
                    break;
                }
            }
        }
        return table;
    }

    // ------------------------------------------------------------------------
    //  Empreinte de la source : change quand la source est retouchée, pas quand la tête de lecture bouge
    // ------------------------------------------------------------------------

    // Propriétés de transformation suivies (matchName) : position (et ses dimensions séparées), échelle, orientation et
    // rotations (X et Y d'un calque 3D), opacité
    var PRINT_PROPS = ['ADBE Anchor Point', 'ADBE Position', 'ADBE Position_0', 'ADBE Position_1', 'ADBE Position_2',
                       'ADBE Scale', 'ADBE Orientation', 'ADBE Rotate X', 'ADBE Rotate Y', 'ADBE Rotate Z', 'ADBE Opacity'];

    function r6(n) { return Math.round(n * 1000000) / 1000000; }

    /** Valeur (nombre ou tableau de nombres) en texte, arrondie à 0,000001. */
    function printValue(v) {
        if (typeof v === 'number') return String(r6(v));
        if (v !== null && typeof v === 'object' && typeof v.length === 'number') {
            var parts = [];
            for (var i = 0; i < v.length; i++) parts.push(printValue(v[i]));
            return parts.join(',');
        }
        return String(v);
    }

    /** Propriété de transformation d'un calque, ou null (absente, cachée : Position X sans dimensions séparées). */
    function transformPropOrNull(layer, matchName) {
        try { return transformProp(layer, matchName) || null; } catch (e) { return null; }
    }

    function expressionOn(prop) {
        try { return prop.expressionEnabled === true; } catch (e) { return false; }
    }

    /** Clés d'une propriété : [{ time, value }]. */
    function keysOf(prop) {
        var out = [], n = prop.numKeys;
        for (var k = 1; k <= n; k++) out.push({ time: prop.keyTime(k), value: prop.keyValue(k) });
        return out;
    }

    /** Une propriété : nombre de clés, instants et valeurs des clés ; sans clé : sa valeur fixe si aucune expression
     *  n'est active, sinon le texte de l'expression (la valeur d'une expression suit la tête de lecture : jamais lue). */
    function propPrint(prop) {
        var keys = keysOf(prop), parts = [], k;
        for (k = 0; k < keys.length; k++) parts.push(r6(keys[k].time) + '@' + printValue(keys[k].value));
        var s = keys.length + ':' + parts.join(';');
        if (keys.length) return s;
        if (expressionOn(prop)) return s + 'e=' + prop.expression;
        return s + 'v=' + printValue(prop.valueAtTime(0, true));
    }

    function layerPrint(layer) {
        var parent = null, parts, i, prop;
        try { parent = layer.parent; } catch (e0) { parent = null; }
        parts = [layer.name, r6(layer.inPoint), r6(layer.outPoint), r6(layer.startTime), parent ? ae.layerId(parent) : 0];
        for (i = 0; i < PRINT_PROPS.length; i++) {
            prop = transformPropOrNull(layer, PRINT_PROPS[i]);
            if (!prop) continue;
            try { parts.push(PRINT_PROPS[i] + '=' + propPrint(prop)); } catch (e1) { parts.push(PRINT_PROPS[i] + '=?'); }
        }
        return parts.join('|');
    }

    /** Chaîne qui décrit ce qui compte de la comp source (calques, temps, parents, transformations animées).
     *  Deux lectures sans retouche donnent la même chaîne, quelle que soit la tête de lecture. */
    function fingerprint(comp) {
        var out = ['comp|' + comp.width + '|' + comp.height + '|' + r6(comp.duration)];   // taille et durée de la comp
        for (var i = 1; i <= comp.numLayers; i++) out.push(layerPrint(comp.layer(i)));
        return out.join('\n');
    }

    // ------------------------------------------------------------------------
    //  Contrôle : formes et mesures
    // ------------------------------------------------------------------------

    var DEFAULT_MARGIN    = 0.05;   // marge de sécurité : 5 % de la largeur et de la hauteur
    var DEFAULT_TOLERANCE = 4;      // px tolérés au-delà de la marge
    var FRAME_TOLERANCE   = 1;      // px tolérés au-delà du cadre
    var MAX_INSTANTS      = 400;    // instants contrôlés au plus (chacun mesure tous les calques)
    var BG_MAX_COVER      = 0.9;    // un fond qui couvre plus de 90 % du cadre n'est pas un bandeau
    var BG_HOLD           = 0.8;    // le bandeau garde au moins 80 % de la boîte de son texte
    var BG_MAX_TEXT_AREA  = 4;      // un bandeau fait au plus 4 fois l'aire de la boîte de son texte (une photo n'en est pas un)
    var COVER_FULL        = 0.99;   // couvrir le cadre : au moins 99 %
    var KEY_EPS           = 0.001;  // deux valeurs de clé à moins de 0,001 sont égales
    var TEXT_MIN_RATIO    = 0.6;    // text-small : un texte garde au moins 60 % de la hauteur de son jumeau
    var EDGE_GROUP        = 4;      // edge-lost : des bords à 4 px près sont alignés dans la source
    var EDGE_SPREAD       = 8;      // edge-lost : alignés dans la source, écartés de plus de 8 px dans la cible = perdus
    var HIERARCHY_RATIO   = 1.1;    // hierarchy-inverted : A est plus grand que B s'il fait plus de 1,1 × sa hauteur
    var COVER_GAIN        = 0.25;   // text-covered : la part couverte du texte monte de plus de 25 points
    var CUT_SHARE         = 0.02;   // element-cut : plus de 2 % de la boîte hors du cadre de la cible
    var HALF_FRAME        = 0.5;    // timing-moved : un écart de temps de plus d'une demi-image
    // Calibrage sur la preuve dans After (un seul film : à reprendre au prochain)
    var COVER_GRID        = 16;     // cover-lost : grille de 16 × 16 points (centres des cellules) pour dire si le cadre est couvert
    var FLAT_DRIFT_RATIO  = 0.5;    // keys-flattened : plus petite clé au-dessus de la moitié de la plus grande = mouvement lent
    var MAX_DIGEST        = 200;    // digest : lignes au plus (les erreurs d'abord)
    var MOVING_NOTE       = ' (mesuré en mouvement)';
    var UNSURE_NOTE       = ' (masque ou cache dans la source : à vérifier à l\'image)';
    var PARENT_NOTE       = ' (le parent a changé : l\'animation peut être portée par lui)';
    var DRIFT_NOTE        = ' (mouvement lent retiré)';

    function area(b) { return Math.max(0, b.right - b.left) * Math.max(0, b.bottom - b.top); }

    function overlapArea(a, b) {
        var w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        var h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        return (w > 0 && h > 0) ? w * h : 0;
    }

    function frameOf(comp) { return { left: 0, top: 0, right: comp.width, bottom: comp.height }; }

    /** Part du cadre couverte par la boîte, de 0 à 1. */
    function coverOf(box, frame) {
        var a = area(frame);
        return a > 0 ? overlapArea(box, frame) / a : 0;
    }

    /** Nombre arrondi au dixième, sans zéro inutile : 24, 24.5. */
    function fmt(n) { return String(Math.round(n * 10) / 10); }

    function r1(n) { return Math.round(n * 10) / 10; }

    function layerRef(entry) { return { id: entry.id, name: entry.name }; }

    function line(code, entry, text, px) { return { code: code, layer: layerRef(entry), text: text, px: px }; }

    /** Dépassement de la boîte au-delà du rectangle { left, top, right, bottom }, par côté (0 si elle reste dedans). */
    function overshoot(box, rect) {
        return {
            left: r1(Math.max(0, rect.left - box.left)), top: r1(Math.max(0, rect.top - box.top)),
            right: r1(Math.max(0, box.right - rect.right)), bottom: r1(Math.max(0, box.bottom - rect.bottom))
        };
    }

    var SIDE_TEXT = { left: 'à gauche', top: 'en haut', right: 'à droite', bottom: 'en bas' };
    var SIDES = ['left', 'top', 'right', 'bottom'];

    /** « 24 px à gauche, 4 px en bas » : les côtés qui dépassent de plus que `min`. */
    function sidesText(px, min) {
        var parts = [];
        for (var i = 0; i < SIDES.length; i++) {
            if (px[SIDES[i]] > min) parts.push(fmt(px[SIDES[i]]) + ' px ' + SIDE_TEXT[SIDES[i]]);
        }
        return parts.join(', ');
    }

    function boxText(b) { return fmt(b.left) + ' ; ' + fmt(b.top) + ' à ' + fmt(b.right) + ' ; ' + fmt(b.bottom); }

    function percent(x) { return fmt(x * 100) + ' %'; }

    // ------------------------------------------------------------------------
    //  Contrôle : ce qui se voit à un instant
    // ------------------------------------------------------------------------

    /** Calques visibles à l'instant t, de haut en bas, d'après les fiches de la comp (layerTable) :
     *  { layer, id, name, index, isText, box, info }. `box` : boîte en pixels de la comp, ou null (non mesurable, vide,
     *  erreur d'After). */
    function snapshotOf(table, t) {
        var out = [], i, e;
        for (i = 0; i < table.length; i++) {
            e = table[i];
            if (!e.content || !shownEntryAt(e, t)) continue;
            out.push({ layer: e.layer, id: e.id, name: e.name, index: e.index, isText: e.isText, box: entryBoxAt(e, t), info: e });
        }
        return out;
    }

    function byId(entries) {
        var map = {};
        for (var i = 0; i < entries.length; i++) map[entries[i].id] = entries[i];
        return map;
    }

    // Marge de la part du texte hors cadre : la cible peut être un peu plus dehors que sa source (10 points) sans être coupée de plus.
    var OUT_SAME_SLACK = 0.1;

    /** Part de la boîte hors du cadre sur un côté (0 à 1) : dépassement ÷ largeur (gauche, droite) ou hauteur (haut, bas) ; 1 si la boîte est vide. */
    function outShare(px, box, side) {
        var size = (side === 'left' || side === 'right') ? box.right - box.left : box.bottom - box.top;
        if (!(size > 0)) return 1;
        return Math.min(1, px[side] / size);
    }

    /** `px` : dépassement de la cible hors de son cadre, `box` sa boîte ; `twinPx` et `twinBox` : ceux du jumeau dans la source.
     *  Vrai si, sur chaque côté où la cible sort du cadre (de plus de 1 px), la part de sa boîte dehors ne dépasse pas celle du jumeau
     *  de plus de OUT_SAME_SLACK. Une boîte sans largeur ou sans hauteur : jamais tu. */
    function sameSidesOut(px, box, twinPx, twinBox) {
        for (var i = 0; i < SIDES.length; i++) {
            if (!(px[SIDES[i]] > FRAME_TOLERANCE)) continue;
            if (!(box.right - box.left > 0) || !(box.bottom - box.top > 0) || !(twinBox.right - twinBox.left > 0) || !(twinBox.bottom - twinBox.top > 0)) return false;
            if (!(twinPx[SIDES[i]] > FRAME_TOLERANCE)) return false;
            if (outShare(px, box, SIDES[i]) > outShare(twinPx, twinBox, SIDES[i]) + OUT_SAME_SLACK + EPS) return false;
        }
        return true;
    }

    /** Un texte hors du cadre (de plus de 1 px) ou, sinon, hors de la marge (de plus de `tolerance` px) : une ligne ou null.
     *  `twin` (entrée visible du jumeau dans la source, s'il y en a une) : un texte garé hors du cadre, du même côté, dans
     *  la source comme ici, n'est pas une faute de la déclinaison, tant qu'il n'en sort pas de bien plus (OUT_SAME_SLACK). */
    function textLine(e, ctx, twin) {
        var frame = ctx.frame, px = overshoot(e.box, frame), where;
        // Entièrement dehors : rien ne se voit, ni hors cadre ni dans la marge (layer-lost dit la perte, s'il y en a une)
        if (outsideFrame(e.box, frame)) return null;
        if (px.left > FRAME_TOLERANCE || px.top > FRAME_TOLERANCE || px.right > FRAME_TOLERANCE || px.bottom > FRAME_TOLERANCE) {
            if (twin && twin.box && sameSidesOut(px, e.box, overshoot(twin.box, ctx.sourceFrame), twin.box)) return null;
            where = sidesText(px, FRAME_TOLERANCE);
            return line('text-out-of-frame', e, '« ' + e.name + ' » sort du cadre : ' + where + '.', px);
        }
        px = overshoot(e.box, ctx.safe);
        if (px.left > ctx.tolerance || px.top > ctx.tolerance || px.right > ctx.tolerance || px.bottom > ctx.tolerance) {
            where = sidesText(px, ctx.tolerance);
            return line('text-out-of-margin', e, '« ' + e.name + ' » mord sur la marge de sécurité : ' + where +
                ' (marge de ' + fmt(ctx.margin.x) + ' px de côté et ' + fmt(ctx.margin.y) + ' px en haut et en bas, tolérance de ' + fmt(ctx.tolerance) + ' px).', px);
        }
        return null;
    }

    function outsideFrame(box, frame) {
        return box.right <= frame.left || box.left >= frame.right || box.bottom <= frame.top || box.top >= frame.bottom;
    }

    /** La boîte contient-elle tout le rectangle `rect` ? */
    function containsBox(box, rect) {
        return box.left <= rect.left + EPS && box.top <= rect.top + EPS && box.right >= rect.right - EPS && box.bottom >= rect.bottom - EPS;
    }

    /** Part du cadre que rien ne couvre à l'instant t (0 à 1), sur une grille de COVER_GRID × COVER_GRID points (centres des cellules) :
     *  un point est couvert s'il est dans la boîte d'un calque visible qui n'est ni un texte ni un nul (snapshotOf n'a pas de nul).
     *  Une précomposition compte par sa boîte de calque ; un calque sans boîte (3D…) ne couvre rien. */
    function uncoveredShare(tgt, frame, t) {
        var boxes = [], i, e, b, gx, gy, x, y, k, hit, missed = 0;
        var w = (frame.right - frame.left) / COVER_GRID, h = (frame.bottom - frame.top) / COVER_GRID;
        for (i = 0; i < tgt.length; i++) {
            e = tgt[i];
            if (e.isText) continue;
            b = e.box;
            if (!b && e.info && e.info.ms.why === 'précomposition') {
                try { b = ae.layerBox(e.layer, t); } catch (x0) { b = null; }
            }
            if (b) boxes.push(b);
        }
        for (gy = 0; gy < COVER_GRID; gy++) {
            y = frame.top + (gy + 0.5) * h;
            for (gx = 0; gx < COVER_GRID; gx++) {
                x = frame.left + (gx + 0.5) * w;
                hit = false;
                for (k = 0; k < boxes.length && !hit; k++) {
                    if (boxes[k].left <= x && x <= boxes[k].right && boxes[k].top <= y && y <= boxes[k].bottom) hit = true;
                }
                if (!hit) missed++;
            }
        }
        return missed / (COVER_GRID * COVER_GRID);
    }

    /** Masque sur le calque ? */
    function hasMask(layer) {
        try {
            var m = layer.property('ADBE Mask Parade');
            return !!m && m.numProperties > 0;
        } catch (e) {
            return false;
        }
    }

    /** Le calque sert-il de cache par approche à un autre ? */
    function isMatte(layer) {
        try { return layer.isTrackMatte === true; } catch (e) { return false; }
    }

    /** On ne sait pas si le calque se voit vraiment : masque, cache par approche, ou il sert de cache. */
    function unsureSeen(layer) { return hasMask(layer) || hasMatte(layer) || isMatte(layer); }

    /** Le plus petit calque non texte, sous le texte T dans la pile, qui couvre moins de 90 % du cadre, d'une aire d'au plus
     *  4 fois la boîte de T, et qui contient au moins 80 % de la boîte de T : son bandeau. null si aucun. */
    function backgroundOf(T, entries, frame) {
        var best = null, bestArea = 0, i, f, a;
        for (i = 0; i < entries.length; i++) {
            f = entries[i];
            if (f.index <= T.index || f.isText || !f.box) continue;
            if (coverOf(f.box, frame) >= BG_MAX_COVER) continue;
            if (overlapArea(f.box, T.box) < BG_HOLD * area(T.box) - EPS) continue;
            a = area(f.box);
            if (a > BG_MAX_TEXT_AREA * area(T.box) + EPS) continue;
            if (best === null || a < bestArea) { best = f; bestArea = a; }
        }
        return best;
    }

    // ------------------------------------------------------------------------
    //  Avertissements d'un instant : ce qui se dégrade sans sortir du cadre
    //  Ils ne portent que sur les paires de jumeaux visibles ensemble, chacun avec sa boîte
    //  (un calque 3D ou une précomposition n'a pas de boîte : il n'y prend pas part).
    // ------------------------------------------------------------------------

    function heightOf(box) { return box.bottom - box.top; }

    function r2(n) { return Math.round(n * 100) / 100; }

    /** Paires { tgt, src } (entrées de snapshotOf) de jumeaux visibles ensemble avec une boîte chacun, dans la pile de la cible. */
    function measuredPairs(tgt, srcAt, ctx) {
        var out = [], i, twin, s;
        for (i = 0; i < tgt.length; i++) {
            twin = ctx.twinOf[tgt[i].id];
            s = twin ? srcAt[twin.id] : null;
            if (!s || !s.box || !tgt[i].box) continue;
            out.push({ tgt: tgt[i], src: s });
        }
        return out;
    }

    function textPairs(pairs) {
        var out = [];
        for (var i = 0; i < pairs.length; i++) { if (pairs[i].tgt.isText) out.push(pairs[i]); }
        return out;
    }

    /** « « A » », « « A » et « B » », « « A », « B » et « C » ». */
    function namesText(entries) {
        var names = [], i;
        for (i = 0; i < entries.length; i++) names.push('« ' + entries[i].name + ' »');
        if (names.length < 2) return names.join('');
        return names.slice(0, names.length - 1).join(', ') + ' et ' + names[names.length - 1];
    }

    /** text-small : le texte fait moins de `textMinRatio` de la hauteur de sa boîte dans la source. */
    function textSmallLines(pairs, ctx) {
        var out = [], i, p, hs, ht, ratio;
        for (i = 0; i < pairs.length; i++) {
            p = pairs[i];
            if (!p.tgt.isText) continue;
            hs = heightOf(p.src.box);
            ht = heightOf(p.tgt.box);
            if (!(hs > 0)) continue;
            ratio = ht / hs;
            if (!(ratio < ctx.textMinRatio - EPS)) continue;
            out.push(line('text-small', p.tgt, '« ' + p.tgt.name + ' » ne garde que ' + percent(ratio) + ' de sa hauteur dans « ' + ctx.source.name + ' » (' +
                fmt(ht) + ' px contre ' + fmt(hs) + ' px ; au moins ' + percent(ctx.textMinRatio) + ' attendus).', { source: r1(hs), target: r1(ht) }));
        }
        return out;
    }

    /** edge-lost, un groupe : textes dont le bord `side` était aligné dans la source (à EDGE_GROUP px près) ; une ligne si leurs
     *  bords s'écartent de plus de EDGE_SPREAD px dans la cible, sur le texte le plus éloigné de la moyenne (à égalité, le plus haut de la pile). */
    function edgeLine(group, side, ctx) {
        var edges = [], lo = null, hi = null, sum = 0, i, v, worst = null, worstGap = -1, gap, members = [], srcLo = null, srcHi = null;
        group.sort(function (a, b) { return a.tgt.index - b.tgt.index; });
        for (i = 0; i < group.length; i++) {
            v = group[i].tgt.box[side];
            edges.push(v);
            sum += v;
            if (lo === null || v < lo) lo = v;
            if (hi === null || v > hi) hi = v;
            v = group[i].src.box[side];
            if (srcLo === null || v < srcLo) srcLo = v;
            if (srcHi === null || v > srcHi) srcHi = v;
            members.push(group[i].tgt);
        }
        if (!(hi - lo > EDGE_SPREAD + EPS)) return null;
        for (i = 0; i < group.length; i++) {
            gap = Math.abs(edges[i] - sum / group.length);
            if (gap > worstGap + EPS) { worst = group[i].tgt; worstGap = gap; }
        }
        return line('edge-lost', worst, namesText(members) + ' étaient alignés ' + (side === 'left' ? 'à gauche' : 'à droite') + ' dans « ' + ctx.source.name +
            ' » (à ' + fmt(srcHi - srcLo) + ' px près) ; dans « ' + ctx.comp.name + ' » leurs bords sont écartés de ' + fmt(hi - lo) + ' px (de ' + fmt(lo) + ' à ' + fmt(hi) + ').',
            { side: side, source: r1(srcHi - srcLo), target: r1(hi - lo) });
    }

    /** edge-lost : bords gauches (puis droits) alignés dans la source, par groupe de 2 textes ou plus. Un groupe se forme
     *  à partir du bord le plus à gauche (ou à droite) restant : tous ceux à EDGE_GROUP px de lui. */
    function edgeLines(pairs, ctx) {
        var texts = textPairs(pairs), out = [], s, side, sorted, i, k, group, l;
        if (texts.length < 2) return out;
        for (s = 0; s < 2; s++) {
            side = s === 0 ? 'left' : 'right';
            sorted = texts.slice(0);
            sorted.sort(function (a, b) { return (a.src.box[side] - b.src.box[side]) || (a.tgt.index - b.tgt.index); });
            i = 0;
            while (i < sorted.length) {
                group = [sorted[i]];
                k = i + 1;
                while (k < sorted.length && sorted[k].src.box[side] - sorted[i].src.box[side] <= EDGE_GROUP + EPS) { group.push(sorted[k]); k++; }
                i = k;
                if (group.length < 2) continue;
                l = edgeLine(group, side, ctx);
                if (l) out.push(l);
            }
        }
        return out;
    }

    /** hierarchy-inverted : deux textes visibles ensemble, A plus grand que B (de plus de 1,1 ×) dans la source et plus petit dans la cible. */
    function hierarchyLines(pairs, ctx) {
        var texts = textPairs(pairs), out = [], i, k, big, small, hb, hs, tb, ts, tmp;
        for (i = 0; i < texts.length; i++) {
            for (k = i + 1; k < texts.length; k++) {
                big = texts[i];
                small = texts[k];
                if (heightOf(small.src.box) > heightOf(big.src.box)) { tmp = big; big = small; small = tmp; }
                hb = heightOf(big.src.box);
                hs = heightOf(small.src.box);
                if (!(hs > 0) || !(hb > HIERARCHY_RATIO * hs + EPS)) continue;
                tb = heightOf(big.tgt.box);
                ts = heightOf(small.tgt.box);
                if (!(tb < ts - EPS)) continue;
                out.push(line('hierarchy-inverted', big.tgt, '« ' + big.tgt.name + ' » (' + fmt(hb) + ' px) était plus grand que « ' + small.tgt.name + ' » (' + fmt(hs) + ' px) dans « ' +
                    ctx.source.name + ' » ; dans « ' + ctx.comp.name + ' » il est plus petit (' + fmt(tb) + ' px contre ' + fmt(ts) + ' px).', { source: r2(hb / hs), target: r2(tb / ts) }));
            }
        }
        return out;
    }

    /** Part de la boîte du texte couverte par la boîte `cover`, de 0 à 1. */
    function shareOf(cover, textBox) {
        var a = area(textBox);
        return a > 0 ? overlapArea(cover, textBox) / a : 0;
    }

    /** text-covered : un calque non texte, au-dessus du texte dans la pile, en couvre une plus grande part dans la cible que dans la source
     *  (de plus de COVER_GAIN). Sans jumeau visible dans la source, le calque couvrait 0 %. */
    function coveredLines(tgt, srcAt, pairs, ctx) {
        var out = [], i, k, p, c, twin, sc, before, after;
        for (i = 0; i < pairs.length; i++) {
            p = pairs[i];
            if (!p.tgt.isText) continue;
            for (k = 0; k < tgt.length; k++) {
                c = tgt[k];
                if (c.index >= p.tgt.index || c.isText || !c.box) continue;
                after = shareOf(c.box, p.tgt.box);
                twin = ctx.twinOf[c.id];
                sc = twin ? srcAt[twin.id] : null;
                before = (sc && sc.box && sc.index < p.src.index) ? shareOf(sc.box, p.src.box) : 0;
                if (!(after - before > COVER_GAIN + EPS)) continue;
                out.push(line('text-covered', p.tgt, '« ' + p.tgt.name + ' » est couvert à ' + percent(after) + ' par « ' + c.name + ' » dans « ' + ctx.comp.name +
                    ' » (' + percent(before) + ' dans « ' + ctx.source.name + ' »).', { source: r1(before * 100), target: r1(after * 100) }));
            }
        }
        return out;
    }

    /** element-cut : calque non texte entièrement dans le cadre de la source, dont plus de CUT_SHARE de la boîte sort du cadre de la cible.
     *  Un calque dont la boîte contient encore tout le cadre de la cible n'est pas coupé à l'image : rien. */
    function cutLines(pairs, ctx) {
        var out = [], i, p, px, a, share, inSrc;
        for (i = 0; i < pairs.length; i++) {
            p = pairs[i];
            if (p.tgt.isText) continue;
            px = overshoot(p.src.box, ctx.sourceFrame);
            inSrc = px.left <= FRAME_TOLERANCE && px.top <= FRAME_TOLERANCE && px.right <= FRAME_TOLERANCE && px.bottom <= FRAME_TOLERANCE;
            a = area(p.tgt.box);
            if (!inSrc || !(a > 0) || containsBox(p.tgt.box, ctx.frame)) continue;
            share = 1 - overlapArea(p.tgt.box, ctx.frame) / a;
            if (!(share > CUT_SHARE + EPS)) continue;
            px = overshoot(p.tgt.box, ctx.frame);
            out.push(line('element-cut', p.tgt, '« ' + p.tgt.name + ' » est entier dans « ' + ctx.source.name + ' » mais ' + percent(share) + ' de sa boîte sort du cadre de « ' +
                ctx.comp.name + ' » (' + sidesText(px, 0) + ').', px));
        }
        return out;
    }

    /** ratio : garde, pour chaque paire, la hauteur cible / source de l'instant le plus tôt où les deux se voient (en mémoire de ctx). */
    function recordRatios(t, pairs, ctx) {
        var i, p, hs, seen;
        for (i = 0; i < pairs.length; i++) {
            p = pairs[i];
            hs = heightOf(p.src.box);
            if (!(hs > 0)) continue;
            seen = ctx.ratios[p.tgt.id];
            if (seen && seen.time <= t) continue;
            ctx.ratios[p.tgt.id] = { entry: p.tgt, time: t, source: hs, target: heightOf(p.tgt.box) };
        }
    }

    /** Pourquoi le calque (fiche de la cible) ne se voit pas à l'instant t : éteint, hors de sa durée, opacité 0, échelle 0. */
    function hiddenWhy(e, t) {
        if (!e.enabled) return 'il est éteint (son œil est fermé)';
        if (!inRange(e, t)) return 'il est hors de sa durée (de ' + seconds(e.inPoint) + ' à ' + seconds(e.outPoint) + ')';
        try { if (!(opacityAt(e.layer, t) > 0)) return 'son opacité est à 0'; } catch (x) { /* illisible */ }
        if (!seenAt(e.layer, t)) return 'son échelle est à 0';
        return 'il ne compte pas ici (repère, calque sans image)';
    }

    /** layer-hidden : visible dans la source à cet instant, sa boîte coupant le cadre, et son jumeau de la cible existe
     *  mais ne se voit pas (éteint, opacité 0, échelle 0, hors de sa durée). Sans jumeau : c'est layer-missing (global). */
    function hiddenLines(t, src, tgtAt, ctx) {
        var out = [], i, s, tid, e;
        for (i = 0; i < src.length; i++) {
            s = src[i];
            if (!s.box || outsideFrame(s.box, ctx.sourceFrame)) continue;
            tid = ctx.tgtIdOfSrc[s.id];
            if (tid === undefined || tgtAt[tid]) continue;
            e = ctx.tgtById[tid];
            if (!e) continue;
            out.push(line('layer-hidden', { id: tid, name: e.name }, '« ' + e.name + ' » se voit dans « ' + ctx.source.name + ' » à cet instant mais pas dans « ' +
                ctx.comp.name + ' » : ' + hiddenWhy(e, t) + '.', {}));
        }
        return out;
    }

    /** Erreurs d'un instant : textes (toujours) et comparaison avec la source (si elle est donnée). Un calque visible et
     *  mesurable resté sans boîte est noté une fois dans ctx.noBox (unmeasured). */
    function checkInstant(t, ctx) {
        var errors = [], warnings = [], unsure = [], tgt = snapshotOf(ctx.tgtTable, t), i, e, l, src = null, srcAt = {}, tgtAt, twin, T, F, Tp, Fp, ratio, c0, c1, b, pairs, gap = null;
        if (ctx.source) {
            src = snapshotOf(ctx.srcTable, t);
            srcAt = byId(src);
        }
        for (i = 0; i < tgt.length; i++) {
            if (!tgt[i].box && tgt[i].info.ms.ok && ctx.noBoxSeen[tgt[i].id] !== true) {
                ctx.noBoxSeen[tgt[i].id] = true;
                ctx.noBox.push({ id: tgt[i].id, name: tgt[i].name, why: 'sans boîte', time: round4(t) });
            }
            if (tgt[i].isText && tgt[i].box) {
                twin = ctx.twinOf[tgt[i].id];
                l = textLine(tgt[i], ctx, twin ? srcAt[twin.id] : null);
                if (l) errors.push(l);
            }
        }
        if (ctx.source) {
            tgtAt = byId(tgt);
            // layer-lost : visible dans la source, entièrement hors du cadre dans la cible. Jumeau source à masque, sous cache
            // par approche ou servant de cache : on ne sait pas s'il se voit, la ligne sort en avertissement
            for (i = 0; i < tgt.length; i++) {
                e = tgt[i];
                twin = ctx.twinOf[e.id];
                if (!twin || !e.box || !srcAt[twin.id] || !srcAt[twin.id].box) continue;
                if (outsideFrame(srcAt[twin.id].box, ctx.sourceFrame) || !outsideFrame(e.box, ctx.frame)) continue;
                l = line('layer-lost', e, '« ' + e.name + ' » se voit dans « ' + ctx.source.name + ' » mais sa boîte (de ' + boxText(e.box) +
                    ') est entièrement hors du cadre de « ' + ctx.comp.name + ' ».', { left: r1(e.box.left), top: r1(e.box.top), right: r1(e.box.right), bottom: r1(e.box.bottom) });
                if (unsureSeen(srcAt[twin.id].layer)) {
                    l.text += UNSURE_NOTE;
                    unsure.push(l);
                } else {
                    errors.push(l);
                }
            }
            // background-detached : le bandeau d'un texte dans la source ne le tient plus dans la cible
            for (i = 0; i < src.length; i++) {
                T = src[i];
                if (!T.isText || !T.box) continue;
                F = backgroundOf(T, src, ctx.sourceFrame);
                if (!F) continue;
                Tp = tgtAt[ctx.tgtIdOfSrc[T.id]];
                Fp = tgtAt[ctx.tgtIdOfSrc[F.id]];
                if (!Tp || !Fp || !Tp.box || !Fp.box || !(area(Tp.box) > 0)) continue;
                ratio = overlapArea(Fp.box, Tp.box) / area(Tp.box);
                if (ratio >= BG_HOLD - EPS) continue;
                c0 = { x: (Fp.box.left + Fp.box.right) / 2, y: (Fp.box.top + Fp.box.bottom) / 2 };
                c1 = { x: (Tp.box.left + Tp.box.right) / 2, y: (Tp.box.top + Tp.box.bottom) / 2 };
                b = { x: r1(c0.x - c1.x), y: r1(c0.y - c1.y) };
                errors.push(line('background-detached', Fp, '« ' + Fp.name + ' » ne tient plus « ' + Tp.name + ' » : il n\'en garde que ' + percent(ratio) +
                    ' (au moins ' + percent(BG_HOLD) + ' dans « ' + ctx.source.name + ' »), centres écartés de ' + fmt(b.x) + ' px en largeur et ' + fmt(b.y) + ' px en hauteur.', b));
            }
            // cover-lost : couvrait le cadre de la source, ne couvre plus celui de la cible, et le cadre de la cible n'est
            // plus couvert par rien (grille de COVER_GRID × COVER_GRID points, lue une fois, au premier calque en cause)
            for (i = 0; i < tgt.length; i++) {
                e = tgt[i];
                twin = ctx.twinOf[e.id];
                if (!twin || !e.box || !srcAt[twin.id] || !srcAt[twin.id].box) continue;
                c0 = coverOf(srcAt[twin.id].box, ctx.sourceFrame);
                c1 = coverOf(e.box, ctx.frame);
                if (c0 < COVER_FULL - EPS || c1 >= COVER_FULL - EPS) continue;
                if (gap === null) gap = uncoveredShare(tgt, ctx.frame, t);
                if (!(gap > 0)) continue;
                errors.push(line('cover-lost', e, '« ' + e.name + ' » couvrait ' + percent(c0) + ' du cadre de « ' + ctx.source.name + ' » et n\'en couvre plus que ' +
                    percent(c1) + ' dans « ' + ctx.comp.name + ' » : ' + percent(gap) + ' du cadre n\'est couvert par aucun calque.',
                    { left: r1(e.box.left), top: r1(e.box.top), right: r1(e.box.right), bottom: r1(e.box.bottom) }));
            }
            // avertissements : les paires de jumeaux visibles ensemble, chacun avec sa boîte
            pairs = measuredPairs(tgt, srcAt, ctx);
            warnings = unsure.concat(textSmallLines(pairs, ctx), edgeLines(pairs, ctx), hierarchyLines(pairs, ctx), coveredLines(tgt, srcAt, pairs, ctx), cutLines(pairs, ctx),
                hiddenLines(t, src, tgtAt, ctx));
            recordRatios(t, pairs, ctx);
        }
        return { time: t, errors: errors, warnings: warnings, infos: [] };
    }

    // ------------------------------------------------------------------------
    //  Contrôle : ce qui se voit sur toute la comp (clés, source)
    // ------------------------------------------------------------------------

    // Propriétés dont les clés doivent survivre à la déclinaison : matchName et nom (avec son article) en français
    var FLAT_PROPS = [
        ['ADBE Scale',      'l\'échelle'],
        ['ADBE Rotate Z',   'la rotation'],
        ['ADBE Opacity',    'l\'opacité']
    ];

    function valuesApart(a, b) {
        if (typeof a === 'number') return Math.abs(a - b) > KEY_EPS;
        for (var i = 0; i < a.length; i++) { if (Math.abs(a[i] - b[i]) > KEY_EPS) return true; }
        return false;
    }

    /** Une valeur de clé en texte lisible : 80 ou 80 ; 80. */
    function showValue(v) {
        if (typeof v === 'number') return fmt(v);
        var parts = [];
        for (var i = 0; i < v.length; i++) parts.push(fmt(v[i]));
        return parts.join(' ; ');
    }

    /** Vrai si deux clés au moins ne portent pas la même valeur (à 0,001 près). */
    function keysMove(keys) {
        if (keys.length < 2) return false;
        for (var i = 1; i < keys.length; i++) { if (valuesApart(keys[0].value, keys[i].value)) return true; }
        return false;
    }

    /** Clés d'une propriété de transformation d'un calque ; [] si elle est absente, cachée ou illisible. */
    function keysSafe(layer, matchName) {
        var prop = transformPropOrNull(layer, matchName);
        if (!prop) return [];
        try { return keysOf(prop); } catch (e) { return []; }
    }

    /** Position en dimensions séparées ? */
    function isSeparated(layer) {
        var prop = transformPropOrNull(layer, 'ADBE Position');
        try { return !!prop && prop.dimensionsSeparated === true; } catch (e) { return false; }
    }

    /** « une seule clé, à 80 », « 3 clés, toutes à 80 », « aucune clé » : ce que garde la cible. */
    function flatText(keys) {
        if (!keys.length) return 'aucune clé';
        if (keys.length === 1) return 'une seule clé, à ' + showValue(keys[0].value);
        return keys.length + ' clés, toutes à ' + showValue(keys[0].value);
    }

    function flatLine(p, what, sk, tkText) {
        return line('keys-flattened', { id: p.tid, name: p.tgt.name }, '« ' + p.tgt.name + ' » : ' + what + ' est animée dans la source (' + sk.length + ' clés, de ' +
            showValue(sk[0].value) + ' à ' + showValue(sk[sk.length - 1].value) + ') mais plus dans la cible (' + tkText + ').', {});
    }

    /** Position : un seul canal par calque, quelle que soit sa forme. Animée dans la source = la Position unifiée ou une
     *  dimension séparée (X, Y) a 2 clés ou plus de valeurs différentes. Plate dans la cible = aucune des formes qu'elle
     *  utilise (unifiée, ou X et Y si elle est séparée) n'est animée. Une ligne au plus ; elle nomme X ou Y si la source est séparée. */
    function positionLine(p) {
        var forms = [['ADBE Position', ''], ['ADBE Position_0', ' X'], ['ADBE Position_1', ' Y']];
        var names = [], unified = false, i, keys, tgtForms, moves = false, first = null;
        for (i = 0; i < forms.length; i++) {
            keys = keysSafe(p.src, forms[i][0]);
            if (!keysMove(keys)) continue;
            if (!first) first = keys;
            if (i === 0) unified = true; else names.push(forms[i][1].substring(1));
        }
        if (!first) return null;
        tgtForms = isSeparated(p.tgt) ? ['ADBE Position_0', 'ADBE Position_1'] : ['ADBE Position'];
        for (i = 0; i < tgtForms.length; i++) { if (keysMove(keysSafe(p.tgt, tgtForms[i]))) moves = true; }
        if (moves) return null;
        return flatLine(p, unified ? 'la position' : 'la position ' + names.join(' et '), first, 'plus aucune animation de position');
    }

    /** Nom du parent d'un calque, ou null sans parent (ou illisible). */
    function parentName(layer) {
        try {
            var p = layer.parent;
            return p ? String(p.name) : null;
        } catch (e) {
            return null;
        }
    }

    /** Clés d'échelle ou d'opacité qui ne vont pas loin : sur la composante la plus animée, la plus petite valeur (absolue)
     *  dépasse FLAT_DRIFT_RATIO de la plus grande (un zoom lent, pas une entrée depuis 0). */
    function slowDrift(keys) {
        var n = typeof keys[0].value === 'number' ? 1 : keys[0].value.length, c, k, v, lo, hi, best = 0, range = -1, mn = null, mx = null;
        var at = function (key, i) { return typeof key.value === 'number' ? key.value : key.value[i]; };
        for (c = 0; c < n; c++) {
            lo = hi = at(keys[0], c);
            for (k = 1; k < keys.length; k++) { v = at(keys[k], c); if (v < lo) lo = v; if (v > hi) hi = v; }
            if (hi - lo > range) { range = hi - lo; best = c; }
        }
        for (k = 0; k < keys.length; k++) {
            v = Math.abs(at(keys[k], best));
            if (mn === null || v < mn) mn = v;
            if (mx === null || v > mx) mx = v;
        }
        return mx > 0 && mn > FLAT_DRIFT_RATIO * mx + EPS;
    }

    /** Lignes keys-flattened { errors, warnings } : la source anime la propriété (2 clés ou plus, valeurs différentes), la cible
     *  n'a plus d'animation (aucune clé, une seule, ou 2 clés ou plus toutes égales). Avertissement si la cible a un parent que
     *  la source n'a pas (ou d'un autre nom : l'animation peut être portée par lui), ou, pour l'échelle et l'opacité, si la
     *  source ne faisait qu'un mouvement lent (slowDrift) ; sinon erreur. */
    function flattenedLines(pairs) {
        var out = { errors: [], warnings: [] }, i, k, p, sk, tk, l, tp, moved;
        for (i = 0; i < pairs.length; i++) {
            p = pairs[i];
            tp = parentName(p.tgt);
            moved = tp !== null && tp !== parentName(p.src);
            l = positionLine(p);
            if (l && moved) { l.text += PARENT_NOTE; out.warnings.push(l); } else if (l) out.errors.push(l);
            for (k = 0; k < FLAT_PROPS.length; k++) {
                sk = keysSafe(p.src, FLAT_PROPS[k][0]);
                tk = keysSafe(p.tgt, FLAT_PROPS[k][0]);
                if (!keysMove(sk) || keysMove(tk)) continue;
                l = flatLine(p, FLAT_PROPS[k][1], sk, flatText(tk));
                if (moved) {
                    l.text += PARENT_NOTE;
                    out.warnings.push(l);
                } else if (FLAT_PROPS[k][0] !== 'ADBE Rotate Z' && slowDrift(sk)) {
                    l.text += DRIFT_NOTE;
                    out.warnings.push(l);
                } else {
                    out.errors.push(l);
                }
            }
        }
        return out;
    }

    /** Mémoire de session des empreintes de source ($.global : rien n'est écrit dans le projet). */
    function printMemory() {
        if (!$.global.__siminiSourcePrint) $.global.__siminiSourcePrint = {};
        return $.global.__siminiSourcePrint;
    }

    /** Ligne source-changed si la source n'est plus celle du premier contrôle ; `reset` reprend l'empreinte actuelle. */
    function sourceLines(source, reset) {
        var memory = printMemory(), now = fingerprint(source), key = String(source.id);
        if (reset || !memory[key]) {
            memory[key] = now;
            return [];
        }
        if (memory[key] === now) return [];
        return [line('source-changed', { id: source.id, name: source.name },
            '« ' + source.name + ' » a changé depuis le premier contrôle : la comparaison ne vaut plus. Reprends-la comme référence avec resetSource: true.', {})];
    }

    // ------------------------------------------------------------------------
    //  Contrôle : instants et arguments
    // ------------------------------------------------------------------------

    function isArray(v) { return Object.prototype.toString.call(v) === '[object Array]'; }

    /** Instants à contrôler : { list, moving, lo, hi, capped, partial, until } ; lo / hi bornent la zone regardée. Avec
     *  `times`, exactement ceux-là (dans la comp) ; sinon les instants de repos de scenes sur [from, to], moving[i] vrai
     *  pour le milieu d'un moment où tout bouge (pas un repos). capped / partial / until : ceux de scenes. */
    function instantsOf(comp, a, budget) {
        var list = [], moving = [], i, v, res, s, m, r, inst;
        if (a.times !== undefined && a.times !== null) {
            if (!isArray(a.times) || !a.times.length) throw new Error('« times » : une liste d\'instants en secondes, au moins un');
            if (a.times.length > MAX_INSTANTS) throw new Error('« times » : au plus ' + MAX_INSTANTS + ' instants par contrôle (reçu ' + a.times.length + ')');
            for (i = 0; i < a.times.length; i++) {
                v = hasValue(a.times[i]) ? Number(a.times[i]) : NaN;
                if (!isFinite(v)) throw new Error('« times » : des nombres (secondes) attendus, pas « ' + a.times[i] + ' »');
                if (v < -EPS || v > comp.duration + EPS) {
                    throw new Error('« times » : ' + v + ' s est hors de la composition « ' + comp.name + ' » (de 0 à ' + round4(comp.duration) + ' s, sa durée)');
                }
                list.push(v);
                moving.push(false);
            }
            return { list: list, moving: moving, lo: Math.min.apply(null, list), hi: Math.max.apply(null, list), capped: false, partial: false };
        }
        res = scenes({ compId: comp.id, from: a.from, to: a.to }, budget);
        for (s = 0; s < res.scenes.length; s++) {
            for (m = 0; m < res.scenes[s].moments.length; m++) {
                inst = res.scenes[s].moments[m].instants;
                for (r = 0; r < inst.rest.length; r++) {
                    list.push(inst.rest[r]);
                    moving.push(inst.moving === true);
                }
            }
        }
        if (list.length > MAX_INSTANTS) {
            throw new Error('Trop d\'instants à contrôler (' + list.length + ', au plus ' + MAX_INSTANTS + ') : réduis « from » / « to » ou donne « times »');
        }
        var out = { list: list, moving: moving, lo: res.scenes[0].from, hi: res.scenes[res.scenes.length - 1].to, capped: res.capped, partial: res.partial };
        if (res.partial) out.until = res.until;
        return out;
    }

    /** Calques qui comptent, touchent [lo, hi] et qu'on ne sait pas mesurer (fiches de layerTable). */
    function unmeasuredIn(table, lo, hi) {
        var out = [], i, e;
        for (i = 0; i < table.length; i++) {
            e = table[i];
            if (!e.content || !(e.inPoint <= hi + EPS && e.outPoint > lo)) continue;
            if (!e.ms.ok) out.push({ id: e.id, name: e.name, why: e.ms.why });
        }
        return out;
    }

    /** Échelle propre d'un calque à t (valeurs arrondies), null si illisible. */
    function scaleAt(layer, t) {
        try {
            var v = transformProp(layer, 'ADBE Scale').valueAtTime(t, false), out = [], k;
            for (k = 0; k < v.length; k++) out.push(round4(v[k]));
            return out;
        } catch (e) {
            return null;
        }
    }

    /** Entrées de unmeasured qui ont un jumeau : scale { source, target } à t (le premier instant contrôlé). */
    function scalesOf(list, pairList, t) {
        var i, k, sc, tg;
        for (i = 0; i < list.length; i++) {
            for (k = 0; k < pairList.length; k++) {
                if (pairList[k].tid !== list[i].id) continue;
                sc = scaleAt(pairList[k].src, t);
                tg = scaleAt(pairList[k].tgt, t);
                if (sc && tg) list[i].scale = { source: sc, target: tg };
                break;
            }
        }
    }

    /** Le calque est-il découpé par un cache par approche ? */
    function hasMatte(layer) {
        try { if (layer.hasTrackMatte === true) return true; } catch (e0) { /* propriété d'After récent */ }
        try {
            return typeof TrackMatteType !== 'undefined' && layer.trackMatteType !== undefined && layer.trackMatteType !== null &&
                layer.trackMatteType !== TrackMatteType.NO_TRACK_MATTE;
        } catch (e1) {
            return false;
        }
    }

    /** Le texte a-t-il une animation de texte (animateur) qui peut cacher des lettres ? */
    function hasTextAnimators(layer) {
        try {
            var g = layer.property('ADBE Text Properties').property('ADBE Text Animators');
            return !!g && g.numProperties > 0;
        } catch (e) {
            return false;
        }
    }

    /** approximate : calques mesurés par leur boîte entière alors qu'une partie peut être cachée (cache par approche,
     *  lettres d'un texte cachées par une animation de texte). Ils restent contrôlés. Les effets ne sont pas regardés. */
    function approximateIn(table, lo, hi) {
        var out = [], i, e;
        for (i = 0; i < table.length; i++) {
            e = table[i];
            if (!e.content || !e.ms.ok || !(e.inPoint <= hi + EPS && e.outPoint > lo)) continue;
            if (hasMatte(e.layer)) out.push({ id: e.id, name: e.name, why: 'cache par approche' });
            else if (hasMask(e.layer)) out.push({ id: e.id, name: e.name, why: 'masque' });
            else if (e.isText && hasTextAnimators(e.layer)) out.push({ id: e.id, name: e.name, why: 'animation de texte : lettres cachées non vues' });
        }
        return out;
    }

    function summary(comp) { return { id: comp.id, name: comp.name, width: comp.width, height: comp.height }; }

    /** Jumeaux en paires { tid, tgt, src } (cible, source) et tables d'accès par identifiant (seconde passe comprise). */
    function pairsOf(source, comp) {
        var table = twins(source, comp, true), out = { list: [], twinOf: {}, tgtIdOfSrc: {} }, i, layer, tid;
        for (i = 1; i <= comp.numLayers; i++) {
            layer = comp.layer(i);
            tid = ae.layerId(layer);
            if (!table[tid]) continue;
            out.list.push({ tid: tid, tgt: layer, src: table[tid] });
            out.twinOf[tid] = { id: ae.layerId(table[tid]) };
            out.tgtIdOfSrc[ae.layerId(table[tid])] = tid;
        }
        return out;
    }

    // ------------------------------------------------------------------------
    //  Informations globales : temps déplacés, calques ajoutés, ratios
    // ------------------------------------------------------------------------

    // Propriétés dont l'instant des clés est comparé : matchName et nom en français
    var TIMING_PROPS = [
        ['ADBE Position',   'position'],
        ['ADBE Position_0', 'position X'],
        ['ADBE Position_1', 'position Y'],
        ['ADBE Scale',      'échelle'],
        ['ADBE Rotate Z',   'rotation'],
        ['ADBE Opacity',    'opacité']
    ];

    function seconds(n) { return String(round4(n)) + ' s'; }

    /** « 0.4 s plus tard », « 1 s plus tôt ». */
    function shift(d) { return seconds(Math.abs(d)) + (d > 0 ? ' plus tard' : ' plus tôt'); }

    /** Clés qui ne tombent plus au même instant : { count, names } (les clés sont comparées dans l'ordre, jusqu'à la plus courte liste). */
    function movedKeys(p, half) {
        var out = { count: 0, names: [] }, i, k, sk, tk, n, moved;
        for (i = 0; i < TIMING_PROPS.length; i++) {
            sk = keysSafe(p.src, TIMING_PROPS[i][0]);
            tk = keysSafe(p.tgt, TIMING_PROPS[i][0]);
            n = Math.min(sk.length, tk.length);
            moved = 0;
            for (k = 0; k < n; k++) { if (Math.abs(sk[k].time - tk[k].time) > half + EPS) moved++; }
            if (moved) {
                out.count += moved;
                out.names.push(TIMING_PROPS[i][1]);
            }
        }
        return out;
    }

    /** timing-moved : entrée, sortie ou instant d'une clé qui diffère du jumeau de plus d'une demi-image (de la cible). Une ligne par calque. */
    function timingLines(pairs, ctx) {
        var out = [], half = HALF_FRAME * ctx.comp.frameDuration, i, p, dIn, dOut, parts, keys;
        for (i = 0; i < pairs.length; i++) {
            p = pairs[i];
            dIn = p.tgt.inPoint - p.src.inPoint;
            dOut = p.tgt.outPoint - p.src.outPoint;
            keys = movedKeys(p, half);
            parts = [];
            if (Math.abs(dIn) > half + EPS) parts.push('son entrée passe de ' + seconds(p.src.inPoint) + ' à ' + seconds(p.tgt.inPoint) + ' (' + shift(dIn) + ')');
            if (Math.abs(dOut) > half + EPS) parts.push('sa sortie passe de ' + seconds(p.src.outPoint) + ' à ' + seconds(p.tgt.outPoint) + ' (' + shift(dOut) + ')');
            if (keys.count) parts.push('des clés bougent (' + keys.names.join(', ') + ')');
            if (!parts.length) continue;
            out.push(line('timing-moved', { id: p.tid, name: p.tgt.name }, '« ' + p.tgt.name + ' » par rapport à « ' + ctx.source.name + ' » : ' + parts.join(' ; ') + '.',
                { inPoint: round4(dIn), outPoint: round4(dOut), keys: keys.count }));
        }
        return out;
    }

    /** layer-added : calque qui compte, ou nul, de la cible sans jumeau dans la source. */
    function addedLines(table, pairs, ctx) {
        var out = [], i, e, isNull;
        for (i = 0; i < table.length; i++) {
            e = table[i];
            if (pairs.twinOf[e.id]) continue;
            isNull = e.kind === 'nullLayer';
            if (!isNull && !e.content) continue;
            out.push(line('layer-added', { id: e.id, name: e.name }, (isNull ? 'Le nul « ' : 'Le calque « ') + e.name + ' » n\'a pas de jumeau dans « ' + ctx.source.name +
                ' » (aucun calque du même nom) : il a été ajouté.', {}));
        }
        return out;
    }

    /** layer-missing (avertissement global) : calque qui compte, ou nul, de la source sans jumeau dans la cible. Le calque
     *  nommé est celui de la source. Simon peut retirer un élément exprès : à regarder et à dire, pas une erreur. */
    function missingLines(srcTable, ctx) {
        var out = [], i, e, isNull;
        for (i = 0; i < srcTable.length; i++) {
            e = srcTable[i];
            if (ctx.tgtIdOfSrc[e.id] !== undefined) continue;
            isNull = e.kind === 'nullLayer';
            if (!isNull && !e.content) continue;
            out.push(line('layer-missing', { id: e.id, name: e.name }, (isNull ? 'Le nul « ' : 'Le calque « ') + e.name + ' » de « ' + ctx.source.name +
                ' » n\'a pas de jumeau dans « ' + ctx.comp.name + ' » (aucun calque du même nom) : il manque à la déclinaison, ou il a été renommé.', {}));
        }
        return out;
    }

    /** ratio : pour chaque paire mesurée, hauteur cible / hauteur source au premier instant où les deux se voient, arrondi à 0,01. */
    function ratioLines(pairs, ctx) {
        var out = [], i, r, ratio;
        for (i = 0; i < pairs.length; i++) {
            r = ctx.ratios[pairs[i].tid];
            if (!r) continue;
            ratio = r2(r.target / r.source);
            out.push(line('ratio', r.entry, '« ' + r.entry.name + ' » : ' + ratio + ' (' + fmt(r.target) + ' px contre ' + fmt(r.source) + ' px)',
                { ratio: ratio, source: r1(r.source), target: r1(r.target), time: round4(r.time) }));
        }
        return out;
    }

    /** Instant moving : ses erreurs passent en avertissements (même code, phrase suivie de MOVING_NOTE), avant les siens. */
    function demote(one) {
        for (var i = 0; i < one.errors.length; i++) one.errors[i].text += MOVING_NOTE;
        one.warnings = one.errors.concat(one.warnings);
        one.errors = [];
    }

    /** digest : une ligne par (niveau, code, calque), erreurs puis avertissements, dans l'ordre de première apparition (global, puis
     *  instants dans l'ordre contrôlé) : { level, code, layer, count, from, to, text }. count = nombre d'instants (0 : ligne globale,
     *  sans from / to) ; text = la phrase de la première occurrence. Au plus MAX_DIGEST lignes : { lines, truncated }. */
    function digestOf(global, instants) {
        var groups = { error: [], warning: [] }, seen = {}, i, k, lines, out = [], d, line0;
        function add(level, l, time, at) {
            var key = level + '|' + l.code + '|' + (l.layer ? l.layer.id : ''), g = seen[key];
            if (!g) {
                g = { level: level, code: l.code, layer: l.layer, count: 0, from: null, to: null, text: l.text, last: -1 };
                seen[key] = g;
                groups[level].push(g);
            }
            if (at < 0 || g.last === at) return;
            g.last = at;
            g.count++;
            if (g.from === null || time < g.from) g.from = time;
            if (g.to === null || time > g.to) g.to = time;
        }
        for (i = 0; i < global.errors.length; i++) add('error', global.errors[i], 0, -1);
        for (k = 0; k < instants.length; k++) for (i = 0; i < instants[k].errors.length; i++) add('error', instants[k].errors[i], instants[k].time, k);
        for (i = 0; i < global.warnings.length; i++) add('warning', global.warnings[i], 0, -1);
        for (k = 0; k < instants.length; k++) for (i = 0; i < instants[k].warnings.length; i++) add('warning', instants[k].warnings[i], instants[k].time, k);
        lines = groups.error.concat(groups.warning);
        for (i = 0; i < lines.length && i < MAX_DIGEST; i++) {
            d = lines[i];
            line0 = { level: d.level, code: d.code, layer: d.layer, count: d.count };
            if (d.count > 0) {
                line0.from = round4(d.from);
                line0.to = round4(d.to);
            }
            line0.text = d.text;
            out.push(line0);
        }
        return { lines: out, truncated: lines.length > MAX_DIGEST };
    }

    /** Contrôle de mise en page : des erreurs mesurées, instant par instant et sur toute la comp. Lecture seule.
     *  Budget de temps réel (budgetSeconds) dépassé : les instants restants ne sont pas contrôlés (notChecked, partial),
     *  jamais rendus « propres ». infos: false : aucune ligne d'information (réponse plus courte). */
    function check(args) {
        var a = args || {};
        var budget = budgetOf(a);
        var comp = compOf(a);
        var source = null;
        if (hasValue(a.sourceCompId)) {
            source = ae.findCompById(Number(a.sourceCompId));
            if (!source) throw new Error('Composition introuvable : ' + a.sourceCompId + ' (sourceCompId)');
            if (source.id === comp.id) {
                throw new Error('« compId » et « sourceCompId » sont la même composition (« ' + comp.name + ' ») : comparer une composition à elle-même ne dit rien');
            }
        }
        var margin = toNumber(a.margin, DEFAULT_MARGIN);
        if (!(margin >= 0 && margin <= 0.5)) {
            throw new Error('« margin » est une part de la largeur et de la hauteur, de 0 à 0.5 : 0.05 pour 5 % (reçu ' + a.margin + ')');
        }
        var tolerance = Math.max(0, toNumber(a.tolerance, DEFAULT_TOLERANCE));
        var textMinRatio = Math.max(0, toNumber(a.textMinRatio, TEXT_MIN_RATIO));
        var withInfos = a.infos !== false;
        var inst = instantsOf(comp, a, budget);

        var ctx = {
            comp: comp, source: source, frame: frameOf(comp), tolerance: tolerance, textMinRatio: textMinRatio,
            margin: { x: round4(margin * comp.width), y: round4(margin * comp.height) },
            twinOf: {}, tgtIdOfSrc: {}, ratios: {},
            tgtTable: layerTable(comp), srcTable: source ? layerTable(source) : [], tgtById: {},
            noBox: [], noBoxSeen: {}
        };
        ctx.tgtById = byId(ctx.tgtTable);
        ctx.safe = { left: ctx.margin.x, top: ctx.margin.y, right: comp.width - ctx.margin.x, bottom: comp.height - ctx.margin.y };
        var pairs = { list: [] };
        if (source) {
            ctx.sourceFrame = frameOf(source);
            pairs = pairsOf(source, comp);
            ctx.twinOf = pairs.twinOf;
            ctx.tgtIdOfSrc = pairs.tgtIdOfSrc;
        }

        var global = { errors: [], warnings: [], infos: [] };
        if (source) {
            var flat = flattenedLines(pairs.list);
            global.errors = sourceLines(source, a.resetSource === true).concat(flat.errors);
            global.warnings = missingLines(ctx.srcTable, ctx).concat(flat.warnings);
        }
        var instants = [], notChecked = [], errors = global.errors.length, warnings = global.warnings.length, i, one;
        for (i = 0; i < inst.list.length; i++) {
            if (overBudget(budget)) {
                for (; i < inst.list.length; i++) notChecked.push(inst.list[i]);
                break;
            }
            one = checkInstant(inst.list[i], ctx);
            if (inst.moving[i]) {                    // milieu d'un moment où les textes bougent : pas un repos, aucune erreur sûre
                one.moving = true;
                demote(one);
            }
            instants.push(one);
            errors += one.errors.length;
            warnings += one.warnings.length;
        }
        // Les ratios se lisent pendant les instants : les informations globales viennent après
        if (source && withInfos) global.infos = timingLines(pairs.list, ctx).concat(addedLines(ctx.tgtTable, pairs, ctx), ratioLines(pairs.list, ctx));

        var unmeasured = unmeasuredIn(ctx.tgtTable, inst.lo, inst.hi);
        for (i = 0; i < ctx.noBox.length; i++) unmeasured.push(ctx.noBox[i]);
        if (source && instants.length) scalesOf(unmeasured, pairs.list, instants[0].time);
        var out = {
            comp: summary(comp), source: source ? summary(source) : null,
            margin: ctx.margin, tolerance: tolerance,
            totals: { errors: errors, warnings: warnings }
        };
        var digest = digestOf(global, instants);   // à lire d'abord : juste après totals
        out.digest = digest.lines;
        if (digest.truncated) out.digestTruncated = true;
        out.unmeasured = unmeasured;
        out.approximate = approximateIn(ctx.tgtTable, inst.lo, inst.hi);
        out.partial = inst.partial === true || notChecked.length > 0;
        out.capped = inst.capped === true;
        if (inst.until !== undefined) out.until = inst.until;
        if (notChecked.length) out.notChecked = notChecked;
        out.global = global;
        out.instants = instants;
        return out;
    }

    // ------------------------------------------------------------------------
    //  API publique
    // ------------------------------------------------------------------------

    var api = {
        scenes: scenes,
        check:  check
    };

    core.isContent   = isContent;
    core.visibleAt   = visibleAt;
    core.measurable  = measurable;
    core.boxAt       = boxAt;
    core.kindOf      = kindOf;
    core.twins       = twins;
    core.fingerprint = fingerprint;
    api._core = core;

    S.registerTool('layout', api);

})();
