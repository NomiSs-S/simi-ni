'use strict';
/* Vue VFX sur jsdom : masquée sans outils installés, chemin de la configuration, texte
 * d'avancement, et le travail en cours retrouvé à la réouverture du panneau (faux Node). */
const assert = require('assert');
const { loadHost, makeDom, hostEvalScript } = require('./helpers');

const SCRIPTS = ['js/simini.js', 'js/icons.js', 'js/ui/dom.js', 'js/ui/controls.js', 'js/bridge.js', 'js/keys.js', 'tools/vfx.js'];

/** Un faux Node : fichiers en mémoire, pas de vrai processus. */
function fakeNode(files) {
    const spawned = [];
    const fs = {
        readFileSync: (p) => { if (!(p in files)) throw new Error('ENOENT ' + p); return files[p]; },
        writeFileSync: (p, s) => { files[p] = s; },
        existsSync: (p) => Object.keys(files).some((k) => k === p || k.startsWith(p + '/')),
        mkdirSync: () => {},
        unlinkSync: (p) => { delete files[p]; },
        readdirSync: (p) => Object.keys(files).filter((k) => k.startsWith(p + '/')).map((k) => k.slice(p.length + 1)),
    };
    const path = { join: (...a) => a.join('/') };
    const child_process = { spawn: (cmd, args) => { spawned.push({ cmd, args }); return { pid: 4242, unref() {} }; } };
    return { req: (m) => ({ fs, path, child_process, os: { platform: () => 'darwin', homedir: () => '/Users/s' } })[m], spawned, files };
}

function mount(win, bridge, extra) {
    const status = win.SIMINI.ui.statusLine();
    const view = win.document.createElement('div');
    win.document.body.append(view, status);
    const timers = { setInterval: () => 1, clearInterval: () => {} };
    const api = win.SIMINI.toolDefs.vfx.mount(view, Object.assign({
        bridge, ui: win.SIMINI.ui, status, settings: win.SIMINI.settings, keys: win.SIMINI.keys, timers,
        meta: { id: 'vfx', name: 'VFX', icon: 'masque', version: '0.1.0' },
    }, extra));
    return { api, view, status, $: (s) => view.querySelector(s) };
}

