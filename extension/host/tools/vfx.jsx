/*
 * ============================================================================
 *  VFX  -  outil hôte Simi-ni (ExtendScript, ES3)
 * ============================================================================
 *
 *  Le roto d'un objet dans un rush, par les outils de SIMI (SAM 3 sur le PC, sinon
 *  SAM 2.1 ; relecture, ViTMatte : dépôt SIMI, dossier vfx/), lancés par le panneau.
 *
 *  1. inspect  : lit le calque sélectionné (un rush, vidéo ou séquence) et le masque
 *                tracé autour de l'objet ; prépare le travail (le cadre, l'image où il est
 *                tracé, le morceau du rush utilisé dans la comp, le dossier
 *                02_RESSOURCES/04_VFX/<RUSH>/ du projet). Ne touche à rien.
 *                Sans masque, avec SAM 3 (args.parTexte) : l'objet est décrit en mots par
 *                le panneau (args.objet) ; pas de cadre, l'image sous la tête de lecture sert
 *                de référence.
 *  2. le panneau écrit le travail, lance Python, suit son avancement ;
 *  3. importer : lit le manifeste écrit par Python (importer_vfx.jsx de SIMI) :
 *                précomp RUSH_<rush> (plaque, objet détouré, cache), qui remplace le rush
 *                dans la comp, même temps et même place. Un seul Ctrl+Z.
 *
 *  Spec : docs/superpowers/specs/2026-12-04-vfx-design.md
 *  Contraintes : ES3, jamais === entre deux calques, UTF-8 avec BOM.
 * ============================================================================
 */
