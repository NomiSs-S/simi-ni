'use strict';
/* Manifeste CEP généré depuis tools.json, scripts d'installation de développement. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { ROOT } = require('./helpers');
const M = require('../tools/manifest');

const LIST = {
    version: '1.2.0', repository: 'simon/simini',
    tools: [
        { id: 'unparent', name: 'Unparent', icon: 'delier', version: '2.0.0', script: 'tools/unparent.js' },
        { id: 'ancre', name: 'Ancre & point', icon: 'ancre', version: '1.0.0', script: 'tools/ancre.js' },
    ],
};

function parseXml(xml) {
    const { JSDOM } = require('jsdom');
    const doc = new (new JSDOM('').window.DOMParser)().parseFromString(xml, 'application/xml');
    assert.strictEqual(doc.getElementsByTagName('parsererror').length, 0, 'XML mal formé');
    return doc;
}

module.exports = function (test) {
    test('manifeste : bundle, hub et un panneau par outil, version unique', () => {
        const doc = parseXml(M.buildManifest(LIST));
        const root = doc.documentElement;
        assert.strictEqual(root.getAttribute('ExtensionBundleId'), 'com.simini');
        assert.strictEqual(root.getAttribute('ExtensionBundleVersion'), '1.2.0');
        assert.strictEqual(root.getAttribute('ExtensionBundleName'), 'Simi-ni');
        const ids = Array.from(doc.querySelectorAll('ExtensionList > Extension')).map((e) => e.getAttribute('Id'));
        assert.deepEqual(ids, ['com.simini.hub', 'com.simini.tool.unparent', 'com.simini.tool.ancre', 'com.simini.mcp']);
        for (const e of doc.querySelectorAll('ExtensionList > Extension')) assert.strictEqual(e.getAttribute('Version'), '1.2.0');
    });

    test('manifeste : pages, script hôte, menus, hôte AE et runtime', () => {
        const doc = parseXml(M.buildManifest(LIST));
        const dispatch = Array.from(doc.querySelectorAll('DispatchInfoList > Extension'));
        const byId = (id) => dispatch.find((e) => e.getAttribute('Id') === id);
        assert.strictEqual(byId('com.simini.hub').querySelector('MainPath').textContent, './client/index.html');
        assert.strictEqual(byId('com.simini.tool.unparent').querySelector('MainPath').textContent, './client/tool.html');
        for (const e of dispatch) assert.strictEqual(e.querySelector('ScriptPath').textContent, './host/simini.jsx');
        assert.strictEqual(byId('com.simini.hub').querySelector('Menu').textContent, 'Simi-ni');
        assert.strictEqual(byId('com.simini.tool.ancre').querySelector('Menu').textContent, 'Simi-ni – Ancre & point');
        assert.strictEqual(doc.querySelector('Host').getAttribute('Name'), 'AEFT');
        assert.strictEqual(doc.querySelector('Host').getAttribute('Version'), '[' + M.MIN_AE + ',99.9]');
        assert.strictEqual(doc.querySelector('RequiredRuntime').getAttribute('Version'), M.CSXS);
        for (const e of dispatch) {
            const params = Array.from(e.querySelectorAll('CEFCommandLine > Parameter')).map((p) => p.textContent);
            assert.deepEqual(params, ['--allow-file-access-from-files', '--allow-file-access', '--enable-nodejs'], 'Node pour le presse-papier (Boîte à outils)');
        }
    });

    test('manifeste : service Claude Code invisible, sans menu, lancé avec After Effects', () => {
        const doc = parseXml(M.buildManifest(LIST));
        const svc = Array.from(doc.querySelectorAll('DispatchInfoList > Extension')).find((e) => e.getAttribute('Id') === 'com.simini.mcp');
        assert.ok(svc, 'extension com.simini.mcp');
        assert.strictEqual(svc.querySelector('MainPath').textContent, './client/claude.html');
        assert.strictEqual(svc.querySelector('AutoVisible').textContent, 'false');
        assert.strictEqual(svc.querySelector('UI > Type').textContent, 'Custom');
        assert.strictEqual(svc.querySelector('Menu'), null, 'absent de Fenêtre › Extensions');
        const events = Array.from(svc.querySelectorAll('StartOn > Event')).map((e) => e.textContent);
        assert.ok(events.includes('com.adobe.csxs.events.ApplicationActivate') && events.includes('applicationActivate'));
        assert.ok(fs.existsSync(path.join(ROOT, 'extension', 'client', 'claude.html')));
    });

    test('manifeste : un outil « hubOnly » (onglet Claude) n\'a pas de panneau isolé', () => {
        const list = Object.assign({}, LIST, { tools: LIST.tools.concat([{ id: 'claude', name: 'Claude', icon: 'bulle', version: '1.0.0', script: 'tools/claude.js', hubOnly: true }]) });
        const doc = parseXml(M.buildManifest(list));
        const ids = Array.from(doc.querySelectorAll('ExtensionList > Extension')).map((e) => e.getAttribute('Id'));
        assert.deepEqual(ids, ['com.simini.hub', 'com.simini.tool.unparent', 'com.simini.tool.ancre', 'com.simini.mcp']);
        assert.ok(!/com\.simini\.tool\.claude/.test(M.buildManifest(list)));
    });

    test('manifeste : tools.json invalide refusé avec un message clair', () => {
        const bad = (patch) => Object.assign({}, LIST, patch);
        assert.throws(() => M.validate(bad({ version: '1.2' })), /version invalide/);
        assert.throws(() => M.validate(bad({ tools: [LIST.tools[0], LIST.tools[0]] })), /en double/);
        assert.throws(() => M.validate(bad({ tools: [Object.assign({}, LIST.tools[0], { id: 'Mauvais Id' })] })), /id d'outil invalide/);
        assert.throws(() => M.validate(bad({ tools: [Object.assign({}, LIST.tools[0], { script: '' })] })), /« script » manquant/);
    });

    test('manifeste : writeManifest écrit le fichier depuis le vrai tools.json', () => {
        const xml = M.writeManifest();
        assert.strictEqual(fs.readFileSync(M.MANIFEST, 'utf8'), xml);
        assert.strictEqual(xml, M.buildManifest(M.readList()));
        parseXml(xml);
    });

    test('dev-install Windows : debug CEP, manifeste, jonction, ASCII', () => {
        const bat = fs.readFileSync(path.join(ROOT, 'tools', 'dev-install.bat'), 'utf8');
        assert.ok(/PlayerDebugMode/.test(bat));
        assert.ok(/CSXS\.%%V/.test(bat) && /\(11 12\)/.test(bat));
        assert.ok(/node tools\\manifest\.js/.test(bat));
        assert.ok(/mklink \/J/.test(bat) && /com\.simini/.test(bat));
        assert.ok(/^[\x00-\x7F]*$/.test(bat), 'console Windows : ASCII uniquement');
    });

    test('dev-install macOS : debug CEP, manifeste, copie par défaut, lien en option', () => {
        const cmd = fs.readFileSync(path.join(ROOT, 'tools', 'dev-install.command'), 'utf8');
        assert.ok(cmd.startsWith('#!/bin/bash\n'));
        assert.ok(/defaults write "com\.adobe\.CSXS\.\$v" PlayerDebugMode 1/.test(cmd));
        assert.ok(/node tools\/manifest\.js/.test(cmd));
        assert.ok(/cp -R "\$SRC"/.test(cmd), 'copie sur le disque interne (le dépôt est sur un disque externe)');
        assert.ok(/if \[ "\$1" = "--link" \]; then\n  ln -s/.test(cmd), 'lien seulement sur demande');
        assert.ok(cmd.includes("-name '._*'"), 'fichiers « ._ » de macOS retirés de la copie');
        assert.ok(!/\r/.test(cmd), 'fins de ligne Unix');
        const bash = spawnSync('bash', ['-n'], { input: cmd, encoding: 'utf8' });
        if (!bash.error) assert.strictEqual(bash.status, 0, 'syntaxe bash : ' + bash.stderr);
    });

    test('dev-install macOS : remplace un lien cassé ou une copie marquée, respecte tout autre Simi-ni', function () {
        if (process.platform !== 'darwin') return;   // script macOS (cp, xattr, mktemp)
        const os = require('os');
        const dest = fs.mkdtempSync(path.join(os.tmpdir(), 'simini-cep-'));
        const target = path.join(dest, 'com.simini');
        const run = (args) => spawnSync('bash', [path.join(ROOT, 'tools', 'dev-install.command')].concat(args || []),
            { encoding: 'utf8', env: Object.assign({}, process.env, { SIMINI_CEP_DIR: dest }) });
        const probe = path.join(ROOT, 'extension', 'client', '._probe.txt');   // comme macOS sur un disque exFAT
        fs.writeFileSync(probe, 'x');
        try {
            fs.symlinkSync('/Volumes/EXT 11/PERSO/SIMING/extension', target);   // ancien lien, disque renommé
            let r = run();
            assert.strictEqual(r.status, 0, r.stderr + r.stdout);
            assert.ok(!fs.lstatSync(target).isSymbolicLink() && fs.statSync(target).isDirectory(), 'vrai dossier');
            assert.ok(fs.existsSync(path.join(target, 'CSXS', 'manifest.xml')));
            assert.ok(fs.existsSync(path.join(target, 'host', 'simini.jsx')));
            assert.ok(fs.existsSync(path.join(target, '.simini-dev')));
            assert.ok(!fs.existsSync(path.join(target, 'client', '._probe.txt')), '« ._ » non copié');
            assert.ok(/Simi-ni \d+\.\d+\.\d+ copié/.test(r.stdout));
            r = run();
            assert.strictEqual(r.status, 0, 'copie marquée remplacée : ' + r.stdout);
            fs.unlinkSync(path.join(target, '.simini-dev'));
            r = run();
            assert.notStrictEqual(r.status, 0, 'Simi-ni venu d\'ailleurs : rien n\'est fait');
            assert.ok(fs.existsSync(path.join(target, 'CSXS', 'manifest.xml')), 'laissé intact');
            fs.writeFileSync(path.join(target, '.simini-dev'), '');
            // Ancien SIMING (com.siming) : copie de développement ou de l'installeur retirée, autre dossier gardé.
            const old = path.join(dest, 'com.siming');
            fs.mkdirSync(old); fs.writeFileSync(path.join(old, '.siming-dev'), '');
            r = run();
            assert.strictEqual(r.status, 0, r.stdout);
            assert.ok(!fs.existsSync(old) && /Ancien SIMING retiré/.test(r.stdout), 'ancienne copie de développement retirée');
            fs.mkdirSync(path.join(old, 'CSXS'), { recursive: true }); fs.mkdirSync(path.join(old, 'META-INF'));
            fs.writeFileSync(path.join(old, 'CSXS', 'manifest.xml'), ''); fs.writeFileSync(path.join(old, 'META-INF', 'signatures.xml'), '');
            r = run();
            assert.ok(!fs.existsSync(old), 'copie de l\'installeur 1.x retirée');
            fs.symlinkSync('/Volumes/EXT 11/PERSO/SIMING/extension', old);
            r = run();
            assert.throws(() => fs.lstatSync(old), /ENOENT/, 'ancien lien retiré (même cassé)');
            fs.mkdirSync(old); fs.writeFileSync(path.join(old, 'autre.txt'), '');
            r = run();
            assert.strictEqual(r.status, 0);
            assert.ok(fs.existsSync(path.join(old, 'autre.txt')) && /retire-le à la main/.test(r.stdout), 'dossier inconnu laissé, et dit');
            fs.rmSync(old, { recursive: true, force: true });
            r = run(['--link']);
            assert.strictEqual(r.status, 0, r.stdout);
            assert.strictEqual(fs.readlinkSync(target), path.join(ROOT, 'extension'));
        } finally {
            fs.rmSync(probe, { force: true });
            fs.rmSync(dest, { recursive: true, force: true });
        }
    });
};
