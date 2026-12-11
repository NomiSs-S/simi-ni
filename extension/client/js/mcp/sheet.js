/*
 * Simi-ni : planche d'images de Claude Code (outil capture_sheet) et marges de sécurité.
 * Fonctions pures de plan et de nommage, plus le dessin par le canevas du document
 * (comme mcp.shrinkPng, js/mcp/service.js). Le runner de l'outil est dans protocol.js.
 *
 *   mcp.sheetTimes(args, comp)          instants à rendre (times, sinon count répartis de from à to)
 *   mcp.sheetPlan(views, opts)          vues -> images : [{ width, height, cells: [{ view, index, x, y, w, h, labelY }] }]
 *   mcp.safeRect(w, h, pct)             rectangle de la marge à pct par côté
 *   mcp.drawMargins(g, x, y, w, h)      trace la marge des actions (5 %) et celle des titres (10 %)
 *   mcp.drawSheet(doc, plan, images, o) Promise([{ data, mimeType, width, height }]) : une image par planche
 *   mcp.capturesDir(path, fs, projet)   dossier 00_DOCUMENTS/IA/captures du projet, ou null
 *   mcp.saveName(name)                  nom de fichier sûr pour saveTo, ou null
 *   mcp.writeUnique(fs, path, dir, base, ext, data, encoding)   écrit sans jamais remplacer un fichier
 */