module.exports = function (test) {
    test('vfx : chemin de la configuration (Mac, Windows) et texte d\'avancement', () => {
        const win = makeDom(SCRIPTS);
        const V = win.SIMINI.vfx;
        assert.strictEqual(V.configPath('darwin', '/Users/s'), '/Users/s/Library/Application Support/SIMI/outils/vision/simi-vfx.json');
        assert.strictEqual(V.configPath('win32', 'C:\\Users\\s', 'C:\\Users\\s\\AppData\\Roaming'), 'C:\\Users\\s\\AppData\\Roaming\\SIMI\\outils\\vision\\simi-vfx.json');
        assert.strictEqual(V.progressText(null, 0), 'Démarrage…');
        assert.strictEqual(V.progressText({ message: 'SAM suit l\'objet', avancement: 0.344, depuis: 1000 }, 1000 * 1000 + 150 * 1000), 'SAM suit l\'objet · 34 % · 2 min');
    });

    test('vfx : configuration lue par Node, absente ou incomplète -> null', () => {
        const win = makeDom(SCRIPTS);
        const P = '/Users/s/Library/Application Support/SIMI/outils/vision/simi-vfx.json';
        const ok = fakeNode({ [P]: JSON.stringify({ python: '/py', scripts: '/vfx' }), '/py': '', '/vfx/lancer_roto.py': '' });
        assert.deepStrictEqual(JSON.parse(JSON.stringify(win.SIMINI.vfx.config(ok.req))), { python: '/py', scripts: '/vfx' });
        assert.strictEqual(win.SIMINI.vfx.config(fakeNode({}).req), null);
        assert.strictEqual(win.SIMINI.vfx.config(fakeNode({ [P]: JSON.stringify({ python: '/py', scripts: '/vfx' }) }).req), null, 'python absent');
    });

    test('hub : un outil « requires » est masqué quand la machine ne remplit pas la condition', () => {
        const win = makeDom(SCRIPTS);
        const list = { version: '1.7.0', tools: [{ id: 'a' }, { id: 'vfx', requires: 'vfx' }, { id: 'b', requires: 'inconnue' }] };
        win.SIMINI.requirements.vfx = () => false;
        assert.deepStrictEqual(win.SIMINI.availableTools(list).tools.map((t) => t.id), ['a']);
        win.SIMINI.requirements.vfx = () => true;
        assert.deepStrictEqual(win.SIMINI.availableTools(list).tools.map((t) => t.id), ['a', 'vfx']);
    });

    test('vue vfx : sans outils installés, bandeau et bouton éteint', async () => {
        const win = makeDom(SCRIPTS);
        const { sandbox } = loadHost();
        const bridge = win.SIMINI.createBridge(hostEvalScript(sandbox));
        const t = mount(win, bridge, { vfxConfig: null });
        await t.api.ready;
        assert.ok(!t.$('[data-role=missing]').hidden);
        assert.ok(t.$('[data-role=primary]').disabled);
        assert.ok(/non installés/.test(t.status.textContent));
    });

    test('vue vfx : Détourer lance Python détaché, puis le travail est retrouvé à la réouverture', async () => {
        const win = makeDom(SCRIPTS);
        const node = fakeNode({});
        const job = {
            dossier: '/P/02_RESSOURCES/04_VFX/PLAN', sourceId: 7, remplacer: { compId: 1, layerId: 2, masque: 1 },
            travail: { rush: 'PLAN', objet: 'ballon', debut: 0, fin: 10, image_boite: 3, boite: [1, 2, 30, 40] },
        };
        const bridge = { call: async (tool, fn) => (fn === 'inspect' ? { job, status: { text: 'prêt', level: 'info' } } : { status: { text: 'go', level: 'info' } }) };
        const cfg = { python: '/py', scripts: '/vfx' };
        const t = mount(win, bridge, { vfxConfig: cfg, nodeRequire: () => node.req });
        await t.api.ready;
        t.$('[data-role=primary]').click();
        await t.api.idle();
        assert.strictEqual(node.spawned.length, 1);
        assert.deepStrictEqual(Array.from(node.spawned[0].args), ['-I', '/vfx/lancer_roto.py', '/P/02_RESSOURCES/04_VFX/PLAN/travail.json']);
        assert.strictEqual(JSON.parse(node.files['/P/02_RESSOURCES/04_VFX/PLAN/travail.json']).objet, 'ballon');
        assert.ok(!t.$('[data-role=running]').hidden, 'avancement visible');
        assert.strictEqual(t.api.getJob().pid, 4242);
        // Le panneau est rouvert : le travail est retrouvé, avec son avancement.
        node.files['/P/02_RESSOURCES/04_VFX/PLAN/etat.json'] = JSON.stringify({ message: 'SAM suit l\'objet', avancement: 0.5 });
        const t2 = mount(win, bridge, { vfxConfig: cfg, nodeRequire: () => node.req });
        await t2.api.ready;
        assert.ok(!t2.$('[data-role=running]').hidden);
        assert.ok(/SAM suit l'objet · 50 %/.test(t2.$('[data-role=progress-text]').textContent));
        // Annuler : plus de travail en cours.
        t2.$('[data-role=cancel]').click();
        assert.strictEqual(t2.api.getJob(), null);
    });

    test('vue vfx : fini -> import par l\'hôte avec le manifeste, le métrage et le calque à remplacer', async () => {
        const win = makeDom(SCRIPTS);
        const D = '/P/02_RESSOURCES/04_VFX/PLAN';
        const node = fakeNode({ [D + '/etat.json']: JSON.stringify({ fini: true, avancement: 1, manifeste: D + '/vfx.json' }), [D + '/ROTO/ballon_relecture.jpg']: '' });
        win.SIMINI.settings.set('vfx.job', JSON.stringify({ dossier: D, sourceId: 7, remplacer: { compId: 1, layerId: 2, masque: 1 }, pid: 1, rush: 'PLAN' }));
        const calls = [];
        const bridge = { call: async (tool, fn, args) => { calls.push({ fn, args }); return { report: 'Créé RUSH_PLAN', status: { text: 'Roto importé', level: 'ok' } }; } };
        const t = mount(win, bridge, { vfxConfig: { python: '/py', scripts: '/vfx' }, nodeRequire: () => node.req });
        await t.api.ready;
        await new Promise((r) => setTimeout(r, 0));
        const imp = calls.find((c) => c.fn === 'importer');
        assert.ok(imp, 'import demandé');
        assert.deepStrictEqual(JSON.parse(JSON.stringify(imp.args)), { scripts: '/vfx', manifeste: D + '/vfx.json', sourceId: 7, remplacer: { compId: 1, layerId: 2, masque: 1 } });
        assert.strictEqual(t.api.getJob(), null);
        assert.strictEqual(t.$('[data-role=report]').textContent, 'Créé RUSH_PLAN');
        assert.ok(!t.$('[data-role=planche]').hidden, 'bouton de la planche');
    });
};
