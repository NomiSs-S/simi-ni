'use strict';
/*
 * Claude Code, gestes qui passent par le panneau (js/mcp/gestures.js) : lister et importer les PSD (lecture des
 * PSD côté panneau, js/psd/batch.js), poser les libellés ; acheminement dans le protocole (js/mcp/protocol.js),
 * de bout en bout sur le faux After Effects.
 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { CLIENT, EXT, loadHost, callHost, labelScene, makeDom, hostEvalScript, app } = require('./helpers');
const { FootageItem, FileSource, FakeFile, FakeComp, FolderItem } = require('./fake-ae');

const FIXTURE = path.join(__dirname, 'fixtures/psd/planche-test.psd');
const SCRIPTS = ['js/siming.js', 'js/bridge.js', 'js/psd/reader.js', 'js/psd/shapes.js', 'js/psd/settings.js', 'js/psd/batch.js',
    'js/mcp/server.js', 'js/mcp/protocol.js', 'js/mcp/gestures.js'];

/** PROJ/02_RESSOURCES/02_ASSET/{1.psd (planche test), 2.psd, SOUS/3.psd}, PROJ/03_PROJET/p.aep (projet enregistré). */
function psdTree() {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'siming-gestes-'));
    const asset = path.join(root, 'PROJ', '02_RESSOURCES', '02_ASSET');
    const projet = path.join(root, 'PROJ', '03_PROJET');
    fs.mkdirSync(path.join(asset, 'SOUS'), { recursive: true });
    fs.mkdirSync(projet, { recursive: true });
    fs.copyFileSync(FIXTURE, path.join(asset, '1.psd'));
    fs.writeFileSync(path.join(asset, '2.psd'), 'x');
    fs.writeFileSync(path.join(asset, 'SOUS', '3.psd'), 'x');
    fs.writeFileSync(path.join(projet, 'p.aep'), 'x');
    app.project.file = new FakeFile(path.join(projet, 'p.aep'));
    return {
        root, asset, p1: path.join(asset, '1.psd'), p2: path.join(asset, '2.psd'), p3: path.join(asset, 'SOUS', '3.psd'),
        cleanup: () => fs.rmSync(root, { recursive: true, force: true }),
    };
}

/** Gestionnaire MCP du panneau branché sur le faux After Effects (pont réel), gestes du panneau chargés. */
function rig(opts) {
    opts = opts || {};
    const { sandbox } = loadHost();
    const win = makeDom(SCRIPTS);
    const mcp = win.SIMING.mcp;
    const bridge = win.SIMING.createBridge(hostEvalScript(sandbox));
    const calls = [];
    const call = (tool, fn, args, o) => { calls.push({ tool, fn, args, timeoutMs: o && o.timeoutMs }); return bridge.call(tool, fn, args); };
    const handle = mcp.createHandler({ call, env: { fs: opts.fs === undefined ? fs : opts.fs, settings: win.SIMING.settings } });
    let id = 0;
    const gesture = async (tool, action, args, extra) => {
        const msg = { jsonrpc: '2.0', id: ++id, method: 'tools/call', params: { name: 'siming_tool', arguments: Object.assign({ tool, action, args }, extra || {}) } };
        const r = (await handle(msg)).result;
        let data = null;
        try { data = JSON.parse(r.content[0].text); } catch (e) { data = r.content[0].text; }
        return { r, data };
    };
    const set = (key, value) => win.localStorage.setItem('siming.' + key, value);
    return { win, mcp, sandbox, calls, gesture, set };
}

const withTree = (fn) => async () => {
    const t = psdTree();
    try { await fn(t); } finally { t.cleanup(); }
};