(function (global) {
    'use strict';

    const SIMINI = global.SIMINI = global.SIMINI || {};
    const mcp = SIMINI.mcp = SIMINI.mcp || {};

    mcp.SHEET_MAX_TIMES = 24;       // instants d'une planche (au-delà : erreur, jamais de troncature muette)
    mcp.SHEET_DEFAULT_COUNT = 6;
    mcp.SHEET_GAP = 12;             // écart entre deux vues, en px
    mcp.SHEET_LABEL = 28;           // bande d'étiquette sous chaque vue, en px
    mcp.SHEET_BACKGROUND = '#1e1e1e';
    /** Marges de sécurité tracées : part de la largeur et de la hauteur, par côté. */
    mcp.MARGINS = [
        { pct: 0.05, color: '#00e5ff', name: 'actions' },
        { pct: 0.10, color: '#ffd400', name: 'titres' },
    ];

    const finite = (v) => typeof v === 'number' && Number.isFinite(v);
    const round3 = (v) => Math.round(v * 1000) / 1000;
    const round2 = (v) => Math.round(v * 100) / 100;

    // --- Instants ----------------------------------------------------------------

    /** Instants d'une planche. args.times (triés, sans doublon, 24 au plus) l'emporte ; sinon count instants
     *  (2 à 24, 6 par défaut) répartis de from à to, bornes comprises. Sans from ni to : la zone de travail de la
     *  comp si elle la donne, sinon toute la comp, jusqu'à sa dernière image (la durée elle-même est après la fin).
     *  comp : { duration, frameDuration?, workArea?: { start, duration } }. Lève une erreur claire sinon. */
    mcp.sheetTimes = function (args, comp) {
        const a = args || {};
        if (Array.isArray(a.times)) {
            if (!a.times.length) throw new Error('times est vide : donne au moins un instant, ou retire times');
            const list = a.times.map((t) => {
                if (!finite(t) || t < 0) throw new Error('times : « ' + String(t) + ' » n\'est pas un instant en secondes (nombre à partir de 0)');
                return t;
            });
            const sorted = Array.from(new Set(list)).sort((x, y) => x - y);
            if (sorted.length > mcp.SHEET_MAX_TIMES) {
                throw new Error('Trop d\'instants : ' + sorted.length + ' (' + mcp.SHEET_MAX_TIMES + ' au plus). Choisis-en moins, ou fais deux planches (from / to).');
            }
            return sorted;
        }
        const count = a.count === undefined || a.count === null ? mcp.SHEET_DEFAULT_COUNT : Math.round(Number(a.count));
        if (!Number.isFinite(count) || count < 2 || count > mcp.SHEET_MAX_TIMES) {
            throw new Error('count : de 2 à ' + mcp.SHEET_MAX_TIMES + ' instants (reçu : ' + String(a.count) + ')');
        }
        const wa = comp && comp.workArea && finite(comp.workArea.start) && finite(comp.workArea.duration) ? comp.workArea : null;
        const frame = comp && finite(comp.frameDuration) && comp.frameDuration > 0 ? comp.frameDuration : 0;
        const from = finite(a.from) ? a.from : (wa ? wa.start : 0);
        let to;
        if (finite(a.to)) {
            to = a.to;
            if (to < from) throw new Error('to (' + to + ') est avant from (' + from + ')');
        } else {
            const end = wa ? wa.start + wa.duration : (comp && finite(comp.duration) ? comp.duration : null);
            to = end === null ? from : Math.max(from, end - frame);
        }
        const out = [];
        for (let i = 0; i < count; i++) {
            const t = round3(from + (to - from) * i / (count - 1));
            if (!out.includes(t)) out.push(t);
        }
        return out;
    };

    // --- Plan de grille ----------------------------------------------------------

    /** Place les vues en images. views : [{ role: 'source' | 'target', time, w, h }].
     *  Avec source : une ligne par instant [source, cible], 3 lignes au plus par image.
     *  Sans source : 3 colonnes, 2 lignes au plus par image. Écart de 12 px, bande d'étiquette de 28 px sous
     *  chaque vue, grand côté de l'image <= opts.maxSize (mcp.CAPTURE_SIZE par défaut) ; une vue n'est jamais agrandie.
     *  Chaque cellule garde sa vue et son rang (index) dans la liste donnée. */
    mcp.sheetPlan = function (views, opts) {
        const list = Array.isArray(views) ? views : [];
        if (!list.length) return [];
        const maxSize = opts && finite(opts.maxSize) && opts.maxSize > 0 ? opts.maxSize : mcp.CAPTURE_SIZE;
        const GAP = mcp.SHEET_GAP, LABEL = mcp.SHEET_LABEL;
        const withSource = list.some((v) => v.role === 'source');
        const rows = [];
        if (withSource) {
            list.forEach((view, index) => {
                if (view.role === 'source' || !rows.length) rows.push([]);
                rows[rows.length - 1].push({ view, index });
            });
        } else {
            for (let i = 0; i < list.length; i += 3) rows.push(list.slice(i, i + 3).map((view, k) => ({ view, index: i + k })));
        }
        const perPage = withSource ? 3 : 2;
        const pages = [];
        for (let i = 0; i < rows.length; i += perPage) pages.push(rows.slice(i, i + perPage));

        // Même échelle pour toutes les images : la plus serrée des pages, jamais au-dessus de 1
        let scale = 1;
        for (const page of pages) {
            const cols = Math.max(...page.map((r) => r.length));
            let natural = 0;
            for (let c = 0; c < cols; c++) natural += Math.max(...page.map((r) => (r[c] ? r[c].view.w : 0)));
            const tall = page.reduce((sum, r) => sum + Math.max(...r.map((x) => x.view.h)), 0);
            const fixedW = (cols - 1) * GAP, fixedH = page.length * LABEL + (page.length - 1) * GAP;
            scale = Math.min(scale, (maxSize - fixedW) / natural, (maxSize - fixedH) / tall);
        }
        scale = Math.max(scale, 0.01);

        return pages.map((page) => {
            const cols = Math.max(...page.map((r) => r.length));
            const size = page.map((r) => r.map((x) => ({
                w: Math.max(1, Math.floor(x.view.w * scale)), h: Math.max(1, Math.floor(x.view.h * scale)),
            })));
            const colW = [];
            for (let c = 0; c < cols; c++) colW.push(Math.max(...size.map((r) => (r[c] ? r[c].w : 0))));
            const cells = [];
            let y = 0;
            page.forEach((r, ri) => {
                const rowH = Math.max(...size[ri].map((s) => s.h));
                r.forEach((item, c) => {
                    const { w, h } = size[ri][c];
                    cells.push({ view: item.view, index: item.index, x: colSum(colW, c, GAP), y, w, h, labelY: y + h });
                });
                y += rowH + LABEL + GAP;
            });
            return {
                width: colW.reduce((s, w) => s + w, 0) + (cols - 1) * GAP,
                height: y - GAP,
                cells,
            };
        });
    };

    /** Abscisse de la colonne c : largeurs des colonnes d'avant et écarts. */
    function colSum(colW, c, gap) {
        let x = 0;
        for (let i = 0; i < c; i++) x += colW[i] + gap;
        return x;
    }

    // --- Marges de sécurité ------------------------------------------------------

    /** Rectangle de la marge à pct par côté (part de la largeur et de la hauteur). */
    mcp.safeRect = function (w, h, pct) {
        const x = round2(w * pct), y = round2(h * pct);
        return { x, y, w: round2(w - 2 * x), h: round2(h - 2 * y) };
    };

    /** Trace les deux marges (actions à 5 % en cyan, titres à 10 % en jaune, trait de 2 px) sur la vue (x, y, w, h). */
    mcp.drawMargins = function (g, x, y, w, h) {
        g.lineWidth = 2;
        for (const m of mcp.MARGINS) {
            const r = mcp.safeRect(w, h, m.pct);
            g.strokeStyle = m.color;
            g.strokeRect(x + r.x, y + r.y, r.w, r.h);
        }
    };

    // --- Étiquettes --------------------------------------------------------------

    /** Nom du format d'après la taille : 16-9, 1-1, 4-5, 9-16, sinon « L×H ». */
    mcp.formatName = function (w, h) {
        const ratio = w / h;
        for (const [name, r] of [['16-9', 16 / 9], ['1-1', 1], ['4-5', 4 / 5], ['9-16', 9 / 16]]) {
            if (Math.abs(ratio - r) < 0.01) return name;
        }
        return w + '×' + h;
    };

    /** Secondes à la française : « 7,56 s » (deux décimales au plus, virgule). */
    mcp.secondsText = function (t) {
        return String(round2(t)).replace('.', ',') + ' s';
    };

    // --- Dessin ------------------------------------------------------------------

    function loadImage(doc, image) {
        return new Promise((resolve, reject) => {
            const img = new (doc.defaultView.Image)();
            img.onload = () => resolve(img);
            img.onerror = () => reject(new Error('image de la planche illisible'));
            img.src = 'data:' + (image.mimeType || 'image/png') + ';base64,' + image.data;
        });
    }

    /** Peint chaque planche du plan : fond, vues (images[cell.index] = { data, mimeType }), étiquette « 16-9 · 7,56 s »
     *  sous chacune et, si opts.margins, les marges de sécurité. opts.jpeg : JPEG au lieu de PNG (PNG trop lourd : JPEG).
     *  Rend une image par planche : { data (base64), mimeType, width, height }. */
    mcp.drawSheet = async function (doc, plan, images, opts) {
        const o = opts || {};
        const out = [];
        for (const page of plan) {
            const canvas = doc.createElement('canvas');
            canvas.width = page.width;
            canvas.height = page.height;
            const g = canvas.getContext('2d');
            if (!g) throw new Error('dessin de la planche impossible (pas de canevas)');
            g.fillStyle = mcp.SHEET_BACKGROUND;
            g.fillRect(0, 0, page.width, page.height);
            g.font = '12px sans-serif';
            g.textBaseline = 'middle';
            // Source et cible du même format : le format ne les distingue pas, l'étiquette dit leur rôle
            const formats = { source: {}, target: {} };
            for (const cell of page.cells) formats[cell.view.role === 'source' ? 'source' : 'target'][mcp.formatName(cell.view.w, cell.view.h)] = true;
            const byRole = Object.keys(formats.source).some((f) => formats.target[f]);
            for (const cell of page.cells) {
                const name = byRole ? (cell.view.role === 'source' ? 'source' : 'cible') : mcp.formatName(cell.view.w, cell.view.h);
                const img = await loadImage(doc, images[cell.index]);
                g.drawImage(img, cell.x, cell.y, cell.w, cell.h);
                if (o.margins) mcp.drawMargins(g, cell.x, cell.y, cell.w, cell.h);
                g.fillStyle = '#cccccc';
                g.fillText(name + ' · ' + mcp.secondsText(cell.view.time), cell.x, cell.labelY + mcp.SHEET_LABEL / 2, cell.w);
            }
            let url = o.jpeg ? canvas.toDataURL('image/jpeg', 0.9) : canvas.toDataURL('image/png');
            if (!o.jpeg && url.length > mcp.MAX_IMAGE_BYTES) url = canvas.toDataURL('image/jpeg', 0.85);
            out.push({ data: url.slice(url.indexOf(',') + 1), mimeType: url.slice(5, url.indexOf(';')), width: canvas.width, height: canvas.height });
        }
        return out;
    };

    // --- saveTo : nom et dossier -------------------------------------------------

    /** Nom de fichier accepté par saveTo : lettres, chiffres, point, tiret, tiret bas ; fini par .png ou .jpg ;
     *  jamais de dossier ni de « .. ». Sinon null. */
    mcp.saveName = function (name) {
        if (typeof name !== 'string') return null;
        return /^[A-Za-z0-9._-]+\.(png|jpg)$/.test(name) && !name.includes('..') ? name : null;
    };

    function isDir(fs, p) {
        try { return fs.statSync(p).isDirectory(); } catch (e) { return false; }
    }

    /** Dossier 00_DOCUMENTS/IA/captures du projet : cherché depuis le dossier du projet enregistré, en remontant
     *  d'au plus 3 niveaux ; créé si 00_DOCUMENTS/IA existe. Sinon (projet jamais enregistré, pas de 00_DOCUMENTS/IA) : null. */
    mcp.capturesDir = function (path, fs, projectPath) {
        if (typeof projectPath !== 'string' || !projectPath) return null;
        let dir = path.dirname(projectPath);
        for (let up = 0; up <= 3; up++) {
            const ia = path.join(dir, '00_DOCUMENTS', 'IA');
            if (isDir(fs, ia)) {
                const captures = path.join(ia, 'captures');
                if (!isDir(fs, captures)) {
                    try { fs.mkdirSync(captures); } catch (e) { return null; }
                }
                return captures;
            }
            const parent = path.dirname(dir);
            if (parent === dir) break;
            dir = parent;
        }
        return null;
    };

    /** Écrit base.ext dans dir, sans jamais remplacer un fichier : base-2.ext, base-3.ext… (écriture exclusive).
     *  data : texte avec encoding, ou Buffer. Rend le chemin écrit. */
    mcp.writeUnique = function (fs, path, dir, base, ext, data, encoding) {
        for (let n = 1; n < 1000; n++) {
            const file = path.join(dir, base + (n === 1 ? '' : '-' + n) + '.' + ext);
            try {
                fs.writeFileSync(file, data, { flag: 'wx', encoding: encoding || 'utf8' });
                return file;
            } catch (e) {
                if (!e || e.code !== 'EEXIST') throw e;
            }
        }
        throw new Error('trop de fichiers « ' + base + ' » dans ' + dir);
    };
})(window);
