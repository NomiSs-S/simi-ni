/*
 * ============================================================================
 *  Rendu  -  cœur hôte Simi-ni (ExtendScript, ES3)
 * ============================================================================
 *
 *  Rend une composition par la file de rendu d'After Effects. Le rendu s'écrit
 *  toujours sous un nom provisoire, et ne prend le sien qu'une fois fini et non vide :
 *  un rendu raté ne touche jamais au bon fichier (KIABI_84_CDC-03, 15/12/2026 : une V2
 *  ratée avait remplacé la V1, environ 1 h 40 perdue).
 *  Simon ne numérote pas ses exports, il écrase (28/12/2026) : overwrite remplace le
 *  fichier du même nom, mis de côté dans <projet>/00_DOCUMENTS/IA/avant (un seul, le
 *  dernier) ; redo le remplace sans le garder (le fichier en place est lui-même raté).
 *  Sans l'un des deux, un fichier qui existe est refusé.
 *  draft rend une copie de relecture, vite : sans flou de mouvement et en demi-résolution,
 *  par les réglages de l'élément de la file (la comp ne bouge pas). Elle ne va que dans
 *  00_DOCUMENTS : un brouillon ne peut pas prendre la place d'un export.
 *  En deux temps, appelés par Claude Code (render_comp), jamais par une vue :
 *  - prepare : vérifie le chemin (complet, dossier présent, fichier absent ou à
 *    remplacer), ajoute la comp à la file (zone de travail par défaut,
 *    modèle de sortie facultatif) et décoche le temps du rendu les autres éléments prêts ;
 *  - run : lance la file (After Effects est occupé jusqu'à la fin), remet les autres
 *    éléments comme ils étaient, et met le fichier rendu à sa place s'il est bon.
 *  Le cœur (api._core) est pur : noms de fichiers.
 *  Contraintes : ES3, UTF-8 avec BOM.
 * ============================================================================
 */