module.exports = function (test) {
    // ------------------------------------------------------------------------
    //  Briques partagées par le panneau et les gestes
    // ------------------------------------------------------------------------

    test('gestes mcp : SIMING.labelRules lit les règles de l\'outil Libellés (réglage JSON), null si absentes ou illisibles', () => {
        const { SIMING } = makeDom(['js/siming.js']);
        const store = (v) => ({ get: (k, fb) => (k === 'labels.rules' && v !== undefined ? v : fb) });
        assert.deepEqual(SIMING.labelRules(store('{"words":[],"types":{"shape":5}}')), { words: [], types: { shape: 5 } });
        assert.strictEqual(SIMING.labelRules(store(undefined)), null);
        assert.strictEqual(SIMING.labelRules(store('{pas du json')), null);
        assert.strictEqual(SIMING.labelRules(store('3')), null);
        assert.strictEqual(SIMING.labelRules(store('null')), null);
    });

    test('gestes mcp : SIMING.psd.readItems lit la planche test (formes, textes), un PSD illisible garde sa raison, progression annoncée', async () => {
        const t = psdTree();
        try {
            const { SIMING } = makeDom(SCRIPTS);
            const seen = [];
            const items = await SIMING.psd.readItems([t.p1, t.p2, path.join(t.asset, 'absent.psd')], {
                dirs: { [t.p1]: '' }, steps: { shapes: true }, fs,
                onRead: async (i, n) => { seen.push(i + '/' + n); },
            });
            assert.deepEqual(seen, ['1/3', '2/3', '3/3']);
            assert.strictEqual(items[0].path, t.p1);
            assert.strictEqual(items[0].dir, '');
            assert.ok(Array.isArray(items[0].shapes) && items[0].shapes.length > 0, 'formes lues');
            assert.ok(items[0].shapes.some((s) => s.match.name === 'Ellipse 1'));
            assert.ok(Array.isArray(items[0].texts), 'calques texte lus');
            assert.strictEqual(items[1].shapes, null);
            assert.ok(items[1].shapesError, 'raison gardée');
            assert.strictEqual(items[2].shapes, null);
            assert.ok(/ENOENT|no such file/i.test(items[2].shapesError), items[2].shapesError);
            assert.ok(items.every((i) => !('error' in i)), 'jamais « illisible » à cause du lecteur du panneau');
        } finally { t.cleanup(); }
    });

    test('gestes mcp : SIMING.psd.readItems, étape « formes » coupée -> rien n\'est lu ; sans Node -> raison et moyen de ne plus la voir', async () => {
        const { SIMING } = makeDom(SCRIPTS);
        const never = { readFile: () => { throw new Error('ne doit pas lire'); } };
        assert.deepEqual(await SIMING.psd.readItems(['/a/1.psd'], { dirs: { '/a/1.psd': 'X' }, steps: { shapes: false }, fs: never }),
            [{ path: '/a/1.psd', dir: 'X', shapes: null }]);
        const none = await SIMING.psd.readItems(['/a/1.psd'], { steps: { shapes: true }, fs: null });
        assert.deepEqual([none[0].path, none[0].dir, none[0].shapes], ['/a/1.psd', '', null]);
        assert.match(none[0].shapesError, /Node n'est pas activé/);
        assert.match(none[0].shapesError, /Recréer les formes/);
    });

    test('gestes mcp : resolvePsdFiles retrouve les PSD demandés par chemin, chemin relatif ou nom ; un nom inconnu est signalé', () => {
        const { SIMING } = makeDom(SCRIPTS);
        const files = [
            { name: '1.psd', path: 'C:\\P\\A\\1.psd', dir: '' },
            { name: '3.psd', path: 'C:\\P\\A\\SOUS\\3.psd', dir: 'SOUS' },
            { name: '3.psd', path: 'C:\\P\\A\\AUTRE\\3.psd', dir: 'AUTRE' },
        ];
        const r = SIMING.mcp.resolvePsdFiles(files, ['c:/p/a/1.PSD', 'SOUS/3.psd', 'D:\\ailleurs\\9.psd', '3.psd', 'nope.psd', 'SOUS\\3.psd']);
        assert.deepEqual(r.items, [
            { path: 'C:\\P\\A\\1.psd', dir: '' },
            { path: 'C:\\P\\A\\SOUS\\3.psd', dir: 'SOUS' },
            { path: 'D:\\ailleurs\\9.psd', dir: '' },
        ], 'chemin absolu hors du dossier : importé tel quel, à la racine du chutier ; doublon ignoré');
        assert.deepEqual(r.missing, ['3.psd : plusieurs PSD portent ce nom (SOUS/3.psd, AUTRE/3.psd) : donne le chemin', 'nope.psd : introuvable dans le dossier des PSD']);
    });

    // ------------------------------------------------------------------------
    //  Protocole : un geste du panneau passe par sa fonction, pas directement par l'hôte
    // ------------------------------------------------------------------------

    test('gestes mcp : catalogue, psdimport / list, psdimport / import et labels / apply décrits avec leurs arguments', () => {
        const { SIMING } = makeDom(['js/siming.js', 'js/mcp/server.js', 'js/mcp/protocol.js']);
        const G = SIMING.mcp.GESTURES;
        for (const [tool, action] of [['psdimport', 'list'], ['psdimport', 'import'], ['labels', 'apply']]) {
            assert.ok(G[tool] && typeof G[tool][action] === 'string' && G[tool][action].length > 60, tool + ' / ' + action);
        }
        assert.ok(/files/.test(G.psdimport.import) && /folder/.test(G.psdimport.list));
        assert.ok(/scope/.test(G.labels.apply));
        const def = SIMING.mcp.TOOLS.find((x) => x.name === 'siming_tool');
        assert.ok(/psdimport \/ import/.test(def.description) && /labels \/ apply/.test(def.description));
        assert.deepEqual(def.inputSchema.properties.tool.enum, Object.keys(G));
        assert.strictEqual(def.inputSchema.properties.timeoutSeconds.type, 'integer');
    });

    test('gestes mcp : un geste du panneau reçoit ses arguments, l\'environnement et call (délai), rend sa réponse entière', async () => {
        const { SIMING } = makeDom(['js/siming.js', 'js/mcp/server.js', 'js/mcp/protocol.js']);
        const hostCalls = [];
        const call = async (tool, fn, args, o) => { hostCalls.push([tool, fn, args, o && o.timeoutMs]); return { ok: 1 }; };
        const seen = [];
        const gestures = {
            psdimport: {
                list: async (args, ctx) => {
                    seen.push([args, ctx.fs, ctx.timeoutMs]);
                    await ctx.call('psdimport', 'list', { folder: 'F' });
                    await ctx.call('psdimport', 'importBatch', {}, { timeoutMs: 999000 });
                    return { folder: 'F', files: [{ name: '1.psd' }], status: { text: '1 PSD trouvé', level: 'ok' } };
                },
                import: async () => ({ status: { text: 'Aucun dossier', level: 'error' } }),
            },
        };
        const handle = SIMING.mcp.createHandler({ call, gestures, env: { fs: 'FS' } });
        const tool = async (args) => (await handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'siming_tool', arguments: args } })).result;
        const ok = await tool({ tool: 'psdimport', action: 'list', args: { folder: 'F' }, timeoutSeconds: 30 });
        assert.deepEqual(JSON.parse(ok.content[0].text), { folder: 'F', files: [{ name: '1.psd' }], status: { text: '1 PSD trouvé', level: 'ok' } }, 'réponse entière, pas seulement le statut');
        assert.strictEqual(ok.isError, undefined);
        assert.deepEqual(seen, [[{ folder: 'F' }, 'FS', 30000]]);
        assert.deepEqual(hostCalls, [['psdimport', 'list', { folder: 'F' }, 30000], ['psdimport', 'importBatch', {}, 999000]]);
        assert.strictEqual((await tool({ tool: 'psdimport', action: 'import' })).isError, true, 'statut d\'erreur -> résultat en erreur');
        // un geste de l'hôte ne change pas : appel direct, statut et compte rendu seulement
        const host = await tool({ tool: 'toolbox', action: 'nullFor' });
        assert.deepEqual(hostCalls[2].slice(0, 3), ['toolbox', 'nullFor', {}]);
        assert.deepEqual(JSON.parse(host.content[0].text), { ok: 1 });
    });

    test('gestes mcp : sans la fonction du panneau, un geste du panneau est refusé sans déranger After Effects', async () => {
        const { SIMING } = makeDom(['js/siming.js', 'js/mcp/server.js', 'js/mcp/protocol.js']);
        let n = 0;
        const handle = SIMING.mcp.createHandler({ call: async () => { n++; return {}; } });
        const r = (await handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'siming_tool', arguments: { tool: 'psdimport', action: 'import' } } })).result;
        assert.strictEqual(r.isError, true);
        assert.ok(/panneau/.test(r.content[0].text), r.content[0].text);
        assert.strictEqual(n, 0);
    });

    // ------------------------------------------------------------------------
    //  Hôte : l'import compte les compositions et les calques de chaque PSD
    // ------------------------------------------------------------------------

    test('gestes mcp : importBatch dit, par PSD importé, combien de compositions et de calques il a créés', () => {
        const { sandbox } = loadHost();
        app.project.items.push(new FakeComp(50, 'Avant'));
        const env = callHost(sandbox, 'psdimport', 'importBatch', { items: [{ path: path.join(os.tmpdir(), 'siming-gestes', '1.psd'), shapes: null }], rules: null });
        assert.ok(env.ok, env.error && env.error.message);
        assert.deepEqual(env.data.imported.map((i) => [i.name, i.comps, i.layers]), [['1', 2, 4]], 'compo du PSD + précompo du groupe ; 1 + 3 calques');
    });

    // ------------------------------------------------------------------------
    //  De bout en bout : faux After Effects, vrais fichiers
    // ------------------------------------------------------------------------

    test('gestes mcp : psdimport / list, dossier trouvé depuis le projet, sous-dossiers, déjà importés', withTree(async (t) => {
        app.project.items.push(new FootageItem('Fond/2.psd', new FileSource(new FakeFile(t.p2), true)));
        const g = rig();
        const { r, data } = await g.gesture('psdimport', 'list', {});
        assert.strictEqual(r.isError, undefined);
        assert.strictEqual(data.folder, t.asset);
        assert.deepEqual(data.files.map((f) => [f.name, f.dir, f.imported]), [['1.psd', '', false], ['2.psd', '', true], ['3.psd', 'SOUS', false]]);
        assert.deepEqual(data.status, { text: '3 PSD trouvés · 2 à importer', level: 'ok' });
        assert.deepEqual(g.calls.map((c) => [c.tool, c.fn, c.args]), [['psdimport', 'list', { sourcePath: '02_RESSOURCES/02_ASSET' }]]);
    }));

    test('gestes mcp : psdimport / list suit le réglage « Dossier des PSD » ; folder l\'emporte ; sans dossier -> erreur qui dit quoi faire', withTree(async (t) => {
        const autre = path.join(t.root, 'PROJ', 'PSD');
        fs.mkdirSync(autre);
        fs.writeFileSync(path.join(autre, 'z.psd'), 'x');
        const g = rig();
        g.set('psd.sourcePath', 'PSD');
        assert.deepEqual((await g.gesture('psdimport', 'list', {})).data.files.map((f) => f.name), ['z.psd']);
        assert.deepEqual((await g.gesture('psdimport', 'list', { folder: t.asset })).data.folder, t.asset);
        app.project.file = null;
        const none = await g.gesture('psdimport', 'list', {});
        assert.strictEqual(none.r.isError, true);
        assert.strictEqual(none.data.folder, null);
        assert.ok(/Projet non enregistré/.test(none.data.status.text) && /folder/.test(none.data.status.text), none.data.status.text);
    }));

    test('gestes mcp : psdimport / import, sans liste : les PSD pas encore importés, lus par le panneau, rangés par sous-dossier, compte rendu', withTree(async (t) => {
        app.project.items.push(new FootageItem('Fond/2.psd', new FileSource(new FakeFile(t.p2), true)));
        const before = new FakeComp(50, 'Avant');
        app.project.items.push(before);
        app.project.activeItem = before;
        const g = rig();
        g.set('labels.rules', JSON.stringify({ words: [], types: { precomp: 7 } }));
        const { r, data } = await g.gesture('psdimport', 'import', {});
        const batch = g.calls.find((c) => c.fn === 'importBatch');
        assert.deepEqual(batch.args.items.map((i) => [path.basename(i.path), i.dir]), [['1.psd', ''], ['3.psd', 'SOUS']], '2.psd déjà importé : laissé');
        assert.ok(batch.args.items[0].shapes.length > 0, 'formes de la planche test lues par le panneau');
        assert.strictEqual(batch.args.items[1].shapes, null);
        assert.deepEqual(batch.args.rules, { words: [], types: { precomp: 7 } }, 'règles de l\'outil Libellés');
        assert.strictEqual(batch.args.bin, '02_ASSET');
        assert.deepEqual(batch.args.steps, { shapes: true, texts: true, labels: true, crop: true, anchors: true });
        assert.ok(batch.timeoutMs >= 600000, 'import long : 10 min au moins');
        assert.deepEqual(data.imported.map((i) => i.name), ['1', '3']);
        assert.deepEqual(data.totals, { psds: 2, comps: 4, layers: 8 });
        assert.strictEqual(data.status.level, 'warn');
        assert.ok(/^2 PSD importés/.test(data.status.text), data.status.text);
        assert.ok(data.report.skipped.some((s) => /^3\.psd : formes non recréées/.test(s)), JSON.stringify(data.report));
        assert.strictEqual(r.isError, undefined, 'un avertissement n\'est pas une erreur');
        assert.deepEqual(app.undoGroups, ['Boîte à outils : importer les PSD'], 'un seul groupe d\'annulation');
        const sous = app.project.items.filter((it) => it instanceof FolderItem && it.name === 'SOUS');
        assert.strictEqual(sous.length, 1, 'sous-dossier recréé dans 02_ASSET');
        assert.strictEqual(sous[0].parentFolder.name, '02_ASSET');
    }));

    test('gestes mcp : psdimport / import d\'une liste donnée (nom, chemin), déjà importé compris ; inconnu signalé ; réglages de l\'import suivis', withTree(async (t) => {
        app.project.items.push(new FootageItem('Fond/2.psd', new FileSource(new FakeFile(t.p2), true)));
        const g = rig();
        g.set('psd.step.shapes', '0');
        g.set('psd.bin', 'IMPORT/PSD');
        const { data } = await g.gesture('psdimport', 'import', { files: ['2.psd', t.p3, 'nope.psd'] });
        const batch = g.calls.find((c) => c.fn === 'importBatch');
        assert.deepEqual(batch.args.items, [{ path: t.p2, dir: '', shapes: null }, { path: t.p3, dir: 'SOUS', shapes: null }], 'formes coupées : rien de lu');
        assert.strictEqual(batch.args.bin, 'IMPORT/PSD');
        assert.strictEqual(batch.args.steps.shapes, false);
        assert.deepEqual(data.imported.map((i) => i.name), ['2', '3']);
        assert.strictEqual(data.status.level, 'warn');
        assert.ok(/1 PSD introuvable/.test(data.status.text), data.status.text);
        assert.deepEqual(data.report.skipped, ['nope.psd : introuvable dans le dossier des PSD']);
    }));

    test('gestes mcp : psdimport / import, rien à importer -> After Effects pas dérangé ; sans dossier -> erreur', withTree(async (t) => {
        for (const p of [t.p1, t.p2, t.p3]) app.project.items.push(new FootageItem(path.basename(p), new FileSource(new FakeFile(p), true)));
        const g = rig();
        const all = await g.gesture('psdimport', 'import', {});
        assert.deepEqual(all.data.imported, []);
        assert.strictEqual(all.data.status.level, 'warn');
        assert.ok(/déjà importés/.test(all.data.status.text) && /files/.test(all.data.status.text), all.data.status.text);
        assert.ok(!g.calls.some((c) => c.fn === 'importBatch'));
        const unknown = await g.gesture('psdimport', 'import', { files: ['nope.psd'] });
        assert.strictEqual(unknown.r.isError, true, 'aucun PSD retrouvé : erreur');
        assert.ok(!g.calls.some((c) => c.fn === 'importBatch'));
        app.project.file = null;
        const none = await g.gesture('psdimport', 'import', {});
        assert.strictEqual(none.r.isError, true);
        assert.ok(/folder/.test(none.data.status.text));
    }));

    test('gestes mcp : labels / apply sur la sélection, puis toute la comp ; un seul groupe d\'annulation ; rien à changer : rien posé', async () => {
        const g = rig();
        const { comp, L } = labelScene();
        comp.select(L.title, L.logo);
        const sel = await g.gesture('labels', 'apply', {});
        assert.strictEqual(sel.r.isError, undefined);
        assert.deepEqual([L.title.label, L.logo.label, L.shape.label], [2, 9, 0]);
        assert.deepEqual(sel.data.comp, { id: 400, name: 'Pub' });
        assert.deepEqual(sel.data.changed, [{ id: L.title.id, name: 'Titre', from: 'Aucune', to: 'Jaune', reason: 'Texte' },
            { id: L.logo.id, name: 'LOGO_client.png', from: 'Aucune', to: 'Vert', reason: 'mot « logo »' }]);
        assert.ok(/^2 libellés posés/.test(sel.data.status.text), sel.data.status.text);
        assert.deepEqual(app.undoGroups, ['Libellés : appliquer']);
        const all = await g.gesture('labels', 'apply', { scope: 'comp' });
        assert.strictEqual(all.data.changed.length, 11);
        assert.strictEqual(L.camera.label, 4);
        const again = await g.gesture('labels', 'apply', { scope: 'comp' });
        assert.deepEqual(again.data.changed, []);
        assert.strictEqual(again.data.status.level, 'ok');
        assert.ok(/tout a déjà la bonne couleur/.test(again.data.status.text));
        assert.strictEqual(app.undoGroups.length, 2, 'rien à poser : pas de groupe d\'annulation');
    });

    test('gestes mcp : labels / apply suit les règles de l\'outil Libellés ; sans comp ou sans sélection -> erreur', async () => {
        const g = rig();
        assert.strictEqual((await g.gesture('labels', 'apply', {})).r.isError, true, 'aucune comp active');
        const { comp, L } = labelScene();
        const empty = await g.gesture('labels', 'apply', {});
        assert.strictEqual(empty.r.isError, true, 'aucun calque sélectionné');
        assert.ok(/scope/.test(empty.data.status.text), 'dit comment viser toute la comp');
        g.set('labels.rules', JSON.stringify({ words: [{ words: 'plan', label: 14 }], types: { text: -1 } }));
        comp.select(L.title, L.video);
        const r = await g.gesture('labels', 'apply', { scope: 'selection' });
        assert.deepEqual([L.title.label, L.video.label], [0, 14], 'texte : ne pas changer ; mot « plan »');
        assert.strictEqual(r.data.changed.length, 1);
    });

    // ------------------------------------------------------------------------
    //  Service : la page du service charge le lecteur de PSD et passe fs et les réglages aux gestes
    // ------------------------------------------------------------------------

    test('gestes mcp : claude.html charge le lecteur de PSD, ses réglages et les gestes du panneau avant le service', () => {
        const html = fs.readFileSync(path.join(CLIENT, 'claude.html'), 'utf8');
        const srcs = [...html.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
        const at = (f) => srcs.indexOf(f);
        for (const f of ['js/psd/reader.js', 'js/psd/shapes.js', 'js/psd/settings.js', 'js/psd/batch.js', 'js/mcp/gestures.js']) {
            assert.ok(at(f) > at('js/siming.js'), f);
            assert.ok(at(f) < at('js/mcp/service.js'), f + ' avant service.js');
        }
        assert.ok(at('js/mcp/gestures.js') > at('js/mcp/protocol.js'));
        assert.ok(at('js/psd/batch.js') > at('js/psd/shapes.js'));
        for (const page of ['index.html', 'tool.html']) {
            const s = [...fs.readFileSync(path.join(CLIENT, page), 'utf8').matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
            assert.ok(s.indexOf('js/psd/batch.js') > s.indexOf('js/psd/shapes.js') && s.indexOf('js/psd/batch.js') < s.indexOf('js/hub.js'), page);
        }
    });

    test('gestes mcp : le service passe fs (Node) et les réglages aux gestes du panneau', withTree(async (t) => {
        const { sandbox } = loadHost();
        const win = makeDom(SCRIPTS.concat(['js/mcp/service.js']));
        const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'siming-gestes-ud-'));
        win.SystemPath = { USER_DATA: 'userData', EXTENSION: 'extension' };
        win.CSEvent = function (type) { this.type = type; this.data = ''; };
        const cs = { evalScript: hostEvalScript(sandbox), getSystemPath: (k) => (k === 'userData' ? userData : EXT), addEventListener: () => {}, dispatchEvent: () => {} };
        const service = await win.SIMING.mcp.startService({ cs, req: require, readJson: (u) => JSON.parse(fs.readFileSync(path.join(CLIENT, u), 'utf8')) });
        try {
            win.localStorage.setItem('siming.psd.step.crop', '0');
            const msg = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'siming_tool', arguments: { tool: 'psdimport', action: 'import', args: { files: ['1.psd'] } } } };
            const data = JSON.parse((await service.handle(msg)).result.content[0].text);
            assert.deepEqual(data.imported.map((i) => i.name), ['1'], JSON.stringify(data));
            assert.ok(!data.report.skipped.some((s) => /formes non recréées/.test(s)), 'planche test lue par le Node du service : ' + JSON.stringify(data.report));
        } finally {
            await service.stop();
            fs.rmSync(userData, { recursive: true, force: true });
        }
    }));
};
