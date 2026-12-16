/*
 * ============================================================================
 *  Rendu  -  cœur hôte Simi-ni (ExtendScript, ES3)
 * ============================================================================
 *
 *  Rend une composition par la file de rendu d'After Effects, sans jamais écraser
 *  un fichier (KIABI_84_CDC-03, 15/12/2026 : la V2 a remplacé la V1 sous le même
 *  nom, aerender a planté, une V1 noire est partie, environ 1 h 40 perdue).
 *  En deux temps, appelés par Claude Code (render_comp), jamais par une vue :
 *  - prepare : vérifie le chemin (complet, dossier présent, fichier absent ; sinon
 *    le nom libre suivant), ajoute la comp à la file (zone de travail par défaut,
 *    modèle de sortie facultatif) et décoche le temps du rendu les autres éléments prêts ;
 *  - run : lance la file (After Effects est occupé jusqu'à la fin), remet les autres
 *    éléments comme ils étaient, et dit si le fichier est là et non vide.
 *  Le cœur (api._core) est pur : noms de fichiers et versions.
 *  Contraintes : ES3, UTF-8 avec BOM.
 * ============================================================================
 */
(function () {

    var S  = $.global.SIMINI;
    var ae = S.ae;

    var MAX_TRIES = 999;   // versions essayées au plus pour trouver un nom libre

    var core = {};

    function hasValue(v) { return v !== undefined && v !== null && v !== ''; }

    function pad(n, width) {
        var s = String(n);
        while (s.length < width) s = '0' + s;
        return s;
    }

    /** Chemin complet : « C:\… », « \\serveur\… » ou « /… ». */
    core.isAbsolute = function (p) {
        return /^([A-Za-z]:[\\\/]|\\\\|\/)/.test(String(p));
    };

    /** { dir, sep, base, ext } d'un chemin ; ext avec son point (« .mp4 »), '' s'il n'y en a pas. */
    core.split = function (p) {
        p = String(p);
        var cut = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'));
        var dir = cut >= 0 ? p.substring(0, cut) : '';
        var sep = cut >= 0 ? p.charAt(cut) : '/';
        var name = cut >= 0 ? p.substring(cut + 1) : p;
        var dot = name.lastIndexOf('.');
        if (dot <= 0) return { dir: dir, sep: sep, base: name, ext: '' };
        return { dir: dir, sep: sep, base: name.substring(0, dot), ext: name.substring(dot) };
    };

    /** Premier chemin libre à partir de p : p lui-même, sinon la version suivante
     *  (« KIA_V01_9-16 » → « KIA_V02_9-16 », sans version → « _V02 » à la fin). exists(chemin) dit si un fichier est là. */
    core.nextFree = function (p, exists) {
        if (!exists(p)) return p;
        var parts = core.split(p);
        // La dernière version du nom (« KIA_V01_9-16 » : V01), sinon « _V02 » à la fin
        var m = /^(.*(?:^|[_ \-]))[Vv](\d+)((?:[_ \-].*)?)$/.exec(parts.base);
        var prefix = m ? m[1] : parts.base + '_';
        var suffix = m ? m[3] : '';
        var n = m ? parseInt(m[2], 10) : 1;
        var width = m ? Math.max(2, m[2].length) : 2;
        for (var i = 0; i < MAX_TRIES; i++) {
            n++;
            var candidate = parts.dir + parts.sep + prefix + 'V' + pad(n, width) + suffix + parts.ext;
            if (!exists(candidate)) return candidate;
        }
        return null;
    };

    function fileExists(p) { return new File(p).exists; }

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

    function statusName(status) {
        var names = ['DONE', 'ERR_STOPPED', 'USER_STOPPED', 'QUEUED', 'RENDERING', 'UNQUEUED', 'WILL_CONTINUE', 'NEEDS_OUTPUT'];
        for (var i = 0; i < names.length; i++) {
            if (typeof RQItemStatus !== 'undefined' && RQItemStatus[names[i]] === status) return names[i];
        }
        return String(status);
    }

    function round3(x) { return Math.round(x * 1000) / 1000; }

    // Rendu préparé, en attente de run : { index, others, file, compId }
    var pending = null;

    /** Ajoute la comp à la file de rendu ; rien n'est rendu. */
    function prepare(args) {
        args = args || {};
        var comp = compOf(args);
        var file = String(args.file || '');
        if (!core.isAbsolute(file)) throw new Error('file : donne le chemin complet du fichier à écrire, extension comprise (ex. E:\\SIMON_PRO\\CLIENT\\PROJET\\05_EXPORTS\\PROJET_V01_9-16.mp4)');
        var parts = core.split(file);
        if (!parts.ext) throw new Error('file : extension manquante (.mp4, .mov…) : ' + file);
        if (!new Folder(parts.dir).exists) throw new Error('Dossier absent : ' + parts.dir + '. Choisis un dossier qui existe (rien n\'a été ajouté à la file).');
        if (fileExists(file)) {
            var free = core.nextFree(file, fileExists);
            throw new Error('Le fichier existe déjà : ' + file + '. Un rendu n\'écrase jamais une version' +
                (free ? ' : prends ' + free + '.' : '.') + ' Rien n\'a été ajouté à la file.');
        }
        var rq = app.project.renderQueue;
        if (rq.rendering) throw new Error('After Effects rend déjà : attends la fin du rendu en cours.');
        var template = hasValue(args.template) ? String(args.template) : '';

        return ae.undo('Claude : rendu de « ' + comp.name + ' »', function () {
            var item = rq.items.add(comp);
            var index = rq.numItems;
            var om = item.outputModule(1);
            if (template) {
                try {
                    om.applyTemplate(template);
                } catch (e) {
                    var known = [];
                    try { for (var t = 0; t < om.templates.length; t++) known.push(om.templates[t]); } catch (e2) { /* liste illisible */ }
                    item.remove();
                    throw new Error('Modèle de sortie inconnu : « ' + template + ' ». Modèles : ' + known.join(', ') + '. Rien n\'a été ajouté à la file.');
                }
            }
            var start = 0, duration = comp.duration;
            if (args.workArea !== false) {
                start = comp.workAreaStart;
                duration = comp.workAreaDuration;
                item.timeSpanStart = start;
                item.timeSpanDuration = duration;
            }
            om.file = new File(file);
            // Un modèle peut imposer son extension : le fichier écrit est celui que dit la file
            var written = om.file ? om.file.fsName : file;
            if (written !== file && fileExists(written)) {
                item.remove();
                throw new Error('Le modèle écrit ' + written + ', qui existe déjà. Un rendu n\'écrase jamais une version : change le nom. Rien n\'a été ajouté à la file.');
            }
            var others = [];
            for (var i = 1; i <= rq.numItems; i++) {
                if (i === index) continue;
                var it = rq.item(i);
                if (it.status === RQItemStatus.QUEUED) {
                    it.render = false;
                    others.push(i);
                }
            }
            pending = { index: index, others: others, file: written, compId: comp.id };
            var fps = comp.frameDuration > 0 ? 1 / comp.frameDuration : 0;
            return {
                index: index,
                file: written,
                comp: { id: comp.id, name: comp.name, width: comp.width, height: comp.height },
                start: round3(start),
                duration: round3(duration),
                frameRate: round3(fps),
                frames: Math.round(duration * fps),
                template: template || null,
                othersPaused: others.length
            };
        });
    }

    /** Lance la file : bloque After Effects jusqu'à la fin du rendu. */
    function run(args) {
        var p = pending;
        if (!p || !args || Number(args.index) !== p.index) throw new Error('Aucun rendu préparé sous ce numéro : relance render_comp.');
        pending = null;
        var rq = app.project.renderQueue;
        var item = rq.item(p.index);
        var started = new Date().getTime();
        var error = null;
        try {
            rq.render();
        } catch (e) {
            error = String((e && e.message) || e);
        }
        var seconds = (new Date().getTime() - started) / 1000;
        var status = item ? item.status : null;
        for (var i = 0; i < p.others.length; i++) {
            try { rq.item(p.others[i]).render = true; } catch (e3) { /* élément retiré pendant le rendu */ }
        }
        var f = new File(p.file);
        var bytes = f.exists ? f.length : 0;
        var done = typeof RQItemStatus !== 'undefined' && status === RQItemStatus.DONE;
        return {
            ok: !error && done && bytes > 0,
            status: statusName(status),
            error: error,
            file: p.file,
            bytes: bytes,
            seconds: Math.round(seconds * 10) / 10,
            othersRestored: p.others.length
        };
    }

    var api = { prepare: prepare, run: run };
    api._core = core;

    S.registerTool('render', api);

})();