(function () {

    var S  = $.global.SIMINI;
    var ae = S.ae;

    var MARGE = 6;   // images ajoutées de part et d'autre du morceau utilisé (SAM y gagne)
    var IMAGES = { png: 1, jpg: 1, jpeg: 1, tif: 1, tiff: 1, exr: 1, dpx: 1, tga: 1, bmp: 1, psd: 1 };
    var NOMS_PAR_DEFAUT = /^(masque|mask)\s*\d+$/i;
    var MSG_START = 'Trace un masque autour de l\'objet sur le calque du rush, à l\'image de ton choix, puis Détourer.';
    var MSG_START_SAM3 = 'Écris ce qu\'il faut détourer, ou trace un masque autour, sélectionne le rush, puis Détourer.';

    function status(text, level) { return { text: text, level: level || 'info' }; }
    function warn(text) { return { job: null, report: null, status: status(text, 'warn') }; }
    function error(text) { return { job: null, report: null, status: status(text, 'error') }; }

    // ------------------------------------------------------------------------
    //  Cœur pur (testé sans After Effects)
    // ------------------------------------------------------------------------

    /** Le cadre [x0, y0, x1, y1] (pixels entiers, dans l'image) qui entoure des points ;
     *  null s'il est trop petit pour être un objet (moins de 8 px de côté). */
    function boxFromPoints(points, width, height) {
        if (!points || points.length < 2) return null;
        var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, i;
        for (i = 0; i < points.length; i++) {
            x0 = Math.min(x0, points[i][0]); x1 = Math.max(x1, points[i][0]);
            y0 = Math.min(y0, points[i][1]); y1 = Math.max(y1, points[i][1]);
        }
        x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0));
        x1 = Math.min(width - 1, Math.ceil(x1)); y1 = Math.min(height - 1, Math.ceil(y1));
        if (x1 - x0 < 8 || y1 - y0 < 8) return null;
        return [x0, y0, x1, y1];
    }

    /** Nom du rush pour les dossiers : « plan 12_[0000-0120].png » -> « PLAN_12 ». */
    function rushName(itemName) {
        var n = String(itemName || 'RUSH');
        n = n.replace(/\.[A-Za-z0-9]{2,4}$/, '');          // extension
        n = n.replace(/_?\[\d+-\d+\]$/, '');               // plage d'une séquence
        n = n.replace(/[^A-Za-z0-9_\-]+/g, '_').replace(/^_+|_+$/g, '');
        return (n || 'RUSH').toUpperCase();
    }

    /** Nom de l'objet : celui du masque, s'il n'est pas le nom par défaut ; sinon le mot
     *  écrit dans le panneau (`typed`) ; sinon « objet ». */
    function objectName(maskName, typed) {
        var n = String(maskName || '');
        if (!n || NOMS_PAR_DEFAUT.test(n)) n = String(typed || '');
        n = n.replace(/[^A-Za-z0-9_\-]+/g, '_').replace(/^_+|_+$/g, '');
        return n ? n.toLowerCase() : 'objet';
    }

    /** Comment détourer : 'cadre' (un masque), 'texte' (aucun masque, des mots et SAM 3),
     *  ou null (rien pour savoir quoi détourer). */
    function promptMode(hasMask, typed, byText) {
        if (hasMask) return 'cadre';
        if (byText && /\S/.test(String(typed || ''))) return 'texte';
        return null;
    }

    /** Une séquence d'images (et pas une vidéo, ni une image fixe) ? */
    function isSequence(fileName, isStill) {
        if (isStill) return false;
        var m = /\.([A-Za-z0-9]+)$/.exec(String(fileName));
        return !!(m && IMAGES[m[1].toLowerCase()]);
    }

    /** Le dossier du projet : en remontant depuis le .aep, le premier qui contient
     *  02_RESSOURCES (Simon range ses .aep dans 03_PROJET, à côté). `has(dossier)` dit si
     *  dossier/02_RESSOURCES existe. Renvoie le chemin du dossier, ou null. */
    function projectRoot(aepFolder, parentOf, has) {
        var f = aepFolder, i;
        for (i = 0; i < 5 && f; i++) {
            if (has(f)) return f;
            f = parentOf(f);
        }
        return null;
    }

    /** Le morceau du rush à traiter : les images utilisées dans la comp, plus une marge. */
    function frameRange(firstUsed, lastUsed, total) {
        var a = Math.max(0, Math.min(firstUsed, lastUsed) - MARGE);
        var b = Math.min(total - 1, Math.max(firstUsed, lastUsed) + MARGE);
        return [a, b];
    }

    // ------------------------------------------------------------------------
    //  Lecture du calque
    // ------------------------------------------------------------------------

    /** Image du métrage montrée par le calque à l'instant t de la comp. */
    function sourceFrame(layer, t, fps) {
        var st;
        try { st = layer.sourceTime(t); } catch (e) {
            st = (t - layer.startTime) * (100 / (layer.stretch || 100));
        }
        return Math.round(st * fps);
    }

    /** Le métrage du rush derrière le calque : le calque lui-même, ou la plaque d'une
     *  précomp RUSH_ déjà faite (relance avec un autre cadre). */
    function rushFootage(layer) {
        var src = layer.source;
        if (src && src instanceof FootageItem && src.mainSource && src.mainSource.file) return src;
        if (src && src instanceof CompItem && /^RUSH_/.test(src.name)) {
            for (var i = 1; i <= src.numLayers; i++) {
                var s = src.layer(i).source;
                if (/\(plaque\)$/.test(src.layer(i).name) && s && s instanceof FootageItem && s.mainSource.file) return s;
            }
        }
        return null;
    }

    /** Le masque du cadre : le masque sélectionné, sinon le dernier tracé. */
    function pickMask(layer) {
        var masks = layer.property('ADBE Mask Parade');
        if (!masks || masks.numProperties === 0) return null;
        for (var i = 1; i <= masks.numProperties; i++) {
            if (masks.property(i).selected) return { index: i, mask: masks.property(i) };
        }
        return { index: masks.numProperties, mask: masks.property(masks.numProperties) };
    }

    function inspect(args) {
        args = args || {};
        var comp = ae.getActiveComp();
        if (!comp) return error('Aucune composition active');
        var sel = comp.selectedLayers;
        if (!sel || sel.length !== 1) return warn('Sélectionne un seul calque : le rush à détourer');
        var layer = sel[0];
        var item = rushFootage(layer);
        if (!item) return warn('« ' + layer.name + ' » n\'est pas un rush (vidéo ou séquence d\'images)');
        if (item.mainSource.isStill) return warn('« ' + layer.name + ' » est une image fixe : il faut un rush');
        var picked = pickMask(layer);
        var mode = promptMode(!!picked, args.objet, !!args.parTexte);
        if (!mode) {
            return warn(args.parTexte
                ? 'Écris ce qu\'il faut détourer, ou trace un masque autour de l\'objet sur « ' + layer.name + ' »'
                : 'Trace d\'abord un masque autour de l\'objet sur « ' + layer.name + ' »');
        }

        var fps = item.frameRate || comp.frameRate;
        var total = Math.max(1, Math.round(item.duration * fps));
        var box = null;
        if (mode === 'cadre') {
            var shape = picked.mask.property('ADBE Mask Shape').valueAtTime(comp.time, false);
            box = boxFromPoints(shape.vertices, item.width, item.height);
            if (!box) return warn('Le masque est trop petit, ou hors de l\'image');
        }

        var frameBox = Math.max(0, Math.min(total - 1, sourceFrame(layer, comp.time, fps)));
        var first = sourceFrame(layer, layer.inPoint, fps);
        var last = sourceFrame(layer, layer.outPoint - comp.frameDuration, fps);
        var range = frameRange(Math.max(0, first), Math.min(total - 1, last), total);
        if (frameBox < range[0] || frameBox > range[1]) {
            return warn(mode === 'cadre'
                ? 'La tête de lecture est hors du calque : place-la sur l\'image où tu as tracé le masque'
                : 'La tête de lecture est hors du calque : place-la sur une image où l\'objet se voit bien');
        }

        if (!app.project.file) return warn('Enregistre d\'abord le projet dans son dossier (à côté de 02_RESSOURCES)');
        var root = projectRoot(app.project.file.parent.fsName,
            function (p) { var f = new Folder(p).parent; return f ? f.fsName : null; },
            function (p) { return new Folder(p + '/02_RESSOURCES').exists; });
        if (!root) return warn('Dossier 02_RESSOURCES introuvable au-dessus du projet : les résultats n\'ont pas où aller');

        var rush = rushName(item.name);
        var objet = objectName(picked ? picked.mask.name : '', args.objet);
        var job = {
            mode: mode,
            dossier: root + '/02_RESSOURCES/04_VFX/' + rush,
            sourceId: item.id,
            remplacer: { compId: comp.id, layerId: ae.layerId(layer), masque: picked ? picked.index : null },
            travail: {
                source: item.mainSource.file.fsName,
                sequence: isSequence(item.mainSource.file.name, item.mainSource.isStill),
                images_source: total,
                cadence: fps,
                largeur: item.width,
                hauteur: item.height,
                debut: range[0],
                fin: range[1],
                image_boite: frameBox,
                boite: box,
                rush: rush,
                objet: objet
            }
        };
        var n = range[1] - range[0] + 1;
        return {
            job: job, report: null,
            status: status('« ' + objet + ' » dans ' + rush + ' : ' + S.plural(n, 'image', 'images') +
                ' (' + range[0] + ' à ' + range[1] + '), ' +
                (mode === 'cadre' ? 'cadre sur l\'image ' + frameBox : 'cherché à partir de l\'image ' + frameBox), 'info')
        };
    }

    function importer(args) {
        if (!args || !args.scripts || !args.manifeste) return error('Import : manifeste ou scripts manquants');
        var script = new File(args.scripts + '/after/importer_vfx.jsx');
        if (!script.exists) return error('Script d\'import introuvable : ' + script.fsName);
        var report = null;
        ae.undo('Simi-ni : roto', function () {
            $.evalFile(script);
            report = $.global.SIMI_importerVFX(args.manifeste, { sourceId: args.sourceId, remplacer: args.remplacer });
        });
        return { job: null, report: report, status: status('Roto importé : un seul Ctrl+Z pour l\'annuler', 'ok') };
    }

    var api = {
        init: function (args) {
            return { job: null, report: null, status: status(args && args.parTexte ? MSG_START_SAM3 : MSG_START, 'info') };
        },
        inspect: function (args) { return inspect(args); },
        importer: importer
    };
    api._core = {
        boxFromPoints: boxFromPoints, rushName: rushName, objectName: objectName, promptMode: promptMode, isSequence: isSequence,
        projectRoot: projectRoot, frameRange: frameRange, MARGE: MARGE
    };

    S.registerTool('vfx', api);
})();