(function () {

    var S  = $.global.SIMINI;
    var ae = S.ae;

    var PARTIAL  = '_RENDU_EN_COURS';         // fin du nom provisoire
    var DOCS     = '00_DOCUMENTS';            // ce dossier marque la racine d'un projet de Simon
    var KEEP     = [DOCS, 'IA', 'avant'];     // l'export d'avant, un seul par fichier

    var core = {};

    function hasValue(v) { return v !== undefined && v !== null && v !== ''; }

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

    /** Le nom provisoire d'un rendu, à côté du vrai (« KIA_9-16.mp4 » → « KIA_9-16_RENDU_EN_COURS.mp4 »). */
    core.partialOf = function (p) {
        var parts = core.split(p);
        return parts.dir + parts.sep + parts.base + PARTIAL + parts.ext;
    };

    /** Où mettre de côté l'export d'avant : { root, folders, name }, ou null hors d'un projet de Simon.
     *  « <projet>/05_EXPORTS/FR/KIA.mp4 » → <projet>, [00_DOCUMENTS, IA, avant, FR], KIA.mp4.
     *  isFolder(chemin) dit si un dossier est là. */
    core.keepPlace = function (p, isFolder) {
        var parts = core.split(p);
        var dir = parts.dir, below = [];
        while (dir) {
            if (isFolder(dir + parts.sep + DOCS)) {
                // below[0] est le dossier des exports : seuls ses sous-dossiers comptent
                return { root: dir, sep: parts.sep, folders: KEEP.concat(below.slice(1)), name: parts.base + parts.ext };
            }
            var cut = Math.max(dir.lastIndexOf('/'), dir.lastIndexOf('\\'));
            if (cut < 0) return null;
            below.unshift(dir.substring(cut + 1));
            dir = dir.substring(0, cut);
        }
        return null;
    };

    /** Un brouillon reste dans les documents du projet. */
    core.isDraftPlace = function (p) {
        return new RegExp('[\\\\/]' + DOCS + '[\\\\/]', 'i').test(String(p));
    };

    /** La moitié de la taille est-elle paire ? Le H.264 refuse un côté impair (1080 × 1350 → 540 × 675). */
    core.canHalve = function (width, height) {
        return width % 4 === 0 && height % 4 === 0;
    };

    function fileExists(p) { return new File(p).exists; }

    function folderExists(p) { return new Folder(p).exists; }

    /** Copie le fichier en place dans « avant » (l'ancien « avant » est remplacé) ; rend le chemin
     *  de la copie, '' hors d'un projet de Simon. Lève si la copie ne se fait pas. */
    function keepPrevious(file) {
        var place = core.keepPlace(file, folderExists);
        if (!place) return '';
        var dir = place.root;
        for (var i = 0; i < place.folders.length; i++) {
            dir += place.sep + place.folders[i];
            var folder = new Folder(dir);
            if (!folder.exists) folder.create();
        }
        var kept = dir + place.sep + place.name;
        var source = new File(file);
        if (!source.copy(kept) || new File(kept).length !== source.length) throw new Error('copie impossible dans ' + dir);
        return kept;
    }

    /** Donne son vrai nom au rendu fini. { file, previous, warning } : le fichier à montrer, l'export
     *  d'avant mis de côté, et pourquoi le rendu a gardé son nom provisoire s'il le garde. */
    function putInPlace(p) {
        var previous = '';
        var target = new File(p.file);
        if (target.exists) {
            if (p.keep) {
                try {
                    previous = keepPrevious(p.file);
                } catch (e) {
                    return { file: p.partial, previous: null, warning: 'L\'export d\'avant n\'a pas pu être mis de côté (' + e.message + ') : il est resté en place, le nouveau rendu est à côté sous son nom provisoire.' };
                }
            }
            if (!target.remove()) {
                return { file: p.partial, previous: null, warning: 'Impossible de remplacer ' + p.file + ' (sûrement ouvert dans un lecteur) : le nouveau rendu est à côté sous son nom provisoire. Fais-le fermer, puis relance.' };
            }
        }
        var parts = core.split(p.file);
        if (!new File(p.partial).rename(parts.base + parts.ext)) {
            return { file: p.partial, previous: previous || null, warning: 'Le rendu n\'a pas pu prendre son nom : il est resté sous son nom provisoire.' };
        }
        return { file: p.file, previous: previous || null, warning: null };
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

    function statusName(status) {
        var names = ['DONE', 'ERR_STOPPED', 'USER_STOPPED', 'QUEUED', 'RENDERING', 'UNQUEUED', 'WILL_CONTINUE', 'NEEDS_OUTPUT'];
        for (var i = 0; i < names.length; i++) {
            if (typeof RQItemStatus !== 'undefined' && RQItemStatus[names[i]] === status) return names[i];
        }
        return String(status);
    }

    function round3(x) { return Math.round(x * 1000) / 1000; }

    /** Donne à un réglage de rendu la première valeur acceptée (le guide d'Adobe ne dit pas la forme
     *  de « Resolution ») ; rend la valeur relue, ou null si After les refuse toutes. */
    function setRenderSetting(item, key, values) {
        for (var i = 0; i < values.length; i++) {
            try { item.setSetting(key, values[i]); } catch (e) { continue; }
            try { return String(item.getSetting(key + '-str')); } catch (e2) { return 'posé, non relu'; }
        }
        return null;
    }

    /** Réglages d'un brouillon ; ceux qu'After refuse sont dits, le rendu part quand même (juste plus lent). */
    function applyDraft(item, comp) {
        var refused = [];
        var blur = setRenderSetting(item, 'Motion Blur', ['Off for All Layers', 0]);
        if (blur === null) refused.push('flou de mouvement');
        var resolution = 'Full';
        if (core.canHalve(comp.width, comp.height)) {
            resolution = setRenderSetting(item, 'Resolution', ['Half', { x: 2, y: 2 }, '{"x":2,"y":2}']);
            if (resolution === null) refused.push('demi-résolution');
        }
        return { motionBlur: blur, resolution: resolution, refused: refused };
    }

    // Rendu préparé, en attente de run : { index, others, file, compId }
    var pending = null;

    function existsMessage(file) {
        return 'Le fichier existe déjà : ' + file + '. Pour le remplacer, passe overwrite: true (l\'export d\'avant est mis de côté), ' +
            'ou redo: true si ce fichier est un rendu raté. Rien n\'a été ajouté à la file.';
    }

    /** Ajoute la comp à la file de rendu ; rien n'est rendu. */
    function prepare(args) {
        args = args || {};
        var comp = compOf(args);
        var file = String(args.file || '');
        if (!core.isAbsolute(file)) throw new Error('file : donne le chemin complet du fichier à écrire, extension comprise (ex. E:\\SIMON_PRO\\CLIENT\\PROJET\\05_EXPORTS\\PROJET_9-16.mp4)');
        var parts = core.split(file);
        if (!parts.ext) throw new Error('file : extension manquante (.mp4, .mov…) : ' + file);
        if (!new Folder(parts.dir).exists) throw new Error('Dossier absent : ' + parts.dir + '. Choisis un dossier qui existe (rien n\'a été ajouté à la file).');
        var draft = args.draft === true;
        if (draft && !core.isDraftPlace(file)) throw new Error('draft : une copie de relecture va dans les documents du projet (00_DOCUMENTS\\IA\\tmp\\relecture), jamais avec les exports : ' + file);
        var redo = args.redo === true || draft;   // un brouillon ne se garde pas de côté
        var replace = redo || args.overwrite === true;
        if (fileExists(file) && !replace) throw new Error(existsMessage(file));
        var rq = app.project.renderQueue;
        if (rq.rendering) throw new Error('After Effects rend déjà : attends la fin du rendu en cours.');
        var template = hasValue(args.template) ? String(args.template) : '';

        return ae.undo('Claude : rendu de « ' + comp.name + ' »', function () {
            var item = rq.items.add(comp);
            var index = rq.numItems;
            var draftSettings = draft ? applyDraft(item, comp) : null;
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
            om.file = new File(core.partialOf(file));
            // Un modèle peut imposer son extension : le fichier final prend celle que dit la file
            var partial = om.file ? om.file.fsName : core.partialOf(file);
            var written = parts.dir + parts.sep + parts.base + core.split(partial).ext;
            if (written !== file && fileExists(written) && !replace) {
                item.remove();
                throw new Error(existsMessage(written));
            }
            // Reste d'un rendu coupé
            if (fileExists(partial)) new File(partial).remove();
            var others = [];
            for (var i = 1; i <= rq.numItems; i++) {
                if (i === index) continue;
                var it = rq.item(i);
                if (it.status === RQItemStatus.QUEUED) {
                    it.render = false;
                    others.push(i);
                }
            }
            pending = { index: index, others: others, file: written, partial: partial, keep: !redo, compId: comp.id };
            var fps = comp.frameDuration > 0 ? 1 / comp.frameDuration : 0;
            return {
                index: index,
                file: written,
                partial: partial,
                replaces: fileExists(written),
                comp: { id: comp.id, name: comp.name, width: comp.width, height: comp.height },
                start: round3(start),
                duration: round3(duration),
                frameRate: round3(fps),
                frames: Math.round(duration * fps),
                template: template || null,
                draft: draftSettings,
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
        var f = new File(p.partial);
        var bytes = f.exists ? f.length : 0;
        var done = typeof RQItemStatus !== 'undefined' && status === RQItemStatus.DONE;
        var ok = !error && done && bytes > 0;
        var placed = { file: p.file, previous: null, warning: null };
        if (ok) placed = putInPlace(p);
        else if (f.exists) f.remove();   // un rendu raté ne laisse rien derrière lui
        return {
            ok: ok,
            status: statusName(status),
            error: error,
            file: placed.file,
            previous: placed.previous,
            warning: placed.warning,
            bytes: bytes,
            seconds: Math.round(seconds * 10) / 10,
            othersRestored: p.others.length
        };
    }

    var api = { prepare: prepare, run: run };
    api._core = core;

    S.registerTool('render', api);

})();
