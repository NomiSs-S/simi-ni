/*
 * ============================================================================
 *  Import PSD  -  outil hôte SIMING (ExtendScript, ES3)
 * ============================================================================
 *
 *  Importe des fichiers Photoshop en compositions After Effects. Cette partie : le dossier
 *  des PSD et la liste de ses fichiers.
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
        findAssetFolder: findAssetFolder
    };

    S.registerTool('psdimport', api);

})();
