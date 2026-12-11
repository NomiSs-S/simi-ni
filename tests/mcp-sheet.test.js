'use strict';
/* Claude Code, planche d'images (js/mcp/sheet.js, outil capture_sheet de protocol.js, marges de capture_frame) :
 * plan de grille, instants, marges, nom et dossier de saveTo, runner sur un faux cœur hôte, câblage du service.
 * Le dessin passe par un faux canevas (jsdom n'en a pas) qui note ce qu'on lui demande. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { EXT, CLIENT, scene, loadHost, makeDom, hostEvalScript } = require('./helpers');

const SCRIPTS = ['js/simini.js', 'js/bridge.js', 'js/mcp/server.js', 'js/mcp/protocol.js', 'js/mcp/sheet.js', 'js/mcp/service.js'];

/** PNG complet w × h (pixels gris). */
function makePng(w, h) {
    const chunk = (type, data) => {
        const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
        const td = Buffer.concat([Buffer.from(type, 'latin1'), data]);
        const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td) >>> 0);
        return Buffer.concat([len, td, crc]);
    };
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 0;
    const raw = Buffer.alloc((w + 1) * h, 0x80);
    for (let y = 0; y < h; y++) raw[y * (w + 1)] = 0;
    return Buffer.concat([Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]),
        chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** n instants avec source : [source 16:9, cible 1:1] par instant. */
function pairs(n) {
    const v = [];
    for (let i = 0; i < n; i++) v.push({ role: 'source', time: i, w: 1920, h: 1080 }, { role: 'target', time: i, w: 1080, h: 1080 });
    return v;
}

/** n vues sans source (comp 16:9). */
function singles(n) {
    const v = [];
    for (let i = 0; i < n; i++) v.push({ role: 'target', time: i, w: 1920, h: 1080 });
    return v;
}

/** Faux canevas et fausses images : ce que le dessin demande est noté dans canvas.ops. */
function canvasKit() {
    const canvases = [];
    class FakeImage {
        constructor() { this.width = 64; this.height = 36; }
        set src(v) { this.loaded = v; setTimeout(() => { if (this.onload) this.onload(); }, 0); }
    }
    function createCanvas() {
        const ops = [];
        const g = {
            fillStyle: '', strokeStyle: '', lineWidth: 0, font: '', textBaseline: '',
            fillRect(...a) { ops.push({ op: 'fillRect', style: this.fillStyle, a }); },
            strokeRect(...a) { ops.push({ op: 'strokeRect', style: this.strokeStyle, lineWidth: this.lineWidth, a }); },
            drawImage(img, ...a) { ops.push({ op: 'drawImage', a, src: img.loaded }); },
            fillText(text, ...a) { ops.push({ op: 'fillText', text, a }); },
        };
        const c = {
            ops, width: 0, height: 0,
            getContext: () => g,
            toDataURL: (type) => 'data:' + (type || 'image/png') + ';base64,' + Buffer.from(c.width + 'x' + c.height).toString('base64'),
        };
        canvases.push(c);
        return c;
    }
    const doc = { canvases, defaultView: { Image: FakeImage }, createElement: (tag) => { assert.strictEqual(tag, 'canvas'); return createCanvas(); } };
    return { doc, canvases, FakeImage, createCanvas };
}

const tmpDirs = [];
function tmpDir() {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'simini-sheet-'));
    tmpDirs.push(d);
    return d;
}
function cleanTmp() {
    while (tmpDirs.length) fs.rmSync(tmpDirs.pop(), { recursive: true, force: true });
}
function withTmp(fn) {
    return async () => { try { await fn(); } finally { cleanTmp(); } };
}

/** Projet de test : <racine>/00_DOCUMENTS/IA (si ia) et <racine>/03_PROJET/film.aep. */
function projectTree(ia) {
    const root = tmpDir();
    fs.mkdirSync(path.join(root, '03_PROJET'), { recursive: true });
    if (ia) fs.mkdirSync(path.join(root, '00_DOCUMENTS', 'IA'), { recursive: true });
    return { root, project: path.join(root, '03_PROJET', 'film.aep'), captures: path.join(root, '00_DOCUMENTS', 'IA', 'captures') };
}

/** Gestionnaire avec faux cœur hôte (comp, context, frame) et faux canevas. opts : { projectPath, failAt }. */
function rig(opts) {
    const o = opts || {};
    const win = makeDom(SCRIPTS);
    const mcp = win.SIMINI.mcp;
    const kit = canvasKit();
    const frames = tmpDir();
    const wide = { id: 10, name: 'Film 16-9', width: 1920, height: 1080, duration: 10, frameDuration: 0.04, workArea: { start: 2, duration: 4 } };
    const square = { id: 20, name: 'Film 1-1', width: 1080, height: 1080, duration: 10, frameDuration: 0.04, workArea: { start: 0, duration: 10 } };
    const comps = { 10: wide, 20: square };
    const calls = [];
    const problems = [];
    const files = [];
    const call = async (tool, fn, args) => {
        calls.push({ tool, fn, args: JSON.parse(JSON.stringify(args)) });
        if (tool !== 'mcp') throw new Error('Fonction inconnue : ' + tool + '.' + fn);
        if (fn === 'comp') {
            const c = comps[args.compId === undefined ? 10 : args.compId];
            if (!c) throw new Error('Composition introuvable : ' + args.compId);
            return c;
        }
        if (fn === 'context') return { project: { path: o.projectPath === undefined ? null : o.projectPath } };
        if (fn === 'frame') {
            // Le cœur hôte efface la frame précédente : elle doit déjà être lue et retirée
            if (files.length && fs.existsSync(files[files.length - 1])) problems.push('frame précédente encore là avant ' + JSON.stringify(args));
            if (o.failAt === files.length + 1) throw new Error('Rendu impossible : écriture refusée');
            const file = path.join(frames, 'frame-' + files.length + '.png');
            fs.writeFileSync(file, makePng(64, 36));
            files.push(file);
            const c = comps[args.compId];
            return { path: file, comp: { id: c.id, name: c.name, width: c.width, height: c.height }, time: args.time, frame: Math.round(args.time * 25) };
        }
        throw new Error('Fonction inconnue : ' + tool + '.' + fn);
    };
    const handle = mcp.createHandler({ call, version: '9.9.9', env: { fs, path, doc: kit.doc } });
    let id = 0;
    const tool = async (name, args) => (await handle({ jsonrpc: '2.0', id: ++id, method: 'tools/call', params: { name, arguments: args } })).result;
    const frameCalls = () => calls.filter((c) => c.fn === 'frame');
    return { win, mcp, kit, tool, calls, frameCalls, problems, files, handle };
}

