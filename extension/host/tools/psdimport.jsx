/*
 * ============================================================================
 *  Import PSD  -  outil hôte SIMING (ExtendScript, ES3)
 * ============================================================================
 *
 *  Importe des fichiers Photoshop en compositions After Effects. Cette partie : le dossier
 *  des PSD, la liste de ses fichiers et, en interne (_core.replaceWithShape, appelé par l'import
 *  dans son groupe d'annulation), le remplacement d'un calque PSD par un calque de forme.
 *
 *  - list({ folder? }) : PSD du dossier (sans folder : 02_RESSOURCES/02_ASSET, cherché depuis
 *    le dossier du projet en remontant d'au plus 3 dossiers parents), triés par nom naturel
 *    (2.psd avant 10.psd). « imported » : un métrage du projet a ce PSD pour fichier
 *    (After Effects nomme le métrage d'un PSD en calques « calque/fichier.psd », mais sa source
 *    reste le PSD lui-même).
 *    -> { folder: string|null, files: [{ name, path, imported }], status: { text, level } }
 *  - pickFolder({ from? }) : dialogue de choix de dossier, départ = from ou le dossier du projet.
 *    -> { folder: string|null }
 *
 *  Contraintes : ES3, API en données JSON, UTF-8 avec BOM.
 * ============================================================================
 */
