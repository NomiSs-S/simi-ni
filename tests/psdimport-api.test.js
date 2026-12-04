'use strict';
/* API hôte d'Import PSD (dossier, liste des PSD, calques de forme), appelée comme par le pont, sur le faux AE. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { loadHost, callHost, app } = require('./helpers');
const { FootageItem, FileSource, FakeFile, FakeFolder, FakeComp, BlendingMode, CompItem, FolderItem } = require('./fake-ae');

const MENU_COMMANDS_DEFAULT = app.menuNames;   // commandes d'un After Effects en anglais (remises avant chaque scène)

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
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'simini-psd-'));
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
        const autre = fs.mkdtempSync(path.join(os.tmpdir(), 'simini-psd-autre-'));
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
        const core = sandbox.SIMINI.getTool('psdimport')._core;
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

    // ------------------------------------------------------------------------
    //  replaceWithShape : calque de forme d'après le JSON
    // ------------------------------------------------------------------------

    /** Forme de la Task 2 : rectangle arrondi 859 × 203, contour de 2 px (boîte de pixels 861 × 205 en 759, 272). */
    const shapeOf = (over) => Object.assign({
        match: { name: 'Rectangle 1', nth: 0 },
        box: { left: 759, top: 272, right: 1620, bottom: 477 }, canvas: { width: 1920, height: 1080 },
        opacity: 100, fillOpacity: 100, blend: 'normal', hidden: false,
        paths: [{ type: 'rect', center: [1189.5, 374.5], size: [859, 203], rotation: 0, roundness: 55 }],
        fill: { type: 'solid', color: [0.2, 0.4, 0.6] },
        stroke: { width: 2, color: [1, 0.5, 0], align: 'center' },
        styles: [],
    }, over || {});

    const setState = (st, matchName, v) => { st.transform.children.find((c) => c.matchName === matchName).value = v; };

    /** Comp 1920 × 1080 : « Haut », le calque PSD « Rectangle 1 » (index 2, ancre [430.5, 102.5],
     *  position [1189.5, 374.5] sauf `pos`, métrage de `size` px, 861 × 205 par défaut = sa boîte), « Bas ».
     *  `layer` : champs d'état du calque PSD. */
    function psdScene(opts) {
        const o = opts || {};
        const { sandbox } = host();
        app.undoGroups = [];
        app.commands = [];
        app.menuNames = MENU_COMMANDS_DEFAULT;
        const comp = new FakeComp(100, 'PSD', { width: 1920, height: 1080 });
        app.project.activeItem = comp;
        comp.addLayer('Haut');
        const size = o.size || [861, 205];
        const source = new FootageItem('Rectangle 1/1.psd', {}, { width: size[0], height: size[1] });
        const st = comp.addLayer('Rectangle 1', Object.assign({ startTime: 1, inPoint: 1.5, outPoint: 6, source }, o.layer || {}));
        setState(st, 'ADBE Anchor Point', [430.5, 102.5]);
        setState(st, 'ADBE Position', o.pos || [1189.5, 374.5]);
        if (o.scale) setState(st, 'ADBE Scale', o.scale);
        if (o.rotation) setState(st, 'ADBE Rotate Z', o.rotation);
        if (o.opacity !== undefined) setState(st, 'ADBE Opacity', o.opacity);
        comp.addLayer('Bas');
        const core = sandbox.SIMINI.getTool('psdimport')._core;
        return { comp, st, core, run: (shape) => core.replaceWithShape(comp, comp.layer(2), shape) };
    }

    const groupOf = (layer, n) => layer.property('ADBE Root Vectors Group').property(n);
    const itemOf = (layer, n, match) => groupOf(layer, n).property('ADBE Vectors Group').property(match);
    const trProp = (layer, n, match) => groupOf(layer, n).property('ADBE Vector Transform Group').property(match);
    /** Valeur copiée hors du bac à sable (les tableaux du moteur hôte ont un autre prototype). */
    const plain = (v) => JSON.parse(JSON.stringify(v));
    const names = (comp) => comp.layers.map((s) => s.name);

    test('Import PSD : replaceWithShape recrée le rectangle arrondi en calque de forme au même index (RF1)', () => {
        const { comp, st, run } = psdScene({ opacity: 80 });
        st.blendingMode = BlendingMode.MULTIPLY;
        const out = run(shapeOf({ blend: 'multiply', opacity: 80 }));
        assert.ok(out, 'un calque de forme');
        assert.deepStrictEqual(names(comp), ['Haut', 'Rectangle 1', 'Bas']);
        assert.strictEqual(comp.numLayers, 3);
        assert.ok(comp.layers.indexOf(st) < 0, 'original supprimé');
        const layer = comp.layer(2);
        assert.strictEqual(layer._state.kind, 'shape');
        assert.strictEqual(out.index, 2);
        assert.deepStrictEqual(plain(layer.property('ADBE Transform Group').property('ADBE Anchor Point').value), [0, 0]);
        assert.deepStrictEqual(plain(layer.property('ADBE Transform Group').property('ADBE Position').value), [0, 0]);
        assert.strictEqual(layer.property('ADBE Transform Group').property('ADBE Opacity').value, 80);
        assert.strictEqual(layer.blendingMode, BlendingMode.MULTIPLY);
        assert.strictEqual(layer.enabled, true);
        assert.strictEqual(layer.locked, false);
        assert.strictEqual(layer.startTime, 1);
        assert.strictEqual(layer.inPoint, 1.5);
        assert.strictEqual(layer.outPoint, 6);
        // un groupe : tracé, contour, remplissage (dans cet ordre)
        assert.strictEqual(layer.property('ADBE Root Vectors Group').numProperties, 1);
        const contents = groupOf(layer, 1).property('ADBE Vectors Group');
        assert.deepStrictEqual([1, 2, 3].map((i) => contents.property(i).matchName),
            ['ADBE Vector Shape - Rect', 'ADBE Vector Graphic - Stroke', 'ADBE Vector Graphic - Fill']);
        const rect = 'ADBE Vector Shape - Rect';
        assert.deepStrictEqual(plain(itemOf(layer, 1, rect).property('ADBE Vector Rect Size').value), [859, 203]);
        assert.deepStrictEqual(plain(itemOf(layer, 1, rect).property('ADBE Vector Rect Position').value), [1189.5, 374.5]);
        assert.strictEqual(itemOf(layer, 1, rect).property('ADBE Vector Rect Roundness').value, 55);
        assert.deepStrictEqual(plain(itemOf(layer, 1, 'ADBE Vector Graphic - Fill').property('ADBE Vector Fill Color').value), [0.2, 0.4, 0.6, 1]);
        assert.strictEqual(itemOf(layer, 1, 'ADBE Vector Graphic - Fill').property('ADBE Vector Fill Opacity').value, 100);
        const stroke = itemOf(layer, 1, 'ADBE Vector Graphic - Stroke');
        assert.deepStrictEqual(plain(stroke.property('ADBE Vector Stroke Color').value), [1, 0.5, 0, 1]);
        assert.strictEqual(stroke.property('ADBE Vector Stroke Width').value, 2);
        // pas de rotation : le groupe garde sa transformation d'origine
        assert.strictEqual(trProp(layer, 1, 'ADBE Vector Rotation').value, 0);
        assert.deepStrictEqual(plain(trProp(layer, 1, 'ADBE Vector Anchor').value), [0, 0]);
        assert.deepStrictEqual(plain(trProp(layer, 1, 'ADBE Vector Position').value), [0, 0]);
        assert.deepStrictEqual(app.undoGroups, [], 'aucun groupe d\'annulation ouvert ici : c\'est l\'appelant qui le fait');
    });

    test('Import PSD : replaceWithShape, métrage à la taille du document (calque de forme importé par After) -> la forme est à sa place', () => {
        // After importe un calque de forme en 1920 × 1080, ancre et position au centre, tracé en masque
        const { comp, st, run } = psdScene({ size: [1920, 1080], pos: [960, 540] });
        setState(st, 'ADBE Anchor Point', [960, 540]);
        const out = run(shapeOf({ canvas: { width: 1920, height: 1080 } }));
        assert.ok(out, 'un calque de forme');
        const layer = comp.layer(2);
        assert.deepStrictEqual(plain(layer.property('ADBE Transform Group').property('ADBE Position').value), [0, 0]);
        assert.deepStrictEqual(plain(itemOf(layer, 1, 'ADBE Vector Shape - Rect').property('ADBE Vector Rect Position').value), [1189.5, 374.5]);
        // décalé de +100, +50 dans la compo : la forme suit
        const moved = psdScene({ size: [1920, 1080], pos: [1060, 590] });
        setState(moved.st, 'ADBE Anchor Point', [960, 540]);
        assert.ok(moved.run(shapeOf({ canvas: { width: 1920, height: 1080 } })));
        assert.deepStrictEqual(plain(moved.comp.layer(2).property('ADBE Transform Group').property('ADBE Position').value), [100, 50]);
    });

    test('Import PSD : replaceWithShape, métrage ni à la taille de la boîte ni à celle du document -> panne visible, calque intact', () => {
        const { comp, st, core, run } = psdScene({ size: [1000, 600] });
        assert.strictEqual(run(shapeOf({ canvas: { width: 1920, height: 1080 } })), null);
        assert.ok(comp.layers.indexOf(st) >= 0);
        assert.strictEqual(core.lastFailure().name, 'Mismatch');
    });

    test('Import PSD : replaceWithShape, RF3, calque PSD décalé dans la compo -> la forme suit (position du calque)', () => {
        const { comp, run } = psdScene({ pos: [1289.5, 424.5] });   // +100, +50
        const out = run(shapeOf());
        assert.ok(out);
        const layer = comp.layer(2);
        const pos = plain(layer.property('ADBE Transform Group').property('ADBE Position').value);
        assert.deepStrictEqual(pos, [100, 50]);
        // position du rectangle dans la compo = position du calque + position du rectangle
        const rectPos = plain(itemOf(layer, 1, 'ADBE Vector Shape - Rect').property('ADBE Vector Rect Position').value);
        assert.deepStrictEqual([pos[0] + rectPos[0], pos[1] + rectPos[1]], [1289.5, 424.5]);
    });

    test('Import PSD : replaceWithShape, RF5, calque verrouillé et masqué -> forme verrouillée et masquée, original supprimé', () => {
        const { comp, st, run } = psdScene({ layer: { locked: true, enabled: false } });
        const out = run(shapeOf());
        assert.ok(out);
        assert.ok(comp.layers.indexOf(st) < 0);
        const layer = comp.layer(2);
        assert.strictEqual(layer.locked, true);
        assert.strictEqual(layer.enabled, false);
        assert.deepStrictEqual(names(comp), ['Haut', 'Rectangle 1', 'Bas']);
    });

    test('Import PSD : replaceWithShape reprend le parent du calque PSD', () => {
        const { comp, st, run } = psdScene();
        const boss = comp.addLayer('Parent');
        st.parent = boss;
        assert.ok(run(shapeOf()));
        const idx = comp.layers.indexOf(boss) + 1;
        const layer = comp.layer(2);
        assert.strictEqual(layer.parent.index, idx);
    });

    test('Import PSD : replaceWithShape refuse un calque PSD mis à l\'échelle ou tourné, et le laisse intact', () => {
        for (const o of [{ scale: [50, 50] }, { scale: [100, 80] }, { rotation: 15 }]) {
            const { comp, st, run } = psdScene(o);
            assert.strictEqual(run(shapeOf()), null);
            assert.deepStrictEqual(names(comp), ['Haut', 'Rectangle 1', 'Bas']);
            assert.strictEqual(comp.layers[1], st);
        }
    });

    test('Import PSD : replaceWithShape, contour intérieur ou extérieur -> null (le contour d\'After est centré), calque intact', () => {
        for (const align of ['inside', 'outside']) {
            const { comp, st, run } = psdScene();
            assert.strictEqual(run(shapeOf({ stroke: { width: 4, color: [0, 0, 0], align } })), null);
            assert.strictEqual(comp.numLayers, 3);
            assert.strictEqual(comp.layers[1], st);
        }
    });

    test('Import PSD : replaceWithShape sans contour ni remplissage, opacité du fond sur les deux', () => {
        const a = psdScene();
        const bare = a.run(shapeOf({ fill: null, stroke: null }));
        assert.ok(bare);
        assert.strictEqual(a.comp.layer(2).property('ADBE Root Vectors Group').property(1).property('ADBE Vectors Group').numProperties, 1);
        const b = psdScene();
        assert.ok(b.run(shapeOf({ fillOpacity: 40 })));
        const layer = b.comp.layer(2);
        assert.strictEqual(itemOf(layer, 1, 'ADBE Vector Graphic - Fill').property('ADBE Vector Fill Opacity').value, 40);
        assert.strictEqual(itemOf(layer, 1, 'ADBE Vector Graphic - Stroke').property('ADBE Vector Stroke Opacity').value, 40);
    });

    test('Import PSD : replaceWithShape, rectangle tourné -> la rotation est sur le groupe, autour du centre', () => {
        const { comp, run } = psdScene();
        assert.ok(run(shapeOf({ paths: [{ type: 'rect', center: [1189.5, 374.5], size: [859, 203], rotation: 30, roundness: 0 }] })));
        const layer = comp.layer(2);
        assert.strictEqual(trProp(layer, 1, 'ADBE Vector Rotation').value, 30);
        assert.deepStrictEqual(plain(trProp(layer, 1, 'ADBE Vector Anchor').value), [1189.5, 374.5]);
        assert.deepStrictEqual(plain(trProp(layer, 1, 'ADBE Vector Position').value), [1189.5, 374.5]);
        assert.deepStrictEqual(plain(itemOf(layer, 1, 'ADBE Vector Shape - Rect').property('ADBE Vector Rect Position').value), [1189.5, 374.5]);
    });

    test('Import PSD : replaceWithShape, ellipse tournée -> rotation sur le groupe', () => {
        const { comp, run } = psdScene();
        assert.ok(run(shapeOf({ paths: [{ type: 'ellipse', center: [900, 300], size: [200, 100], rotation: -45 }] })));
        assert.strictEqual(trProp(comp.layer(2), 1, 'ADBE Vector Rotation').value, -45);
        assert.deepStrictEqual(trProp(comp.layer(2), 1, 'ADBE Vector Anchor').value, [900, 300]);
    });

    test('Import PSD : replaceWithShape, sous-tracés sans contour : un seul groupe, tous les tracés, un seul remplissage', () => {
        const { comp, run } = psdScene();
        const paths = [
            { type: 'ellipse', center: [900, 300], size: [200, 100], rotation: 0 },
            { type: 'path', vertices: [[10, 20], [110, 20], [60, 90]], inTangents: [[0, 0], [0, 0], [5, 5]], outTangents: [[1, 2], [0, 0], [0, 0]], closed: true },
            { type: 'path', vertices: [[0, 0], [50, 50]], inTangents: [[0, 0], [0, 0]], outTangents: [[0, 0], [0, 0]], closed: false },
        ];
        assert.ok(run(shapeOf({ paths, stroke: null })));
        const layer = comp.layer(2);
        assert.strictEqual(layer.property('ADBE Root Vectors Group').numProperties, 1);
        const contents = groupOf(layer, 1).property('ADBE Vectors Group');
        assert.deepStrictEqual([1, 2, 3, 4].map((i) => contents.property(i).matchName),
            ['ADBE Vector Shape - Ellipse', 'ADBE Vector Shape - Group', 'ADBE Vector Shape - Group', 'ADBE Vector Graphic - Fill']);
        const e = contents.property(1);
        assert.deepStrictEqual(plain(e.property('ADBE Vector Ellipse Size').value), [200, 100]);
        assert.deepStrictEqual(plain(e.property('ADBE Vector Ellipse Position').value), [900, 300]);
        const p = plain(contents.property(2).property('ADBE Vector Shape').value);
        assert.deepStrictEqual(p.vertices, [[10, 20], [110, 20], [60, 90]]);
        assert.deepStrictEqual(p.inTangents, [[0, 0], [0, 0], [5, 5]]);
        assert.deepStrictEqual(p.outTangents, [[1, 2], [0, 0], [0, 0]]);
        assert.strictEqual(p.closed, true);
        assert.strictEqual(contents.property(3).property('ADBE Vector Shape').value.closed, false);
    });

    test('Import PSD : replaceWithShape, deux rectangles (Rectangle 3) : un groupe, deux tracés, un remplissage ; chacun garde sa taille', () => {
        const { comp, run } = psdScene();
        const paths = [
            { type: 'rect', center: [800, 300], size: [100, 50], rotation: 0, roundness: 0 },
            { type: 'rect', center: [900, 320], size: [60, 40], rotation: 0, roundness: 8 },
        ];
        assert.ok(run(shapeOf({ paths, stroke: null, fillOpacity: 40 })));
        const layer = comp.layer(2);
        assert.strictEqual(layer.property('ADBE Root Vectors Group').numProperties, 1);
        const contents = groupOf(layer, 1).property('ADBE Vectors Group');
        assert.deepStrictEqual([1, 2, 3].map((i) => contents.property(i).matchName),
            ['ADBE Vector Shape - Rect', 'ADBE Vector Shape - Rect', 'ADBE Vector Graphic - Fill']);
        assert.deepStrictEqual(plain(contents.property(1).property('ADBE Vector Rect Size').value), [100, 50]);
        assert.deepStrictEqual(plain(contents.property(2).property('ADBE Vector Rect Position').value), [900, 320]);
        assert.strictEqual(contents.property(2).property('ADBE Vector Rect Roundness').value, 8);
        assert.strictEqual(contents.property(3).property('ADBE Vector Fill Opacity').value, 40);
    });

    test('Import PSD : replaceWithShape, plusieurs sous-tracés avec contour, ou dont un est tourné -> null, calque intact', () => {
        const rect = { type: 'rect', center: [800, 300], size: [100, 50], rotation: 0, roundness: 0 };
        const cases = [
            shapeOf({ paths: [rect, Object.assign({}, rect, { center: [900, 320] })] }),                                 // contour présent
            shapeOf({ paths: [rect, Object.assign({}, rect, { rotation: 20 })], stroke: null }),                         // un sous-tracé tourné
            shapeOf({ paths: [rect, { type: 'ellipse', center: [1, 1], size: [2, 2], rotation: -5 }], stroke: null }),   // idem, ellipse
        ];
        for (const shape of cases) {
            const { comp, st, core, run } = psdScene();
            assert.strictEqual(run(shape), null);
            assert.strictEqual(comp.numLayers, 3);
            assert.strictEqual(comp.layers[1], st);
            assert.strictEqual(core.lastFailure(), null, 'un refus n\'est pas une panne');
        }
    });

    test('Import PSD : replaceWithShape, ancien type de dégradé (gradient) -> refus (null) sans rien créer ; panne distincte du refus (lastFailure)', () => {
        const { comp, st, core, run } = psdScene();
        const grad = { type: 'gradient', kind: 'linear', angle: 0, stops: [{ pos: 0, color: [1, 0, 0] }, { pos: 1, color: [0, 0, 1] }], opacityStops: [] };
        assert.strictEqual(run(shapeOf({ fill: grad })), null);
        assert.strictEqual(core.lastFailure(), null, 'refus : pas de panne');
        assert.deepStrictEqual(names(comp), ['Haut', 'Rectangle 1', 'Bas']);
        assert.strictEqual(comp.layers[1], st);
        // panne imprévue (contour sans couleur) : tout est défait, la raison est gardée
        assert.strictEqual(run(shapeOf({ stroke: { width: 2, align: 'center' } })), null);
        const f = core.lastFailure();
        assert.ok(f && typeof f.name === 'string' && f.name.length > 0 && typeof f.message === 'string' && f.message.length > 0);
        assert.strictEqual(comp.numLayers, 3, 'pas de calque de forme à demi construit');
        assert.strictEqual(comp.layers[1], st);
        // l'état est remis à zéro à chaque appel
        assert.ok(run(shapeOf()));
        assert.strictEqual(core.lastFailure(), null);
    });

    test('Import PSD : replaceWithShape, panne en cours de route : calque verrouillé rétabli, original intact', () => {
        const { comp, st, core, run } = psdScene({ layer: { locked: true } });
        assert.strictEqual(run(shapeOf({ stroke: { width: 2, align: 'center' } })), null);
        assert.ok(core.lastFailure());
        assert.strictEqual(comp.layers[1], st);
        assert.strictEqual(st.locked, true);
        assert.strictEqual(comp.numLayers, 3);
    });

    test('Import PSD : replaceWithShape, contour : limite des angles de Photoshop (100)', () => {
        const { comp, run } = psdScene();
        assert.ok(run(shapeOf()));
        assert.strictEqual(itemOf(comp.layer(2), 1, 'ADBE Vector Graphic - Stroke').property('ADBE Vector Stroke Miter Limit').value, 100);
    });

    test('Import PSD : replaceWithShape, modes de fusion PSD -> BlendingMode ; inconnu ou absent d\'After -> null, calque intact', () => {
        const table = { normal: 'NORMAL', multiply: 'MULTIPLY', screen: 'SCREEN', overlay: 'OVERLAY', colorDodge: 'COLOR_DODGE', linearDodge: 'LINEAR_DODGE', luminosity: 'LUMINOSITY' };
        for (const key of Object.keys(table)) {
            const { comp, run } = psdScene();
            assert.ok(run(shapeOf({ blend: key })), key);
            assert.strictEqual(comp.layer(2).blendingMode, BlendingMode[table[key]], key);
        }
        for (const key of ['nimporte', 'subtract']) {   // subtract : énumération absente du faux AE
            const { comp, st, run } = psdScene();
            assert.strictEqual(run(shapeOf({ blend: key })), null, key);
            assert.strictEqual(comp.numLayers, 3);
            assert.strictEqual(comp.layers[1], st);
        }
    });

    test('Import PSD : replaceWithShape, chemin inconnu ou JSON sans boîte -> null, rien de créé', () => {
        const a = psdScene();
        assert.strictEqual(a.run(shapeOf({ paths: [{ type: 'star' }] })), null);
        assert.strictEqual(a.comp.numLayers, 3);
        const b = psdScene();
        assert.strictEqual(b.run(shapeOf({ box: undefined })), null);
        assert.strictEqual(b.comp.numLayers, 3);
        for (const box of [{ left: NaN, top: 272, right: 1620, bottom: 477 }, { left: 759, top: '272', right: 1620, bottom: 477 }, { left: 759, top: 272, right: Infinity, bottom: 477 }, { left: 759 }]) {
            const c = psdScene();
            assert.strictEqual(c.run(shapeOf({ box })), null, JSON.stringify(box));
            assert.strictEqual(c.comp.numLayers, 3);
        }
    });
    // ------------------------------------------------------------------------
    //  Styles de calque : recopiés du calque PSD (Copier, Coller), remplissage et contour à 100 %
    // ------------------------------------------------------------------------

    /** Styles que After a importés avec le PSD (voir FakeComp._state) : un blur de 29 à la lueur externe, une incrustation couleur. */
    const GLOW_AND_FILL = [{ style: 'outerGlow', values: { blur: 29 } }, 'solidFill'];
    /** Les styles d'un calque de forme : leur groupe, rendu visible (il l'est ou la lecture lève). */
    const stylesOf = (layer) => {
        const root = layer.property('ADBE Layer Styles');
        root.selected = true;
        root.selected = false;
        return root;
    };
    const hiddenStyles = (layer) => {
        try { layer.property('ADBE Layer Styles').selected = true; } catch (e) { return true; }
        return false;
    };
    /** Coller (commande 20) reste sans effet : le presse-papiers d'After refuse, ou la commande n'a rien à coller. */
    function withPasteIgnored(fn) {
        const real = app.executeCommand;
        app.executeCommand = function (id) { if (id === 20) { this.commands.push(id); return; } return real.call(this, id); };
        try { return fn(); } finally { app.executeCommand = real; }
    }
    const fillOpacityOf = (layer) => itemOf(layer, 1, 'ADBE Vector Graphic - Fill').property('ADBE Vector Fill Opacity').value;
    const strokeOpacityOf = (layer) => itemOf(layer, 1, 'ADBE Vector Graphic - Stroke').property('ADBE Vector Stroke Opacity').value;

    test('Import PSD : replaceWithShape, calque PSD à styles -> styles copiés (Copier puis Coller), remplissage et contour à 100 %', () => {
        const { comp, st, core, run } = psdScene({ layer: { styles: GLOW_AND_FILL } });
        const out = run(shapeOf({ fillOpacity: 40 }));
        assert.ok(out, 'une forme');
        assert.strictEqual(core.lastFailure(), null);
        assert.deepStrictEqual(app.commands, [19, 20], 'Copier puis Coller, rien d\'autre');
        assert.ok(comp.layers.indexOf(st) < 0, 'original supprimé');
        assert.deepStrictEqual(names(comp), ['Haut', 'Rectangle 1', 'Bas']);
        const layer = comp.layer(2);
        assert.strictEqual(layer._state.kind, 'shape');
        const root = stylesOf(layer);
        assert.strictEqual(root.property('outerGlow/enabled').enabled, true);
        assert.strictEqual(root.property('outerGlow/enabled').property('outerGlow/blur').value, 29, 'réglages copiés');
        assert.strictEqual(root.property('solidFill/enabled').enabled, true);
        assert.strictEqual(root.property('dropShadow/enabled').enabled, false);
        assert.strictEqual(fillOpacityOf(layer), 100, 'l\'opacité du fond est dans les options de fusion copiées');
        assert.strictEqual(strokeOpacityOf(layer), 100);
        assert.strictEqual(comp.selection.length, 0, 'sélection rétablie');
    });

    test('Import PSD : replaceWithShape, calque PSD sans style -> rien de copié, remplissage et contour à l\'opacité du fond', () => {
        const { comp, core, run } = psdScene();
        assert.ok(run(shapeOf({ fillOpacity: 40 })));
        assert.strictEqual(core.lastFailure(), null);
        assert.deepStrictEqual(app.commands, [], 'ni Copier ni Coller : le presse-papiers n\'est pas touché');
        const layer = comp.layer(2);
        assert.strictEqual(hiddenStyles(layer), true, 'la forme n\'a pas de style');
        assert.strictEqual(fillOpacityOf(layer), 40);
        assert.strictEqual(strokeOpacityOf(layer), 40);
    });

    test('Import PSD : replaceWithShape, calque PSD verrouillé à styles -> forme à styles, verrou reporté', () => {
        const { comp, st, run } = psdScene({ layer: { locked: true, styles: ['frameFX'] } });
        assert.ok(run(shapeOf()));
        assert.ok(comp.layers.indexOf(st) < 0);
        const layer = comp.layer(2);
        assert.strictEqual(layer.locked, true);
        assert.strictEqual(stylesOf(layer).property('frameFX/enabled').enabled, true);
    });

    test('Import PSD : replaceWithShape, la sélection de l\'utilisateur est rétablie (styles copiés ou non)', () => {
        for (const layerOpts of [{ styles: ['outerGlow'] }, {}]) {
            const { comp, run } = psdScene({ layer: layerOpts });
            comp.layer(1).selected = true;
            comp.layer(3).selected = true;
            assert.ok(run(shapeOf()));
            assert.deepStrictEqual(comp.selectedLayers.map((l) => l.name).sort(), ['Bas', 'Haut'], JSON.stringify(layerOpts));
        }
    });

    test('Import PSD : replaceWithShape, Coller sans effet -> panne visible, forme retirée, original intact (verrou compris), sélection rétablie', () => {
        const { comp, st, core, run } = psdScene({ layer: { locked: true, styles: ['outerGlow'] } });
        comp.layer(3).selected = true;
        const out = withPasteIgnored(() => run(shapeOf()));
        assert.strictEqual(out, null);
        const f = core.lastFailure();
        assert.ok(f && /Coller/.test(f.message), 'panne notée : ' + JSON.stringify(f));
        assert.deepStrictEqual(app.commands, [19, 20]);
        assert.strictEqual(comp.numLayers, 3, 'pas de forme à demi faite');
        assert.strictEqual(comp.layers[1], st, 'original resté en place');
        assert.strictEqual(st.locked, true);
        assert.deepStrictEqual(comp.selectedLayers.map((l) => l.name), ['Bas']);
    });

    test('Import PSD : replaceWithShape, la compo n\'est pas la compo active -> panne visible, ni Copier ni Coller lancés', () => {
        const { comp, st, core, run } = psdScene({ layer: { styles: ['outerGlow'] } });
        app.project.activeItem = new FakeComp(77, 'Autre');
        assert.strictEqual(run(shapeOf()), null);
        assert.ok(core.lastFailure(), 'panne visible');
        assert.deepStrictEqual(app.commands, []);
        assert.strictEqual(comp.layers[1], st);
        assert.strictEqual(comp.numLayers, 3);
    });

    test('Import PSD : copyLayerStyles, true avec des styles (groupe de la cible visible), false sans, rien lancé dans ce cas', () => {
        const { comp, core } = psdScene({ layer: { styles: ['bevelEmboss'] } });
        const target = comp.layer(1);
        assert.strictEqual(core.copyLayerStyles(comp, comp.layer(3), target), false, 'Bas n\'a aucun style');
        assert.deepStrictEqual(app.commands, []);
        assert.strictEqual(hiddenStyles(target), true);
        assert.strictEqual(core.copyLayerStyles(comp, comp.layer(2), target), true);
        assert.deepStrictEqual(app.commands, [19, 20]);
        assert.strictEqual(stylesOf(target).property('bevelEmboss/enabled').enabled, true);
        assert.strictEqual(hiddenStyles(comp.layer(3)), true, 'les autres calques n\'ont rien reçu');
        assert.strictEqual(comp.selection.length, 0);
    });

    test('Import PSD : copyLayerStyles, le presse-papiers d\'une copie précédente ne donne pas le succès d\'un collage sans effet', () => {
        const { comp, core } = psdScene({ layer: { styles: ['outerGlow'] } });
        assert.strictEqual(core.copyLayerStyles(comp, comp.layer(2), comp.layer(1)), true);   // remplit le presse-papiers
        // Coller ignoré : la cible n'a toujours rien, l'échec est détecté (pas de succès supposé)
        assert.throws(() => withPasteIgnored(() => core.copyLayerStyles(comp, comp.layer(2), comp.layer(3))), /Coller/);
        assert.strictEqual(hiddenStyles(comp.layer(3)), true);
    });

    // ------------------------------------------------------------------------
    //  Dégradé linéaire à deux couleurs : remplissage de la couleur de départ + effet Dégradé
    // ------------------------------------------------------------------------

    const rampOf = (over) => Object.assign({ type: 'ramp', start: [1000, 500], end: [1400, 300], startColor: [1, 0, 0], endColor: [0, 0, 1] }, over || {});
    const rampFx = (layer) => layer.property('ADBE Effect Parade').property('ADBE Ramp');
    const fx = (layer, n) => plain(rampFx(layer).property('ADBE Ramp-000' + n).value);

    test('Import PSD : replaceWithShape, dégradé (ramp) -> remplissage de la couleur de départ et effet Dégradé aux bons paramètres', () => {
        const { comp, core, run } = psdScene();
        assert.ok(run(shapeOf({ fill: rampOf(), stroke: null })));
        assert.strictEqual(core.lastFailure(), null);
        const layer = comp.layer(2);
        assert.deepStrictEqual(fillOf(layer), [1, 0, 0, 1], 'couleur de départ');
        assert.strictEqual(fillOpacityOf(layer), 100);
        assert.ok(rampFx(layer), 'effet Dégradé posé');
        assert.deepStrictEqual(fx(layer, 1), [1000, 500], 'point de départ tel quel');
        assert.deepStrictEqual(fx(layer, 2), [1, 0, 0, 1]);
        assert.deepStrictEqual(fx(layer, 3), [1400, 300], 'point d\'arrivée tel quel');
        assert.deepStrictEqual(fx(layer, 4), [0, 0, 1, 1]);
        assert.strictEqual(fx(layer, 5), 1, 'linéaire');
        assert.strictEqual(fx(layer, 6), 0, 'sans dispersion');
        assert.strictEqual(fx(layer, 7), 0, 'rien de l\'original');
        assert.strictEqual(layer.property('ADBE Effect Parade').numProperties, 1);
        // l'ancre du calque de forme est [0, 0] : les points (coordonnées du document) valent dans l'espace du calque
        assert.deepStrictEqual(plain(layer.property('ADBE Transform Group').property('ADBE Anchor Point').value), [0, 0]);
    });

    test('Import PSD : replaceWithShape, dégradé, calque PSD décalé dans la compo -> les points restent en coordonnées du document, la forme suit par sa position', () => {
        const { comp, run } = psdScene({ pos: [1289.5, 424.5] });
        assert.ok(run(shapeOf({ fill: rampOf(), stroke: null })));
        const layer = comp.layer(2);
        assert.deepStrictEqual(plain(layer.property('ADBE Transform Group').property('ADBE Position').value), [100, 50]);
        assert.deepStrictEqual(fx(layer, 1), [1000, 500]);
        assert.deepStrictEqual(fx(layer, 3), [1400, 300]);
    });

    test('Import PSD : replaceWithShape, dégradé : opacité du fond sur le remplissage ; avec des styles, 100 % et styles copiés', () => {
        const a = psdScene();
        assert.ok(a.run(shapeOf({ fill: rampOf(), stroke: null, fillOpacity: 40 })));
        assert.strictEqual(fillOpacityOf(a.comp.layer(2)), 40);
        const b = psdScene({ layer: { styles: ['outerGlow'] } });
        assert.ok(b.run(shapeOf({ fill: rampOf(), stroke: null, fillOpacity: 40 })));
        assert.strictEqual(fillOpacityOf(b.comp.layer(2)), 100);
        assert.ok(rampFx(b.comp.layer(2)), 'effet Dégradé aussi');
        assert.strictEqual(stylesOf(b.comp.layer(2)).property('outerGlow/enabled').enabled, true);
    });

    test('Import PSD : replaceWithShape, dégradé avec un contour, ou incomplet, ou d\'un autre genre -> refus silencieux, calque intact', () => {
        const cases = [
            shapeOf({ fill: rampOf() }),                                              // contour présent
            shapeOf({ fill: rampOf({ start: [1] }), stroke: null }),
            shapeOf({ fill: rampOf({ end: undefined }), stroke: null }),
            shapeOf({ fill: rampOf({ startColor: [1, 0] }), stroke: null }),
            shapeOf({ fill: rampOf({ endColor: undefined }), stroke: null }),
            shapeOf({ fill: { type: 'gradient', kind: 'radial', stops: [] }, stroke: null }),   // l'ancien genre n'existe plus
            shapeOf({ fill: { type: 'pattern' } }),
        ];
        for (const shape of cases) {
            const { comp, st, core, run } = psdScene();
            assert.strictEqual(run(shape), null, JSON.stringify(shape.fill));
            assert.strictEqual(core.lastFailure(), null, 'refus, pas panne');
            assert.strictEqual(comp.numLayers, 3);
            assert.strictEqual(comp.layers[1], st);
        }
    });

    test('Import PSD : ellipse de la planche test (dégradé bleu -> gris) lue par shapes() puis recréée : effet Dégradé aux points mesurés dans After', () => {
        const reader = require('../extension/client/js/psd/reader.js');
        const shapesOf = require('../extension/client/js/psd/shapes.js');
        const doc = reader.read(fs.readFileSync(path.join(__dirname, 'fixtures/psd/planche-test.psd')));
        const shape = shapesOf(doc).filter((s) => s.match.name === 'Ellipse 1')[0];
        assert.ok(shape && shape.fill.type === 'ramp', 'dégradé lu');
        const { comp, core, run } = psdScene({ size: [shape.box.right - shape.box.left, shape.box.bottom - shape.box.top] });
        assert.ok(run(shape), 'forme recréée');
        assert.strictEqual(core.lastFailure(), null);
        const layer = comp.layer(2);
        const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 0.01);
        assert.ok(near(fx(layer, 1), [516.72, 562.42]), JSON.stringify(fx(layer, 1)));
        assert.ok(near(fx(layer, 3), [204.28, 176.58]), JSON.stringify(fx(layer, 3)));
        assert.ok(near(fx(layer, 2), [9.9455 / 255, 107.2685 / 255, 169 / 255, 1]), 'bleu');
        assert.ok(near(fx(layer, 4), [241.0934 / 255, 242.0817 / 255, 243 / 255, 1]), 'gris');
    });

    // ------------------------------------------------------------------------
    //  Débordement des styles (précompos recadrées) : vrais noms de groupes
    // ------------------------------------------------------------------------

    test('Import PSD : styleOverflow lit les groupes « <sorte>/enabled » : distance + flou de l\'ombre, flou de la lueur, le plus grand ; styles coupés ignorés', () => {
        const overflow = (styles) => { const s = psdScene({ layer: { styles } }); return s.core.styleOverflow(s.comp.layer(2)); };
        const shadow = { style: 'dropShadow', values: { distance: 7, blur: 12 } };
        assert.strictEqual(overflow([shadow, { style: 'outerGlow', values: { blur: 15 } }]), 19, 'ombre portée : 7 + 12');
        assert.strictEqual(overflow([shadow, { style: 'outerGlow', values: { blur: 30 } }, { style: 'frameFX', values: { size: 4 } }]), 30, 'lueur externe');
        assert.strictEqual(overflow([{ style: 'frameFX', values: { size: 4 } }]), 4, 'contour');
        assert.strictEqual(overflow([{ style: 'bevelEmboss', values: { blur: 9 } }]), 9, 'biseautage');
        // style coupé qui garde des valeurs : ignoré
        const off = psdScene({ layer: { styles: ['solidFill'] } });
        off.st.layerStyles.children.filter((c) => c.matchName === 'dropShadow/enabled')[0].children.forEach((c) => { c.value = 50; });
        assert.strictEqual(off.core.styleOverflow(off.comp.layer(2)), 0);
        // aucun style : 0
        assert.strictEqual(overflow(undefined), 0);
    });

    test('Import PSD : cropPrecomp compte le débordement des styles (ombre portée) dans la boîte recadrée', () => {
        const { sub, states, crop } = cropScene([
            { name: 'A', rect: { left: 0, top: 0, width: 100, height: 100 }, pos: [300, 400], styles: [{ style: 'dropShadow', values: { distance: 7, blur: 12 } }] },
        ]);
        assert.strictEqual(crop(), true);
        assert.deepStrictEqual([sub.width, sub.height], [138, 138], '100 + 2 × 19');
        assert.deepStrictEqual(valueOf(states.A, 'ADBE Position'), [19, 19]);
    });

    test('Import PSD : replaceWithShape sur le vrai PSD (Rectangle 1) n\'est pas refusé pour son mode de fusion ; mul / scrn -> MULTIPLY / SCREEN', () => {
        const reader = require('../extension/client/js/psd/reader.js');
        const shapesOf = require('../extension/client/js/psd/shapes.js');
        const bytes = fs.readFileSync(path.join(__dirname, 'fixtures/psd/planche-test.psd'));
        const rect1 = (doc) => shapesOf(doc).filter((s) => s.match.name === 'Rectangle 1' && s.match.nth === 0)[0];
        const real = rect1(reader.read(bytes));
        assert.ok(real, 'forme lue');
        assert.strictEqual(real.blend, 'normal');
        const a = psdScene();
        assert.ok(a.run(real), 'le vrai Rectangle 1 est recréé');
        assert.strictEqual(a.comp.layer(2).blendingMode, BlendingMode.NORMAL);
        for (const [code, mode] of [['mul ', 'MULTIPLY'], ['scrn', 'SCREEN'], ['over', 'OVERLAY'], ['div ', 'COLOR_DODGE'], ['lddg', 'LINEAR_DODGE']]) {
            const doc = reader.read(bytes);
            const layer = doc.layers.filter((l) => l.name === 'Rectangle 1')[0];
            layer.blend = code;
            const shape = rect1(doc);
            const s = psdScene();
            assert.ok(s.run(shape), code);
            assert.strictEqual(s.comp.layer(2).blendingMode, BlendingMode[mode], code);
        }
    });

    // ---- Revue finale : vrais descripteurs jusqu'à l'hôte, taille du métrage, compo active, limite des angles ----

    test('Import PSD : C1, « Rectangle » de 7.psd passe les contrôles de l\'hôte, sans style lu (sauté si le fichier manque)', () => {
        const REAL = process.env.SIMINI_PSD_SAMPLES ? process.env.SIMINI_PSD_SAMPLES + '/7.psd' : '';
        if (!fs.existsSync(REAL)) return;
        const reader = require('../extension/client/js/psd/reader.js');
        const shapesOf = require('../extension/client/js/psd/shapes.js');
        const shape = shapesOf(reader.read(fs.readFileSync(REAL))).filter((s) => s.match.name === 'Rectangle ')[0];
        assert.ok(shape, 'forme lue');
        assert.ok(!('styles' in shape));
        const { core, run } = psdScene({ size: [shape.box.right - shape.box.left, shape.box.bottom - shape.box.top], layer: { styles: ['outerGlow'] } });
        assert.ok(run(shape), 'non refusé');
        assert.strictEqual(core.lastFailure(), null);
    });

    test('Import PSD : I4, métrage d\'une autre taille que la boîte du PSD -> panne visible, calque PSD gardé ; 1 px toléré', () => {
        for (const size of [[900, 205], [861, 240], [863, 205]]) {
            const { comp, st, core, run } = psdScene({ size });
            assert.strictEqual(run(shapeOf()), null, JSON.stringify(size));
            const f = core.lastFailure();
            assert.ok(f && f.name === 'Mismatch' && /boîte/.test(f.message), JSON.stringify(f));
            assert.strictEqual(comp.numLayers, 3, 'rien de créé');
            assert.strictEqual(comp.layers[1], st);
        }
        for (const size of [[862, 204], [860, 206]]) {
            const { core, run } = psdScene({ size });
            assert.ok(run(shapeOf()), 'anticrénelage : ' + JSON.stringify(size));
            assert.strictEqual(core.lastFailure(), null);
        }
        // pas un métrage (source absente) : panne aussi
        const { core, run } = psdScene({ layer: { source: null } });
        assert.strictEqual(run(shapeOf()), null);
        assert.strictEqual(core.lastFailure().name, 'Mismatch');
    });

    test('Import PSD : I4, importBatch, métrage plus grand que la boîte (styles fusionnés par After) -> « forme en erreur »', () => {
        const { call } = importScene();
        app.importRecipes[PSD_A] = { layers: [{ name: 'Rectangle 1', size: [1021, 365] }] };
        const r = call('importBatch', { items: [{ path: PSD_A, shapes: [shapeOf()] }], rules: RULES });
        assert.deepStrictEqual(r.status, { text: '1 PSD importé · 1 forme en erreur · Ctrl+Z pour annuler', level: 'warn' });
        assert.deepStrictEqual(kinds(itemById(r.imported[0].compId)), ['av'], 'le calque PSD reste');
        assert.deepStrictEqual(r.report.skipped, ['1.psd › Rectangle 1 : forme non recréée, boîte du calque After différente de celle du PSD (1021 × 365 pour 861 × 205)'], 'M1 : la raison remonte');
    });

    test('Import PSD : I2, compo restée hors du viewer -> le PSD reste importé, formes et textes sautés et dits, rien lancé, la compo active d\'avant intacte', () => {
        const real = FakeComp.prototype.openInViewer;
        FakeComp.prototype.openInViewer = function () { app.viewerOpens.push(this.id); return null; };   // le viewer ne change pas
        try {
            const { call, before } = importScene();
            before.addLayer('Animé', { psdText: 'Animé' });
            before.select(before.layers[0]);
            const r = call('importBatch', { items: [{ path: PSD_A, shapes: [shapeOf()] }], rules: RULES });
            assert.deepStrictEqual(r.status, { text: '1 PSD importé · 2 avertissements · Ctrl+Z pour annuler', level: 'warn' });
            assert.deepStrictEqual(r.report.skipped, [
                '1.psd › 1 : formes non recréées (Compo non active dans le visualiseur : 1)',
                '1.psd › 1 : textes non convertis (Compo non active dans le visualiseur : 1)',
            ]);
            assert.strictEqual(r.imported.length, 1, 'le PSD reste importé');
            assert.deepStrictEqual(app.commands, [], 'aucune commande de menu');
            assert.deepStrictEqual(kinds(before), ['av'], 'compo d\'avant intacte');
            assert.deepStrictEqual(kinds(itemById(r.imported[0].compId).layers[0].source), ['av', 'av', 'av'], 'ni forme ni texte');
            assert.deepStrictEqual(itemById(r.imported[0].compId).layers[0].source.layers.map((s) => s.label), [8, 8, 8], 'les étapes suivantes se font');
        } finally {
            FakeComp.prototype.openInViewer = real;
        }
    });

    test('Import PSD : I2, une étape qui échoue ne fait pas retirer le PSD : seule la compo concernée la perd', () => {
        const real = FakeComp.prototype.openInViewer;
        FakeComp.prototype.openInViewer = function () {
            if (this.name === 'Sous') throw new Error('viewer indisponible');
            return real.call(this);
        };
        try {
            const { call } = importScene();
            app.importRecipes[PSD_A] = { layers: [
                { name: 'Titre', psdText: 'Titre' },
                { name: 'Sous', group: { layers: [{ name: 'Texte', psdText: 'Texte' }] } },
            ] };
            const r = call('importBatch', { items: [{ path: PSD_A, shapes: null }], rules: RULES });
            assert.deepStrictEqual(r.status, { text: '1 PSD importé · 1 texte · 1 avertissement · Ctrl+Z pour annuler', level: 'warn' });
            assert.deepStrictEqual(r.report.skipped, ['1.psd › Sous : textes non convertis (viewer indisponible)']);
            const outer = itemById(r.imported[0].compId);
            assert.deepStrictEqual(kinds(outer), ['text', 'av'], 'le texte de la compo du PSD est converti');
            assert.deepStrictEqual(kinds(outer.layers[1].source), ['av'], 'celui de la précompo ne l\'est pas');
        } finally {
            FakeComp.prototype.openInViewer = real;
        }
    });

    test('Import PSD : M6, limite des angles du contour reprise du PSD', () => {
        const { comp, run } = psdScene();
        assert.ok(run(shapeOf({ stroke: { width: 2, color: [1, 0.5, 0], align: 'center', miterLimit: 4 } })));
        assert.strictEqual(itemOf(comp.layer(2), 1, 'ADBE Vector Graphic - Stroke').property('ADBE Vector Stroke Miter Limit').value, 4);
    });

    // ------------------------------------------------------------------------
    //  importBatch : import du lot (compo, formes, textes, libellés), sur le faux importFile
    // ------------------------------------------------------------------------

    const PSD_A = path.join(os.tmpdir(), 'simini-import-test', '1.psd');
    const PSD_B = path.join(os.tmpdir(), 'simini-import-test', '2.psd');
    const RULES = { words: [], types: { shape: 5, text: 6, precomp: 7, image: 8 } };
    /** Le PSD par défaut, dont « Rectangle 1 » a des styles de calque (After les importe avec le PSD). */
    const STYLED_RECIPE = { layers: [{ name: '1', group: { layers: [{ name: 'Rectangle 1', styles: ['outerGlow'] }, { name: 'PourQUOI ???', psdText: 'PourQUOI ???' }, { name: 'Calque 0' }] } }] };

    /** Projet avec une compo « Avant » active ; `importRecipes` fabrique la compo importée de chaque chemin
     *  (par défaut : compo « <nom> » > précompo « <nom> » > Rectangle 1, PourQUOI ???, Calque 0). */
    function importScene() {
        const { call } = host();
        app.undoGroups = [];
        app.commands = [];
        const before = new FakeComp(50, 'Avant');
        app.project.items.push(before);
        app.project.activeItem = before;
        return { call, before };
    }
    const itemById = (id) => app.project.items.filter((it) => it.id === id)[0];
    const folders = (name) => app.project.items.filter((it) => it instanceof FolderItem && it.name === name);
    const kinds = (comp) => comp.layers.map((s) => s.kind);
    const fillOf = (layer) => plain(itemOf(layer, 1, 'ADBE Vector Graphic - Fill').property('ADBE Vector Fill Color').value);

    test('Import PSD : importBatch importe la compo, remplace la forme, convertit le texte, pose les libellés, un seul groupe d\'annulation', () => {
        const { call, before } = importScene();
        const r = call('importBatch', { items: [{ path: PSD_A, shapes: [shapeOf()] }], rules: RULES });
        assert.deepStrictEqual(r.status, { text: '1 PSD importé · 1 texte · 1 forme · Ctrl+Z pour annuler', level: 'ok' });
        assert.deepStrictEqual(app.undoGroups, ['Boîte à outils : importer les PSD']);
        assert.strictEqual(app.undoDepth, 0);
        assert.strictEqual(r.imported.length, 1);
        assert.strictEqual(r.imported[0].name, '1');
        const outer = itemById(r.imported[0].compId);
        assert.ok(outer instanceof CompItem);
        const inner = outer.layers[0].source;
        assert.ok(inner instanceof CompItem && inner.id !== outer.id, 'la précompo du groupe');
        assert.deepStrictEqual(inner.layers.map((s) => s.name), ['Rectangle 1', 'PourQUOI ???', 'Calque 0']);
        assert.deepStrictEqual(kinds(inner), ['shape', 'text', 'av']);
        assert.strictEqual(inner.layers[1].text, 'PourQUOI ???');
        // libellés d'après les règles, sur tous les calques des compos importées
        assert.deepStrictEqual(inner.layers.map((s) => s.label), [5, 6, 8]);
        assert.strictEqual(outer.layers[0].label, 7);
        // panneau Projet : dossier 02_ASSET créé à la racine, compo et dossier « 1 Calques » dedans
        const asset = folders('02_ASSET');
        assert.strictEqual(asset.length, 1);
        assert.strictEqual(asset[0].parentFolder, null, 'à la racine');
        assert.strictEqual(outer.parentFolder, asset[0]);
        assert.strictEqual(folders('1 Calques').length, 1);
        assert.strictEqual(folders('1 Calques')[0].parentFolder, asset[0]);
        // la compo active d'origine est rouverte
        assert.strictEqual(app.project.activeItem, before);
        assert.ok(app.viewerOpens.indexOf(inner.id) >= 0, 'les textes se convertissent dans la compo ouverte dans le viewer');
        assert.strictEqual(before.layers.length, 0, 'rien n\'a été fait dans la compo qui était active');
    });

    test('Import PSD : importBatch, à la fin, ancre de chaque calque au centre de sa boîte, sans rien déplacer ; calque verrouillé laissé', () => {
        const { call } = importScene();
        app.importRecipes[PSD_A] = { layers: [{ name: '1', group: { layers: [{ name: 'Rectangle 1' }, { name: 'Calque 0' }, { name: 'Fixe', locked: true }] } }] };
        const ref = new FakeComp(999, 'Réf').addLayer('Réf');      // transformation d'un calque neuf, avant l'ancre
        const tr0 = (st, m) => plain(st.transform.children.find((c) => c.matchName === m).value);
        const pos0 = tr0(ref, 'ADBE Position'), anc0 = tr0(ref, 'ADBE Anchor Point');
        const r = call('importBatch', { items: [{ path: PSD_A, shapes: [shapeOf()] }], rules: RULES });
        const outer = itemById(r.imported[0].compId), inner = outer.layers[0].source;
        const trOf = (comp, i) => comp.layer(i).property('ADBE Transform Group');
        const centre = (comp, i) => { const b = comp.layer(i).sourceRectAtTime(0, false); return [b.left + b.width / 2, b.top + b.height / 2]; };
        for (const [comp, i] of [[outer, 1], [inner, 1], [inner, 2]]) {
            assert.deepStrictEqual(plain(trOf(comp, i).property('ADBE Anchor Point').value).slice(0, 2), centre(comp, i), comp.name + ' ' + i);
        }
        // Calque 0 (métrage) : position - ancre inchangée, donc rien n'a bougé à l'écran
        const pos = plain(trOf(inner, 2).property('ADBE Position').value), anc = plain(trOf(inner, 2).property('ADBE Anchor Point').value);
        assert.deepStrictEqual([pos[0] - anc[0], pos[1] - anc[1]], [pos0[0] - anc0[0], pos0[1] - anc0[1]]);
        // verrouillé : pas touché
        assert.deepStrictEqual(plain(trOf(inner, 3).property('ADBE Anchor Point').value), anc0);
    });

    /** Précompo « Groupe » (1920 × 1080, dans le projet) affichée dans « Planche » par un calque verrouillé, ancre et
     *  position au centre. layers : [{ name, rect, pos, parent? }] dans la précompo (ancre [0, 0]). */
    function cropScene(layers) {
        const { sandbox } = host();
        app.project.items = [];
        const sub = new FakeComp(500, 'Groupe');
        const main = new FakeComp(501, 'Planche');
        app.project.items.push(sub, main);
        const states = {};
        for (const l of layers) {
            const st = sub.addLayer(l.name, { rect: l.rect, styles: l.styles });
            setState(st, 'ADBE Position', l.pos);
            if (l.parent) st.parent = states[l.parent];
            states[l.name] = st;
        }
        const holder = main.addLayer('Groupe', { source: sub, locked: true });
        setState(holder, 'ADBE Anchor Point', [960, 540]);
        setState(holder, 'ADBE Position', [960, 540]);
        const core = sandbox.SIMINI.getTool('psdimport')._core;
        return { sub, main, states, holder, crop: () => core.cropPrecomp(sub, [main.layer(1)]) };
    }
    const valueOf = (st, m) => plain(st.transform.children.find((c) => c.matchName === m).value);

    test('Import PSD : cropPrecomp, la précompo prend la taille de son contenu, rien ne bouge dans la planche', () => {
        const { sub, states, holder, crop } = cropScene([
            { name: 'A', rect: { left: 0, top: 0, width: 100, height: 100 }, pos: [300, 400] },
            { name: 'B', rect: { left: 0, top: 0, width: 50, height: 20 }, pos: [700, 200] },
            { name: 'Enfant', rect: { left: 0, top: 0, width: 10, height: 10 }, pos: [20, 20], parent: 'A' },
        ]);
        assert.strictEqual(crop(), true);
        assert.deepStrictEqual([sub.width, sub.height], [450, 300], 'de 300, 200 à 750, 500');
        assert.deepStrictEqual(valueOf(states.A, 'ADBE Position'), [0, 200]);
        assert.deepStrictEqual(valueOf(states.B, 'ADBE Position'), [400, 0]);
        assert.deepStrictEqual(valueOf(states.Enfant, 'ADBE Position'), [20, 20], 'un enfant suit son parent');
        // ancre reposée (After l'aurait remise à l'échelle), position inchangée : A est toujours en 300, 400 dans la planche
        assert.deepStrictEqual(valueOf(holder, 'ADBE Anchor Point'), [660, 340]);
        assert.deepStrictEqual(valueOf(holder, 'ADBE Position'), [960, 540]);
        assert.strictEqual(holder.locked, true, 'verrou rétabli');
    });

    test('Import PSD : cropPrecomp, le contenu qui dépasse de la compo reste coupé ; compo déjà pleine -> rien', () => {
        const over = cropScene([{ name: 'A', rect: { left: 0, top: 0, width: 200, height: 100 }, pos: [1800, -50] }]);
        assert.strictEqual(over.crop(), true);
        assert.deepStrictEqual([over.sub.width, over.sub.height], [120, 50], 'de 1800, 0 à 1920, 50');
        const full = cropScene([{ name: 'Fond', rect: { left: 0, top: 0, width: 1920, height: 1080 }, pos: [0, 0] }]);
        assert.strictEqual(full.crop(), false);
        assert.deepStrictEqual([full.sub.width, full.sub.height], [1920, 1080]);
        assert.deepStrictEqual(valueOf(full.holder, 'ADBE Anchor Point'), [960, 540]);
    });

    test('Import PSD : importBatch, sans forme (shapes null) les textes et libellés se font quand même', () => {
        const { call } = importScene();
        const r = call('importBatch', { items: [{ path: PSD_A, shapes: null }], rules: RULES });
        assert.strictEqual(r.status.text, '1 PSD importé · 1 texte · Ctrl+Z pour annuler');
        assert.deepStrictEqual(r.report, { skipped: [] });
        const inner = itemById(r.imported[0].compId).layers[0].source;
        assert.deepStrictEqual(kinds(inner), ['av', 'text', 'av']);
        assert.deepStrictEqual(inner.layers.map((s) => s.label), [8, 6, 8]);
    });

    test('Import PSD : importBatch, un item avec error compte comme PSD illisible, statut en avertissement', () => {
        const { call } = importScene();
        const r = call('importBatch', { items: [{ path: PSD_B, shapes: null, error: 'PSD illisible' }, { path: PSD_A, shapes: [shapeOf()] }], rules: RULES });
        assert.deepStrictEqual(r.status, { text: '1 PSD importé · 1 texte · 1 forme · 1 PSD illisible · Ctrl+Z pour annuler', level: 'warn' });
        assert.deepStrictEqual(r.imported.map((i) => i.name), ['1']);
        assert.deepStrictEqual(app.undoGroups, ['Boîte à outils : importer les PSD']);
    });

    test('Import PSD : importBatch, tous illisibles -> rien dans le projet, pas de groupe d\'annulation, pas de Ctrl+Z', () => {
        const { call, before } = importScene();
        const r = call('importBatch', { items: [{ path: PSD_A, shapes: null, error: 'x' }, { shapes: null }], rules: RULES });
        assert.deepStrictEqual(r.status, { text: '0 PSD importés · 2 PSD illisibles', level: 'warn' });
        assert.deepStrictEqual(r.report.skipped, ['1.psd : x', 'Un PSD sans chemin n\'a pas été transmis'], 'M1 : la raison de chaque PSD');
        assert.deepStrictEqual(r.imported, []);
        assert.deepStrictEqual(app.undoGroups, []);
        assert.strictEqual(folders('02_ASSET').length, 0);
        assert.strictEqual(app.project.numItems, 1);
        assert.strictEqual(app.project.activeItem, before);
        assert.deepStrictEqual(call('importBatch', { items: [], rules: RULES }).status, { text: '0 PSD importés', level: 'ok' });
    });

    test('Import PSD : importBatch, une exception d\'After sur un PSD le compte illisible et le lot continue', () => {
        const { call, before } = importScene();
        app.importRecipes[PSD_A] = { throws: 'File format not supported' };
        const r = call('importBatch', { items: [{ path: PSD_A, shapes: null }, { path: PSD_B, shapes: [shapeOf()] }], rules: RULES });
        assert.deepStrictEqual(r.status, { text: '1 PSD importé · 1 texte · 1 forme · 1 PSD illisible · Ctrl+Z pour annuler', level: 'warn' });
        assert.deepStrictEqual(r.imported.map((i) => i.name), ['2']);
        assert.strictEqual(app.undoDepth, 0, 'groupe d\'annulation fermé');
        assert.strictEqual(app.project.activeItem, before);
    });

    test('Import PSD : importBatch, deux PSD s\'additionnent et partagent un seul dossier 02_ASSET', () => {
        const { call } = importScene();
        const r = call('importBatch', { items: [{ path: PSD_A, shapes: [shapeOf()] }, { path: PSD_B, shapes: [shapeOf()] }], rules: RULES });
        assert.strictEqual(r.status.text, '2 PSD importés · 2 textes · 2 formes · Ctrl+Z pour annuler');
        assert.deepStrictEqual(r.imported.map((i) => i.name), ['1', '2']);
        assert.strictEqual(folders('02_ASSET').length, 1);
        assert.ok(r.imported.every((i) => itemById(i.compId).parentFolder === folders('02_ASSET')[0]));
        assert.deepStrictEqual(app.undoGroups, ['Boîte à outils : importer les PSD']);
    });

    test('Import PSD : importBatch, rang nth dans le parcours en profondeur (précompo à sa place, autre fichier et groupes non comptés)', () => {
        const { call } = importScene();
        app.importRecipes[PSD_A] = { layers: [
            { name: 'Rectangle 1' },                                                       // rang 0
            { name: 'Groupe', group: { layers: [{ name: 'Rectangle 1' }, { name: 'Fond' }] } },   // son Rectangle 1 : rang 1
            { name: 'Rectangle 1', from: 'autre.psd' },                                   // autre fichier : pas compté
            { name: 'Rectangle 1' },                                                       // rang 2
        ] };
        const red = { type: 'solid', color: [1, 0, 0] }, green = { type: 'solid', color: [0, 1, 0] };
        const r = call('importBatch', { items: [{ path: PSD_A, shapes: [
            shapeOf({ match: { name: 'Rectangle 1', nth: 1 }, fill: green }),
            shapeOf({ match: { name: 'Rectangle 1', nth: 2 }, fill: red }),
        ] }], rules: RULES });
        assert.strictEqual(r.status.text, '1 PSD importé · 2 formes · Ctrl+Z pour annuler');
        const outer = itemById(r.imported[0].compId);
        const inner = outer.layers[1].source;
        assert.deepStrictEqual(kinds(outer), ['av', 'av', 'av', 'shape']);
        assert.deepStrictEqual(kinds(inner), ['shape', 'av']);
        assert.deepStrictEqual(fillOf(inner.layer(1)), [0, 1, 0, 1]);
        assert.deepStrictEqual(fillOf(outer.layer(4)), [1, 0, 0, 1]);
        assert.strictEqual(outer.layers[2].name, 'Rectangle 1', 'celui d\'un autre fichier est resté');
    });

    test('Import PSD : importBatch, le nom du métrage est coupé au DERNIER « / »', () => {
        const { call } = importScene();
        app.importRecipes[PSD_A] = { layers: [{ name: 'A/B' }, { name: 'A/B' }] };
        const r = call('importBatch', { items: [{ path: PSD_A, shapes: [shapeOf({ match: { name: 'A/B', nth: 1 } })] }], rules: RULES });
        assert.strictEqual(r.status.text, '1 PSD importé · 1 forme · Ctrl+Z pour annuler');
        assert.deepStrictEqual(kinds(itemById(r.imported[0].compId)), ['av', 'shape']);
    });

    test('Import PSD : importBatch, refus voulu jamais cité, panne imprévue comptée « forme en erreur » (calque PSD gardé)', () => {
        const refusal = importScene();
        const gradient = shapeOf({ fill: { type: 'gradient' } });
        const a = refusal.call('importBatch', { items: [{ path: PSD_A, shapes: [gradient] }], rules: RULES });
        assert.deepStrictEqual(a.status, { text: '1 PSD importé · 1 texte · Ctrl+Z pour annuler', level: 'ok' });

        app.reset();
        const { call } = importScene();
        app.importRecipes[PSD_A] = STYLED_RECIPE;
        // Coller sans effet : panne systématique de la forme à styles
        const b = withPasteIgnored(() => call('importBatch', { items: [{ path: PSD_A, shapes: [shapeOf()] }], rules: RULES }));
        assert.deepStrictEqual(b.status, { text: '1 PSD importé · 1 texte · 1 forme en erreur · Ctrl+Z pour annuler', level: 'warn' });
        const inner = itemById(b.imported[0].compId).layers[0].source;
        assert.deepStrictEqual(kinds(inner), ['av', 'text', 'av'], 'le calque PSD reste');
        // refus et panne mêlés, avec un PSD illisible : l'ordre des morceaux est fixe
        app.reset();
        const c = importScene();
        app.importRecipes[PSD_A] = STYLED_RECIPE;
        const m = withPasteIgnored(() => c.call('importBatch', { items: [{ path: PSD_B, shapes: null, error: 'x' }, { path: PSD_A, shapes: [shapeOf()] }], rules: RULES }));
        assert.strictEqual(m.status.text, '1 PSD importé · 1 texte · 1 PSD illisible · 1 forme en erreur · Ctrl+Z pour annuler');
    });

    test('Import PSD : importBatch, dossier 02_ASSET : celui de la racine d\'abord, puis n\'importe où, sinon créé à la racine', () => {
        const rootAsset = new FolderItem('02_ASSET');
        const divers = new FolderItem('Divers');
        const nested = new FolderItem('02_ASSET', divers);
        // les deux existent : celui de la racine
        const both = importScene();
        app.project.items.push(divers, nested, rootAsset);
        const a = both.call('importBatch', { items: [{ path: PSD_A, shapes: null }], rules: RULES });
        assert.strictEqual(itemById(a.imported[0].compId).parentFolder, rootAsset);
        assert.strictEqual(folders('02_ASSET').length, 2, 'rien de créé');
        // seulement l'imbriqué
        app.reset();
        const only = importScene();
        app.project.items.push(divers, nested);
        const b = only.call('importBatch', { items: [{ path: PSD_A, shapes: null }], rules: RULES });
        assert.strictEqual(itemById(b.imported[0].compId).parentFolder, nested);
        assert.strictEqual(folders('02_ASSET').length, 1, 'rien de créé');
    });

    test('Import PSD : importBatch, sans compo active au départ, ne plante pas', () => {
        const { call } = importScene();
        app.project.activeItem = null;
        const r = call('importBatch', { items: [{ path: PSD_A, shapes: [shapeOf()] }], rules: RULES });
        assert.strictEqual(r.status.text, '1 PSD importé · 1 texte · 1 forme · Ctrl+Z pour annuler');
    });

    test('Import PSD : importBatch, calque verrouillé : la forme et le texte sont traités comme ailleurs', () => {
        const { call } = importScene();
        app.importRecipes[PSD_A] = { layers: [{ name: 'Rectangle 1', locked: true }, { name: 'Titre', psdText: 'Titre' }] };
        const r = call('importBatch', { items: [{ path: PSD_A, shapes: [shapeOf()] }], rules: RULES });
        const outer = itemById(r.imported[0].compId);
        assert.deepStrictEqual(kinds(outer), ['shape', 'text']);
        assert.strictEqual(outer.layers[0].locked, true, 'verrou reporté sur la forme');
        assert.strictEqual(r.status.text, '1 PSD importé · 1 texte · 1 forme · Ctrl+Z pour annuler');
    });

    test('Import PSD : importBatch, les styles du calque PSD sont copiés sur la forme dans la compo importée (viewer), pas dans la compo active d\'avant', () => {
        const { call, before } = importScene();
        app.importRecipes[PSD_A] = STYLED_RECIPE;
        const r = call('importBatch', { items: [{ path: PSD_A, shapes: [shapeOf()] }], rules: RULES });
        assert.strictEqual(r.status.text, '1 PSD importé · 1 texte · 1 forme · Ctrl+Z pour annuler');
        const inner = itemById(r.imported[0].compId).layers[0].source;
        assert.strictEqual(stylesOf(inner.layer(1)).property('outerGlow/enabled').enabled, true);
        assert.deepStrictEqual(app.commands.filter((c) => c === 19 || c === 20), [19, 20]);
        assert.strictEqual(before.layers.length, 0);
        assert.strictEqual(app.project.activeItem, before);
    });

    test('Import PSD : importBatch, dégradé (ramp) : forme + effet Dégradé dans la compo importée', () => {
        const { call } = importScene();
        const r = call('importBatch', { items: [{ path: PSD_A, shapes: [shapeOf({ fill: rampOf(), stroke: null })] }], rules: RULES });
        assert.strictEqual(r.status.text, '1 PSD importé · 1 texte · 1 forme · Ctrl+Z pour annuler');
        const inner = itemById(r.imported[0].compId).layers[0].source;
        assert.deepStrictEqual(fx(inner.layer(1), 3), [1400, 300]);
    });

    test('Import PSD : importBatch, commande « Convertir en texte modifiable » introuvable -> signalé une seule fois pour le lot, avertissement', () => {
        const { call } = importScene();
        app.menuNames = {};
        const one = call('importBatch', { items: [{ path: PSD_A, shapes: [shapeOf()] }], rules: RULES });
        assert.deepStrictEqual(one.status, { text: '1 PSD importé · 1 forme · textes non convertis (commande introuvable dans cette langue d\'After Effects) · Ctrl+Z pour annuler', level: 'warn' });
        assert.deepStrictEqual(kinds(itemById(one.imported[0].compId).layers[0].source), ['shape', 'av', 'av']);
        const two = call('importBatch', { items: [{ path: PSD_A, shapes: null }, { path: PSD_B, shapes: null, error: 'x' }, { path: PSD_B, shapes: null }], rules: RULES });
        assert.strictEqual(two.status.text, '2 PSD importés · 1 PSD illisible · textes non convertis (commande introuvable dans cette langue d\'After Effects) · Ctrl+Z pour annuler');
        // rien à convertir (aucun calque de métrage PSD) : pas de manque signalé
        app.importRecipes[PSD_B] = { layers: [{ name: 'Vide', group: { layers: [] } }] };
        const none = call('importBatch', { items: [{ path: PSD_B, shapes: null }], rules: RULES });
        assert.deepStrictEqual(none.status, { text: '1 PSD importé · Ctrl+Z pour annuler', level: 'ok' });
    });

    test('Import PSD : importBatch, « formes en erreur » au pluriel', () => {
        const { call } = importScene();
        app.importRecipes[PSD_A] = { layers: [{ name: 'Rectangle 1', styles: ['outerGlow'] }, { name: 'Rectangle 1', styles: ['outerGlow'] }] };
        const r = withPasteIgnored(() => call('importBatch', { items: [{ path: PSD_A, shapes: [
            shapeOf(), shapeOf({ match: { name: 'Rectangle 1', nth: 1 } }),
        ] }], rules: RULES }));
        assert.strictEqual(r.status.text, '1 PSD importé · 2 formes en erreur · Ctrl+Z pour annuler');
    });

    /** Fait échouer app.project.items.addFolder pour ce nom de dossier (la création d'un chutier de dépose). */
    function failFolder(name) {
        const real = app.project.items.addFolder;
        Object.defineProperty(app.project.items, 'addFolder', {
            value(n) { if (n === name) throw new Error('création du dossier refusée'); return real.call(this, n); },
            enumerable: false, configurable: true,
        });
    }
    const sortedNames = () => app.project.items.map((it) => it.name).sort();

    test('Import PSD : I2, un rangement raté retire ce que ce PSD a créé (compos, métrages, « N Calques », 02_ASSET neuf), le compte illisible avec sa raison, sans Ctrl+Z', () => {
        // seul PSD : le projet retrouve son état d'avant
        const { call, before } = importScene();
        failFolder('X');
        const alone = call('importBatch', { items: [{ path: PSD_A, dir: 'X', shapes: [shapeOf()] }], rules: RULES });
        assert.deepStrictEqual(alone.status, { text: '0 PSD importés · 1 PSD illisible', level: 'warn' });
        assert.deepStrictEqual(alone.report.skipped, ['1.psd : création du dossier refusée']);
        assert.deepStrictEqual(alone.imported, []);
        assert.deepStrictEqual(app.project.items.map((it) => it.name), ['Avant']);
        assert.strictEqual(app.project.activeItem, before);
        assert.strictEqual(app.undoDepth, 0);
        // avec un second PSD : lui seul reste, dans un 02_ASSET recréé
        app.reset();
        const s = importScene();
        failFolder('X');
        const both = s.call('importBatch', { items: [{ path: PSD_A, dir: 'X', shapes: null }, { path: PSD_B, shapes: [shapeOf()] }], rules: RULES });
        assert.strictEqual(both.status.text, '1 PSD importé · 1 texte · 1 forme · 1 PSD illisible · Ctrl+Z pour annuler');
        assert.deepStrictEqual(sortedNames(), ['02_ASSET', '2', '2', '2 Calques', 'Avant', 'Calque 0/2.psd', 'PourQUOI ???/2.psd', 'Rectangle 1/2.psd']);
        assert.strictEqual(folders('02_ASSET').length, 1);
        assert.strictEqual(itemById(both.imported[0].compId).parentFolder, folders('02_ASSET')[0]);
    });

    test('Import PSD : I1, lecture des formes ratée par le panneau (shapesError) -> le PSD est importé quand même, sans formes, textes et libellés faits, la raison remonte', () => {
        const { call } = importScene();
        const r = call('importBatch', { items: [{ path: PSD_A, shapes: null, shapesError: 'PSB non pris en charge' }, { path: PSD_B, shapes: [shapeOf()] }], rules: RULES });
        assert.deepStrictEqual(r.status, { text: '2 PSD importés · 2 textes · 1 forme · 1 avertissement · Ctrl+Z pour annuler', level: 'warn' });
        assert.deepStrictEqual(r.report.skipped, ['1.psd : formes non recréées (PSB non pris en charge)']);
        const inner = itemById(r.imported[0].compId).layers[0].source;
        assert.deepStrictEqual(kinds(inner), ['av', 'text', 'av'], 'texte converti, forme gardée en calque PSD');
        assert.deepStrictEqual(inner.layers.map((s) => s.label), [8, 6, 8], 'libellés posés');
        // l\'étape « formes » est coupée : le panneau n\'a rien lu, l\'erreur n\'a plus lieu d\'être
        app.reset();
        const off = importScene();
        const o = off.call('importBatch', { items: [{ path: PSD_A, shapes: null, shapesError: 'x' }], rules: RULES, steps: { shapes: false } });
        assert.deepStrictEqual(o.status, { text: '1 PSD importé · 1 texte · Ctrl+Z pour annuler', level: 'ok' });
        assert.deepStrictEqual(o.report.skipped, []);
    });

    test('Import PSD : I4, After dépose l\'import dans le dossier sélectionné du Projet -> compo et « N Calques » rangés quand même ; métrages et précompos restent dans « N Calques »', () => {
        const { call } = importScene();
        const client = new FolderItem('Client A');
        const divers = new FolderItem('Divers', client);
        app.project.items.push(client, divers);
        app.importFolder = divers;
        const r = call('importBatch', { items: [{ path: PSD_A, dir: 'V', shapes: null }], rules: RULES });
        const outer = itemById(r.imported[0].compId);
        assert.strictEqual(chain(outer), '02_ASSET/V');
        assert.strictEqual(chain(folders('1 Calques')[0]), '02_ASSET/V');
        assert.strictEqual(app.project.items.filter((it) => it.parentFolder === divers).length, 0, 'plus rien dans le dossier sélectionné');
        const footage = app.project.items.filter((it) => it instanceof FootageItem);
        assert.ok(footage.length === 3 && footage.every((f) => f.parentFolder === folders('1 Calques')[0]), 'métrages dans « 1 Calques »');
        assert.strictEqual(outer.layers[0].source.parentFolder, folders('1 Calques')[0], 'précompo dans « 1 Calques »');
        // un dossier du panneau Projet qui existait déjà reste en place
        assert.strictEqual(divers.parentFolder, client);
    });

    test('Import PSD : M1, un item avec error ou un import qui lève une erreur : la raison et le nom du fichier remontent', () => {
        const { call } = importScene();
        app.importRecipes[PSD_A] = { throws: 'File format not supported' };
        const r = call('importBatch', { items: [{ path: PSD_A, shapes: null }, { path: PSD_B, shapes: null, error: 'EACCES' }], rules: RULES });
        assert.deepStrictEqual(r.status, { text: '0 PSD importés · 2 PSD illisibles', level: 'warn' });
        assert.deepStrictEqual(r.report.skipped, ['2.psd : EACCES', '1.psd : File format not supported']);
    });

    test('Import PSD : S3, texts donné par le panneau -> seuls ces calques sont convertis et seules leurs compos ouvertes ; sans texts, tous les calques PSD sont essayés', () => {
        const recipe = { layers: [
            { name: 'Titre', psdText: 'Titre' },
            { name: 'Image', psdText: 'Image' },     // pas un texte pour le panneau : la conversion n\'est pas lancée
            { name: 'Groupe', group: { layers: [{ name: 'Fond', psdText: 'Fond' }] } },
        ] };
        const { call } = importScene();
        app.importRecipes[PSD_A] = recipe;
        const r = call('importBatch', { items: [{ path: PSD_A, shapes: null, texts: [{ name: 'Titre', nth: 0 }] }], rules: RULES });
        assert.strictEqual(r.status.text, '1 PSD importé · 1 texte · Ctrl+Z pour annuler');
        const outer = itemById(r.imported[0].compId);
        assert.deepStrictEqual(kinds(outer), ['text', 'av', 'av']);
        assert.deepStrictEqual(kinds(outer.layers[2].source), ['av']);
        assert.deepStrictEqual(app.commands, [3799], 'une seule conversion');
        assert.ok(app.viewerOpens.indexOf(outer.id) >= 0);
        assert.strictEqual(app.viewerOpens.indexOf(outer.layers[2].source.id), -1, 'la précompo sans texte n\'est pas ouverte');
        // texts vide : aucun texte dans le PSD, rien n\'est ouvert ni lancé
        app.reset();
        const none = importScene();
        app.importRecipes[PSD_A] = recipe;
        none.call('importBatch', { items: [{ path: PSD_A, shapes: null, texts: [] }], rules: RULES });
        assert.deepStrictEqual(app.commands, []);
        // texts absent (lecture du panneau ratée, étape « formes » coupée) : repli, tous les calques PSD sont essayés
        app.reset();
        const all = importScene();
        app.importRecipes[PSD_A] = recipe;
        const a = all.call('importBatch', { items: [{ path: PSD_A, shapes: null }], rules: RULES });
        assert.strictEqual(a.status.text, '1 PSD importé · 3 textes · Ctrl+Z pour annuler');
        assert.ok(app.viewerOpens.indexOf(itemById(a.imported[0].compId).layers[2].source.id) >= 0);
    });

    test('Import PSD : m2, calque texte verrouillé (texts donné) -> pas converti mais signalé ; l\'autre texte est converti', () => {
        const { call } = importScene();
        app.importRecipes[PSD_A] = { layers: [{ name: 'Titre', psdText: 'Titre', locked: true }, { name: 'Autre', psdText: 'Autre' }] };
        const r = call('importBatch', { items: [{ path: PSD_A, shapes: null, texts: [{ name: 'Titre', nth: 0 }, { name: 'Autre', nth: 0 }] }], rules: RULES });
        assert.deepStrictEqual(r.status, { text: '1 PSD importé · 1 texte · 1 avertissement · Ctrl+Z pour annuler', level: 'warn' });
        assert.deepStrictEqual(r.report.skipped, ['1.psd : texte non converti, Titre : calque verrouillé']);
        assert.deepStrictEqual(kinds(itemById(r.imported[0].compId)), ['av', 'text']);
    });

    test('Import PSD : texte dont la police est absente de l\'ordinateur -> converti sans boîte « Résoudre les polices », police signalée', () => {
        const { call } = importScene();
        app.importRecipes[PSD_A] = { layers: [{ name: 'Prix', psdText: '25', psdFont: 'HelveticaNeue' }, { name: 'Libellé', psdText: 'polo', psdFont: 'HelveticaNeue' }, { name: 'Titre', psdText: 'Titre' }] };
        const r = call('importBatch', { items: [{ path: PSD_A, shapes: null, texts: [{ name: 'Prix', nth: 0 }, { name: 'Libellé', nth: 0 }, { name: 'Titre', nth: 0 }] }], rules: RULES });
        assert.deepStrictEqual(app.dialogs, [], 'After n\'a ouvert aucune boîte');
        assert.deepStrictEqual(r.status, { text: '1 PSD importé · 3 textes · 1 avertissement · Ctrl+Z pour annuler', level: 'warn' });
        assert.deepStrictEqual(r.report.skipped, ['1.psd : police absente de cet ordinateur, HelveticaNeue (After la remplace par sa police par défaut)']);
        assert.deepStrictEqual(kinds(itemById(r.imported[0].compId)), ['text', 'text', 'text']);
    });

    test('Import PSD : m1, la forme reprend l\'étiquette du calque PSD', () => {
        const { comp, run } = psdScene({ layer: { label: 9 } });
        assert.ok(run(shapeOf()));
        assert.strictEqual(comp.layer(2).label, 9);
    });

    test('Import PSD : m4, boîte qui déborde du document : métrage rogné au document ou boîte entière, les deux donnent une forme à sa place ; une autre taille, panne', () => {
        const box = { left: 1800, top: 100, right: 2100, bottom: 200 };   // 300 × 100, dépasse à droite de la planche (1920)
        const over = (size, pos, anchor) => {
            const s = psdScene({ size });
            setState(s.st, 'ADBE Anchor Point', anchor);
            setState(s.st, 'ADBE Position', pos);
            const out = s.run(shapeOf({ box, paths: [{ type: 'rect', center: [1950, 150], size: [300, 100], rotation: 0, roundness: 0 }], stroke: null }));
            return Object.assign({ out }, s);
        };
        const cropped = over([120, 100], [1860, 150], [60, 50]);   // After rogne au document : 120 × 100, coin en 1800, 100
        assert.ok(cropped.out, 'métrage rogné au document');
        assert.deepStrictEqual(plain(cropped.comp.layer(2).property('ADBE Transform Group').property('ADBE Position').value), [0, 0]);
        const whole = over([300, 100], [1950, 150], [150, 50]);    // la boîte entière
        assert.ok(whole.out, 'métrage de la boîte entière');
        assert.deepStrictEqual(plain(whole.comp.layer(2).property('ADBE Transform Group').property('ADBE Position').value), [0, 0]);
        const other = over([200, 100], [1850, 150], [100, 50]);
        assert.strictEqual(other.out, null);
        assert.strictEqual(other.core.lastFailure().name, 'Mismatch');
    });

    test('Import PSD : m6, list arrête la lecture après 3000 entrées et le dit (un dossier très haut ne fige pas After)', withTree((t) => {
        const { call } = host();
        const big = path.join(t.asset, 'BIG');
        fs.mkdirSync(big);
        for (let i = 0; i < 3010; i++) fs.closeSync(fs.openSync(path.join(big, 'n' + i + '.txt'), 'w'));
        const r = call('list', { folder: t.asset });
        assert.deepStrictEqual(r.files.map((f) => f.name), ['1.psd', '2.psd', '10.psd'], 'ce qui a été lu avant la limite est là');
        assert.deepStrictEqual(r.status, { text: '3 PSD trouvés · lecture arrêtée après 3000 éléments : choisis un dossier plus précis', level: 'warn' });
        assert.strictEqual(call('list', { folder: path.join(t.asset, 'SOUS') }).status.level, 'warn');
        fs.rmSync(big, { recursive: true, force: true });
        assert.deepStrictEqual(call('list', { folder: t.asset }).status, { text: '3 PSD trouvés', level: 'ok' });
    }));

    test('Import PSD : M2, list dit pourquoi il n\'y a pas de dossier (hint court pour la carte)', withTree((t) => {
        const { call } = host();
        app.project.file = null;
        assert.strictEqual(call('list', {}).hint, 'Projet non enregistré');
        app.project.file = new FakeFile(t.aep);
        assert.strictEqual(call('list', { sourcePath: 'Mes/PSD' }).hint, 'Mes/PSD introuvable depuis le projet');
        assert.strictEqual(call('list', {}).hint, undefined, 'trouvé : pas d\'indication');
        assert.strictEqual(call('list', { folder: path.join(t.root, 'nulle-part') }).hint, 'Dossier introuvable');
    }));

    // ------------------------------------------------------------------------
    //  Sous-dossiers du dossier des PSD, chutier de dépose et étapes réglables
    // ------------------------------------------------------------------------

    const touch = (...parts) => { fs.mkdirSync(path.dirname(path.join(...parts)), { recursive: true }); fs.writeFileSync(path.join(...parts), 'x'); };

    test('Import PSD : list descend dans les sous-dossiers (dir relatif, racine d\'abord, dossiers et PSD en ordre naturel), cachés ignorés', withTree((t) => {
        const { call } = host();
        touch(t.asset, 'SOUS', 'b.psd');
        touch(t.asset, 'SOUS', 'a.psd');
        touch(t.asset, 'SOUS', 'notes.txt');
        touch(t.asset, 'SOUS', 'PROF', 'c.psd');
        touch(t.asset, 'VIDEO 10', 'v.psd');
        touch(t.asset, 'VIDEO 2', 'w.psd');
        touch(t.asset, '.cache', 'caché.psd');
        touch(t.asset, '._1.psd');
        touch(t.asset, '.cache.psd');
        touch(t.asset, 'SOUS', '._a.psd');
        const r = call('list', { folder: t.asset });
        assert.deepStrictEqual(r.files.map((f) => [f.dir, f.name]), [
            ['', '1.psd'], ['', '2.psd'], ['', '10.psd'],
            ['SOUS', 'a.psd'], ['SOUS', 'b.psd'], ['SOUS/PROF', 'c.psd'],
            ['VIDEO 2', 'w.psd'], ['VIDEO 10', 'v.psd'],
        ]);
        assert.strictEqual(r.files[3].path, path.join(t.asset, 'SOUS', 'a.psd'), 'le chemin complet est gardé');
        assert.strictEqual(r.status.text, '8 PSD trouvés');
        // le dossier des PSD est trouvé depuis le projet avec les mêmes sous-dossiers
        app.project.file = new FakeFile(t.aep);
        assert.strictEqual(call('list', {}).files.length, 8);
    }));

    test('Import PSD : list s\'arrête à 4 niveaux de sous-dossiers', withTree((t) => {
        const { call } = host();
        touch(t.asset, 'A', 'B', 'C', 'D', 'quatre.psd');
        touch(t.asset, 'A', 'B', 'C', 'D', 'E', 'cinq.psd');
        const r = call('list', { folder: t.asset });
        assert.deepStrictEqual(r.files.map((f) => f.dir).filter(Boolean), ['A/B/C/D']);
        assert.strictEqual(r.files.filter((f) => f.name === 'cinq.psd').length, 0);
    }));

    test('Import PSD : list, imported se lit aussi pour un PSD de sous-dossier', withTree((t) => {
        const { call } = host();
        touch(t.asset, 'SOUS', 'a.psd');
        app.project.items.push(new FootageItem('x/a.psd', new FileSource(new FakeFile(path.join(t.asset, 'SOUS', 'a.psd')), true)));
        const r = call('list', { folder: t.asset });
        assert.deepStrictEqual(r.files.filter((f) => f.dir === 'SOUS').map((f) => f.imported), [true]);
    }));

    test('Import PSD : list, sourcePath personnalisé cherché depuis le projet ; vide ou invalide -> le défaut ; introuvable -> son nom dans le message', withTree((t) => {
        const { call } = host();
        touch(t.root, 'PROJ', 'Autre', 'Dossier', 'x.psd');
        app.project.file = new FakeFile(t.aep);
        const custom = call('list', { sourcePath: 'Autre/Dossier' });
        assert.deepStrictEqual(custom.files.map((f) => f.name), ['x.psd']);
        assert.strictEqual(custom.folder, path.join(t.root, 'PROJ', 'Autre', 'Dossier'));
        assert.strictEqual(call('list', { sourcePath: 'Autre\\Dossier' }).files.length, 1, 'antislash accepté');
        for (const bad of ['', '   ', '../x', '/Autre', 'C:\\Autre', 'a/../b', 'a|b', null, 12]) {
            assert.strictEqual(call('list', { sourcePath: bad }).folder, t.asset, 'défaut pour ' + JSON.stringify(bad));
        }
        const none = call('list', { sourcePath: 'Rien/Ici' });
        assert.strictEqual(none.folder, null);
        assert.strictEqual(none.status.text, 'Dossier Rien/Ici introuvable : choisis le dossier des PSD');
    }));

    /** Chaîne des noms de dossiers d'un élément, de la racine à lui : « 02_ASSET/VIDEO_A ». */
    const chain = (item) => {
        const names = [];
        for (let p = item.parentFolder; p; p = p.parentFolder) names.unshift(p.name);
        return names.join('/');
    };

    test('Import PSD : importBatch recrée le dossier relatif de chaque PSD sous le chutier, compo et « N Calques » rangés dedans', () => {
        const { call } = importScene();
        const r = call('importBatch', { items: [
            { path: PSD_A, dir: 'VIDEO_A/VERSION_2', shapes: null },
            { path: PSD_B, dir: '', shapes: null },
        ], rules: RULES });
        assert.strictEqual(r.imported.length, 2);
        assert.strictEqual(chain(itemById(r.imported[0].compId)), '02_ASSET/VIDEO_A/VERSION_2');
        assert.strictEqual(chain(folders('1 Calques')[0]), '02_ASSET/VIDEO_A/VERSION_2');
        assert.strictEqual(chain(itemById(r.imported[1].compId)), '02_ASSET', 'racine : comme avant');
        assert.strictEqual(chain(folders('2 Calques')[0]), '02_ASSET');
        assert.strictEqual(folders('VIDEO_A').length, 1);
        assert.strictEqual(folders('VERSION_2').length, 1);
        assert.deepStrictEqual(app.undoGroups, ['Boîte à outils : importer les PSD'], 'un seul groupe d\'annulation');
    });

    test('Import PSD : importBatch réutilise les dossiers du projet (même nom, même parent) et en crée un autre sous un autre parent', () => {
        const { call } = importScene();
        const asset = new FolderItem('02_ASSET');
        const video = new FolderItem('VIDEO_A', asset);
        const ailleurs = new FolderItem('VIDEO_A');           // même nom, mais à la racine : pas le bon parent
        const divers = new FolderItem('Divers');
        const rangee = new FolderItem('VIDEO_A', divers);     // ni sous un autre dossier
        app.project.items.push(divers, rangee, ailleurs, asset, video);
        const first = call('importBatch', { items: [{ path: PSD_A, dir: 'VIDEO_A', shapes: null }], rules: RULES });
        assert.strictEqual(itemById(first.imported[0].compId).parentFolder, video, 'dossier existant réutilisé');
        assert.strictEqual(folders('VIDEO_A').length, 3, 'rien de créé');
        const second = call('importBatch', { items: [{ path: PSD_B, dir: 'VIDEO_A/V2', shapes: null }], rules: RULES });
        assert.strictEqual(chain(itemById(second.imported[0].compId)), '02_ASSET/VIDEO_A/V2');
        assert.strictEqual(folders('V2')[0].parentFolder, video);
        assert.strictEqual(folders('VIDEO_A').length, 3);
        // « .. » et segments vides du dir sont écartés
        const odd = call('importBatch', { items: [{ path: PSD_A, dir: '../X//Y/.', shapes: null }], rules: RULES });
        assert.strictEqual(chain(itemById(odd.imported[0].compId)), '02_ASSET/X/Y');
    });

    test('Import PSD : importBatch, chutier de dépose personnalisé (« A/B » = chutiers imbriqués), vide ou invalide = 02_ASSET', () => {
        const { call } = importScene();
        const r = call('importBatch', { items: [{ path: PSD_A, dir: 'V', shapes: null }], rules: RULES, bin: 'Import\\PSD' });
        assert.strictEqual(chain(itemById(r.imported[0].compId)), 'Import/PSD/V');
        assert.strictEqual(folders('02_ASSET').length, 0);
        const again = call('importBatch', { items: [{ path: PSD_B, dir: 'V', shapes: null }], rules: RULES, bin: 'Import/PSD' });
        assert.strictEqual(itemById(again.imported[0].compId).parentFolder, itemById(r.imported[0].compId).parentFolder, 'chutiers réutilisés');
        assert.strictEqual(folders('PSD').length, 1);
        for (const bad of ['', '..', '../x', '/abs', 'a:b', 'a?', 'x.', null, 5]) {
            app.reset();
            const s = importScene();
            const o = s.call('importBatch', { items: [{ path: PSD_A, shapes: null }], rules: RULES, bin: bad });
            assert.strictEqual(chain(itemById(o.imported[0].compId)), '02_ASSET', 'défaut pour ' + JSON.stringify(bad));
        }
    });

    test('Import PSD : importBatch, un PSD en échec retire aussi les chutiers que son dossier relatif avait fait créer', () => {
        const { call } = importScene();
        failFolder('W');
        const r = call('importBatch', { items: [{ path: PSD_A, dir: 'V/W', shapes: [shapeOf()] }, { path: PSD_B, dir: 'V', shapes: null }], rules: RULES });
        assert.strictEqual(r.imported.length, 1);
        assert.strictEqual(folders('W').length, 0, 'sous-dossier du PSD en échec absent');
        assert.strictEqual(chain(itemById(r.imported[0].compId)), '02_ASSET/V');
        assert.deepStrictEqual(sortedNames(), ['02_ASSET', '2', '2', '2 Calques', 'Avant', 'Calque 0/2.psd', 'PourQUOI ???/2.psd', 'Rectangle 1/2.psd', 'V']);
        assert.deepStrictEqual(r.report.skipped, ['1.psd : création du dossier refusée']);
    });

    /** Importe PSD_A (formes, texte, libellés, précompo à recadrer) avec ces étapes ; renvoie la compo interne. */
    function withSteps(steps) {
        app.reset();
        const { call } = importScene();
        app.importRecipes[PSD_A] = { layers: [{ name: '1', group: { layers: [{ name: 'Rectangle 1' }, { name: 'PourQUOI ???', psdText: 'PourQUOI ???' }, { name: 'Calque 0' }] } }] };
        const r = call('importBatch', { items: [{ path: PSD_A, shapes: [shapeOf()] }], rules: RULES, steps });
        const outer = itemById(r.imported[0].compId);
        return { r, outer, inner: outer.layers[0].source };
    }
    const anchorOf = (comp, i) => plain(comp.layer(i).property('ADBE Transform Group').property('ADBE Anchor Point').value).slice(0, 2);

    test('Import PSD : importBatch, tout est fait quand steps manque, est vide ou ne dit pas false', () => {
        for (const steps of [undefined, null, {}, { texts: true, shapes: 1, labels: undefined }]) {
            const { r, inner } = withSteps(steps);
            assert.strictEqual(r.status.text, '1 PSD importé · 1 texte · 1 forme · Ctrl+Z pour annuler', JSON.stringify(steps));
            assert.deepStrictEqual(kinds(inner), ['shape', 'text', 'av']);
            assert.deepStrictEqual(inner.layers.map((s) => s.label), [5, 6, 8]);
        }
    });

    test('Import PSD : importBatch, étape « textes » coupée -> aucun texte converti, absente du statut', () => {
        const { r, inner } = withSteps({ texts: false });
        assert.strictEqual(r.status.text, '1 PSD importé · 1 forme · Ctrl+Z pour annuler');
        assert.deepStrictEqual(kinds(inner), ['shape', 'av', 'av']);
    });

    test('Import PSD : importBatch, étape « formes » coupée -> calque PSD gardé, absente du statut', () => {
        const { r, inner } = withSteps({ shapes: false });
        assert.strictEqual(r.status.text, '1 PSD importé · 1 texte · Ctrl+Z pour annuler');
        assert.deepStrictEqual(kinds(inner), ['av', 'text', 'av']);
    });

    test('Import PSD : importBatch, étape « libellés » coupée -> étiquettes laissées telles qu\'After les crée', () => {
        const { r, inner, outer } = withSteps({ labels: false });
        assert.strictEqual(r.status.text, '1 PSD importé · 1 texte · 1 forme · Ctrl+Z pour annuler');
        const fresh = new FakeComp(998, 'Réf').addLayer('Réf').label;
        assert.deepStrictEqual(inner.layers.map((s) => s.label), [fresh, fresh, fresh]);
        assert.strictEqual(outer.layers[0].label, fresh);
    });

    test('Import PSD : importBatch, étape « recadrer » coupée -> précompo à sa taille d\'origine ; faite, elle rétrécit', () => {
        const on = withSteps({});
        const off = withSteps({ crop: false });
        assert.ok(on.inner.width < off.inner.width || on.inner.height < off.inner.height, 'recadrée par défaut');
        assert.deepStrictEqual([off.inner.width, off.inner.height], [1920, 1080]);
    });

    test('Import PSD : importBatch, étape « ancres » coupée -> ancre des calques laissée, au centre quand elle est faite', () => {
        const ref = valueOf(new FakeComp(997, 'Réf').addLayer('Réf'), 'ADBE Anchor Point').slice(0, 2);   // ancre d'un calque neuf
        const off = withSteps({ anchors: false });
        for (let i = 1; i <= 3; i++) assert.deepStrictEqual(anchorOf(off.inner, i), ref, 'ancre ' + i);
        assert.deepStrictEqual(anchorOf(off.outer, 1), ref);
        const on = withSteps({});
        assert.notDeepStrictEqual(anchorOf(on.inner, 3), ref);
    });

    test('Import PSD : importBatch, toutes les étapes coupées -> compo importée et rangée, rien d\'autre', () => {
        const { r, inner, outer } = withSteps({ texts: false, shapes: false, labels: false, crop: false, anchors: false });
        assert.strictEqual(r.status.text, '1 PSD importé · Ctrl+Z pour annuler');
        assert.deepStrictEqual(kinds(inner), ['av', 'av', 'av']);
        assert.strictEqual(chain(outer), '02_ASSET');
        assert.deepStrictEqual([inner.width, inner.height], [1920, 1080]);
    });
};
