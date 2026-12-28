'use strict';
/* Rendu (render_comp, render_status) : cœur hôte « render » sur le faux AE, puis suivi côté protocole. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { loadHost, callHost, app, makeDom } = require('./helpers');
const { FakeComp, RQItemStatus } = require('./fake-ae');

function tmpDir() {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'simini-render-'));
}

function setup() {
    app.reset();
    const comp = new FakeComp(7, 'KIA_9-16', { width: 1080, height: 1920 });
    comp.duration = 20;
    comp.workAreaStart = 1;
    comp.workAreaDuration = 15;
    app.project.items.push(comp);
    app.project.activeItem = comp;
    const { sandbox, S } = loadHost();
    const host = (fn, args) => callHost(sandbox, 'mcp', fn, args);
    return { comp, host, core: S.getTool('render')._core, rq: app.project.renderQueue };
}

/** Gestionnaire MCP avec un faux cœur hôte ; renderRun rend une promesse qu'on tient à la main. */
function protocol(env) {
    const win = makeDom(['js/simini.js', 'js/mcp/server.js', 'js/mcp/protocol.js', 'js/mcp/progress.js']);
    const calls = [];
    const activity = [];
    let finish = null;
    const call = async (tool, fn, args, o) => {
        calls.push({ fn, args, timeoutMs: o && o.timeoutMs });
        if (fn === 'renderPrepare') return { index: 2, file: args.file, partial: args.file.replace(/(\.\w+)$/, '_RENDU_EN_COURS$1'), comp: { id: 7, name: 'KIA_9-16' }, frames: 375, duration: 15, othersPaused: 1 };
        if (fn === 'renderRun') return new Promise((resolve) => { finish = resolve; });
        if (fn === 'comp') return { id: 7 };
        throw new Error('inattendu : ' + fn);
    };
    const handle = win.SIMINI.mcp.createHandler({ call, version: '9.9.9', env, onActivity: (a) => activity.push(a.tool) });
    let id = 0;
    const tool = async (name, args) => (await handle({ jsonrpc: '2.0', id: ++id, method: 'tools/call', params: { name, arguments: args || {} } })).result;
    const data = (r) => JSON.parse(r.content[0].text);
    return { mcp: win.SIMINI.mcp, tool, data, calls, activity, finish: (r) => finish(r) };
}

/** Un flux H.264 brut : en-têtes, puis une tranche par image (deux pour la première), remplissage compris. */
function h264(frames, filler) {
    const start = Buffer.from([0, 0, 0, 1]);
    const body = Buffer.alloc(filler || 40, 0x55);
    const out = [start, Buffer.from([0x67, 0x64, 0x00, 0x28]), body, start, Buffer.from([0x68, 0xEE, 0x3C, 0x80])];
    for (let i = 0; i < frames; i++) {
        out.push(start, Buffer.from([i ? 0x41 : 0x65, 0x88, 0x84]), body);
        if (!i) out.push(start, Buffer.from([0x65, 0x08, 0x84]), body);   // seconde tranche de la même image
    }
    return Buffer.concat(out);
}