(function () {

    var S = $.global.SIMING;
    var commandId = S.ae.commandId;          // partagés dans SIMING.ae (siming.jsx)
    var deselectLayers = S.ae.deselectLayers;

    var ASSET_PATH = '02_RESSOURCES/02_ASSET';
    var MAX_PARENTS = 3;
    var PICK_PROMPT = 'Choisis le dossier des PSD';

    // ------------------------------------------------------------------------
    //  Styles de calque : TABLE UNIQUE des noms de menu et des matchNames
    //  À VÉRIFIER DANS AFTER EFFECTS (relevés de mémoire, jamais testés dans AE) : voir
    //  docs/NOTES-EXTENDSCRIPT.md. Si un nom est faux, l'import le dit (échec noté, calque PSD gardé).
    // ------------------------------------------------------------------------

    // Chaque style : menu (Calque › Styles de calque : anglais, français ; aucun identifiant numérique
    // de repli), group (matchName du groupe sous « ADBE Layer Styles ») et props, une ligne par propriété :
    //   p = matchName de la propriété, f = champ du style JSON (extension/client/js/psd/styles.js),
    //   t = nature de la valeur : 'blend' (mode de fusion), 'color' ([r, g, b, 1]), 'number', 'bool' (1 / 0),
    //   'map' (m = table mot -> valeur), 'const' (v = valeur fixe, sans champ).
    // Tout champ présent doit avoir un équivalent (mode de fusion connu d'After, mot dans la table 'map') : sinon
    // le calque est refusé en amont (stylesAreBuildable), jamais approché avec les réglages par défaut d'After.
    // La lumière globale n'est jamais utilisée : l'angle (et l'altitude) du style, déjà résolus par shapes.js
    // d'après le document, sont écrits en local et « utiliser l'angle global » est coupé.
    // Un champ absent du style (layerConceals hors ombre portée…) est sauté. Un mode de fusion inconnu
    // d'After est sauté. Les valeurs en pixels sont déjà mises à l'échelle (champ `scale`), rien à refaire.
    //
    // NON REPRIS, faute de correspondance sûre : contours (Contour, anticrénelage) de toutes les sortes ;
    // bevelEmboss : texture ;
    // gradientOverlay : refusé en amont (voir shapeIsBuildable) ; angle et altitude globaux (le réglage
    // partagé du calque n'est pas modifié : l'angle est écrit en local).
    var GLOW_TECHNIQUES = { softer: 1, precise: 2 };
    var GLOW_SOURCES = { center: 1, edge: 2 };
    var BEVEL_STYLES = { outer: 1, inner: 2, emboss: 3, pillow: 4, strokeEmboss: 5 };
    var BEVEL_TECHNIQUES = { smooth: 1, chiselHard: 2, chiselSoft: 3 };
    var BEVEL_DIRECTIONS = { up: 1, down: 2 };
    var STROKE_POSITIONS = { outside: 1, inside: 2, center: 3 };

    var STYLE_TABLE = {
        dropShadow: {
            menu: ['Drop Shadow', 'Ombre portée'], group: 'dropShadow',
            props: [
                { p: 'dropShadow/mode2', f: 'blend', t: 'blend' },
                { p: 'dropShadow/color', f: 'color', t: 'color' },
                { p: 'dropShadow/opacity', f: 'opacity', t: 'number' },
                { p: 'dropShadow/useGlobalAngle', t: 'const', v: 0 },
                { p: 'dropShadow/localLightingAngle', f: 'angle', t: 'number' },
                { p: 'dropShadow/distance', f: 'distance', t: 'number' },
                { p: 'dropShadow/chokeMatte', f: 'spread', t: 'number' },
                { p: 'dropShadow/blur', f: 'size', t: 'number' },
                { p: 'dropShadow/noise', f: 'noise', t: 'number' },
                { p: 'dropShadow/layerConceals', f: 'layerConceals', t: 'bool' }
            ]
        },
        innerShadow: {
            menu: ['Inner Shadow', 'Ombre interne'], group: 'innerShadow',
            props: [
                { p: 'innerShadow/mode2', f: 'blend', t: 'blend' },
                { p: 'innerShadow/color', f: 'color', t: 'color' },
                { p: 'innerShadow/opacity', f: 'opacity', t: 'number' },
                { p: 'innerShadow/useGlobalAngle', t: 'const', v: 0 },
                { p: 'innerShadow/localLightingAngle', f: 'angle', t: 'number' },
                { p: 'innerShadow/distance', f: 'distance', t: 'number' },
                { p: 'innerShadow/chokeMatte', f: 'spread', t: 'number' },
                { p: 'innerShadow/blur', f: 'size', t: 'number' },
                { p: 'innerShadow/noise', f: 'noise', t: 'number' }
            ]
        },
        outerGlow: {
            menu: ['Outer Glow', 'Lueur externe'], group: 'outerGlow',
            props: [
                { p: 'outerGlow/mode2', f: 'blend', t: 'blend' },
                { p: 'outerGlow/color', f: 'color', t: 'color' },
                { p: 'outerGlow/opacity', f: 'opacity', t: 'number' },
                { p: 'outerGlow/noise', f: 'noise', t: 'number' },
                { p: 'outerGlow/glowTechnique', f: 'technique', t: 'map', m: GLOW_TECHNIQUES },
                { p: 'outerGlow/chokeMatte', f: 'spread', t: 'number' },
                { p: 'outerGlow/blur', f: 'size', t: 'number' },
                { p: 'outerGlow/inputRange', f: 'range', t: 'number' },
                { p: 'outerGlow/shadingNoise', f: 'jitter', t: 'number' }
            ]
        },
        innerGlow: {
            menu: ['Inner Glow', 'Lueur interne'], group: 'innerGlow',
            props: [
                { p: 'innerGlow/mode2', f: 'blend', t: 'blend' },
                { p: 'innerGlow/color', f: 'color', t: 'color' },
                { p: 'innerGlow/opacity', f: 'opacity', t: 'number' },
                { p: 'innerGlow/noise', f: 'noise', t: 'number' },
                { p: 'innerGlow/glowTechnique', f: 'technique', t: 'map', m: GLOW_TECHNIQUES },
                { p: 'innerGlow/innerGlowSource', f: 'source', t: 'map', m: GLOW_SOURCES },
                { p: 'innerGlow/chokeMatte', f: 'spread', t: 'number' },
                { p: 'innerGlow/blur', f: 'size', t: 'number' },
                { p: 'innerGlow/inputRange', f: 'range', t: 'number' },
                { p: 'innerGlow/shadingNoise', f: 'jitter', t: 'number' }
            ]
        },
        bevelEmboss: {
            menu: ['Bevel and Emboss', 'Biseautage et estampage'], group: 'bevelEmboss',
            props: [
                { p: 'bevelEmboss/bevelStyle', f: 'style', t: 'map', m: BEVEL_STYLES },
                { p: 'bevelEmboss/bevelTechnique', f: 'technique', t: 'map', m: BEVEL_TECHNIQUES },
                { p: 'bevelEmboss/bevelDirection', f: 'direction', t: 'map', m: BEVEL_DIRECTIONS },
                { p: 'bevelEmboss/highlightMode', f: 'blend', t: 'blend' },
                { p: 'bevelEmboss/highlightColor', f: 'color', t: 'color' },
                { p: 'bevelEmboss/highlightOpacity', f: 'opacity', t: 'number' },
                { p: 'bevelEmboss/shadowMode', f: 'shadowBlend', t: 'blend' },
                { p: 'bevelEmboss/shadowColor', f: 'shadowColor', t: 'color' },
                { p: 'bevelEmboss/shadowOpacity', f: 'shadowOpacity', t: 'number' },
                { p: 'bevelEmboss/useGlobalAngle', t: 'const', v: 0 },
                { p: 'bevelEmboss/localLightingAngle', f: 'angle', t: 'number' },
                { p: 'bevelEmboss/localLightingAltitude', f: 'altitude', t: 'number' },
                { p: 'bevelEmboss/strengthRatio', f: 'depth', t: 'number' },
                { p: 'bevelEmboss/blur', f: 'size', t: 'number' },
                { p: 'bevelEmboss/softness', f: 'soften', t: 'number' }
            ]
        },
        satin: {
            menu: ['Satin', 'Satin'], group: 'chromeFX',
            props: [
                { p: 'chromeFX/mode2', f: 'blend', t: 'blend' },
                { p: 'chromeFX/color', f: 'color', t: 'color' },
                { p: 'chromeFX/opacity', f: 'opacity', t: 'number' },
                { p: 'chromeFX/localLightingAngle', f: 'angle', t: 'number' },
                { p: 'chromeFX/distance', f: 'distance', t: 'number' },
                { p: 'chromeFX/blur', f: 'size', t: 'number' },
                { p: 'chromeFX/invert', f: 'invert', t: 'bool' }
            ]
        },
        colorOverlay: {
            menu: ['Color Overlay', 'Incrustation couleur'], group: 'solidFill',
            props: [
                { p: 'solidFill/mode2', f: 'blend', t: 'blend' },
                { p: 'solidFill/color', f: 'color', t: 'color' },
                { p: 'solidFill/opacity', f: 'opacity', t: 'number' }
            ]
        },
        stroke: {
            menu: ['Stroke', 'Contour'], group: 'frameFX',
            props: [
                { p: 'frameFX/mode2', f: 'blend', t: 'blend' },
                { p: 'frameFX/color', f: 'color', t: 'color' },
                { p: 'frameFX/opacity', f: 'opacity', t: 'number' },
                { p: 'frameFX/size', f: 'size', t: 'number' },
                { p: 'frameFX/style', f: 'position', t: 'map', m: STROKE_POSITIONS }
            ]
        }
    };

    // ------------------------------------------------------------------------
    //  Fonctions pures
    // ------------------------------------------------------------------------

    /** Découpe un nom en morceaux : suites de chiffres (nombres) et reste (minuscules). */
    function naturalParts(s) {
        var parts = [];
        var re = /(\d+)|(\D+)/g;
        var m;
        while ((m = re.exec(String(s))) !== null) {
            if (m[1] !== undefined && m[1] !== '') parts.push(Number(m[1]));
            else parts.push(m[2].toLowerCase());
        }
        return parts;
    }

    /** Comparaison « naturelle » de deux noms : 2.psd avant 10.psd, sans tenir compte de la casse (le nom brut départage les égalités). */
    function naturalCompare(a, b) {
        var pa = naturalParts(a), pb = naturalParts(b);
        var n = Math.min(pa.length, pb.length);
        for (var i = 0; i < n; i++) {
            var x = pa[i], y = pb[i];
            if (typeof x === 'number' && typeof y === 'number') {
                if (x !== y) return (x < y) ? -1 : 1;
            } else if (typeof x !== typeof y) {
                return (typeof x === 'number') ? -1 : 1;   // un nombre avant un texte
            } else if (x !== y) {
                return (x < y) ? -1 : 1;
            }
        }
        if (pa.length !== pb.length) return (pa.length < pb.length) ? -1 : 1;
        // égalité naturelle (01.psd / 1.psd, Fond / fond) : le nom brut départage, tri déterministe
        if (a === b) return 0;
        return (String(a) < String(b)) ? -1 : 1;
    }

    function isPsdName(name) {
        return /\.psd$/i.test(name) && !/^\._/.test(name);   // « ._ » : fichiers parasites de macOS
    }

    function status(text, level) { return { text: text, level: level }; }

    // ------------------------------------------------------------------------
    //  Lecture du projet et du disque
    // ------------------------------------------------------------------------

    /** Dossier du projet enregistré, ou null. */
    function projectFolder() {
        var f = app.project.file;
        if (!f) return null;
        var p = f.parent;
        return (p && p.exists) ? p : null;
    }

    /** Dossier 02_RESSOURCES/02_ASSET en partant du dossier du projet puis en remontant
     *  d'au plus MAX_PARENTS dossiers parents ; null s'il n'existe pas. */
    function findAssetFolder(start) {
        var dir = start;
        for (var i = 0; i <= MAX_PARENTS && dir; i++) {
            var candidate = new Folder(dir.fsName + '/' + ASSET_PATH);
            if (candidate.exists) return candidate;
            var up = dir.parent;
            if (!up || up.fsName === dir.fsName) return null;
            dir = up;
        }
        return null;
    }

    /** Fichiers (fsName en minuscules -> true) des métrages du projet. */
    function importedPaths() {
        var set = {};
        for (var i = 1; i <= app.project.numItems; i++) {
            var it = app.project.item(i);
            if (!(it instanceof FootageItem)) continue;
            var f = null;
            try { f = (it.mainSource && it.mainSource.file) ? it.mainSource.file : null; } catch (e) { f = null; }
            if (f) set[String(f.fsName).toLowerCase()] = true;
        }
        return set;
    }

    /** PSD du dossier, triés par nom naturel : [{ name, path, imported }]. */
    function listPsds(folder) {
        var entries = folder.getFiles();
        var done = importedPaths();
        var files = [];
        for (var i = 0; i < entries.length; i++) {
            if (!(entries[i] instanceof File)) continue;
            if (!isPsdName(entries[i].name)) continue;
            var p = entries[i].fsName;
            files.push({ name: entries[i].name, path: p, imported: done[String(p).toLowerCase()] === true });
        }
        files.sort(function (a, b) { return naturalCompare(a.name, b.name); });
        return files;
    }

    // ------------------------------------------------------------------------
    //  Calque de forme d'après le JSON (SIMING.psd.shapes)
    // ------------------------------------------------------------------------

    var SCALE_TOLERANCE = 0.01;        // % : un calque PSD est à 100 % (tolérance de lecture)
    var ROTATION_TOLERANCE = 0.01;     // degrés

    // Mode de fusion PSD -> nom dans l'énumération BlendingMode d'After Effects.
    var BLEND_NAMES = {
        normal: 'NORMAL', dissolve: 'DISSOLVE', darken: 'DARKEN', multiply: 'MULTIPLY', colorBurn: 'COLOR_BURN',
        linearBurn: 'LINEAR_BURN', darkerColor: 'DARKER_COLOR', lighten: 'LIGHTEN', screen: 'SCREEN',
        colorDodge: 'COLOR_DODGE', linearDodge: 'LINEAR_DODGE', lighterColor: 'LIGHTER_COLOR', overlay: 'OVERLAY',
        softLight: 'SOFT_LIGHT', hardLight: 'HARD_LIGHT', vividLight: 'VIVID_LIGHT', linearLight: 'LINEAR_LIGHT',
        pinLight: 'PIN_LIGHT', hardMix: 'HARD_MIX', difference: 'DIFFERENCE', exclusion: 'EXCLUSION',
        subtract: 'SUBTRACT', divide: 'DIVIDE', hue: 'HUE', saturation: 'SATURATION', color: 'COLOR',
        luminosity: 'LUMINOSITY'
    };

    /** Mode de fusion After Effects d'un mode PSD, ou null (mode inconnu, ou absent de cette version d'After). */
    function blendModeOf(key) {
        if (typeof BlendingMode === 'undefined' || !BLEND_NAMES.hasOwnProperty(key)) return null;
        var mode = BlendingMode[BLEND_NAMES[key]];
        return (mode === undefined) ? null : mode;
    }

    function isNumberArray(a, n) {
        if (!a || typeof a.length !== 'number' || a.length < n) return false;
        for (var i = 0; i < n; i++) if (typeof a[i] !== 'number') return false;
        return true;
    }

    function pathIsValid(p) {
        if (!p) return false;
        if (p.type === 'rect' || p.type === 'ellipse') return isNumberArray(p.center, 2) && isNumberArray(p.size, 2);
        if (p.type === 'path') return !!p.vertices && !!p.inTangents && !!p.outTangents;
        return false;
    }

    function isFiniteNumber(n) { return typeof n === 'number' && isFinite(n); }

    /** Chaque champ présent a-t-il un équivalent After (mode de fusion connu, mot de la table) ? */
    function styleIsMappable(style, def) {
        for (var i = 0; i < def.props.length; i++) {
            var entry = def.props[i];
            if (entry.t === 'const') continue;
            var v = style[entry.f];
            if (v === undefined || v === null) continue;
            if (entry.t === 'blend' && blendModeOf(v) === null) return false;
            if (entry.t === 'map' && !entry.m.hasOwnProperty(v)) return false;
        }
        return true;
    }

    /** Styles reproductibles : sortes connues, au plus un style de chaque sorte (After n'en a qu'un), et pas
     *  d'incrustation en dégradé (comme un fond en dégradé : les couleurs d'un dégradé ne semblent pas
     *  écrivables par script, à vérifier dans After). */
    function stylesAreBuildable(styles) {
        if (!styles) return true;
        var seen = {};
        for (var i = 0; i < styles.length; i++) {
            var kind = styles[i] && styles[i].kind;
            if (!STYLE_TABLE.hasOwnProperty(kind) || seen[kind]) return false;
            seen[kind] = true;
            if (!styleIsMappable(styles[i], STYLE_TABLE[kind])) return false;
        }
        return true;
    }

    /** Le JSON est-il complet et reproductible tel quel ? (sinon le calque PSD reste : un refus, pas une panne) */
    function shapeIsBuildable(shape) {
        if (!shape || !shape.box || !shape.paths || shape.paths.length === 0) return false;
        var box = shape.box;
        if (!isFiniteNumber(box.left) || !isFiniteNumber(box.top) || !isFiniteNumber(box.right) || !isFiniteNumber(box.bottom)) return false;
        var rotated = false;
        for (var i = 0; i < shape.paths.length; i++) {
            if (!pathIsValid(shape.paths[i])) return false;
            if (shape.paths[i].type !== 'path' && shape.paths[i].rotation) rotated = true;
        }
        // Plusieurs sous-tracés partagent un seul groupe (une union, remplie une fois). Un contour y
        // serait dessiné sur chaque tracé, et la rotation d'un groupe tournerait les autres : on refuse.
        if (shape.paths.length > 1 && (rotated || shape.stroke)) return false;
        if (blendModeOf(shape.blend === undefined ? 'normal' : shape.blend) === null) return false;
        // Le contour d'une forme After est toujours centré sur le tracé.
        if (shape.stroke && shape.stroke.align !== 'center') return false;
        // Dégradé : à vérifier dans After, les couleurs d'un dégradé de forme ne semblent pas écrivables par script.
        if (shape.fill && shape.fill.type !== 'solid') return false;
        return stylesAreBuildable(shape.styles);
    }

    // Ajouter une propriété invalide les références voisines : chaque accès repart du calque, et
    // l'élément qu'on vient d'ajouter se règle aussitôt (avant tout autre ajout).
    function groupAt(layer, n) { return layer.property('ADBE Root Vectors Group').property(n); }
    function itemsOf(layer, n) { return groupAt(layer, n).property('ADBE Vectors Group'); }

    /** Ajoute un élément au groupe n et renvoie sa poignée. */
    function addItem(layer, n, matchName) {
        return itemsOf(layer, n).addProperty(matchName);
    }

    /** Tracé d'un sous-tracé dans le groupe n. Un rectangle ou une ellipse tourné (seul dans le
     *  groupe) tourne sur le groupe, autour de son propre centre (ancre et position du groupe = centre). */
    function addPath(layer, n, p) {
        var item;
        if (p.type === 'rect') {
            item = addItem(layer, n, 'ADBE Vector Shape - Rect');
            item.property('ADBE Vector Rect Size').setValue(p.size);
            item.property('ADBE Vector Rect Position').setValue(p.center);
            item.property('ADBE Vector Rect Roundness').setValue(p.roundness || 0);
        } else if (p.type === 'ellipse') {
            item = addItem(layer, n, 'ADBE Vector Shape - Ellipse');
            item.property('ADBE Vector Ellipse Size').setValue(p.size);
            item.property('ADBE Vector Ellipse Position').setValue(p.center);
        } else {
            item = addItem(layer, n, 'ADBE Vector Shape - Group');
            var path = new Shape();
            path.vertices = p.vertices;
            path.inTangents = p.inTangents;
            path.outTangents = p.outTangents;
            path.closed = (p.closed !== false);
            item.property('ADBE Vector Shape').setValue(path);
        }
        if (p.type !== 'path' && p.rotation) {
            var tr = groupAt(layer, n).property('ADBE Vector Transform Group');
            tr.property('ADBE Vector Anchor').setValue(p.center);
            tr.property('ADBE Vector Position').setValue(p.center);
            tr.property('ADBE Vector Rotation').setValue(p.rotation);
        }
    }

    var PS_MITER_LIMIT = 100;   // limite des angles par défaut de Photoshop (After : 4)

    function addStroke(layer, n, stroke, opacity) {
        var item = addItem(layer, n, 'ADBE Vector Graphic - Stroke');
        item.property('ADBE Vector Stroke Color').setValue([stroke.color[0], stroke.color[1], stroke.color[2], 1]);
        item.property('ADBE Vector Stroke Width').setValue(stroke.width);
        item.property('ADBE Vector Stroke Opacity').setValue(opacity);
        item.property('ADBE Vector Stroke Miter Limit').setValue(PS_MITER_LIMIT);
    }

    function addFill(layer, n, fill, opacity) {
        var item = addItem(layer, n, 'ADBE Vector Graphic - Fill');
        item.property('ADBE Vector Fill Color').setValue([fill.color[0], fill.color[1], fill.color[2], 1]);
        item.property('ADBE Vector Fill Opacity').setValue(opacity);
    }

    // ------------------------------------------------------------------------
    //  Styles de calque : ajout par le menu, puis valeurs par matchName
    // ------------------------------------------------------------------------

    /** Groupe du style sur le calque (sous « ADBE Layer Styles »), ou null s'il n'y est pas. */
    function styleGroup(layer, group) {
        var root = layer.property('ADBE Layer Styles');
        return root ? root.property(group) : null;
    }

    /** Valeur After Effects d'un champ du style, ou undefined (champ absent, mode inconnu : sauté). */
    function styleValue(entry, style) {
        if (entry.t === 'const') return entry.v;
        var v = style[entry.f];
        if (v === undefined || v === null) return undefined;
        if (entry.t === 'blend') { var mode = blendModeOf(v); return (mode === null) ? undefined : mode; }   // inconnu : déjà refusé en amont
        if (entry.t === 'color') return [v[0], v[1], v[2], 1];
        if (entry.t === 'bool') return v ? 1 : 0;
        if (entry.t === 'map') return entry.m.hasOwnProperty(v) ? entry.m[v] : undefined;
        return v;
    }

    function writeStyle(group, def, style) {
        for (var i = 0; i < def.props.length; i++) {
            var entry = def.props[i];
            var value = styleValue(entry, style);
            if (value === undefined) continue;
            var prop = group.property(entry.p);
            if (!prop) throw new Error('Propriété de style introuvable : ' + entry.p);
            prop.setValue(value);
        }
    }

    /**
     * Ajoute les styles au calque (par la commande de menu de chacun, sur le calque seul sélectionné)
     * puis règle leurs propriétés. Renvoie le nombre de styles posés. Un style dont la commande est
     * introuvable (autre langue d'After Effects), de sorte inconnue, nul, ou déjà posé (After n'en a
     * qu'un de chaque sorte) est sauté sans message : à l'appelant de comparer au nombre attendu. Une
     * propriété introuvable ou une écriture refusée lève une erreur. La sélection de l'utilisateur est
     * rétablie à la fin (le calque de forme n'y reste que s'il y était).
     */
    function applyStyles(comp, layer, styles) {
        var done = 0, seen = {}, i;
        var kept = comp.selectedLayers, keptIndexes = [];
        for (i = 0; i < kept.length; i++) keptIndexes.push(kept[i].index);
        try {
            for (i = 0; i < styles.length; i++) {
                var style = styles[i];
                if (!style) continue;
                var def = STYLE_TABLE.hasOwnProperty(style.kind) ? STYLE_TABLE[style.kind] : null;
                if (!def || seen[style.kind]) continue;
                seen[style.kind] = true;
                var id = commandId(def.menu);
                if (!id) continue;
                deselectLayers(comp);
                layer.selected = true;
                app.executeCommand(id);
                var group = styleGroup(layer, def.group);
                if (!group) continue;
                writeStyle(group, def, style);
                done++;
            }
        } finally {
            deselectLayers(comp);
            for (i = 0; i < keptIndexes.length; i++) {
                try { comp.layer(keptIndexes[i]).selected = true; } catch (e) { /* calque disparu */ }
            }
        }
        return done;
    }

    var lastFailure = null;

    /**
     * Remplace un calque PSD par un calque de forme décrit par le JSON (SIMING.psd.shapes).
     * Même nom, juste au-dessus de l'original, mêmes temps, parent, visibilité, opacité et mode de
     * fusion ; verrou reporté. L'opacité et la visibilité viennent du calque After (qui les a reprises
     * du PSD et que l'utilisateur a pu retoucher) : shape.opacity et shape.hidden ne servent pas ici.
     * Ancre [0, 0] et position = décalage du calque PSD dans la compo (position - ancre - coin haut
     * gauche de sa boîte) ; les tracés restent en coordonnées du document. Un seul groupe : tous les
     * sous-tracés, puis le contour (un seul sous-tracé), puis le remplissage, puis les styles de calque.
     *
     * Renvoie le calque de forme, ou null. Deux sortes de null :
     *  - un refus voulu, silencieux (calque PSD mis à l'échelle ou tourné, JSON non reproductible :
     *    dégradé (fond ou incrustation), style en double ou inconnu, contour non centré, mode de fusion inconnu,
     *    boîte illisible…) : lastFailure() = null ;
     *  - une panne imprévue en cours de construction : le calque de forme à demi fait est retiré, le
     *    calque PSD reste, et lastFailure() = { name, message } (remis à zéro à chaque appel).
     *    Les styles de calque (shape.styles) sont posés ici, par le menu : commande introuvable = panne.
     * N'ouvre pas de groupe d'annulation : c'est l'appelant qui le fait.
     */
    function replaceWithShape(comp, layer, shape) {
        lastFailure = null;
        if (!shapeIsBuildable(shape)) return null;
        var tr = layer.property('ADBE Transform Group');
        var scale = tr.property('ADBE Scale').value;
        if (Math.abs(scale[0] - 100) > SCALE_TOLERANCE || Math.abs(scale[1] - 100) > SCALE_TOLERANCE) return null;
        if (Math.abs(tr.property('ADBE Rotate Z').value) > ROTATION_TOLERANCE) return null;
        var pos = tr.property('ADBE Position').value, anchor = tr.property('ADBE Anchor Point').value;
        var dx = pos[0] - anchor[0] - shape.box.left, dy = pos[1] - anchor[1] - shape.box.top;
        var opacity = tr.property('ADBE Opacity').value;
        var blend = blendModeOf(shape.blend === undefined ? 'normal' : shape.blend);
        var fillOpacity = (typeof shape.fillOpacity === 'number') ? shape.fillOpacity : 100;

        var wasLocked = layer.locked;
        var made = comp.layers.addShape();
        try {
            made.name = layer.name;
            made.startTime = layer.startTime;
            made.inPoint = layer.inPoint;
            made.outPoint = layer.outPoint;
            var parent = layer.parent;
            if (parent) made.parent = parent;
            made.enabled = layer.enabled;
            made.blendingMode = blend;
            var madeTr = made.property('ADBE Transform Group');
            madeTr.property('ADBE Anchor Point').setValue([0, 0]);
            madeTr.property('ADBE Position').setValue([dx, dy]);
            madeTr.property('ADBE Opacity').setValue(opacity);

            made.property('ADBE Root Vectors Group').addProperty('ADBE Vector Group');
            for (var i = 0; i < shape.paths.length; i++) addPath(made, 1, shape.paths[i]);
            if (shape.stroke) addStroke(made, 1, shape.stroke, fillOpacity);
            if (shape.fill) addFill(made, 1, shape.fill, fillOpacity);

            // Styles : par le menu, sur le calque de forme, avant de toucher à l'original. Un style non posé
            // (commande introuvable : autre langue d'After) est une panne systématique que l'utilisateur doit voir.
            var styles = shape.styles || [];
            if (styles.length > 0) {
                var applied = applyStyles(comp, made, styles);
                if (applied < styles.length) {
                    throw new Error('Styles de calque posés : ' + applied + ' sur ' + styles.length +
                        ' (commande de menu Calque › Styles de calque introuvable : autre langue d\'After Effects ?)');
                }
            }

            made.moveBefore(layer);
            if (wasLocked) layer.locked = false;
            layer.remove();
        } catch (e) {
            // calque de forme à demi construit : on le retire, le calque PSD reste
            lastFailure = { name: String(e && e.name), message: String(e && e.message) };
            try { made.locked = false; made.remove(); } catch (e2) { /* déjà retiré */ }
            try { layer.locked = wasLocked; } catch (e3) { /* calque PSD disparu */ }
            return null;
        }
        if (wasLocked) made.locked = true;
        return made;
    }

    // ------------------------------------------------------------------------
    //  API
    // ------------------------------------------------------------------------

    var api = {};

    api.list = function (args) {
        var folder = null;
        if (args && args.folder) {
            folder = new Folder(String(args.folder));
            if (!folder.exists) {
                return { folder: null, files: [], status: status('Dossier introuvable : choisis le dossier des PSD', 'warn') };
            }
        } else {
            var start = projectFolder();
            if (!start) {
                return { folder: null, files: [], status: status('Projet non enregistré : choisis le dossier des PSD', 'info') };
            }
            folder = findAssetFolder(start);
            if (!folder) {
                return { folder: null, files: [], status: status('Dossier ' + ASSET_PATH + ' introuvable : choisis le dossier des PSD', 'warn') };
            }
        }
        var files = listPsds(folder);
        var text = files.length === 0 ? 'Aucun PSD dans ce dossier' :
            (files.length === 1 ? '1 PSD trouvé' : files.length + ' PSD trouvés');
        return { folder: folder.fsName, files: files, status: status(text, files.length === 0 ? 'warn' : 'ok') };
    };

    api.pickFolder = function (args) {
        var start = null;
        if (args && args.from) {
            start = new Folder(String(args.from));
            if (!start.exists) start = null;
        }
        if (!start) start = projectFolder();
        // Folder.selectDialog(invite) n'a pas de dossier de départ : il passe par folder.selectDlg(invite)
        var picked = start ? start.selectDlg(PICK_PROMPT) : Folder.selectDialog(PICK_PROMPT);
        return { folder: picked ? picked.fsName : null };
    };

    api._core = {
        naturalCompare: naturalCompare,
        isPsdName: isPsdName,
        findAssetFolder: findAssetFolder,
        replaceWithShape: replaceWithShape,
        applyStyles: applyStyles,
        lastFailure: function () { return lastFailure; }
    };

    S.registerTool('psdimport', api);

})();
