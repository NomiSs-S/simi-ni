'use strict';
/* API hôte d'Import PSD (dossier et liste des PSD), appelée comme par le pont, sur le faux AE. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { loadHost, callHost, app } = require('./helpers');
const { FootageItem, FileSource, FakeFile, FakeFolder } = require('./fake-ae');

function host() {
    const { sandbox } = loadHost();
    const call = (fn, args) => {
        const env = callHost(sandbox, 'psdimport', fn, args);
        assert.strictEqual(env.ok, true, env.error && env.error.message);
        return env.data;
    };
    return { call, sandbox };
}

/** Arborescence réelle dans le dossier temporaire :
 *  PROJ/02_RESSOURCES/02_ASSET/{1.psd, 2.psd, 10.psd, notes.txt, SOUS/}, PROJ/03_PROJET/p.aep. */
function tree() {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'siming-psd-'));
    const asset = path.join(root, 'PROJ', '02_RESSOURCES', '02_ASSET');
    const projet = path.join(root, 'PROJ', '03_PROJET');
    fs.mkdirSync(path.join(asset, 'SOUS'), { recursive: true });
    fs.mkdirSync(projet, { recursive: true });
    for (const n of ['10.psd', '2.psd', '1.psd', 'notes.txt']) fs.writeFileSync(path.join(asset, n), 'x');
    fs.writeFileSync(path.join(projet, 'p.aep'), 'x');
    return { root, asset, projet, aep: path.join(projet, 'p.aep'), cleanup: () => fs.rmSync(root, { recursive: true, force: true }) };
}

const withTree = (fn) => () => {
    const t = tree();
    try { fn(t); } finally { t.cleanup(); }
};

