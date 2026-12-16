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
function protocol() {
    const win = makeDom(['js/simini.js', 'js/mcp/server.js', 'js/mcp/protocol.js']);
    const calls = [];
    let finish = null;
    const call = async (tool, fn, args, o) => {
        calls.push({ fn, args, timeoutMs: o && o.timeoutMs });
        if (fn === 'renderPrepare') return { index: 2, file: args.file, comp: { id: 7, name: 'KIA_9-16' }, frames: 375, duration: 15, othersPaused: 1 };
        if (fn === 'renderRun') return new Promise((resolve) => { finish = resolve; });
        if (fn === 'comp') return { id: 7 };
        throw new Error('inattendu : ' + fn);
    };
    const handle = win.SIMINI.mcp.createHandler({ call, version: '9.9.9' });
    let id = 0;
    const tool = async (name, args) => (await handle({ jsonrpc: '2.0', id: ++id, method: 'tools/call', params: { name, arguments: args || {} } })).result;
    const data = (r) => JSON.parse(r.content[0].text);
    return { mcp: win.SIMINI.mcp, tool, data, calls, finish: (r) => finish(r) };
}

module.exports = function (test) {
    test('rendu : nom libre suivant, jamais le même fichier', () => {
        const { core } = setup();
        const taken = new Set(['E:\\P\\05_EXPORTS\\KIA_V01.mp4', 'E:\\P\\05_EXPORTS\\KIA_V02.mp4', '/p/film.mov']);
        const exists = (p) => taken.has(p);
        assert.strictEqual(core.nextFree('E:\\P\\05_EXPORTS\\KIA_V03.mp4', exists), 'E:\\P\\05_EXPORTS\\KIA_V03.mp4');
        assert.strictEqual(core.nextFree('E:\\P\\05_EXPORTS\\KIA_V01.mp4', exists), 'E:\\P\\05_EXPORTS\\KIA_V03.mp4');
        assert.strictEqual(core.nextFree('/p/film.mov', exists), '/p/film_V02.mov');
        taken.add('/p/KIA_V01_9-16.mp4');
        assert.strictEqual(core.nextFree('/p/KIA_V01_9-16.mp4', exists), '/p/KIA_V02_9-16.mp4');
        taken.add('/p/REVIEW_V4.mov');
        assert.strictEqual(core.nextFree('/p/REVIEW_V4.mov', exists), '/p/REVIEW_V05.mov');
        assert.ok(core.isAbsolute('E:\\x.mp4') && core.isAbsolute('/x.mp4') && core.isAbsolute('\\\\srv\\x.mp4'));
        assert.ok(!core.isAbsolute('x.mp4') && !core.isAbsolute('05_EXPORTS/x.mp4'));
    });

    test('rendu : prépare (zone de travail, autres éléments mis de côté), rend, remet la file', () => {
        const { comp, host, rq } = setup();
        const dir = tmpDir();
        const other = rq.items.add(comp);   // un élément déjà prêt dans la file de Simon
        const file = path.join(dir, 'KIA_V01_9-16.mp4');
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
        assert.deepEqual(rq.renders, [[file]], 'seul notre élément est rendu');
        assert.strictEqual(other.render, true, 'remis comme avant');
        assert.strictEqual(other.status, RQItemStatus.QUEUED);
        assert.ok(fs.existsSync(file));

        // Le même nom une seconde fois : refusé, avec le nom libre suivant ; rien d'ajouté à la file
        const again = host('renderPrepare', { file });
        assert.strictEqual(again.ok, false);
        assert.ok(/existe déjà/.test(again.error.message) && again.error.message.includes(path.join(dir, 'KIA_V02_9-16.mp4')), again.error.message);
        assert.strictEqual(rq.numItems, 2);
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
        assert.ok(/KIA\.mov, qui existe déjà/.test(r.error.message), r.error.message);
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
        const started = await t.tool('render_comp', { file: 'E:\\P\\KIA_V01.mp4', compId: 7 });
        assert.ok(!started.isError, started.content[0].text);
        const s = t.data(started);
        assert.strictEqual(s.state, 'running');
        assert.strictEqual(s.file, 'E:\\P\\KIA_V01.mp4');
        assert.strictEqual(s.othersPaused, 1);
        const run = t.calls.find((c) => c.fn === 'renderRun');
        assert.strictEqual(run.args.index, 2);
        assert.strictEqual(run.timeoutMs, t.mcp.RENDER_TIMEOUT);

        const busy = await t.tool('get_comp', {});
        assert.ok(busy.isError && /rend E:\\P\\KIA_V01\.mp4/.test(busy.content[0].text), busy.content[0].text);
        assert.ok(!t.calls.some((c) => c.fn === 'comp'), 'After n\'est pas appelé pendant le rendu');
        assert.ok((await t.tool('render_comp', { file: 'E:\\P\\KIA_V02.mp4' })).isError, 'un seul rendu à la fois');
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
};
