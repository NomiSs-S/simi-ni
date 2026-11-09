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

    var ASSET_PATH = '02_RESSOURCES/02_ASSET';
    var MAX_PARENTS = 3;
    var PICK_PROMPT = 'Choisis le dossier des PSD';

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

    /** Le JSON est-il complet et reproductible tel quel ? (sinon le calque PSD reste) */
    function shapeIsBuildable(shape) {
        if (!shape || !shape.box || !shape.paths || shape.paths.length === 0) return false;
        for (var i = 0; i < shape.paths.length; i++) if (!pathIsValid(shape.paths[i])) return false;
        if (blendModeOf(shape.blend === undefined ? 'normal' : shape.blend) === null) return false;
        // Le contour d'une forme After est toujours centré sur le tracé.
        if (shape.stroke && shape.stroke.align !== 'center') return false;
        if (shape.fill && shape.fill.type !== 'solid' && shape.fill.type !== 'gradient') return false;
        return true;
    }

    // Ajouter une propriété invalide les références voisines : chaque accès repart du calque.
    function groupAt(layer, n) { return layer.property('ADBE Root Vectors Group').property(n); }
    function itemsOf(layer, n) { return groupAt(layer, n).property('ADBE Vectors Group'); }

    /** Ajoute un élément au groupe n et renvoie sa poignée (neuve). */
    function addItem(layer, n, matchName) {
        itemsOf(layer, n).addProperty(matchName);
        return itemsOf(layer, n).property(matchName);
    }

    /** Tracé d'un sous-tracé dans le groupe n ; un rectangle ou une ellipse tourné tourne sur le
     *  groupe, autour de son propre centre (ancre et position du groupe = centre). */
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

    function addStroke(layer, n, stroke, opacity) {
        var item = addItem(layer, n, 'ADBE Vector Graphic - Stroke');
        item.property('ADBE Vector Stroke Color').setValue([stroke.color[0], stroke.color[1], stroke.color[2], 1]);
        item.property('ADBE Vector Stroke Width').setValue(stroke.width);
        item.property('ADBE Vector Stroke Opacity').setValue(opacity);
    }

    /** Points de départ et d'arrivée d'un dégradé sur la boîte du calque (coordonnées du document).
     *  Linéaire : angle Photoshop (0 = vers la droite, sens trigonométrique), longueur = projection de
     *  la boîte sur cet axe. Radial : du centre au coin de la boîte. */
    function gradientPoints(fill, box) {
        var w = box.right - box.left, h = box.bottom - box.top;
        var cx = (box.left + box.right) / 2, cy = (box.top + box.bottom) / 2;
        if (fill.kind === 'radial') return { start: [cx, cy], end: [cx + Math.sqrt(w * w + h * h) / 2, cy] };
        var a = (fill.angle || 0) * Math.PI / 180;
        var dirX = Math.cos(a), dirY = -Math.sin(a);
        var half = (Math.abs(w * dirX) + Math.abs(h * dirY)) / 2;
        return { start: [cx - dirX * half, cy - dirY * half], end: [cx + dirX * half, cy + dirY * half] };
    }

    /** Couleurs et opacités du dégradé en tableau plat : (pos, r, g, b) par arrêt, puis (pos, opacité). */
    function gradientColors(fill) {
        var out = [], i, s;
        for (i = 0; i < fill.stops.length; i++) {
            s = fill.stops[i];
            out.push(s.pos, s.color[0], s.color[1], s.color[2]);
        }
        for (i = 0; i < fill.opacityStops.length; i++) {
            s = fill.opacityStops[i];
            out.push(s.pos, s.opacity);
        }
        return out;
    }

    function addFill(layer, n, fill, box, opacity) {
        var item;
        if (fill.type === 'solid') {
            item = addItem(layer, n, 'ADBE Vector Graphic - Fill');
            item.property('ADBE Vector Fill Color').setValue([fill.color[0], fill.color[1], fill.color[2], 1]);
        } else {
            var pts = gradientPoints(fill, box);
            item = addItem(layer, n, 'ADBE Vector Graphic - G-Fill');
            item.property('ADBE Vector Grad Type').setValue(fill.kind === 'radial' ? 2 : 1);
            item.property('ADBE Vector Grad Start Pt').setValue(pts.start);
            item.property('ADBE Vector Grad End Pt').setValue(pts.end);
            // After Effects refuse d'écrire les couleurs d'un dégradé de forme : ceci lève, et
            // l'appelant défait le calque (voir NOTES-EXTENDSCRIPT.md).
            item.property('ADBE Vector Grad Colors').setValue(gradientColors(fill));
        }
        item.property('ADBE Vector Fill Opacity').setValue(opacity);
    }

    /**
     * Remplace un calque PSD par un calque de forme décrit par le JSON (SIMING.psd.shapes).
     * Même nom, juste au-dessus de l'original, mêmes temps, parent, visibilité, opacité et mode de
     * fusion ; verrou reporté. Ancre [0, 0] et position = décalage du calque PSD dans la compo
     * (position - ancre - coin haut gauche de sa boîte), les tracés restent en coordonnées du
     * document. Un groupe par sous-tracé : tracé, contour, remplissage.
     * Renvoie le calque de forme, ou null (calque PSD intact, aucun calque de forme laissé) quand le
     * calque PSD est mis à l'échelle ou tourné, quand le JSON n'est pas reproductible (contour non
     * centré, mode de fusion inconnu…) ou quand After Effects refuse une écriture (dégradé).
     * N'ouvre pas de groupe d'annulation : c'est l'appelant qui le fait.
     */
    function replaceWithShape(comp, layer, shape) {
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

            for (var i = 0; i < shape.paths.length; i++) {
                var n = i + 1;
                made.property('ADBE Root Vectors Group').addProperty('ADBE Vector Group');
                addPath(made, n, shape.paths[i]);
                if (shape.stroke) addStroke(made, n, shape.stroke, fillOpacity);
                if (shape.fill) addFill(made, n, shape.fill, shape.box, fillOpacity);
            }

            made.moveBefore(layer);
            if (wasLocked) layer.locked = false;
            layer.remove();
        } catch (e) {
            // calque de forme à demi construit : on le retire, le calque PSD reste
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
        replaceWithShape: replaceWithShape
    };

    S.registerTool('psdimport', api);

})();