module.exports = function (test) {
    test('Import PSD : list trouve 02_RESSOURCES/02_ASSET depuis le projet, PSD seulement, tri naturel', withTree((t) => {
        const { call } = host();
        app.project.file = new FakeFile(t.aep);
        const r = call('list', {});
        assert.strictEqual(r.folder, t.asset);
        assert.deepStrictEqual(r.files.map((f) => f.name), ['1.psd', '2.psd', '10.psd']);
        assert.strictEqual(r.files[0].path, path.join(t.asset, '1.psd'));
        assert.ok(r.files.every((f) => f.imported === false));
        assert.strictEqual(r.status.level, 'ok');
    }));

    test('Import PSD : imported vaut true quand un métrage du projet a ce PSD pour fichier (sans la casse)', withTree((t) => {
        const { call } = host();
        app.project.file = new FakeFile(t.aep);
        // After Effects nomme le métrage « calque/fichier.psd », mais sa source est le PSD lui-même
        app.project.items.push(new FootageItem('Fond/1.psd', new FileSource(new FakeFile(path.join(t.asset, '1.psd')), true)));
        app.project.items.push(new FootageItem('2.psd', new FileSource(new FakeFile(path.join(t.asset, '2.psd').toUpperCase()), true)));
        app.project.items.push(new FootageItem('Solide', {}));   // sans fichier : ignoré
        const r = call('list', {});
        assert.deepStrictEqual(r.files.map((f) => [f.name, f.imported]), [['1.psd', true], ['2.psd', true], ['10.psd', false]]);
    }));

    test('Import PSD : list avec folder explicite liste ce dossier ; un dossier absent donne un avertissement', withTree((t) => {
        const { call } = host();
        const r = call('list', { folder: t.asset });
        assert.strictEqual(r.folder, t.asset);
        assert.strictEqual(r.files.length, 3);
        const gone = call('list', { folder: path.join(t.root, 'nulle-part') });
        assert.deepStrictEqual(gone.files, []);
        assert.strictEqual(gone.status.level, 'warn');
        const empty = call('list', { folder: path.join(t.asset, 'SOUS') });
        assert.deepStrictEqual(empty.files, []);
        assert.strictEqual(empty.status.level, 'warn');
    }));

    test('Import PSD : RF4, projet non enregistré -> aucun dossier, statut info', () => {
        const { call } = host();
        app.project.file = null;
        const r = call('list', {});
        assert.deepStrictEqual(r.files, []);
        assert.strictEqual(r.folder, null);
        assert.strictEqual(r.status.text, 'Projet non enregistré : choisis le dossier des PSD');
        assert.strictEqual(r.status.level, 'info');
    });

    test('Import PSD : RF4, arborescence sans 02_RESSOURCES/02_ASSET -> dossier introuvable', withTree((t) => {
        const { call } = host();
        const autre = fs.mkdtempSync(path.join(os.tmpdir(), 'siming-psd-autre-'));
        try {
            fs.mkdirSync(path.join(autre, 'a', 'b'), { recursive: true });
            fs.writeFileSync(path.join(autre, 'a', 'b', 'p.aep'), 'x');
            app.project.file = new FakeFile(path.join(autre, 'a', 'b', 'p.aep'));
            const r = call('list', {});
            assert.strictEqual(r.folder, null);
            assert.deepStrictEqual(r.files, []);
            assert.strictEqual(r.status.text, 'Dossier 02_RESSOURCES/02_ASSET introuvable : choisis le dossier des PSD');
        } finally {
            fs.rmSync(autre, { recursive: true, force: true });
        }
    }));

    test('Import PSD : la remontée s\'arrête après 3 dossiers parents', withTree((t) => {
        const { call } = host();
        // projet à 4 niveaux sous PROJ : p.aep dans PROJ/a/b/c/d -> PROJ est le 4e parent : trop loin
        const deep = path.join(t.root, 'PROJ', 'a', 'b', 'c', 'd');
        fs.mkdirSync(deep, { recursive: true });
        fs.writeFileSync(path.join(deep, 'p.aep'), 'x');
        app.project.file = new FakeFile(path.join(deep, 'p.aep'));
        assert.strictEqual(call('list', {}).folder, null);
        // à 3 niveaux (PROJ/a/b/c) : trouvé
        const near = path.join(t.root, 'PROJ', 'a', 'b', 'c');
        fs.writeFileSync(path.join(near, 'p.aep'), 'x');
        app.project.file = new FakeFile(path.join(near, 'p.aep'));
        assert.strictEqual(call('list', {}).folder, t.asset);
    }));

    test('Import PSD : pickFolder renvoie le dossier choisi, départ = dossier du projet (selectDlg), null si annulé', withTree((t) => {
        const { call } = host();
        app.project.file = new FakeFile(t.aep);
        FakeFolder.selectResult = new FakeFolder(t.asset);
        assert.deepStrictEqual(call('pickFolder', {}), { folder: t.asset });
        assert.strictEqual(FakeFolder.selectCalls.length, 1);
        assert.strictEqual(FakeFolder.selectCalls[0].start.fsName, t.projet);
        assert.strictEqual(FakeFolder.selectCalls[0].prompt, 'Choisis le dossier des PSD');
        call('pickFolder', { from: t.asset });
        assert.strictEqual(FakeFolder.selectCalls[1].start.fsName, t.asset);
        FakeFolder.selectResult = null;
        assert.deepStrictEqual(call('pickFolder', {}), { folder: null });
    }));

    test('Import PSD : pickFolder, from absent du disque -> repli sur le dossier du projet', withTree((t) => {
        const { call } = host();
        app.project.file = new FakeFile(t.aep);
        call('pickFolder', { from: path.join(t.root, 'nulle-part') });
        assert.strictEqual(FakeFolder.selectCalls[0].start.fsName, t.projet);
    }));

    test('Import PSD : pickFolder, projet non enregistré et sans from -> dialogue statique, sans départ', withTree((t) => {
        const { call } = host();
        app.project.file = null;
        FakeFolder.selectResult = new FakeFolder(t.asset);
        assert.deepStrictEqual(call('pickFolder', {}), { folder: t.asset });
        assert.strictEqual(FakeFolder.selectCalls.length, 1);
        assert.strictEqual(FakeFolder.selectCalls[0].start, null);
        // from existant mais projet non enregistré : le départ est from
        call('pickFolder', { from: t.root });
        assert.strictEqual(FakeFolder.selectCalls[1].start.fsName, t.root);
    }));

    test('Import PSD : naturalCompare (nombres, casse, zéros en tête départagés) et isPsdName', () => {
        const { sandbox } = host();
        const core = sandbox.SIMING.getTool('psdimport')._core;
        const cmp = core.naturalCompare;
        assert.ok(cmp('2.psd', '10.psd') < 0);
        assert.ok(cmp('a2.psd', 'a10.psd') < 0);
        assert.strictEqual(cmp('Fond.psd', 'fond.psd') < 0 || cmp('Fond.psd', 'fond.psd') > 0, true);   // jamais 0 : déterministe
        assert.ok(cmp('Fond.psd', 'fond.psd') !== cmp('fond.psd', 'Fond.psd'));
        assert.ok(cmp('01.psd', '1.psd') !== 0);
        assert.strictEqual(cmp('01.psd', '1.psd'), -cmp('1.psd', '01.psd'));
        assert.strictEqual(cmp('a.psd', 'a.psd'), 0);
        assert.ok(cmp('b.psd', 'A2.psd') > 0);
        assert.strictEqual(core.isPsdName('x.PSD'), true);
        assert.strictEqual(core.isPsdName('._x.psd'), false);
        assert.strictEqual(core.isPsdName('notes.txt'), false);
    });
};