module.exports = function (test) {
    // ------------------------------------------------------------------------
    //  Instants
    // ------------------------------------------------------------------------

    test('planche : sheetTimes répartit count instants de from à to, bornes comprises', () => {
        const { SIMINI } = makeDom(SCRIPTS);
        const mcp = SIMINI.mcp;
        assert.deepEqual(mcp.sheetTimes({ from: 6, to: 8, count: 3 }), [6, 7, 8]);
        assert.deepEqual(mcp.sheetTimes({ from: 0, to: 1, count: 5 }), [0, 0.25, 0.5, 0.75, 1]);
        assert.strictEqual(mcp.sheetTimes({ from: 0, to: 10 }).length, 6, '6 instants par défaut');
        assert.deepEqual(mcp.sheetTimes({ from: 0, to: 1, count: 3 }).map((t) => t * 3), [0, 1.5, 3], 'arrondis au millième');
        assert.deepEqual(mcp.sheetTimes({ from: 0, to: 1, count: 4 }), [0, 0.333, 0.667, 1]);
    });

    test('planche : sheetTimes, times donnés triés et sans doublon, au plus 24, sinon erreur claire', () => {
        const { SIMINI } = makeDom(SCRIPTS);
        const mcp = SIMINI.mcp;
        assert.deepEqual(mcp.sheetTimes({ times: [3, 1, 2, 1, 3.5], count: 9, from: 0, to: 99 }), [1, 2, 3, 3.5], 'times l\'emporte, tel quel');
        const many = []; for (let i = 0; i < 24; i++) many.push(i);
        assert.strictEqual(mcp.sheetTimes({ times: many }).length, 24);
        many.push(24);
        assert.throws(() => mcp.sheetTimes({ times: many }), /Trop d'instants : 25 \(24 au plus\)/);
        assert.throws(() => mcp.sheetTimes({ times: [] }), /times est vide/);
        assert.throws(() => mcp.sheetTimes({ times: [1, 'a'] }), /times/);
        assert.throws(() => mcp.sheetTimes({ times: [-1] }), /times/);
        assert.throws(() => mcp.sheetTimes({ from: 0, to: 5, count: 25 }), /count/);
        assert.throws(() => mcp.sheetTimes({ from: 0, to: 5, count: 1 }), /count/);
        assert.throws(() => mcp.sheetTimes({ from: 5, to: 2 }), /to.*from/);
    });

    test('planche : sheetTimes sans from ni to, zone de travail de la comp, sinon toute la comp, jusqu\'à sa dernière image', () => {
        const { SIMINI } = makeDom(SCRIPTS);
        const mcp = SIMINI.mcp;
        const comp = { duration: 10, frameDuration: 0.04, workArea: { start: 2, duration: 4 } };
        const t = mcp.sheetTimes({ count: 3 }, comp);
        assert.deepEqual(t, [2, 3.98, 5.96], 'zone de travail 2 à 6 s, dernière image à 5,96 s (6 s est après la fin)');
        assert.deepEqual(mcp.sheetTimes({ count: 3 }, { duration: 10, frameDuration: 0.04 }), [0, 4.98, 9.96], 'sans zone de travail : toute la comp');
        assert.deepEqual(mcp.sheetTimes({ from: 1, count: 2 }, comp), [1, 5.96], 'from seul : to vient de la zone de travail');
        assert.deepEqual(mcp.sheetTimes({ count: 2, to: 9 }, comp), [2, 9], 'to seul : from vient de la zone de travail');
    });

    // ------------------------------------------------------------------------
    //  Plan de grille
    // ------------------------------------------------------------------------

    test('planche : sheetPlan avec source, une ligne par instant [source, cible], 3 lignes au plus par image', () => {
        const { SIMINI } = makeDom(SCRIPTS);
        const mcp = SIMINI.mcp;
        const plan = mcp.sheetPlan(pairs(4), { maxSize: 1568 });
        assert.strictEqual(plan.length, 2);
        assert.strictEqual(plan[0].cells.length, 6);
        assert.strictEqual(plan[1].cells.length, 2);
        assert.ok(Math.max(plan[0].width, plan[0].height) <= 1568);
        for (const page of plan) assert.ok(Math.max(page.width, page.height) <= 1568);
        const first = plan[0].cells;
        assert.deepEqual(first.map((c) => c.view.role), ['source', 'target', 'source', 'target', 'source', 'target']);
        assert.strictEqual(first[0].y, first[1].y, 'source et cible sur la même ligne');
        assert.strictEqual(first[2].y > first[0].y, true);
        assert.strictEqual(first[1].x, first[0].x + first[0].w + 12, 'écart de 12 px');
        assert.strictEqual(first[2].y, first[0].y + Math.max(first[0].h, first[1].h) + 28 + 12, 'bande d\'étiquette de 28 px, puis écart de 12 px');
        assert.strictEqual(first[0].labelY, first[0].y + first[0].h, 'étiquette juste sous la vue');
        assert.deepEqual(first.map((c) => c.index), [0, 1, 2, 3, 4, 5], 'index de la vue dans la liste donnée');
        assert.deepEqual(plan[1].cells.map((c) => c.index), [6, 7]);
        // proportions des vues gardées
        assert.ok(Math.abs(first[0].w / first[0].h - 1920 / 1080) < 0.02);
        assert.ok(Math.abs(first[1].w / first[1].h - 1) < 0.02);
    });

    test('planche : sheetPlan sans source, 3 colonnes, 2 lignes au plus par image (7 vues : 6 + 1)', () => {
        const { SIMINI } = makeDom(SCRIPTS);
        const mcp = SIMINI.mcp;
        const plan = mcp.sheetPlan(singles(7), { maxSize: 1568 });
        assert.deepEqual(plan.map((p) => p.cells.length), [6, 1]);
        const xs = plan[0].cells.map((c) => c.x);
        assert.strictEqual(new Set(xs).size, 3, 'trois colonnes');
        assert.deepEqual(plan[0].cells.map((c) => c.y === plan[0].cells[0].y), [true, true, true, false, false, false], 'deux lignes');
        assert.strictEqual(plan[1].cells[0].x, 0);
        assert.deepEqual(mcp.sheetPlan(singles(2), {}).map((p) => p.cells.length), [2], 'moins de 3 vues : autant de colonnes');
        assert.deepEqual(mcp.sheetPlan([], {}), []);
    });

    test('planche : sheetPlan, aucune cellule ne se chevauche et tout reste dans l\'image, taille bornée par maxSize', () => {
        const { SIMINI } = makeDom(SCRIPTS);
        const mcp = SIMINI.mcp;
        const cases = [[pairs(3), 1568], [pairs(5), 800], [singles(6), 1568], [singles(4), 300], [singles(6), 2048]];
        for (const [views, maxSize] of cases) {
            for (const page of mcp.sheetPlan(views, { maxSize })) {
                assert.ok(Math.max(page.width, page.height) <= maxSize, 'taille ' + page.width + 'x' + page.height + ' > ' + maxSize);
                const boxes = page.cells.map((c) => ({ x: c.x, y: c.y, r: c.x + c.w, b: c.y + c.h + 28 }));
                for (let i = 0; i < boxes.length; i++) {
                    assert.ok(boxes[i].x >= 0 && boxes[i].y >= 0 && boxes[i].r <= page.width && boxes[i].b <= page.height, 'dans l\'image');
                    for (let j = i + 1; j < boxes.length; j++) {
                        const apart = boxes[i].r <= boxes[j].x || boxes[j].r <= boxes[i].x || boxes[i].b <= boxes[j].y || boxes[j].b <= boxes[i].y;
                        assert.ok(apart, 'cellules ' + i + ' et ' + j + ' qui se chevauchent');
                    }
                }
            }
        }
        const small = mcp.sheetPlan([{ role: 'target', time: 0, w: 200, h: 100 }], {});
        assert.deepEqual([small[0].cells[0].w, small[0].cells[0].h], [200, 100], 'une petite comp n\'est pas agrandie');
        assert.strictEqual(mcp.sheetPlan(singles(1), {})[0].width <= mcp.CAPTURE_SIZE, true, 'maxSize par défaut : CAPTURE_SIZE');
    });

    // ------------------------------------------------------------------------
    //  Marges, nom de format, étiquettes, dessin
    // ------------------------------------------------------------------------

    test('planche : safeRect, la marge à pct par côté', () => {
        const { SIMINI } = makeDom(SCRIPTS);
        const mcp = SIMINI.mcp;
        assert.deepEqual(mcp.safeRect(1080, 1080, 0.05), { x: 54, y: 54, w: 972, h: 972 });
        assert.deepEqual(mcp.safeRect(1920, 1080, 0.1), { x: 192, y: 108, w: 1536, h: 864 }, 'part de la largeur et de la hauteur');
    });

    test('planche : nom du format tiré de la taille, secondes à la française', () => {
        const { SIMINI } = makeDom(SCRIPTS);
        const mcp = SIMINI.mcp;
        assert.deepEqual([[1920, 1080], [1080, 1080], [1080, 1350], [1080, 1920], [3840, 2160], [1000, 700]].map((s) => mcp.formatName(s[0], s[1])),
            ['16-9', '1-1', '4-5', '9-16', '16-9', '1000×700']);
        assert.deepEqual([7.56, 6, 0.5, 12.3456, 0].map((t) => mcp.secondsText(t)), ['7,56 s', '6 s', '0,5 s', '12,35 s', '0 s']);
    });

    test('planche : drawSheet peint le fond, les vues, les étiquettes « format · instant » et, si demandé, les deux marges', async () => {
        const { SIMINI } = makeDom(SCRIPTS);
        const mcp = SIMINI.mcp;
        const kit = canvasKit();
        const views = [{ role: 'source', time: 7.56, w: 1920, h: 1080 }, { role: 'target', time: 7.56, w: 1080, h: 1080 }];
        const plan = mcp.sheetPlan(views, { maxSize: 1568 });
        const images = [{ data: 'AAAA', mimeType: 'image/png' }, { data: 'BBBB', mimeType: 'image/png' }];
        const out = await mcp.drawSheet(kit.doc, plan, images, { margins: true });
        assert.strictEqual(out.length, 1);
        assert.deepEqual([out[0].mimeType, out[0].width, out[0].height], ['image/png', plan[0].width, plan[0].height]);
        assert.strictEqual(Buffer.from(out[0].data, 'base64').toString(), plan[0].width + 'x' + plan[0].height, 'données du canevas');
        const ops = kit.canvases[0].ops;
        assert.deepEqual(ops[0], { op: 'fillRect', style: '#1e1e1e', a: [0, 0, plan[0].width, plan[0].height] }, 'fond');
        const draws = ops.filter((x) => x.op === 'drawImage');
        assert.deepEqual(draws.map((d) => d.a), plan[0].cells.map((c) => [c.x, c.y, c.w, c.h]));
        assert.deepEqual(draws.map((d) => d.src), ['data:image/png;base64,AAAA', 'data:image/png;base64,BBBB'], 'chaque vue prend sa propre image');
        assert.deepEqual(ops.filter((x) => x.op === 'fillText').map((x) => x.text), ['16-9 · 7,56 s', '1-1 · 7,56 s']);
        const label = ops.find((x) => x.op === 'fillText');
        assert.strictEqual(label.a[0], plan[0].cells[0].x);
        assert.ok(label.a[1] > plan[0].cells[0].labelY && label.a[1] < plan[0].cells[0].labelY + 28, 'texte dans la bande d\'étiquette');
        const strokes = ops.filter((x) => x.op === 'strokeRect');
        assert.strictEqual(strokes.length, 4, 'deux marges par vue');
        const c0 = plan[0].cells[0];
        const r5 = mcp.safeRect(c0.w, c0.h, 0.05), r10 = mcp.safeRect(c0.w, c0.h, 0.1);
        assert.deepEqual(strokes[0], { op: 'strokeRect', style: '#00e5ff', lineWidth: 2, a: [c0.x + r5.x, c0.y + r5.y, r5.w, r5.h] }, 'actions à 5 % en cyan');
        assert.deepEqual(strokes[1], { op: 'strokeRect', style: '#ffd400', lineWidth: 2, a: [c0.x + r10.x, c0.y + r10.y, r10.w, r10.h] }, 'titres à 10 % en jaune');
        // sans marges : rien de tracé
        const bare = canvasKit();
        await mcp.drawSheet(bare.doc, plan, images, { margins: false });
        assert.strictEqual(bare.canvases[0].ops.filter((x) => x.op === 'strokeRect').length, 0);
        assert.strictEqual(bare.canvases[0].ops.filter((x) => x.op === 'drawImage').length, 2);
    });

    test('planche : source et cible du même format : l\'étiquette dit « source » / « cible » au lieu du format', async () => {
        const { SIMINI } = makeDom(SCRIPTS);
        const mcp = SIMINI.mcp;
        const kit = canvasKit();
        const views = [{ role: 'source', time: 2, w: 1080, h: 1080 }, { role: 'target', time: 2, w: 1080, h: 1080 }];
        const plan = mcp.sheetPlan(views, { maxSize: 1568 });
        await mcp.drawSheet(kit.doc, plan, [{ data: 'AAAA', mimeType: 'image/png' }, { data: 'BBBB', mimeType: 'image/png' }], { margins: false });
        assert.deepEqual(kit.canvases[0].ops.filter((x) => x.op === 'fillText').map((x) => x.text), ['source · 2 s', 'cible · 2 s']);
        const solo = canvasKit();                                           // sans source : le format, comme avant
        const one = mcp.sheetPlan([{ role: 'target', time: 2, w: 1080, h: 1080 }], { maxSize: 1568 });
        await mcp.drawSheet(solo.doc, one, [{ data: 'AAAA', mimeType: 'image/png' }], { margins: false });
        assert.deepEqual(solo.canvases[0].ops.filter((x) => x.op === 'fillText').map((x) => x.text), ['1-1 · 2 s']);
    });

    test('planche : drawSheet rend une image par planche, en JPEG si on le demande', async () => {
        const { SIMINI } = makeDom(SCRIPTS);
        const mcp = SIMINI.mcp;
        const kit = canvasKit();
        const plan = mcp.sheetPlan(pairs(4), { maxSize: 800 });
        const images = []; for (let i = 0; i < 8; i++) images.push({ data: 'AA', mimeType: 'image/png' });
        const out = await mcp.drawSheet(kit.doc, plan, images, { margins: false, jpeg: true });
        assert.strictEqual(out.length, 2);
        assert.deepEqual(out.map((s) => s.mimeType), ['image/jpeg', 'image/jpeg']);
        assert.deepEqual(kit.canvases.map((c) => c.ops.filter((x) => x.op === 'drawImage').length), [6, 2]);
        const noCanvas = { createElement: () => ({ getContext: () => null }), defaultView: {} };
        await assert.rejects(mcp.drawSheet(noCanvas, plan, images, {}), /canevas/);
    });

    // ------------------------------------------------------------------------
    //  saveTo : nom sûr, dossier des captures, jamais de remplacement
    // ------------------------------------------------------------------------

    test('planche : saveName accepte un nom simple en .png ou .jpg, refuse tout le reste', () => {
        const { SIMINI } = makeDom(SCRIPTS);
        const mcp = SIMINI.mcp;
        assert.strictEqual(mcp.saveName('scene-08.png'), 'scene-08.png');
        assert.strictEqual(mcp.saveName('Planche_1.v2.jpg'), 'Planche_1.v2.jpg');
        for (const bad of ['..\\x.png', 'C:\\x.png', 'a/b.png', 'x.jsx', '', '..png', 'a..b.png', '.png', 'x.PNG ', 'x.png\u0000', 'é.png', 'a b.png', null, undefined, 12]) {
            assert.strictEqual(mcp.saveName(bad), null, JSON.stringify(bad));
        }
    });

    test('planche : capturesDir remonte d\'au plus 3 niveaux jusqu\'à 00_DOCUMENTS/IA et crée captures', withTmp(() => {
        const { SIMINI } = makeDom(SCRIPTS);
        const mcp = SIMINI.mcp;
        const t = projectTree(true);
        assert.strictEqual(mcp.capturesDir(path, fs, t.project), t.captures);
        assert.ok(fs.statSync(t.captures).isDirectory(), 'dossier créé');
        assert.strictEqual(mcp.capturesDir(path, fs, t.project), t.captures, 'déjà là : le même');
        // projet rangé plus bas : 3 niveaux au-dessus, puis 4 (trop loin)
        const deep3 = path.join(t.root, 'a', 'b', 'c', 'film.aep');
        assert.strictEqual(mcp.capturesDir(path, fs, deep3), t.captures, 'le dossier du projet est à 3 niveaux sous la racine');
        const deep4 = path.join(t.root, 'a', 'b', 'c', 'd', 'film.aep');
        assert.strictEqual(mcp.capturesDir(path, fs, deep4), null, 'à 4 niveaux : on ne cherche pas si loin');
        // projet à la racine même
        assert.strictEqual(mcp.capturesDir(path, fs, path.join(t.root, 'film.aep')), t.captures);
        // sans 00_DOCUMENTS/IA : rien, et rien de créé
        const bare = projectTree(false);
        fs.mkdirSync(path.join(bare.root, '00_DOCUMENTS'));
        assert.strictEqual(mcp.capturesDir(path, fs, bare.project), null);
        assert.ok(!fs.existsSync(path.join(bare.root, '00_DOCUMENTS', 'IA')), 'ni IA ni captures créés');
        assert.strictEqual(mcp.capturesDir(path, fs, null), null, 'projet non enregistré');
        assert.strictEqual(mcp.capturesDir(path, fs, ''), null);
    }));

    test('planche : writeUnique n\'écrase jamais un fichier : suffixe -2, -3…', withTmp(() => {
        const { SIMINI } = makeDom(SCRIPTS);
        const mcp = SIMINI.mcp;
        const dir = tmpDir();
        const one = mcp.writeUnique(fs, path, dir, 'scene-08', 'png', 'PREMIER', 'utf8');
        assert.strictEqual(one, path.join(dir, 'scene-08.png'));
        const two = mcp.writeUnique(fs, path, dir, 'scene-08', 'png', 'DEUXIEME', 'utf8');
        const three = mcp.writeUnique(fs, path, dir, 'scene-08', 'png', 'TROISIEME', 'utf8');
        assert.deepEqual([path.basename(two), path.basename(three)], ['scene-08-2.png', 'scene-08-3.png']);
        assert.strictEqual(fs.readFileSync(one, 'utf8'), 'PREMIER', 'le premier est intact');
        assert.strictEqual(fs.readFileSync(two, 'utf8'), 'DEUXIEME');
        assert.strictEqual(path.basename(mcp.writeUnique(fs, path, dir, 'scene-08', 'jpg', 'X', 'utf8')), 'scene-08.jpg', 'autre extension : pas de conflit');
    }));

    // ------------------------------------------------------------------------
    //  Outil capture_sheet (runner)
    // ------------------------------------------------------------------------

    test('planche : capture_sheet est décrit, en lecture seule, juste après capture_frame', async () => {
        const { SIMINI } = makeDom(SCRIPTS);
        const names = SIMINI.mcp.TOOLS.map((t) => t.name);
        assert.strictEqual(names[names.indexOf('capture_frame') + 1], 'capture_sheet');
        assert.strictEqual(names[names.indexOf('capture_sheet') + 1], 'get_scenes');
        const def = SIMINI.mcp.TOOLS.find((t) => t.name === 'capture_sheet');
        assert.strictEqual(def.annotations.readOnlyHint, true);
        assert.ok(!def.host, 'runner côté panneau, pas un simple relais');
        assert.deepEqual(Object.keys(def.inputSchema.properties), ['compId', 'sourceCompId', 'times', 'from', 'to', 'count', 'margins', 'maxSize', 'saveTo', 'timeoutSeconds']);
        assert.strictEqual(def.inputSchema.properties.times.type, 'array');
        assert.strictEqual(def.inputSchema.properties.margins.type, 'boolean');
        assert.ok(/00_DOCUMENTS\/IA\/captures/.test(def.description) && /cyan/.test(def.description) && /jaune/.test(def.description), 'dit où saveTo écrit et la couleur des marges');
        const frame = SIMINI.mcp.TOOLS.find((t) => t.name === 'capture_frame');
        assert.strictEqual(frame.inputSchema.properties.margins.type, 'boolean', 'capture_frame a margins');
        const t = rig();
        const { tools } = (await t.handle({ jsonrpc: '2.0', id: 1, method: 'tools/list' })).result;
        assert.ok(!('host' in tools.find((x) => x.name === 'capture_sheet')));
        assert.strictEqual(tools.find((x) => x.name === 'capture_sheet').annotations.readOnlyHint, true);
    });

    test('planche : capture_sheet rend le texte JSON puis une image par planche, marges tracées par défaut', async () => {
        const t = rig();
        const r = await t.tool('capture_sheet', { times: [3, 1, 2], compId: 10 });
        assert.strictEqual(r.isError, undefined, r.content[0].text);
        assert.strictEqual(r.content.length, 2, 'texte + 1 image');
        const info = JSON.parse(r.content[0].text);
        assert.deepEqual(Object.keys(info), ['comp', 'source', 'images', 'saved']);
        assert.deepEqual(info.comp, { id: 10, name: 'Film 16-9', width: 1920, height: 1080 });
        assert.strictEqual(info.source, null);
        assert.deepEqual(info.saved, []);
        assert.deepEqual(info.images, [{ index: 1, views: [
            { role: 'target', time: 1, frame: 25 }, { role: 'target', time: 2, frame: 50 }, { role: 'target', time: 3, frame: 75 }] }]);
        assert.strictEqual(r.content[1].type, 'image');
        assert.strictEqual(r.content[1].mimeType, 'image/png');
        const ops = t.kit.canvases[0].ops;
        assert.strictEqual(ops.filter((x) => x.op === 'strokeRect').length, 6, 'marges par défaut : 2 par vue');
        assert.deepEqual(ops.filter((x) => x.op === 'fillText').map((x) => x.text), ['16-9 · 1 s', '16-9 · 2 s', '16-9 · 3 s']);
        assert.deepEqual(t.frameCalls().map((c) => c.args), [{ compId: 10, time: 1 }, { compId: 10, time: 2 }, { compId: 10, time: 3 }], 'instants triés');
        assert.deepEqual(t.problems, []);
        const off = rig();
        await off.tool('capture_sheet', { times: [1], margins: false });
        assert.strictEqual(off.kit.canvases[0].ops.filter((x) => x.op === 'strokeRect').length, 0, 'margins: false');
    });

    test('planche : capture_sheet sans times, count instants de la zone de travail ; sans compId, la comp active', async () => {
        const t = rig();
        const r = await t.tool('capture_sheet', { count: 3 });
        assert.strictEqual(r.isError, undefined, r.content[0].text);
        assert.deepEqual(t.frameCalls().map((c) => c.args.time), [2, 3.98, 5.96], 'zone de travail 2 à 6 s de la comp 10');
        assert.deepEqual(t.calls[0], { tool: 'mcp', fn: 'comp', args: { limit: 1 } }, 'comp active : compId absent');
        assert.strictEqual(JSON.parse(r.content[0].text).comp.id, 10);
        const six = rig();
        await six.tool('capture_sheet', {});
        assert.strictEqual(six.frameCalls().length, 6, '6 instants par défaut');
    });

    test('planche : capture_sheet avec source, les frames alternent source et cible, une à la fois, chacune lue et retirée avant la suivante', async () => {
        const t = rig();
        const r = await t.tool('capture_sheet', { compId: 20, sourceCompId: 10, times: [1, 2, 3, 4] });
        assert.strictEqual(r.isError, undefined, r.content[0].text);
        assert.deepEqual(t.frameCalls().map((c) => [c.args.compId, c.args.time]), [[10, 1], [20, 1], [10, 2], [20, 2], [10, 3], [20, 3], [10, 4], [20, 4]]);
        assert.deepEqual(t.problems, [], 'la frame précédente est retirée avant d\'en demander une autre');
        assert.ok(t.files.every((f) => !fs.existsSync(f)), 'aucune frame temporaire laissée');
        assert.strictEqual(r.content.length, 3, 'texte + 2 images (3 lignes au plus par image)');
        const info = JSON.parse(r.content[0].text);
        assert.deepEqual(info.source, { id: 10, name: 'Film 16-9', width: 1920, height: 1080 });
        assert.deepEqual(info.comp, { id: 20, name: 'Film 1-1', width: 1080, height: 1080 });
        assert.deepEqual(info.images.map((i) => [i.index, i.views.length]), [[1, 6], [2, 2]]);
        assert.deepEqual(info.images[0].views.slice(0, 2), [{ role: 'source', time: 1, frame: 25 }, { role: 'target', time: 1, frame: 25 }]);
        assert.deepEqual(t.kit.canvases[0].ops.filter((x) => x.op === 'fillText').slice(0, 2).map((x) => x.text), ['16-9 · 1 s', '1-1 · 1 s']);
    });

    test('planche : capture_sheet, 7 instants sans source font 2 images', async () => {
        const t = rig();
        const r = await t.tool('capture_sheet', { times: [0, 1, 2, 3, 4, 5, 6] });
        assert.strictEqual(r.content.length, 3);
        assert.deepEqual(JSON.parse(r.content[0].text).images.map((i) => i.views.length), [6, 1]);
    });

    test('planche : capture_sheet, plus de 24 instants : erreur claire, aucune frame rendue', async () => {
        const t = rig();
        const times = []; for (let i = 0; i < 30; i++) times.push(i / 4);
        const r = await t.tool('capture_sheet', { times });
        assert.strictEqual(r.isError, true);
        assert.ok(/Trop d'instants : 30 \(24 au plus\)/.test(r.content[0].text), r.content[0].text);
        assert.strictEqual(t.frameCalls().length, 0);
    });

    test('planche : capture_sheet, une frame qui échoue : erreur qui nomme l\'instant, ni demi-planche ni fichier', withTmp(async () => {
        const tree = projectTree(true);
        const t = rig({ projectPath: tree.project, failAt: 3 });
        const r = await t.tool('capture_sheet', { times: [1.5, 2, 7.56], saveTo: 'x.png' });
        assert.strictEqual(r.isError, true);
        assert.strictEqual(r.content.length, 1, 'pas d\'image');
        assert.ok(/7,56 s/.test(r.content[0].text) && /Rendu impossible/.test(r.content[0].text), r.content[0].text);
        assert.ok(/Aucune planche n'est renvoyée ni enregistrée/.test(r.content[0].text), 'dit que rien n\'est rendu ni enregistré');
        assert.deepEqual(fs.readdirSync(tree.captures), [], 'rien d\'écrit');
        // avec source : dit de quelle comp
        const s = rig({ failAt: 2 });
        const r2 = await s.tool('capture_sheet', { compId: 20, sourceCompId: 10, times: [1] });
        assert.strictEqual(r2.isError, true);
        assert.ok(/1 s/.test(r2.content[0].text) && /cible/.test(r2.content[0].text), r2.content[0].text);
        // une frame illisible (PNG jamais complet)
        const bad = rig();
        const orig = bad.win.SIMINI.mcp.waitForPng;
        bad.win.SIMINI.mcp.waitForPng = () => Promise.reject(new Error('Frame pas rendue en 30 s'));
        const r3 = await bad.tool('capture_sheet', { times: [4] });
        bad.win.SIMINI.mcp.waitForPng = orig;
        assert.strictEqual(r3.isError, true);
        assert.ok(/4 s/.test(r3.content[0].text) && /pas rendue/.test(r3.content[0].text), r3.content[0].text);
    }));

    test('planche : saveTo refusé (nom, projet non enregistré, dossier introuvable) : erreur, rien d\'écrit, aucune frame rendue', withTmp(async () => {
        const tree = projectTree(true);
        const t = rig({ projectPath: tree.project });
        for (const bad of ['..\\x.png', 'C:\\x.png', 'a/b.png', 'x.jsx', '', '../x.png']) {
            const r = await t.tool('capture_sheet', { times: [1, 2], saveTo: bad });
            assert.strictEqual(r.isError, true, JSON.stringify(bad));
            assert.ok(/saveTo/.test(r.content[0].text), r.content[0].text);
        }
        assert.strictEqual(t.frameCalls().length, 0, 'aucune image rendue');
        assert.ok(!fs.existsSync(tree.captures), 'ni dossier ni fichier créés');
        const unsaved = rig({ projectPath: null });
        const r1 = await unsaved.tool('capture_sheet', { times: [1], saveTo: 'ok.png' });
        assert.strictEqual(r1.isError, true);
        assert.ok(/pas enregistré/.test(r1.content[0].text), r1.content[0].text);
        assert.strictEqual(unsaved.frameCalls().length, 0);
        const lost = projectTree(false);
        const noDir = rig({ projectPath: lost.project });
        const r2 = await noDir.tool('capture_sheet', { times: [1], saveTo: 'ok.png' });
        assert.strictEqual(r2.isError, true);
        assert.ok(/00_DOCUMENTS\/IA\/captures/.test(r2.content[0].text), r2.content[0].text);
        assert.strictEqual(noDir.frameCalls().length, 0);
        assert.deepEqual(fs.readdirSync(lost.root).sort(), ['03_PROJET']);
        // une comp introuvable ne laisse rien d'écrit non plus
        const ghost = rig({ projectPath: tree.project });
        const r3 = await ghost.tool('capture_sheet', { compId: 99, times: [1], saveTo: 'ok.png' });
        assert.strictEqual(r3.isError, true);
        assert.ok(!fs.existsSync(path.join(tree.captures, 'ok.png')));
    }));

    test('planche : saveTo écrit nom.png dans captures, jamais par-dessus un fichier existant (nom-2.png)', withTmp(async () => {
        const tree = projectTree(true);
        fs.mkdirSync(tree.captures);
        fs.writeFileSync(path.join(tree.captures, 'scene-08.png'), 'PREMIER');
        const t = rig({ projectPath: tree.project });
        const r = await t.tool('capture_sheet', { times: [1, 2], saveTo: 'scene-08.png' });
        assert.strictEqual(r.isError, undefined, r.content[0].text);
        const info = JSON.parse(r.content[0].text);
        assert.deepEqual(info.saved, [path.join(tree.captures, 'scene-08-2.png')]);
        assert.strictEqual(fs.readFileSync(path.join(tree.captures, 'scene-08.png'), 'utf8'), 'PREMIER', 'le premier est intact');
        assert.strictEqual(fs.readFileSync(info.saved[0]).toString('base64'), r.content[1].data, 'le fichier est l\'image renvoyée');
        const again = await t.tool('capture_sheet', { times: [1], saveTo: 'scene-08.png' });
        assert.deepEqual(JSON.parse(again.content[0].text).saved, [path.join(tree.captures, 'scene-08-3.png')]);
        assert.deepEqual(fs.readdirSync(tree.captures).sort(), ['scene-08-2.png', 'scene-08-3.png', 'scene-08.png']);
        // l'ordre : nom contrôlé, puis contexte du projet, puis seulement les frames
        assert.deepEqual(t.calls.slice(0, 2).map((c) => c.fn), ['context', 'comp']);
    }));

    test('planche : saveTo avec plusieurs planches écrit nom-1.png, nom-2.png ; .jpg donne du JPEG', withTmp(async () => {
        const tree = projectTree(true);
        const t = rig({ projectPath: tree.project });
        const r = await t.tool('capture_sheet', { times: [0, 1, 2, 3, 4, 5, 6], saveTo: 'film.png' });
        const info = JSON.parse(r.content[0].text);
        assert.deepEqual(info.saved.map((p) => path.basename(p)), ['film-1.png', 'film-2.png']);
        assert.strictEqual(fs.readFileSync(info.saved[1]).toString('base64'), r.content[2].data);
        const j = rig({ projectPath: tree.project });
        const rj = await j.tool('capture_sheet', { times: [1], saveTo: 'film.jpg' });
        assert.strictEqual(rj.content[1].mimeType, 'image/jpeg');
        assert.deepEqual(JSON.parse(rj.content[0].text).saved.map((p) => path.basename(p)), ['film.jpg']);
    }));

    test('planche : activité « regarde une planche d\'images » ; sans canevas ni fs prêtés, une erreur', async () => {
        const { SIMINI } = makeDom(SCRIPTS);
        const seen = [];
        const h = SIMINI.mcp.createHandler({ call: async () => ({}), version: '1', onActivity: (a) => seen.push(a) });
        const r = (await h({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'capture_sheet', arguments: { times: [1] } } })).result;
        assert.strictEqual(r.isError, true, 'sans env : indisponible');
        assert.ok(/indisponible/.test(r.content[0].text), r.content[0].text);
        assert.deepEqual(seen, [{ tool: 'capture_sheet', text: 'Claude : regarde une planche d\'images', level: 'warn' }]);
        const t = rig();
        await t.tool('capture_sheet', { times: [1] });
        const ok = [];
        const h2 = t.win.SIMINI.mcp.createHandler({ call: async () => { throw new Error('x'); }, version: '1', onActivity: (a) => ok.push(a), env: { fs, path, doc: t.kit.doc } });
        await h2({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'capture_sheet', arguments: { times: [1] } } });
        assert.strictEqual(ok[0].level, 'warn', 'erreur du cœur hôte : avertissement');
    });

    // ------------------------------------------------------------------------
    //  capture_frame : option margins
    // ------------------------------------------------------------------------

    test('planche : capture_frame sans margins passe à capture les mêmes arguments qu\'avant', async () => {
        const { SIMINI } = makeDom(SCRIPTS);
        const seen = [];
        const h = SIMINI.mcp.createHandler({ call: async () => ({}), version: '1', capture: async (a) => { seen.push(a); return { info: { frame: 1 }, data: 'AA', mimeType: 'image/png' }; } });
        const tool = async (args) => (await h({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'capture_frame', arguments: args } })).result;
        await tool({ compId: 3, time: 0.5, maxSize: 5000 });
        await tool({ compId: 3, time: 0.5, maxSize: 5000, margins: false });
        await tool({});
        assert.deepEqual(seen, [{ compId: 3, time: 0.5, maxSize: 2048 }, { compId: 3, time: 0.5, maxSize: 2048 }, { compId: undefined, time: undefined, maxSize: SIMINI.mcp.CAPTURE_SIZE }]);
        assert.ok(seen.every((a) => !('margins' in a)), 'aucune clé margins quand elle est fausse ou absente');
        await tool({ compId: 3, margins: true });
        assert.strictEqual(seen[3].margins, true);
        assert.deepEqual(seen[3], { compId: 3, time: undefined, maxSize: SIMINI.mcp.CAPTURE_SIZE, margins: true });
    });

    test('planche : shrinkPng sans décor reste identique ; avec décor il passe toujours par le canevas', async () => {
        const { SIMINI } = makeDom(SCRIPTS);
        const mcp = SIMINI.mcp;
        const png = makePng(64, 36);
        const small = await mcp.shrinkPng(canvasKit().doc, png, 1568);
        assert.deepEqual(small, { data: png.toString('base64'), mimeType: 'image/png', width: 64, height: 36 }, 'PNG tel quel, à l\'octet près');
        const kit = canvasKit();
        const out = await mcp.shrinkPng(kit.doc, png, 1568, (g, w, h) => mcp.drawMargins(g, 0, 0, w, h));
        assert.strictEqual(kit.canvases.length, 1);
        const ops = kit.canvases[0].ops;
        assert.deepEqual(ops.map((x) => x.op), ['drawImage', 'strokeRect', 'strokeRect']);
        assert.deepEqual(ops[1], { op: 'strokeRect', style: '#00e5ff', lineWidth: 2, a: [3.2, 1.8, 57.6, 32.4] });
        assert.deepEqual(ops[2], { op: 'strokeRect', style: '#ffd400', lineWidth: 2, a: [6.4, 3.6, 51.2, 28.8] });
        assert.deepEqual([out.width, out.height, out.mimeType], [64, 36, 'image/png']);
    });

    // ------------------------------------------------------------------------
    //  Câblage : page du service et service réel sur le faux After Effects
    // ------------------------------------------------------------------------

    test('planche : claude.html charge sheet.js après protocol.js et avant service.js', () => {
        const html = fs.readFileSync(path.join(CLIENT, 'claude.html'), 'utf8');
        const srcs = [...html.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
        assert.ok(srcs.includes('js/mcp/sheet.js'), 'sheet.js chargé');
        assert.ok(srcs.indexOf('js/mcp/sheet.js') > srcs.indexOf('js/mcp/protocol.js'));
        assert.ok(srcs.indexOf('js/mcp/sheet.js') < srcs.indexOf('js/mcp/service.js'));
    });

    /** Service démarré sur le faux After Effects ; canevas et images remplacés par le faux kit. */
    async function realService() {
        const { sandbox } = loadHost();
        const win = makeDom(SCRIPTS);
        const kit = canvasKit();
        win.Image = kit.FakeImage;
        win.document.createElement = (tag) => { assert.strictEqual(tag, 'canvas'); return kit.createCanvas(); };
        const userData = tmpDir();
        win.SystemPath = { USER_DATA: 'userData', EXTENSION: 'extension' };
        win.CSEvent = function (type) { this.type = type; this.data = ''; };
        const cs = { evalScript: hostEvalScript(sandbox), getSystemPath: (k) => (k === 'userData' ? userData : EXT), addEventListener: () => {}, dispatchEvent: () => {} };
        const service = await win.SIMINI.mcp.startService({ cs, req: require, readJson: (u) => JSON.parse(fs.readFileSync(path.join(CLIENT, u), 'utf8')) });
        const call = async (name, args) => (await service.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })).result;
        return { win, kit, service, call };
    }

    test('planche : le service dessine les marges d\'une capture_frame, et seulement si margins est vrai', withTmp(async () => {
        const s = await realService();
        try {
            const sc = scene();
            const png = makePng(64, 36);
            sc.comp.saveFrameToPng = (t, f) => { fs.writeFileSync(f.fsName, png); };
            const plain = await s.call('capture_frame', { time: 1 });
            assert.strictEqual(plain.content[1].data, png.toString('base64'), 'sans margins : le PNG rendu, à l\'octet près');
            assert.strictEqual(s.kit.canvases.length, 0, 'sans margins : aucun canevas');
            const marked = await s.call('capture_frame', { time: 1, margins: true });
            assert.strictEqual(marked.isError, undefined, marked.content[0].text);
            assert.strictEqual(s.kit.canvases.length, 1);
            assert.deepEqual(s.kit.canvases[0].ops.filter((x) => x.op === 'strokeRect').map((x) => x.style), ['#00e5ff', '#ffd400']);
            assert.strictEqual(marked.content[1].mimeType, 'image/png');
        } finally {
            await s.service.stop();
        }
    }));

    test('planche : le service rend une planche de bout en bout sur le faux After Effects', withTmp(async () => {
        const s = await realService();
        try {
            const sc = scene();
            const png = makePng(64, 36);
            const rendered = [];
            sc.comp.saveFrameToPng = (t, f) => { rendered.push(t); fs.writeFileSync(f.fsName, png); };
            const r = await s.call('capture_sheet', { times: [1, 2] });
            assert.strictEqual(r.isError, undefined, r.content[0].text);
            assert.deepEqual(rendered, [1, 2]);
            assert.strictEqual(r.content.length, 2);
            assert.strictEqual(r.content[1].type, 'image');
            const info = JSON.parse(r.content[0].text);
            assert.deepEqual(info.images[0].views, [{ role: 'target', time: 1, frame: 25 }, { role: 'target', time: 2, frame: 50 }]);
            assert.deepEqual(info.comp, { id: 100, name: 'Comp 1', width: 1920, height: 1080 });
            // projet non enregistré dans le faux After : saveTo refusé, aucune frame de plus
            const refused = await s.call('capture_sheet', { times: [3], saveTo: 'x.png' });
            assert.strictEqual(refused.isError, true);
            assert.ok(/pas enregistré/.test(refused.content[0].text), refused.content[0].text);
            assert.deepEqual(rendered, [1, 2]);
        } finally {
            await s.service.stop();
        }
    }));
};
