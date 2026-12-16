'use strict';
/*
 * Lance tous les tests, sans After Effects :   node tests/run.js
 * Chaque fichier exporte function (test) { test('nom', async () => { ... }); }
 */
const { app } = require('./fake-ae');

// Ajouter ici chaque nouveau fichier de tests, dans l'ordre des tâches.
const FILES = [
    './fake-ae.test.js',
    './syntax.test.js',
    './host-json.test.js',
    './host-router.test.js',
    './host-labels.test.js',
    './unparent-core.test.js',
    './unparent-api.test.js',
    './quicktools-core.test.js',
    './quicktools-api.test.js',
    './quicktools-view.test.js',
    './labels-core.test.js',
    './labels-api.test.js',
    './labels-view.test.js',
    './psd-reader.test.js',
    './psd-shapes.test.js',
    './toolbox-core.test.js',
    './toolbox-api.test.js',
    './toolbox-view.test.js',
    './psdimport-api.test.js',
    './psd-settings.test.js',
    './mcp-host.test.js',
    './mcp-protocol.test.js',
    './mcp-server.test.js',
    './mcp-settings.test.js',
    './mcp-gestures.test.js',
    './mcp-sheet.test.js',
    './claude-observe.test.js',
    './claude-stream.test.js',
    './claude-cli.test.js',
    './claude-view.test.js',
    './bridge.test.js',
    './ui-dom.test.js',
    './ui-controls.test.js',
    './keys.test.js',
    './unparent-view.test.js',
    './hub.test.js',
    './pages.test.js',
    './manifest.test.js',
    './release.test.js',
    './make-ffx.test.js',
    './animations-core.test.js',
    './animations-api.test.js',
    './animations-view.test.js',
    './layout-core.test.js',
    './layout-api.test.js',
    './method.test.js',
    './render.test.js',
    './vfx-core.test.js',
    './vfx-view.test.js',
    './migrate.test.js',
];

const queue = [];
function test(name, fn) { queue.push({ name, fn }); }

(async () => {
    let passed = 0;
    let failed = 0;
    console.log('Simi-ni : tests\n');
    for (const f of FILES) require(f)(test);
    for (const t of queue) {
        app.reset();
        try {
            await t.fn();
            passed++;
            console.log('  OK    ' + t.name);
        } catch (e) {
            failed++;
            console.log('  ECHEC ' + t.name + '\n        ' + (e.stack || e));
        }
    }
    console.log('\n' + passed + ' réussi(s), ' + failed + ' échoué(s)');
    process.exit(failed ? 1 : 0);
})();