module.exports = function (test) {
    test('rendu : nom provisoire à côté du vrai, place de l\'export d\'avant', () => {
        const { core } = setup();
        assert.strictEqual(core.partialOf('E:\\P\\05_EXPORTS\\KIA_9-16.mp4'), 'E:\\P\\05_EXPORTS\\KIA_9-16_RENDU_EN_COURS.mp4');
        const isFolder = (p) => p === 'E:\\C\\KIA\\00_DOCUMENTS' || p === '/c/KIA/00_DOCUMENTS';
        assert.deepEqual(core.keepPlace('E:\\C\\KIA\\05_EXPORTS\\KIA_9-16.mp4', isFolder),
            { root: 'E:\\C\\KIA', sep: '\\', folders: ['00_DOCUMENTS', 'IA', 'avant'], name: 'KIA_9-16.mp4' });
        assert.deepEqual(core.keepPlace('/c/KIA/05_EXPORTS/FR/KIA_9-16.mp4', isFolder).folders, ['00_DOCUMENTS', 'IA', 'avant', 'FR'], 'deux langues ne se mélangent pas');
        assert.strictEqual(core.keepPlace('/ailleurs/KIA.mp4', isFolder), null);
        assert.ok(core.isAbsolute('E:\\x.mp4') && core.isAbsolute('/x.mp4') && core.isAbsolute('\\\\srv\\x.mp4'));
        assert.ok(!core.isAbsolute('x.mp4') && !core.isAbsolute('05_EXPORTS/x.mp4'));
    });

    test('rendu : prépare (zone de travail, autres éléments mis de côté), rend, remet la file', () => {
        const { comp, host, rq } = setup();
        const dir = tmpDir();
        const other = rq.items.add(comp);   // un élément déjà prêt dans la file de Simon
        const file = path.join(dir, 'KIA_9-16.mp4');
        const p = host('renderPrepare', { file, template: 'Lossless' });
        assert.strictEqual(p.ok, true, p.error && p.error.message);
        assert.strictEqual(p.data.index, 2);
        assert.strictEqual(p.data.file, file);
        assert.strictEqual(p.data.frames, 375);
        assert.strictEqual(p.data.othersPaused, 1);
        assert.strictEqual(other.render, false, 'mis de côté le temps du rendu');
        const item = rq.item(2);
        assert.strictEqual(item.timeSpanStart, 1);
        assert.strictEqual(item.timeSpanDuration, 15);
        assert.strictEqual(item.outputModule(1).template, 'Lossless');
        assert.ok(app.undoGroups.some((g) => /rendu/.test(g)), 'un groupe d\'annulation');

        const r = host('renderRun', { index: 2 });
        assert.strictEqual(r.ok, true, r.error && r.error.message);
        assert.strictEqual(r.data.ok, true);
        assert.strictEqual(r.data.status, 'DONE');
        assert.strictEqual(r.data.bytes, 1000);
        assert.deepEqual(rq.renders, [[path.join(dir, 'KIA_9-16_RENDU_EN_COURS.mp4')]], 'seul notre élément est rendu, sous un nom provisoire');
        assert.strictEqual(r.data.file, file);
        assert.deepEqual(fs.readdirSync(dir), ['KIA_9-16.mp4'], 'il prend son nom à la fin');
        assert.strictEqual(other.render, true, 'remis comme avant');
        assert.strictEqual(other.status, RQItemStatus.QUEUED);
        assert.ok(fs.existsSync(file));

        // Le même nom sans le dire : refusé, rien d'ajouté à la file
        const again = host('renderPrepare', { file });
        assert.strictEqual(again.ok, false);
        assert.ok(/existe déjà.*overwrite: true.*redo: true/.test(again.error.message), again.error.message);
        assert.strictEqual(rq.numItems, 2);
    });

    /** Un projet de Simon sur le disque, un premier export de 1000 octets déjà rendu. */
    function project() {
        const s = setup();
        const root = tmpDir();
        const exportsDir = path.join(root, '05_EXPORTS');
        fs.mkdirSync(exportsDir);
        fs.mkdirSync(path.join(root, '00_DOCUMENTS'));
        const file = path.join(exportsDir, 'KIA_9-16.mp4');
        const kept = path.join(root, '00_DOCUMENTS', 'IA', 'avant', 'KIA_9-16.mp4');
        const render = (args, bytes) => {
            s.rq.bytes = bytes;
            const p = s.host('renderPrepare', Object.assign({ file }, args));
            assert.ok(p.ok, p.error && p.error.message);
            return s.host('renderRun', { index: p.data.index }).data;
        };
        assert.strictEqual(render({}, 1000).previous, null);
        const size = (p) => fs.existsSync(p) ? fs.statSync(p).size : null;
        return Object.assign(s, { render, size, file, kept, exportsDir });
    }

    test('rendu : overwrite remplace l\'export et garde de côté celui d\'avant, un seul', () => {
        const t = project();
        const r = t.render({ overwrite: true }, 2000);
        assert.strictEqual(r.file, t.file);
        assert.strictEqual(r.previous, t.kept);
        assert.deepEqual([t.size(t.file), t.size(t.kept)], [2000, 1000]);
        t.render({ overwrite: true }, 3000);
        assert.deepEqual([t.size(t.file), t.size(t.kept)], [3000, 2000]);
        assert.deepEqual(fs.readdirSync(t.exportsDir), ['KIA_9-16.mp4'], 'le dossier des exports reste propre');
    });

    test('rendu : redo remplace un rendu raté sans perdre l\'export d\'avant', () => {
        const t = project();
        t.render({ overwrite: true }, 2000);   // fini, mais noir
        assert.strictEqual(t.render({ redo: true }, 3000).previous, null);
        assert.deepEqual([t.size(t.file), t.size(t.kept)], [3000, 1000]);
    });

    test('rendu : un rendu qui échoue laisse le fichier en place intact', () => {
        const t = project();
        for (const fail of ['empty', 'error', 'stopped']) {
            t.rq.fail = fail;
            assert.strictEqual(t.render({ overwrite: true }, 2000).ok, false, fail);
            assert.deepEqual([t.size(t.file), t.size(t.kept)], [1000, null], fail);
            assert.deepEqual(fs.readdirSync(t.exportsDir), ['KIA_9-16.mp4'], fail);
        }
    });

    test('rendu : fichier ouvert ailleurs ou copie impossible → rien de perdu, le rendu garde son nom provisoire', () => {
        const t = project();
        const partial = path.join(t.exportsDir, 'KIA_9-16_RENDU_EN_COURS.mp4');
        const { FakeFile } = require('./fake-ae');
        const { remove, copy } = FakeFile.prototype;
        try {
            FakeFile.prototype.remove = function () { return this.path === t.file ? false : remove.call(this); };
            let r = t.render({ overwrite: true }, 2000);
            assert.ok(r.ok && /ouvert dans un lecteur/.test(r.warning), r.warning);
            assert.strictEqual(r.file, partial);
            assert.deepEqual([t.size(t.file), t.size(partial)], [1000, 2000]);
            FakeFile.prototype.remove = remove;
            FakeFile.prototype.copy = () => false;
            r = t.render({ overwrite: true }, 3000);
            assert.ok(/mis de côté/.test(r.warning), r.warning);
            assert.deepEqual([t.size(t.file), t.size(partial)], [1000, 3000]);
        } finally {
            Object.assign(FakeFile.prototype, { remove, copy });
        }
    });

    test('rendu : draft rend une copie légère dans les documents, et jamais ailleurs', () => {
        const t = project();
        const refused = t.host('renderPrepare', { file: t.file, draft: true, overwrite: true });
        assert.ok(!refused.ok && /jamais avec les exports/.test(refused.error.message), refused.error && refused.error.message);
        assert.strictEqual(t.size(t.file), 1000, 'l\'export en place est intact');

        const dir = path.join(path.dirname(t.exportsDir), '00_DOCUMENTS', 'IA', 'tmp', 'relecture');
        fs.mkdirSync(dir, { recursive: true });
        const file = path.join(dir, 'KIA_9-16.mp4');
        const p = t.host('renderPrepare', { file, draft: true });
        assert.ok(p.ok, p.error && p.error.message);
        assert.deepEqual(p.data.draft, { motionBlur: 'Off for All Layers', resolution: 'Half', refused: [] });
        assert.strictEqual(t.host('renderRun', { index: p.data.index }).data.ok, true);
        const again = t.render({ file, draft: true }, 500);   // remplace la précédente, sans la garder
        assert.deepEqual([t.size(file), again.previous, t.size(t.kept)], [500, null, null]);

        // Un export normal garde tous ses réglages
        const full = t.host('renderPrepare', { file: t.file, overwrite: true });
        assert.strictEqual(full.data.draft, null);
        assert.strictEqual(t.rq.item(full.data.index).settings['Motion Blur'], 'On for Checked Layers');
    });

    test('rendu : draft sans demi-résolution impaire, et un réglage refusé se dit sans bloquer', () => {
        const { comp, host, rq, core } = setup();
        assert.ok(core.canHalve(1080, 1920) && core.canHalve(1920, 1080) && !core.canHalve(1080, 1350));
        const dir = path.join(tmpDir(), '00_DOCUMENTS', 'IA');
        fs.mkdirSync(dir, { recursive: true });
        comp.height = 1350;
        assert.strictEqual(host('renderPrepare', { file: path.join(dir, 'A.mp4'), draft: true }).data.draft.resolution, 'Full');
        comp.height = 1920;
        const origAdd = rq.items.add;
        Object.defineProperty(rq.items, 'add', { value(c) { const it = origAdd.call(this, c); it.accepts = {}; return it; } });
        const r = host('renderPrepare', { file: path.join(dir, 'B.mp4'), draft: true });
        assert.deepEqual(r.data.draft.refused, ['flou de mouvement', 'demi-résolution']);
    });

    test('rendu : chemin relatif, dossier absent, modèle inconnu, run sans préparation', () => {
        const { host, rq } = setup();
        const dir = tmpDir();
        assert.ok(/chemin complet/.test(host('renderPrepare', { file: 'KIA.mp4' }).error.message));
        assert.ok(/Dossier absent/.test(host('renderPrepare', { file: path.join(dir, 'nope', 'KIA.mp4') }).error.message));
        assert.ok(/extension manquante/.test(host('renderPrepare', { file: path.join(dir, 'KIA') }).error.message));
        const bad = host('renderPrepare', { file: path.join(dir, 'KIA.mp4'), template: 'ProRes 9000' });
        assert.ok(/Modèle de sortie inconnu.*High Quality/.test(bad.error.message), bad.error.message);
        assert.strictEqual(rq.numItems, 0, 'l\'élément ajouté est retiré');
        assert.ok(/Aucun rendu préparé/.test(host('renderRun', { index: 1 }).error.message));
    });

    test('rendu : un modèle qui change l\'extension vers un fichier existant est refusé', () => {
        const { host, rq } = setup();
        const dir = tmpDir();
        fs.writeFileSync(path.join(dir, 'KIA.mov'), 'x');
        const origAdd = rq.items.add;
        Object.defineProperty(rq.items, 'add', { value(comp) { const it = origAdd.call(this, comp); it.outputModule(1).forceExt = '.mov'; return it; } });
        const r = host('renderPrepare', { file: path.join(dir, 'KIA.mp4') });
        assert.strictEqual(r.ok, false);
        assert.ok(/existe déjà : .*KIA\.mov/.test(r.error.message), r.error.message);
        assert.strictEqual(rq.numItems, 0);
    });

    test('rendu : échec de la file ou fichier vide → ok faux, autres éléments remis', () => {
        const { comp, host, rq } = setup();
        const dir = tmpDir();
        const other = rq.items.add(comp);
        rq.fail = 'empty';
        host('renderPrepare', { file: path.join(dir, 'A.mp4') });
        let r = host('renderRun', { index: 2 }).data;
        assert.strictEqual(r.ok, false);
        assert.strictEqual(r.bytes, 0);
        assert.strictEqual(other.render, true);
        rq.fail = 'error';
        host('renderPrepare', { file: path.join(dir, 'B.mp4') });
        r = host('renderRun', { index: 3 }).data;
        assert.strictEqual(r.ok, false);
        assert.ok(/render failed/.test(r.error));
    });

    test('rendu (protocole) : lancé sans attendre, After dit « rendu en cours », suivi jusqu\'à la fin', async () => {
        const t = protocol();
        const started = await t.tool('render_comp', { file: 'E:\\P\\KIA_9-16.mp4', compId: 7 });
        assert.ok(!started.isError, started.content[0].text);
        const s = t.data(started);
        assert.strictEqual(s.state, 'running');
        assert.strictEqual(s.file, 'E:\\P\\KIA_9-16.mp4');
        assert.strictEqual(s.othersPaused, 1);
        const run = t.calls.find((c) => c.fn === 'renderRun');
        assert.strictEqual(run.args.index, 2);
        assert.strictEqual(run.timeoutMs, t.mcp.RENDER_TIMEOUT);

        const busy = await t.tool('get_comp', {});
        assert.ok(busy.isError && /rend E:\\P\\KIA_9-16\.mp4/.test(busy.content[0].text), busy.content[0].text);
        assert.ok(!t.calls.some((c) => c.fn === 'comp'), 'After n\'est pas appelé pendant le rendu');
        assert.ok((await t.tool('render_comp', { file: 'E:\\P\\KIA_1-1.mp4' })).isError, 'un seul rendu à la fois');
        assert.strictEqual(t.data(await t.tool('render_status', {})).state, 'running');

        t.finish({ ok: true, status: 'DONE', bytes: 2048, seconds: 12.5 });
        const done = await t.tool('render_status', { wait: 5 });
        const d = t.data(done);
        assert.strictEqual(d.state, 'done');
        assert.strictEqual(d.bytes, 2048);
        assert.ok(/ffprobe/.test(d.next));
        assert.ok(!(await t.tool('get_comp', {})).isError, 'After répond de nouveau');
    });

    test('rendu (protocole) : un rendu raté se dit, en erreur', async () => {
        const t = protocol();
        assert.strictEqual(t.data(await t.tool('render_status', {})).state, 'none');
        assert.ok((await t.tool('render_comp', {})).isError, 'file obligatoire');
        await t.tool('render_comp', { file: '/p/a.mp4' });
        t.finish({ ok: false, status: 'DONE', bytes: 0, seconds: 3, error: null });
        const r = await t.tool('render_status', { wait: 5 });
        assert.ok(r.isError);
        const d = t.data(r);
        assert.strictEqual(d.state, 'failed');
        assert.ok(/0 octets/.test(d.error), d.error);
    });

    test('rendu (avancement) : images comptées dans le flux provisoire, lu morceau par morceau', () => {
        const { mcp } = protocol();
        const whole = h264(12);
        // Tous les endroits où couper, codes de départ compris
        for (let cut = 1; cut < whole.length; cut++) {
            const c = mcp.frameCounter();
            const keep = c.push(whole.subarray(0, cut));
            c.push(whole.subarray(cut - keep));
            assert.strictEqual(c.frames, 12, 'coupé à ' + cut);
        }
        const hevc = Buffer.concat([Buffer.from([0, 0, 1, 0x40, 1, 9, 9, 9]), Buffer.from([0, 0, 1, 0x26, 1, 0x80, 9, 9]),
            Buffer.from([0, 0, 1, 0x02, 1, 0x80, 9, 9]), Buffer.from([0, 0, 1, 0x02, 1, 0x10, 9, 9, 9])]);
        const h = mcp.frameCounter();
        h.push(hevc);
        assert.strictEqual(h.codec, 'hevc');
        assert.strictEqual(h.frames, 2);
        const other = mcp.frameCounter();
        other.push(Buffer.from([0, 0, 1, 0xB3, 9, 9, 9, 9, 9, 9]));
        assert.strictEqual(other.codec, '', 'autre format : on ne compte pas');
    });

    test('rendu (avancement) : render_status lit les fichiers provisoires d\'After, pas ceux d\'un rendu coupé', async () => {
        const dir = tmpDir();
        const file = path.join(dir, 'KIA_9-16.mp4');
        // L'export d'avant, en place pendant tout le rendu : ses octets ne comptent pas
        fs.writeFileSync(file, Buffer.alloc(77777));
        const old = path.join(dir, 'KIA_9-16_RENDU_EN_COURS.111.222.m4v');
        fs.writeFileSync(old, h264(300));
        fs.utimesSync(old, new Date(Date.now() - 3600e3), new Date(Date.now() - 3600e3));
        fs.writeFileSync(path.join(dir, 'KIA_9-16_essai.5.6.m4v'), h264(200));
        const t = protocol({ fs, path });
        const status = async () => t.data(await t.tool('render_status', { quiet: true }));
        await t.tool('render_comp', { file, overwrite: true });
        let s = await status();
        assert.strictEqual(s.bytesSoFar, 0);
        assert.strictEqual(s.framesDone, undefined, 'rien d\'écrit : rien d\'inventé');

        const stream = path.join(dir, 'KIA_9-16_RENDU_EN_COURS.57932.59644.m4v');
        const all = h264(150);
        fs.writeFileSync(stream, all.subarray(0, 3000));
        fs.writeFileSync(path.join(dir, 'KIA_9-16_RENDU_EN_COURS.57932.59644.aac'), Buffer.alloc(500));
        s = await status();
        assert.strictEqual(s.bytesSoFar, 3500);
        assert.ok(s.framesDone > 0 && s.framesDone < 150, String(s.framesDone));
        fs.appendFileSync(stream, all.subarray(3000));
        s = await status();
        assert.strictEqual(s.framesDone, 150);
        assert.strictEqual(s.percent, 40);
        assert.strictEqual(s.frames, 375);

        // After réunit l'image et le son : le flux part, le compte reste
        fs.unlinkSync(stream);
        fs.writeFileSync(path.join(dir, 'KIA_9-16_RENDU_EN_COURS.mp4'), Buffer.alloc(9000));
        s = await status();
        assert.strictEqual(s.framesDone, 150);
        assert.strictEqual(s.bytesSoFar, 9500);
        assert.deepStrictEqual(Array.from(t.activity), ['render_comp'], 'quiet : le panneau ne raconte pas chaque regard');
        t.finish({ ok: true, status: 'DONE', bytes: 9000, seconds: 12 });
        s = t.data(await t.tool('render_status', { wait: 5 }));
        assert.strictEqual(s.state, 'done');
        assert.strictEqual(s.framesDone, undefined);
        assert.strictEqual(t.activity.pop(), 'render_status');
    });
};
