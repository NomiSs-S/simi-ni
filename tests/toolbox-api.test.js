'use strict';
/* API publique de la Boîte à outils, appelée comme par le pont (SIMINI.call), sur le faux AE. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { loadHost, callHost, app, ROOT } = require('./helpers');
const { FakeComp, FootageItem, FileSource, FakeFile, KeyframeInterpolationType, KeyframeEase } = require('./fake-ae');
const P = require('./fake-ae-props');

function host() {
    const { sandbox } = loadHost();
    const call = (fn, args) => {
        const env = callHost(sandbox, 'toolbox', fn, args);
        assert.strictEqual(env.ok, true, env.error && env.error.message);
        return env.data;
    };
    return { call, sandbox };
}

/** Comp « Rig » active (1920 × 1080, 25 i/s) : A (100 × 100) en [100, 100], B en [500, 300], C en [900, 900]. */
function rig() {
    const comp = new FakeComp(300, 'Rig');
    app.project.activeItem = comp;
    app.project.items.push(comp);
    const A = comp.addLayer('A');
    const B = comp.addLayer('B');
    const C = comp.addLayer('C');
    comp.layer(1).position.setValue([100, 100]);
    comp.layer(2).position.setValue([500, 300]);
    comp.layer(3).position.setValue([900, 900]);
    return { comp, A, B, C, L: (st) => comp.layer(comp.layers.indexOf(st) + 1) };
}

const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, (msg || '') + ' attendu ' + b + ', obtenu ' + a);
const footage = (name, opts) => new FootageItem(name, new FileSource(new FakeFile(path.join(ROOT, 'medias', name)), true), opts);

/** Désélectionne toutes les propriétés et keyframes d'un calque (état du faux AE). */
function unselectAll(st) {
    for (const g of [st.transform, st.effects]) {
        for (const p of P.allProps(g)) { p.selected = false; p.keys.forEach((k) => { k.selected = false; }); }
    }
}

module.exports = function (test) {
    test('API boîte à outils : init et info donnent la comp active (format, fond) ; sans comp, erreur', () => {
        const { call } = host();
        const none = call('init', {});
        assert.strictEqual(none.comp, null);
        assert.strictEqual(call('nullFor', {}).status.level, 'error');
        assert.strictEqual(call('frame', {}).status.level, 'error');
        const r = rig();
        r.comp.bgColor = [0.2, 0.4, 0.6];
        const st = call('init', {});
        assert.strictEqual(st.status.level, 'info');
        assert.deepEqual(st.comp, { id: 300, name: 'Rig', width: 1920, height: 1080, format: '16:9', bg: '#336699' });
        assert.strictEqual(call('info', {}).comp.format, '16:9');
    });

    test('API format : 9:16 garde le plus petit côté, recentre les calques sans parent (keyframes, verrouillé, dimensions séparées, caméra)', () => {
        const r = rig();
        const comp = r.comp;
        r.L(r.A).position.setValueAtTime(0, [960, 540]);
        r.L(r.A).position.setValueAtTime(1, [1060, 540]);
        r.B.parent = r.A;                                   // suit son parent
        r.C.locked = true;
        comp.addLayer('D');
        comp.layer(4).position.dimensionsSeparated = true;
        comp.layer(4).transform.property('ADBE Position_0').setValue(200);
        comp.layer(4).transform.property('ADBE Position_1').setValue(300);
        const cam = comp.addLayer('Caméra', { kind: 'camera', threeD: true });
        comp.layer(5).position.setValue([960, 540, -1000]);
        comp.layer(5).anchorPoint.setValue([960, 540, 0]);  // point ciblé
        const { call } = host();
        const st = call('format', { ratio: '9:16' });
        assert.strictEqual(st.status.text, 'Composition en 9:16 : 1080 × 1920, 4 calques recentrés · Ctrl+Z pour annuler');
        assert.strictEqual(st.status.level, 'ok');
        assert.deepEqual([comp.width, comp.height], [1080, 1920]);
        assert.strictEqual(st.comp.format, '9:16');
        const A = r.L(r.A).position;
        assert.strictEqual(A.numKeys, 2, 'aucune keyframe créée');
        assert.deepEqual([A.keyValue(1), A.keyValue(2)], [[540, 960], [640, 960]], 'décalage (-420, +420) sur chaque keyframe');
        assert.deepEqual(r.L(r.B).position.value, [500, 300], 'enfant : suit son parent, inchangé');
        assert.deepEqual(r.L(r.C).position.value, [480, 1320], 'verrouillé : recentré quand même');
        assert.strictEqual(r.C.locked, true, 'et reverrouillé');
        assert.deepEqual([comp.layer(4).transform.property('ADBE Position_0').value, comp.layer(4).transform.property('ADBE Position_1').value], [-220, 720]);
        assert.deepEqual(r.L(cam).position.value, [540, 960, -1000]);
        assert.deepEqual(r.L(cam).anchorPoint.value, [540, 960, 0], 'point ciblé de la caméra aussi');
        assert.deepEqual(app.undoGroups, ['Boîte à outils : format 9:16']);
        const again = call('format', { ratio: '9:16' });
        assert.strictEqual(again.status.level, 'info');
        assert.strictEqual(again.status.text, 'La composition est déjà en 9:16 (1080 × 1920)');
        assert.strictEqual(call('format', { ratio: '2:1' }).status.level, 'warn');
    });

    test('API sequence calques : cascade, paquets, inverse, au hasard ; keyframes du calque suivent ; verrouillé ignoré', () => {
        const r = rig();
        const comp = r.comp;
        const E = comp.addLayer('E');
        r.L(r.A).position.setValueAtTime(1, [0, 0]);
        comp.select(r.A, r.B, r.C, E);
        const { call } = host();
        const starts = () => [r.A, r.B, r.C, E].map((s) => Math.round(s.startTime * 25));
        let st = call('sequence', { target: 'layers', mode: 'cascade', gap: 2, group: 1 });
        assert.strictEqual(st.status.text, '4 calques séquencés en cascade, écart 2 images · Ctrl+Z pour annuler');
        assert.deepEqual(starts(), [0, 2, 4, 6]);
        assert.strictEqual(r.A.inPoint, 0, 'le plus tôt reste en place');
        st = call('sequence', { target: 'layers', mode: 'cascade', gap: 3, group: 2 });
        assert.deepEqual(starts(), [0, 0, 3, 3], 'paquets de 2 : repartent du plus tôt');
        assert.ok(/par paquets de 2/.test(st.status.text), st.status.text);
        call('sequence', { target: 'layers', mode: 'reverse', gap: 1, group: 1 });
        assert.deepEqual(starts(), [3, 2, 1, 0]);
        call('sequence', { target: 'layers', mode: 'random', gap: 5, group: 1 });
        assert.deepEqual(starts().slice().sort((a, b) => a - b), [0, 5, 10, 15], 'au hasard : mêmes créneaux, ordre mélangé');
        call('sequence', { target: 'layers', mode: 'cascade', gap: 25, group: 1 });
        assert.deepEqual(starts(), [0, 25, 50, 75]);
        near(r.L(r.A).position.keyTime(1), 1, 'les keyframes ont suivi A, revenu à 0');
        r.B.locked = true;
        st = call('sequence', { target: 'layers', mode: 'reverse', gap: 1, group: 1 });
        assert.strictEqual(st.status.level, 'warn');
        assert.deepEqual(st.report.skipped, ['B : calque verrouillé']);
        comp.select(r.A);
        assert.ok(/au moins 2 calques/.test(call('sequence', { target: 'layers' }).status.text));
    });

    test('API sequence keyframes : un groupe par calque, attributs conservés, sélection gardée, remplacements signalés', () => {
        const r = rig();
        const comp = r.comp;
        for (const s of [r.A, r.B, r.C]) {
            const p = r.L(s).position;
            p.setValueAtTime(0, [0, 0]);
            p.setValueAtTime(1, [100, 0]);
            p.setSelectedAtKey(1, true);
            p.setSelectedAtKey(2, true);
            p.selected = true;
        }
        const pb = r.L(r.B).position;
        pb.setInterpolationTypeAtKey(1, KeyframeInterpolationType.LINEAR, KeyframeInterpolationType.BEZIER);
        pb.setTemporalEaseAtKey(1, [new KeyframeEase(0, 20)], [new KeyframeEase(0, 75)]);
        pb.setSpatialTangentsAtKey(1, [0, 0], [30, 40]);
        pb.setLabelAtKey(2, 5);
        const { call } = host();
        const st = call('sequence', { target: 'keys', mode: 'cascade', gap: 5, group: 1 });
        assert.strictEqual(st.status.text, '6 keyframes séquencées sur 3 calques en cascade, écart 5 images · Ctrl+Z pour annuler');
        const times = (s) => [1, 2].map((k) => Math.round(r.L(s).position.keyTime(k) * 25));
        assert.deepEqual([times(r.A), times(r.B), times(r.C)], [[0, 25], [5, 30], [10, 35]]);
        const b = r.L(r.B).position;
        assert.strictEqual(b.numKeys, 2);
        assert.deepEqual(b.keyValue(2), [100, 0]);
        assert.strictEqual(b.keyOutInterpolationType(1), KeyframeInterpolationType.BEZIER);
        assert.strictEqual(b.keyInInterpolationType(1), KeyframeInterpolationType.LINEAR);
        assert.strictEqual(b.keyOutTemporalEase(1)[0].influence, 75, 'ease conservé');
        assert.deepEqual(b.keyOutSpatialTangent(1), [30, 40], 'tangente manuelle conservée');
        assert.strictEqual(b.keyLabel(2), 5, 'couleur de keyframe conservée');
        assert.deepEqual([b.keySelected(1), b.keySelected(2)], [true, true], 'toujours sélectionnées : on peut relancer');
        assert.deepEqual(app.undoGroups, ['Boîte à outils : séquencer les keyframes']);
        // Un seul calque : un groupe par propriété ; une keyframe non sélectionnée sur le chemin est remplacée
        comp.layers.forEach(unselectAll);
        const a = r.L(r.A);
        a.scale.setValueAtTime(0, [100, 100]);
        a.scale.setValueAtTime(0.2, [50, 50]);   // non sélectionnée, là où arrivera la keyframe déplacée
        a.scale.setValueAtTime(2, [80, 80]);
        a.scale.setSelectedAtKey(1, true);
        a.scale.selected = true;
        a.position.setSelectedAtKey(1, true);
        a.position.selected = true;
        const st2 = call('sequence', { target: 'keys', mode: 'cascade', gap: 5, group: 1 });
        assert.strictEqual(st2.status.level, 'warn');
        assert.ok(/2 keyframes séquencées sur 2 propriétés/.test(st2.status.text), st2.status.text);
        assert.ok(/1 keyframe remplacée/.test(st2.status.text), st2.status.text);
        assert.deepEqual(a.scale.keyValue(1), [100, 100], 'la keyframe déplacée a pris la place');
        assert.strictEqual(a.scale.numKeys, 2);
        comp.layers.forEach(unselectAll);
        assert.ok(/Aucune keyframe sélectionnée/.test(call('sequence', { target: 'keys' }).status.text));
    });

    test('API sequence keyframes : déplacement libre gardé, marqueurs refusés, retour arrière si une keyframe ne se repose pas', () => {
        const r = rig();
        const keys = (s, prop, times) => {
            const comp = app.project.activeItem;
            const layer = comp.layer(comp.layers.indexOf(s) + 1);
            const p = prop === 'opacity' ? layer.transform.property('ADBE Opacity') : layer[prop];
            times.forEach((t, i) => p.setValueAtTime(t, prop === 'opacity' ? 50 + i : [i * 100, 0]));
            times.forEach((t, i) => p.setSelectedAtKey(i + 1, true));
            p.selected = true;
            return p;
        };
        keys(r.A, 'position', [0, 1]);
        keys(r.B, 'position', [0, 0.5, 1]).setRovingAtKey(2, true);
        keys(r.C, 'opacity', [0, 1])._state.valueType = 'CUSTOM_VALUE';
        const { call } = host();
        const st = call('sequence', { target: 'keys', mode: 'cascade', gap: 5, group: 1 });
        assert.strictEqual(st.status.level, 'warn');
        assert.deepEqual(st.report.skipped, ['C : Opacity : keyframes non déplaçables (marqueurs ou valeur particulière)']);
        const b = r.L(r.B).position;
        [0.2, 0.7, 1.2].forEach((t, i) => near(b.keyTime(i + 1), t, 'keyframe ' + (i + 1) + ' de B'));
        assert.strictEqual(b.keyRoving(2), true, 'déplacement libre reposé une fois toutes les keyframes recréées');
        const c = r.L(r.C).transform.property('ADBE Opacity');
        assert.deepEqual([c.keyTime(1), c.keyTime(2), c.numKeys], [0, 1, 2], 'refusé : rien n\'a bougé');
        // Une keyframe qu'AE refuse de poser : tout revient à sa place
        const r2 = rig();
        keys(r2.A, 'position', [0, 1]);
        const pb = keys(r2.B, 'position', [0, 1]);
        pb._state.refuseKeyAt = 1.2;
        const st2 = call('sequence', { target: 'keys', mode: 'cascade', gap: 5, group: 1 });
        assert.deepEqual(st2.report.skipped, ['B : keyframes laissées en place (addKey refusé)']);
        const b2 = r2.L(r2.B).position;
        assert.deepEqual([b2.numKeys, b2.keyTime(1), b2.keyTime(2)], [2, 0, 1]);
        assert.deepEqual([b2.keyValue(1), b2.keyValue(2)], [[0, 0], [100, 0]]);
        assert.deepEqual([b2.keySelected(1), b2.keySelected(2)], [true, true]);
    });

    test('API nullFor : au centre de la sélection, au-dessus, sur sa durée, relié ; null seul sélectionné', () => {
        const r = rig();
        const comp = r.comp;
        r.B.inPoint = 1; r.B.outPoint = 4;
        r.A.inPoint = 2; r.A.outPoint = 3;
        comp.select(r.B, r.A);
        const { call } = host();
        const st = call('nullFor', {});
        assert.strictEqual(st.status.text, 'Null « Contrôle » relié à 2 calques · Ctrl+Z pour annuler');
        const nul = comp.layer(1);
        assert.strictEqual(nul.name, 'Contrôle');
        assert.strictEqual(nul.nullLayer, true);
        assert.deepEqual(nul.position.value, [350, 250], 'centre de [100…600] × [100…400]');
        assert.deepEqual([nul.inPoint, nul.outPoint], [1, 4]);
        assert.strictEqual(r.L(r.A).parent.name, 'Contrôle');
        assert.strictEqual(r.L(r.B).parent.name, 'Contrôle');
        assert.strictEqual(r.L(r.C).parent, null);
        assert.deepEqual(comp.selectedLayers.map((l) => l.name), ['Contrôle']);
        assert.deepEqual(app.undoGroups, ['Boîte à outils : ajouter un null']);
    });

    test('API nullFor : enfant d\'un calque sélectionné inchangé, parent commun, 3D, sans sélection', () => {
        const r = rig();
        const comp = r.comp;
        const Par = comp.addLayer('P');
        r.A.parent = Par; r.B.parent = Par;      // A et B : même parent P, non sélectionné
        r.C.parent = r.A;                        // C : enfant de A, sélectionné aussi
        comp.select(r.A, r.B, r.C);
        const { call } = host();
        call('nullFor', {});
        const nul = comp.layer(1);
        assert.strictEqual(nul.parent.name, 'P', 'le null prend le parent commun');
        assert.strictEqual(r.L(r.A).parent.name, 'Contrôle');
        assert.strictEqual(r.L(r.C).parent.name, 'A', 'enfant d\'un sélectionné : garde son parent');
        const one = call('nullFor', {});         // sélection = le null précédent seul
        assert.ok(/Null « Contrôle Contrôle » relié à 1 calque/.test(one.status.text), one.status.text);
        comp.select();
        const st = call('nullFor', {});
        assert.ok(/au centre de la composition \(aucun calque sélectionné\)/.test(st.status.text), st.status.text);
        assert.deepEqual(comp.layer(1).position.value, [960, 540]);
        const D = comp.addLayer('D3', { threeD: true });
        comp.layer(comp.numLayers).position.setValue([0, 0, 300]);
        comp.select(D);
        call('nullFor', {});
        const i3 = comp.layers.findIndex((s) => s.name === 'Contrôle D3') + 1;
        assert.strictEqual(comp.layer(i3 + 1).name, 'D3', 'juste au-dessus du calque, tout en bas de la pile');
        assert.strictEqual(comp.layer(i3).threeDLayer, true);
        assert.deepEqual(comp.layer(i3).position.value, [50, 50, 300]);
    });

    test('API nullFor { compId, layerIds, name } : sans sélection ni comp active, null nommé, parent des calques, sur leur durée, id rendu', () => {
        const r = rig();
        const comp = r.comp;
        r.A.inPoint = 1; r.A.outPoint = 3;
        r.B.inPoint = 2; r.B.outPoint = 6;
        const other = new FakeComp(301, 'Autre');
        app.project.items.push(other);
        app.project.activeItem = other;
        comp.select();
        const { call } = host();
        const st = call('nullFor', { compId: 300, layerIds: [r.A.id, r.B.id], name: 'TEXTE' });
        assert.strictEqual(st.status.level, 'ok');
        assert.strictEqual(st.status.text, 'Null « TEXTE » relié à 2 calques · Ctrl+Z pour annuler');
        const nul = comp.layer(1);
        assert.strictEqual(nul.name, 'TEXTE');
        assert.strictEqual(nul.nullLayer, true);
        assert.deepEqual([nul.inPoint, nul.outPoint], [1, 6], 'ceux du groupe');
        assert.strictEqual(r.L(r.A).parent.name, 'TEXTE');
        assert.strictEqual(r.L(r.B).parent.name, 'TEXTE');
        assert.strictEqual(r.L(r.C).parent, null, 'C n\'est pas dans layerIds');
        assert.deepEqual(nul.position.value, [350, 250]);
        assert.deepEqual({ id: st.report.null.id, name: st.report.null.name }, { id: nul.id, name: 'TEXTE' });
        assert.strictEqual(typeof st.report.null.id, 'number');
        assert.strictEqual(st.report.done, 2);
        assert.deepEqual(app.undoGroups, ['Boîte à outils : ajouter un null']);
        assert.strictEqual(app.project.activeItem, other);
        assert.strictEqual(other.layers.length, 0);
    });

    test('API nullFor : report.null rendu aussi avec la sélection, sans calque, et pour un seul calque ; name remplace « Contrôle … »', () => {
        const r = rig();
        r.comp.select(r.A);
        const { call } = host();
        const one = call('nullFor', {});
        assert.deepEqual({ id: one.report.null.id, name: one.report.null.name }, { id: r.comp.layer(1).id, name: 'Contrôle A' });
        r.comp.select();
        const none = call('nullFor', { compId: 300 });
        assert.ok(/au centre de la composition \(aucun calque sélectionné\)/.test(none.status.text), none.status.text);
        assert.deepEqual({ id: none.report.null.id, name: none.report.null.name }, { id: r.comp.layer(1).id, name: 'Contrôle' });
        const named = call('nullFor', { layerIds: [r.B.id], name: 'Bloc' });
        assert.strictEqual(r.comp.layer(r.comp.layers.findIndex((s) => s.name === 'Bloc') + 1).nullLayer, true);
        assert.strictEqual(named.report.null.name, 'Bloc');
        assert.strictEqual(r.L(r.B).parent.name, 'Bloc');
    });

    test('API nullFor { time } : le centre se mesure à cet instant, la durée du null reste celle du groupe', () => {
        const r = rig();
        const a = r.L(r.A);
        a.position.setValueAtTime(0, [100, 100]);
        a.position.setValueAtTime(2, [300, 300]);
        r.A.inPoint = 1; r.A.outPoint = 4;
        r.comp.time = 0;
        const { call } = host();
        const posOf = (st) => r.comp.layer(r.comp.layers.findIndex((s) => s.id === st.report.null.id) + 1).position.value;
        const dflt = call('nullFor', { layerIds: [r.A.id] });
        assert.deepEqual(posOf(dflt), [150, 150], 'sans time : comp.time (0 s), boîte de A [100…200]');
        r.A.parent = null;
        const st = call('nullFor', { layerIds: [r.A.id], time: 2 });
        assert.deepEqual(posOf(st), [350, 350], 'boîte de A à t = 2 s : [300…400]');
        const nul = r.comp.layers.find((s) => s.id === st.report.null.id);
        assert.deepEqual([nul.inPoint, nul.outPoint], [1, 4], 'durée du groupe, pas de l\'instant mesuré');
        assert.strictEqual(r.comp.time, 0, 'comp.time pas touché');
    });

    /** Comp « Rig » où A et B ont le même parent commun P (non sélectionné) ; espionne comp.time :
     *  writes = chaque valeur écrite, parents = comp.time à chaque pose de parent (« enfant>parent »). */
    function spyRig(startTime) {
        const r = rig();
        const Par = r.comp.addLayer('P');
        r.A.parent = Par; r.B.parent = Par;
        r.comp.time = startTime;
        let t = startTime;
        const spy = { writes: [], parents: [] };
        Object.defineProperty(r.comp, 'time', { get: () => t, set: (v) => { spy.writes.push(v); t = v; }, configurable: true, enumerable: true });
        r.comp.onSetParent = (child, parent) => { spy.parents.push({ link: child.name + '>' + (parent ? parent.name : 'null'), time: t }); };
        r.comp.select(r.A, r.B);
        return Object.assign(r, { spy, Par });
    }

    test('API nullFor { time } : comp.time vaut time quand le null prend son parent commun et quand les calques le prennent pour parent', () => {
        const r = spyRig(0);
        const { call } = host();
        const st = call('nullFor', { time: 2 });
        assert.strictEqual(st.status.level, 'ok');
        assert.deepEqual(r.spy.parents, [
            { link: 'Contrôle>P', time: 2 },
            { link: 'A>Contrôle', time: 2 },
            { link: 'B>Contrôle', time: 2 },
        ], 'la tête de lecture est à time à chaque pose de parent');
        assert.strictEqual(st.status.text, 'Null « Contrôle » relié à 2 calques · Ctrl+Z pour annuler');
    });

    test('API nullFor { time } : comp.time retrouve sa valeur d\'origine après l\'appel', () => {
        const r = spyRig(0.4);
        const { call } = host();
        call('nullFor', { time: 2 });
        assert.strictEqual(r.comp.time, 0.4);
        assert.deepEqual(r.spy.writes, [2, 0.4], 'une écriture pour aller à time, une pour revenir');
    });

    test('API nullFor { time } : une écriture qui lève hors du try des calques remet quand même comp.time', () => {
        const r = spyRig(0.4);
        r.comp.onSetParent = (child, parent) => {
            if (parent && parent.name === 'P') throw new Error('parent refusé');   // le null prend le parent commun : hors du try par calque
        };
        const { sandbox } = loadHost();
        const env = callHost(sandbox, 'toolbox', 'nullFor', { time: 2 });
        assert.strictEqual(env.ok, false, 'l\'erreur remonte');
        assert.ok(/parent refusé/.test(env.error.message), env.error.message);
        assert.strictEqual(r.comp.time, 0.4, 'tête de lecture remise malgré l\'erreur');
        assert.deepEqual(r.spy.writes, [2, 0.4]);
    });

    test('API nullFor : sans time, ou avec time égal à comp.time, comp.time n\'est jamais écrit', () => {
        const r = spyRig(1.5);
        const { call } = host();
        const none = call('nullFor', {});
        assert.deepEqual(r.spy.writes, [], 'sans time');
        assert.strictEqual(none.report.time, 1.5, 'report.time = comp.time');
        r.comp.select(r.A, r.B);
        const same = call('nullFor', { time: 1.5 });
        assert.deepEqual(r.spy.writes, [], 'time = comp.time');
        assert.strictEqual(same.report.time, 1.5);
        assert.strictEqual(r.comp.time, 1.5);
    });

    test('API nullFor { time } : After arrondit comp.time à l\'image ; le centre se mesure à cet instant arrondi, report.time le dit', () => {
        const r = rig();
        const a = r.L(r.A);
        a.position.setValueAtTime(0, [100, 100]);
        a.position.setValueAtTime(2, [300, 300]);
        let t = 0;
        const writes = [];
        // faux After qui arrondit la tête de lecture à l'image (25 i/s), comme After Effects
        Object.defineProperty(r.comp, 'time', {
            get: () => t,
            set: (v) => { writes.push(v); t = Math.round(v / r.comp.frameDuration) * r.comp.frameDuration; },
            configurable: true, enumerable: true,
        });
        r.comp.select(r.A);
        const { call } = host();
        const st = call('nullFor', { time: 1.01 });          // entre deux images : 1,00 s (image 25)
        const nul = r.comp.layer(r.comp.layers.findIndex((s) => s.id === st.report.null.id) + 1);
        near(nul.position.value[0], 250, 'x : boîte de A à 1,00 s = [200…300] (à 1,01 s : 252)');
        near(nul.position.value[1], 250, 'y');
        near(st.report.time, 1, 'report.time = l\'instant arrondi');
        assert.deepEqual(writes, [1.01, 0], 'tête amenée à time, puis remise à 0');
        assert.strictEqual(r.comp.time, 0);
        r.comp.select(r.A);
        const same = call('nullFor', {});
        near(same.report.time, 0, 'sans time : report.time = comp.time');
        assert.deepEqual(writes, [1.01, 0], 'sans time : comp.time pas écrit');
    });

    test('API nullFor : calque, comp, name ou time invalides : rien n\'est écrit', () => {
        const r = rig();
        const { call } = host();
        const n = r.comp.numLayers;
        const unknown = call('nullFor', { layerIds: [r.A.id, 98765] });
        assert.strictEqual(unknown.status.level, 'error');
        assert.ok(/98765/.test(unknown.status.text), unknown.status.text);
        const nocomp = call('nullFor', { compId: 999, layerIds: [r.A.id] });
        assert.strictEqual(nocomp.status.level, 'error');
        assert.ok(/id 999/.test(nocomp.status.text), nocomp.status.text);
        assert.strictEqual(call('nullFor', { layerIds: [r.A.id], name: 12 }).status.level, 'warn');
        assert.strictEqual(call('nullFor', { layerIds: [r.A.id], name: '' }).status.level, 'warn');
        assert.strictEqual(call('nullFor', { layerIds: [r.A.id], time: 'x' }).status.level, 'warn');
        assert.strictEqual(r.comp.numLayers, n);
        assert.deepEqual(app.undoGroups, []);
    });

    test('API background : forme « Fond » en bas, rectangle et position par expression, couleur choisie ou celle de la comp', () => {
        const r = rig();
        const comp = r.comp;
        comp.select(r.A);
        const { call } = host();
        const st = call('background', { color: '#336699' });
        assert.strictEqual(st.status.level, 'ok');
        assert.ok(/Fond #336699 ajouté en bas/.test(st.status.text), st.status.text);
        const fond = comp.layer(comp.numLayers);
        assert.strictEqual(fond.name, 'Fond');
        assert.strictEqual(fond._state.kind, 'shape');
        const group = fond.property('ADBE Root Vectors Group').property(1);
        assert.strictEqual(group.name, 'Fond');
        const vectors = group.property('ADBE Vectors Group');
        assert.strictEqual(vectors.property('ADBE Vector Shape - Rect').property('ADBE Vector Rect Size').expression, '[thisComp.width, thisComp.height]');
        assert.deepEqual(vectors.property('ADBE Vector Graphic - Fill').property('ADBE Vector Fill Color').value, [0.2, 0.4, 0.6, 1]);
        assert.strictEqual(fond.position.expression, '[thisComp.width / 2, thisComp.height / 2]');
        assert.deepEqual(fond.anchorPoint.value, [0, 0]);
        assert.deepEqual(comp.selectedLayers.map((l) => l.name), ['Fond']);
        comp.bgColor = [1, 1, 1];
        call('background', {});
        const fill = comp.layer(comp.numLayers).property('ADBE Root Vectors Group').property(1).property('ADBE Vectors Group').property('ADBE Vector Graphic - Fill');
        assert.deepEqual(fill.property('ADBE Vector Fill Color').value, [1, 1, 1, 1], 'sans couleur : celle du fond de la comp');
    });

    test('API pickColor : sélecteur du système, départ = couleur donnée, annulation', () => {
        rig();
        const { call, sandbox } = host();
        assert.deepEqual(call('pickColor', { color: '#FF8000' }), { color: '#336699' });
        assert.deepEqual(Array.from(sandbox.colorPicks), [0xFF8000]);
        sandbox.pickedColor = -1;
        assert.deepEqual(call('pickColor', {}), { color: null });
        assert.strictEqual(sandbox.colorPicks[1], 0, 'sans couleur : fond de la comp (noir)');
    });

    test('API revealSource : sources sélectionnées dans le Projet (sans doublon), commande d\'AE, calques sans source signalés', () => {
        const r = rig();
        const comp = r.comp;
        const img = footage('photo.png');
        const other = footage('autre.png');
        app.project.items.push(img, other);
        other.selected = true;
        const X = comp.addLayer('photo 1', { source: img });
        const Y = comp.addLayer('photo 2', { source: img });
        const T = comp.addLayer('Titre', { kind: 'text', text: 'Titre' });
        comp.select(X, Y, T);
        const { call } = host();
        const st = call('revealSource', {});
        assert.strictEqual(st.status.text, 'Source « photo.png » sélectionnée dans le panneau Projet · 1 ignoré(s)');
        assert.strictEqual(st.status.level, 'warn');
        assert.deepEqual(st.report.skipped, ['Titre : pas de source (texte, forme, caméra, lumière)']);
        assert.deepEqual(app.project.selection.map((i) => i.name), ['photo.png'], 'ancienne sélection du Projet retirée');
        assert.deepEqual(app.commands, [2517]);
        app.menuNames = {};                      // After Effects dans une autre langue : sélection seule
        comp.select(X);
        assert.strictEqual(call('revealSource', {}).status.level, 'ok');
        assert.deepEqual(app.commands, [2517]);
        comp.select();
        assert.ok(/Aucun calque sélectionné/.test(call('revealSource', {}).status.text));
    });

    test('API convertPsdText : calques texte d\'un PSD convertis un par un (comp entière ou sélection), les autres passés sous silence', () => {
        const r = rig();
        const comp = r.comp;
        const psd = (name) => footage(name + '/maquette.psd');
        const T1 = comp.addLayer('Titre', { source: psd('Titre'), psdText: 'Mon titre' });
        const IM = comp.addLayer('Photo', { source: psd('Photo') });
        const T2 = comp.addLayer('Sous-titre', { source: psd('Sous-titre'), psdText: 'Mon sous-titre' });
        comp.addLayer('Image', { source: footage('image.png') });
        const { call } = host();
        const st = call('convertPsdText', {});
        assert.strictEqual(st.status.text, '2 textes Photoshop convertis en texte modifiable · Ctrl+Z pour annuler');
        assert.deepEqual(st.report.skipped, [], 'calques non convertis : pas cités');
        assert.strictEqual(st.status.level, 'ok');
        assert.deepEqual(app.commands, [3799, 3799, 3799], 'un calque à la fois');
        assert.strictEqual(T1.kind, 'text');
        assert.strictEqual(T2.kind, 'text');
        assert.strictEqual(IM.kind, 'av');
        assert.deepEqual(comp.selectedLayers, [], 'sélection vidée');
        assert.deepEqual(app.undoGroups, ['Boîte à outils : textes Photoshop']);
        // Sélection : seulement elle ; verrouillé signalé ; aucun PSD : avertissement
        const T3 = comp.addLayer('Légende', { source: psd('Légende'), psdText: 'Légende' });
        const T4 = comp.addLayer('Crédit', { source: psd('Crédit'), psdText: 'Crédit', locked: true });
        comp.select(T3);
        assert.strictEqual(call('convertPsdText', {}).status.text, '1 texte Photoshop converti en texte modifiable · Ctrl+Z pour annuler');
        assert.strictEqual(T4.kind, 'av');
        // Comp entière : le verrouillé n'est pas cité
        comp.select();
        assert.deepEqual(call('convertPsdText', {}).report.skipped, []);
        // Sélectionné : il l'est (geste explicite)
        comp.select(T4);
        const locked = call('convertPsdText', {});
        assert.strictEqual(locked.status.level, 'warn');
        assert.deepEqual(locked.report.skipped, ['Crédit : calque verrouillé']);
        comp.select(r.A);
        assert.strictEqual(call('convertPsdText', {}).status.text, 'Aucun calque Photoshop dans la sélection');
        // After Effects dans une langue inconnue : aucune commande lancée au hasard
        const T5 = comp.addLayer('Note', { source: psd('Note'), psdText: 'Note' });
        app.menuNames = {};
        const n = app.commands.length;
        comp.select(T5);
        const unknown = call('convertPsdText', {});
        assert.strictEqual(unknown.status.level, 'warn');
        assert.ok(/introuvable dans cette langue/.test(unknown.status.text), unknown.status.text);
        assert.strictEqual(app.commands.length, n);
        assert.strictEqual(T5.kind, 'av');
    });

    test('API _core.convertTextsIn : convertit les calques PSD donnés (comp du viewer), sans groupe d\'annulation ; verrouillés cités seulement si demandé', () => {
        const r = rig();
        const comp = r.comp;
        const psd = (name) => footage(name + '/maquette.psd');
        const T1 = comp.addLayer('Titre', { source: psd('Titre'), psdText: 'Mon titre' });
        const IM = comp.addLayer('Photo', { source: psd('Photo') });
        const T2 = comp.addLayer('Crédit', { source: psd('Crédit'), psdText: 'Crédit', locked: true });
        const { sandbox } = host();
        const core = sandbox.SIMINI.getTool('toolbox')._core;
        const pool = () => comp.layers.map((s) => comp.layer(comp.layers.indexOf(s) + 1));
        const rep = core.convertTextsIn(comp, pool(), false);
        assert.deepEqual(JSON.parse(JSON.stringify(rep)), { done: 1, skipped: [] });
        assert.strictEqual(T1.kind, 'text');
        assert.strictEqual(IM.kind, 'av');
        assert.strictEqual(T2.kind, 'av', 'verrouillé : laissé');
        assert.deepEqual(app.undoGroups, []);
        assert.deepEqual(comp.selectedLayers, []);
        assert.deepEqual(JSON.parse(JSON.stringify(core.convertTextsIn(comp, pool(), true))), { done: 0, skipped: ['Crédit : calque verrouillé'] });
        // « Photo » n'est pas un texte : After lève ; l'erreur n'est citée que si l'appelant sait que ce sont des textes
        assert.deepEqual(JSON.parse(JSON.stringify(core.convertTextsIn(comp, pool(), false, true))), { done: 0,
            skipped: ['Photo : After Effects (erreur) : des données de texte non compatibles avec Photoshop ont été trouvées.'] });
        app.menuNames = {};
        const n = app.commands.length;
        assert.deepEqual(JSON.parse(JSON.stringify(core.convertTextsIn(comp, [comp.layer(comp.layers.indexOf(IM) + 1)], false))), { done: 0, skipped: [], missing: true });
        assert.strictEqual(app.commands.length, n, 'commande introuvable : rien de lancé');
        assert.deepEqual(JSON.parse(JSON.stringify(core.convertTextsIn(comp, [comp.layer(1)], false))), { done: 0, skipped: [] }, 'aucun calque à convertir : pas de manque signalé');
    });

    test('API _core.convertTextsIn : police du PSD absente de l\'ordinateur -> aucune boîte « Résoudre les polices », la police est rendue dans fonts (une fois)', () => {
        const r = rig();
        const comp = r.comp;
        const psd = (name) => footage(name + '/maquette.psd');
        comp.addLayer('Prix', { source: psd('Prix'), psdText: '25', psdFont: 'HelveticaNeue' });
        comp.addLayer('Titre', { source: psd('Titre'), psdText: 'Titre' });
        comp.addLayer('Libellé', { source: psd('Libellé'), psdText: 'polo', psdFont: 'HelveticaNeue' });
        const { sandbox } = host();
        const core = sandbox.SIMINI.getTool('toolbox')._core;
        const pool = comp.layers.map((s) => comp.layer(comp.layers.indexOf(s) + 1));
        const rep = core.convertTextsIn(comp, pool, false);
        assert.deepEqual(JSON.parse(JSON.stringify(rep)), { done: 3, skipped: [], fonts: ['HelveticaNeue'] });
        assert.deepEqual(app.dialogs, [], 'After n\'a ouvert aucune boîte : il resterait bloqué');
        assert.strictEqual(app.suppressDepth, 0, 'les boîtes d\'After sont rétablies après la conversion');
    });

    test('API _core.convertTextsIn : une police installée n\'est pas signalée, même si After l\'annonce remplacée juste après la conversion', () => {
        const r = rig();
        const comp = r.comp;
        app.installedFonts.push('HelveticaNeue-Bold');
        comp.addLayer('Prix', { source: footage('Prix/maquette.psd'), psdText: '25', psdFont: 'HelveticaNeue-Bold' });
        const { sandbox } = host();
        const core = sandbox.SIMINI.getTool('toolbox')._core;
        const rep = core.convertTextsIn(comp, [comp.layer(comp.numLayers)], false);
        assert.deepEqual(JSON.parse(JSON.stringify(rep)), { done: 1, skipped: [] });
        assert.deepEqual(app.dialogs, []);
    });

    test('API convertPsdText : police absente signalée dans l\'état (avertissement), sans boîte d\'After', () => {
        const r = rig();
        const comp = r.comp;
        comp.addLayer('Prix', { source: footage('Prix/maquette.psd'), psdText: '25', psdFont: 'HelveticaNeue' });
        const { call } = host();
        const st = call('convertPsdText', {});
        assert.deepEqual(st.status, { text: '1 texte Photoshop converti en texte modifiable · 1 police absente de cet ordinateur (HelveticaNeue) · Ctrl+Z pour annuler', level: 'warn' });
        assert.deepEqual(app.dialogs, []);
    });

    test('API convertPsdText : une erreur d\'After pendant la conversion ne laisse pas les boîtes coupées', () => {
        const r = rig();
        const comp = r.comp;
        comp.addLayer('Photo', { source: footage('Photo/maquette.psd') });
        const { call } = host();
        call('convertPsdText', {});
        assert.strictEqual(app.suppressDepth, 0);
    });

    test('API frame : PNG rendu dans le dossier temporaire, état, copie par system.callSystem, préférence d\'écriture', () => {
        const r = rig();
        r.comp.time = 2;
        const { call, sandbox } = host();
        app.preferences.scriptWrite = false;
        const denied = call('frame', {});
        assert.strictEqual(denied.status.level, 'warn');
        assert.ok(/Autoriser les scripts à écrire des fichiers/.test(denied.status.text));
        app.preferences.scriptWrite = true;
        const st = call('frame', {});
        assert.strictEqual(st.status.text, 'Rendu de la frame…');
        assert.ok(/[\\/]Simi-ni[\\/]frame-\d+\.png$/.test(st.frame.path), st.frame.path);
        assert.deepEqual(r.comp.frames, [2], 'frame de la tête de lecture');
        const ready = call('frameState', { path: st.frame.path });
        assert.strictEqual(ready.ready, true);
        assert.deepEqual([ready.width, ready.height], [1920, 1080]);
        assert.strictEqual(ready.copy.file, 'powershell.exe');
        assert.ok(ready.copy.args[ready.copy.args.length - 1].includes(st.frame.path));
        const copied = call('copyImage', { path: st.frame.path });
        assert.strictEqual(copied.status.text, 'Frame copiée dans le presse-papier');
        assert.strictEqual(sandbox.system.calls.length, 1);
        assert.ok(sandbox.system.calls[0].startsWith('powershell.exe -NoProfile'), sandbox.system.calls[0]);
        // Fichier refusé hors des frames de l'outil ; frame précédente effacée au rendu suivant
        assert.deepEqual(call('frameState', { path: path.join(ROOT, 'package.json') }), { ready: false, error: 'fichier inconnu' });
        assert.strictEqual(call('copyImage', { path: 'C:/Windows/notepad.exe' }).status.level, 'error');
        const next = call('frame', {});
        assert.ok(!fs.existsSync(st.frame.path) || next.frame.path === st.frame.path, 'ancienne frame effacée');
        sandbox.$.os = 'Macintosh OS 14.0';
        assert.strictEqual(call('frameState', { path: next.frame.path }).copy.file, 'osascript');
        fs.unlinkSync(next.frame.path);
        assert.deepEqual(call('frameState', { path: next.frame.path }), { ready: false });
    });

    test('API sequence sans cible : keyframes s\'il y en a sur 2 calques, sinon calques ; rien d\'utilisable : message', () => {
        const r = rig();
        const comp = r.comp;
        const { call } = host();
        assert.strictEqual(call('sequence', { mode: 'cascade', gap: 2, group: 1 }).status.text,
            'Sélectionne au moins 2 calques, ou des keyframes sur 2 calques (ou 2 propriétés)');
        comp.select(r.A, r.B, r.C);
        let st = call('sequence', { mode: 'cascade', gap: 2, group: 1 });
        assert.ok(/^3 calques séquencés/.test(st.status.text), st.status.text);
        for (const s of [r.A, r.B]) {
            const p = r.L(s).position;
            p.setValueAtTime(5, [0, 0]);
            p.setSelectedAtKey(p.numKeys, true);
            p.selected = true;
        }
        const before = [r.A, r.B, r.C].map((s) => s.startTime);
        st = call('sequence', { mode: 'cascade', gap: 5, group: 1 });
        assert.ok(/^2 keyframes séquencées sur 2 calques/.test(st.status.text), 'keyframes sélectionnées : elles passent avant les calques');
        assert.deepEqual([r.A, r.B, r.C].map((s) => s.startTime), before, 'calques laissés en place');
    });

    test('API cropToLayers : image recadrée sur la boîte des calques sélectionnés, rien ne bouge à l\'image', () => {
        const r = rig();
        const comp = r.comp;
        r.L(r.A).position.setValue([100.4, 100.6]);   // boîte [100,4 … 200,4] : arrondie vers l'extérieur
        comp.select(r.A, r.B);
        const { call } = host();
        const st = call('cropToLayers', {});
        assert.strictEqual(st.status.text, 'Composition recadrée sur 2 calques : 500 × 300 · Ctrl+Z pour annuler');
        assert.deepEqual([comp.width, comp.height], [500, 300], 'gauche et haut arrondis vers l\'extérieur (100,4 -> 100)');
        const near2 = (v, w) => v.forEach((x, i) => near(x, w[i]));
        near2(r.L(r.A).position.value, [0.4, 0.6]);
        assert.deepEqual(r.L(r.B).position.value, [400, 200]);
        assert.deepEqual(r.L(r.C).position.value, [800, 800], 'hors sélection : décalé aussi, rien ne bouge à l\'image');
        assert.deepEqual(app.undoGroups, ['Boîte à outils : recadrer']);
        assert.strictEqual(call('cropToLayers', {}).status.level, 'info', 'déjà cadrée');
        const cam = comp.addLayer('Caméra', { kind: 'camera' });
        comp.select(cam);
        const none = call('cropToLayers', {});
        assert.strictEqual(none.status.level, 'warn');
        assert.deepEqual(none.report.skipped, ['Caméra : pas de boîte visible (caméra ou lumière)']);
        comp.select();
        assert.ok(/Aucun calque sélectionné/.test(call('cropToLayers', {}).status.text));
    });

    test('API cropToLayers et nullFor : un calque masqué compte pour sa partie visible', () => {
        const r = rig();
        r.A.masks = [{ mode: 'ADD', vertices: [[20, 30], [70, 30], [70, 60], [20, 60]] }];   // A : 100 × 100 en [100, 100]
        r.comp.select(r.A);
        const { call } = host();
        call('nullFor', {});
        assert.deepEqual(r.comp.layer(1).position.value, [145, 145], 'null au centre de la partie visible');
        r.comp.select(r.A);
        assert.strictEqual(call('cropToLayers', {}).status.text, 'Composition recadrée sur 1 calque : 50 × 30 · Ctrl+Z pour annuler');
    });

    test('API keepFrame : frame enregistrée dans « Frames » à côté du projet, montrée par l\'hôte ; projet non enregistré', () => {
        const r = rig();
        r.comp.time = 2;
        r.comp.name = 'Pub: final';
        const { call, sandbox } = host();
        const st = call('frame', {});
        const unsaved = call('keepFrame', { path: st.frame.path });
        assert.strictEqual(unsaved.status.level, 'warn');
        assert.ok(/Enregistre d'abord le projet/.test(unsaved.status.text));
        const dir = path.join(os.tmpdir(), 'simini-fake-projet');
        app.project.file = new FakeFile(path.join(dir, 'Mon projet.aep'));
        const kept = call('keepFrame', { path: st.frame.path });
        const out = path.join(dir, 'Frames', 'Pub_ final_00050.png');
        assert.strictEqual(kept.status.text, 'Frame enregistrée à côté du projet : Frames/Pub_ final_00050.png');
        assert.ok(fs.existsSync(out), out);
        assert.strictEqual(kept.file.path, out);
        assert.deepEqual(Array.from(kept.file.reveal.args), ['/select,', out]);
        assert.strictEqual(kept.file.reveal.anyExit, true, 'explorer.exe sort en code 1 même quand tout va bien');
        assert.strictEqual(call('revealKept', {}).status.level, 'ok');
        assert.strictEqual(sandbox.system.calls[0], 'explorer.exe /select, "' + out + '"');
        r.comp.displayStartTime = 1;                                   // image affichée : 75
        call('keepFrame', { path: st.frame.path });
        assert.ok(fs.existsSync(path.join(dir, 'Frames', 'Pub_ final_00075.png')), 'numéro d\'image du timecode affiché');
        assert.strictEqual(call('keepFrame', { path: path.join(ROOT, 'package.json') }).status.level, 'error', 'seulement une frame rendue par l\'outil');
        fs.rmSync(dir, { recursive: true, force: true });
        fs.rmSync(path.join(os.tmpdir(), 'simini-fake-ae'), { recursive: true, force: true });
    });

    test('API revealFile : fichier source dans l\'Explorateur ou le Finder, dossier si le fichier manque, lancé par l\'hôte sur demande', () => {
        const r = rig();
        const file = (name) => new FootageItem(name, new FileSource(new FakeFile(path.join(ROOT, name)), true));
        const X = r.comp.addLayer('Données', { source: file('package.json') });
        const Y = r.comp.addLayer('Absent', { source: file('absent.png') });
        const T = r.comp.addLayer('Titre', { kind: 'text', text: 'Titre' });
        r.comp.select(T, X, Y);
        const { call, sandbox } = host();
        const st = call('revealFile', {});
        assert.strictEqual(st.status.text, '« package.json » montré dans l\'Explorateur (le 1er de 2 fichiers)');
        assert.deepEqual(Array.from(st.program.args), ['/select,', path.join(ROOT, 'package.json')]);
        assert.strictEqual(sandbox.system.calls.length, 0, 'le panneau lance le programme lui-même');
        const ran = call('revealFile', { run: true });
        assert.strictEqual(ran.program, undefined);
        assert.strictEqual(sandbox.system.calls.length, 1, 'panneau sans Node : l\'hôte le lance');
        r.comp.select(Y);
        const miss = call('revealFile', {});
        assert.strictEqual(miss.status.level, 'warn');
        assert.ok(/« absent\.png » est manquant : son dossier est ouvert/.test(miss.status.text), miss.status.text);
        assert.deepEqual([miss.program.file, Array.from(miss.program.args)], ['explorer.exe', [ROOT]]);
        sandbox.$.os = 'Macintosh OS 14.0';
        r.comp.select(X);
        const mac = call('revealFile', {});
        assert.deepEqual([mac.program.file, Array.from(mac.program.args)], ['open', ['-R', path.join(ROOT, 'package.json')]]);
        assert.ok(/le Finder/.test(mac.status.text));
        r.comp.select(T);
        assert.ok(/Aucun fichier sur le disque/.test(call('revealFile', {}).status.text));
    });

    test('API duplicateFormats : une copie par autre format, contenu recentré, original intact, copies sélectionnées dans le Projet', () => {
        const r = rig();
        const comp = r.comp;
        comp.name = 'Pub 16x9';
        r.L(r.A).position.setValue([960, 540]);
        r.B.parent = r.A;
        const { call } = host();
        const st = call('duplicateFormats', {});
        assert.strictEqual(st.status.text, '3 compositions créées : Pub 4x5, Pub 1x1, Pub 9x16 · Ctrl+Z pour annuler');
        assert.deepEqual([comp.width, comp.height, comp.name], [1920, 1080, 'Pub 16x9'], 'original intact');
        assert.deepEqual(r.L(r.A).position.value, [960, 540]);
        assert.strictEqual(app.project.activeItem, comp, 'la comp active ne change pas');
        const v = app.project.items.find((i) => i.name === 'Pub 9x16');
        assert.deepEqual([v.width, v.height], [1080, 1920]);
        assert.deepEqual(v.layer(1).position.value, [540, 960], 'recentré dans la copie');
        assert.deepEqual(v.layer(3).position.value, [480, 1320]);
        assert.strictEqual(v.layers[1].parent, v.layers[0], 'parenté refaite dans la copie');
        assert.deepEqual(v.layer(2).position.value, [500, 300], 'enfant : suit son parent');
        assert.deepEqual(app.project.selection.map((i) => i.name), ['Pub 4x5', 'Pub 1x1', 'Pub 9x16']);
        assert.deepEqual(app.undoGroups, ['Boîte à outils : décliner les formats']);
        const count = app.project.items.length;
        const again = call('duplicateFormats', { ratio: '1:1' });   // « Pub 1x1 » existe déjà : refus, rien n'est créé
        assert.deepEqual([again.status.level, again.status.text], ['error', 'Pub 1x1 existe déjà : rien n\'est créé']);
        assert.strictEqual(app.project.items.length, count);
        assert.strictEqual(call('duplicateFormats', { ratio: '3:2' }).status.level, 'warn');
    });

    test('API duplicateFormats { compId, ratio } : comp visée sans être active, id rendus, un nom existant refuse tout', () => {
        const r = rig();
        const other = new FakeComp(301, 'Autre');
        app.project.items.push(other);
        app.project.activeItem = other;
        const { call } = host();
        const st = call('duplicateFormats', { compId: 300, ratio: '1:1' });
        assert.strictEqual(st.status.text, '1 composition créée : Rig 1x1 · Ctrl+Z pour annuler');
        assert.deepEqual(st.report.created.map((c) => [c.name, c.width, c.height]), [['Rig 1x1', 1080, 1080]]);
        assert.strictEqual(typeof st.report.created[0].id, 'number');
        assert.strictEqual(st.report.created[0].ratio, '1:1');
        const made = app.project.items.find((i) => i.name === 'Rig 1x1');
        assert.strictEqual(made.id, st.report.created[0].id, 'l\'id rendu est celui de la comp créée');
        assert.strictEqual(app.project.activeItem, other, 'la comp active ne change pas');
        assert.strictEqual(made.layers.length, 3, 'copie de Rig, pas de la comp active');
        assert.strictEqual(r.comp.width, 1920, 'source intacte');
        // existe déjà : refus net, aucun groupe d'annulation de plus
        const count = app.project.items.length, groups = app.undoGroups.length;
        const again = call('duplicateFormats', { compId: 300, ratio: '1:1' });
        assert.strictEqual(again.status.level, 'error');
        assert.strictEqual(again.status.text, 'Rig 1x1 existe déjà : rien n\'est créé');
        assert.strictEqual(app.project.items.length, count);
        assert.strictEqual(app.undoGroups.length, groups);
        // sans ratio : un seul nom pris refuse tout l'appel (rien n'est créé, même pour les formats libres)
        const all = call('duplicateFormats', { compId: 300 });
        assert.strictEqual(all.status.level, 'error');
        assert.strictEqual(all.status.text, 'Rig 1x1 existe déjà : rien n\'est créé');
        assert.strictEqual(app.project.items.length, count, 'ni Rig 4x5 ni Rig 9x16');
        assert.strictEqual(app.undoGroups.length, groups);
    });

    test('API duplicateFormats : tous les formats avec leurs id ; un métrage du même nom ne bloque pas, une comp oui', () => {
        const r = rig();
        app.project.items.push(footage('Rig 4x5'));
        const { call } = host();
        const st = call('duplicateFormats', {});
        assert.strictEqual(st.status.level, 'ok');
        assert.deepEqual(st.report.created.map((c) => [c.name, c.ratio, c.width, c.height]),
            [['Rig 4x5', '4:5', 1080, 1350], ['Rig 1x1', '1:1', 1080, 1080], ['Rig 9x16', '9:16', 1080, 1920]]);
        const ids = st.report.created.map((c) => c.id);
        assert.strictEqual(new Set(ids).size, 3);
        for (const c of st.report.created) assert.strictEqual(app.project.items.find((i) => i.id === c.id && i instanceof FakeComp).name, c.name);
        assert.strictEqual(r.comp.width, 1920);
        // une comp porte déjà « Pub 9x16 » : tout l'appel est refusé, même pour 4x5 et 1x1
        const clash = new FakeComp(400, 'Pub');
        app.project.items.push(clash, new FakeComp(401, 'Pub 9x16'));
        app.project.activeItem = clash;
        const count = app.project.items.length;
        const refused = call('duplicateFormats', {});
        assert.deepEqual([refused.status.level, refused.status.text], ['error', 'Pub 9x16 existe déjà : rien n\'est créé']);
        assert.strictEqual(app.project.items.length, count, 'aucune comp de plus');
    });

    test('API duplicateFormats : comp inconnue, aucune comp active, format inconnu ; compId suffit sans comp active', () => {
        const { call } = host();
        const none = call('duplicateFormats', {});
        assert.strictEqual(none.status.level, 'error');
        assert.ok(/Aucune composition active/.test(none.status.text), none.status.text);
        rig();
        const bad = call('duplicateFormats', { compId: 999, ratio: '1:1' });
        assert.strictEqual(bad.status.level, 'error');
        assert.ok(/id 999/.test(bad.status.text), bad.status.text);
        const count = app.project.items.length;
        app.project.activeItem = null;
        const fmt = call('duplicateFormats', { compId: 300, ratio: '3:2' });
        assert.strictEqual(fmt.status.level, 'warn');
        assert.ok(/3:2/.test(fmt.status.text));
        assert.strictEqual(app.project.items.length, count);
        const ok = call('duplicateFormats', { compId: 300, ratio: '9:16' });
        assert.strictEqual(ok.status.level, 'ok');
        assert.strictEqual(ok.report.created[0].name, 'Rig 9x16');
    });

    test('API duplicateFormats : nom en « _16-9 » -> « _1-1 » ; un calque sans vidéo n\'est ni écrit ni listé dans skipped', () => {
        const r = rig();
        r.comp.name = 'NIRIO-BZ_01_D2_16-9';
        r.comp.addLayer('Son', { hasVideo: false });
        r.comp.layer(r.comp.numLayers).position.setValue([40, 60]);
        const { call } = host();
        const st = call('duplicateFormats', { ratio: '1:1' });
        assert.deepEqual(st.report.created.map((c) => c.name), ['NIRIO-BZ_01_D2_1-1']);
        assert.deepEqual(Array.from(st.report.skipped), []);
        assert.strictEqual(st.status.level, 'ok');
        const v = app.project.items.find((i) => i.name === 'NIRIO-BZ_01_D2_1-1');
        const find = (n) => v.layer(v.layers.findIndex((s) => s.name === n) + 1);
        assert.deepEqual(find('Son').position.value, [40, 60], 'rien écrit sur le calque sans vidéo');
        assert.deepEqual(find('A').position.value, [100 - 420, 100], 'un calque avec vidéo est recentré');
        assert.strictEqual(st.report.done, 1);
    });

    test('API duplicateFormats { allowExisting: true } : lève la garde (le panneau), seulement si c\'est exactement true', () => {
        const r = rig();
        const { call } = host();
        call('duplicateFormats', { compId: 300, ratio: '1:1' });
        const count = app.project.items.length;
        for (const flag of ['true', 1, false, null]) {
            const refused = call('duplicateFormats', { compId: 300, ratio: '1:1', allowExisting: flag });
            assert.strictEqual(refused.status.level, 'error', 'allowExisting: ' + JSON.stringify(flag));
            assert.strictEqual(refused.status.text, 'Rig 1x1 existe déjà : rien n\'est créé');
            assert.strictEqual(app.project.items.length, count);
        }
        const again = call('duplicateFormats', { compId: 300, ratio: '1:1', allowExisting: true });
        assert.strictEqual(again.status.text, '1 composition créée : Rig 1x1 · Ctrl+Z pour annuler');
        assert.strictEqual(again.report.created.length, 1);
        assert.strictEqual(app.project.items.length, count + 1, 'deux comps « Rig 1x1 » : comme avant la garde');
        assert.ok(r.comp);
    });

    test('API format : un calque sans vidéo n\'est pas recentré ni listé dans skipped, les autres comme avant', () => {
        const r = rig();
        r.comp.addLayer('Son', { hasVideo: false });
        r.comp.layer(r.comp.numLayers).position.setValue([40, 60]);
        const { call } = host();
        const st = call('format', { ratio: '9:16' });
        assert.strictEqual(st.status.level, 'ok', st.status.text);
        assert.deepEqual(Array.from(st.report.skipped), []);
        assert.strictEqual(st.report.done, 3, 'A, B et C seulement');
        assert.deepEqual(r.L(r.A).position.value, [100 - 420, 100 + 420]);
        assert.deepEqual(r.L(r.B).position.value, [500 - 420, 300 + 420]);
        assert.deepEqual(r.L(r.C).position.value, [900 - 420, 900 + 420]);
        const son = r.comp.layer(r.comp.layers.findIndex((s) => s.name === 'Son') + 1);
        assert.deepEqual(son.position.value, [40, 60]);
    });

    test('API workArea : zone de travail sur la sélection ; rogner la comp (calques, keyframes, verrouillé, marqueurs, timecode)', () => {
        const r = rig();
        const comp = r.comp;
        r.A.inPoint = 1; r.A.outPoint = 4;
        r.B.inPoint = 2; r.B.outPoint = 6;
        comp.select(r.A, r.B);
        const { call } = host();
        let st = call('workArea', { mode: 'selection' });
        assert.strictEqual(st.status.text, 'Zone de travail de 1,00 s à 6,00 s (2 calques) · Ctrl+Z pour annuler');
        assert.deepEqual([comp.workAreaStart, comp.workAreaDuration], [1, 5]);
        r.C.inPoint = 12; r.C.outPoint = 14;
        comp.select(r.C);
        assert.ok(/hors de la composition/.test(call('workArea', { mode: 'selection' }).status.text));
        comp.select();
        assert.ok(/Aucun calque sélectionné/.test(call('workArea', { mode: 'selection' }).status.text));
        // Rogner : zone de travail de 2 s à 7 s
        r.C.inPoint = 0; r.C.outPoint = 10;
        comp.workAreaStart = 2; comp.workAreaDuration = 5;
        r.L(r.A).position.setValueAtTime(3, [0, 0]);
        r.C.locked = true;
        const m = comp.markerProperty;
        m.setValueAtTime(1, { comment: 'avant' });
        m.setValueAtTime(3, { comment: 'dedans' });
        st = call('workArea', { mode: 'trim' });
        assert.strictEqual(st.status.level, 'warn', 'un marqueur retiré');
        assert.strictEqual(st.status.text, 'Composition rognée à la zone de travail : 5,00 s, elle commence à 2,00 s · 1 ignoré(s) · Ctrl+Z pour annuler');
        assert.deepEqual(st.report.skipped, ['Marqueur de comp à 1,00 s : avant la zone de travail, retiré']);
        assert.deepEqual([comp.duration, comp.workAreaStart, comp.workAreaDuration, comp.displayStartTime], [5, 0, 5, 2]);
        assert.deepEqual([r.A.startTime, r.B.startTime, r.C.startTime], [-2, -2, -2]);
        near(r.L(r.A).position.keyTime(1), 1, 'keyframe reculée avec son calque');
        assert.strictEqual(r.C.locked, true, 'verrouillé : reculé puis reverrouillé');
        assert.deepEqual([m.numKeys, m.keyTime(1), m.keyValue(1).comment], [1, 1, 'dedans']);
        assert.deepEqual(app.undoGroups.slice(-1), ['Boîte à outils : rogner à la zone de travail']);
        assert.strictEqual(call('workArea', { mode: 'trim' }).status.level, 'info', 'déjà rognée');
    });

    test('API bakeExpressions : une keyframe par image, expression désactivée (texte gardé), constantes allégées, erreurs signalées', () => {
        const r = rig();
        const comp = r.comp;
        const pa = r.L(r.A).position;
        pa.expression = '[100 + time * 25, 0]';
        pa._state.exprFn = (t) => [100 + Math.round(t * 25), 0];
        pa.setValueAtTime(5, [0, 0]);                              // keyframe existante : remplacée
        pa.selected = true;
        const { call } = host();
        let st = call('bakeExpressions', {});
        assert.strictEqual(st.status.text, '1 expression convertie en 250 keyframes · Ctrl+Z pour annuler');
        assert.strictEqual(pa.numKeys, 250, 'une par image, position comprise (pas d\'allègement sur un tracé)');
        assert.deepEqual(pa.keyValue(11), [110, 0], 'image 10');
        assert.strictEqual(pa.expressionEnabled, false);
        assert.strictEqual(pa.expression, '[100 + time * 25, 0]', 'texte de l\'expression gardé');
        assert.deepEqual(app.undoGroups, ['Boîte à outils : expressions en keyframes']);
        // Calque sélectionné, sans propriété : toutes ses expressions
        pa.selected = false;
        const op = r.L(r.B).transform.property('ADBE Opacity');
        op.expression = '50';
        op._state.exprFn = () => 50;
        const rot = r.L(r.B).transform.property('ADBE Rotate Z');
        rot.expression = 'oups';
        rot._state.expressionError = 'Erreur de syntaxe';
        r.B.inPoint = 0; r.B.outPoint = 2;
        comp.select(r.B);
        st = call('bakeExpressions', {});
        assert.strictEqual(st.status.level, 'warn');
        assert.ok(/^1 expression convertie en 2 keyframes/.test(st.status.text), st.status.text);
        assert.deepEqual(st.report.skipped, ['B › Rotation : erreur dans l\'expression (Erreur de syntaxe)']);
        assert.deepEqual([op.numKeys, op.keyTime(1), op.keyValue(2)], [2, 0, 50], 'valeur constante : première et dernière image');
        near(op.keyTime(2), 1.96, 'dernière image du calque');
        assert.strictEqual(rot.expressionEnabled, true, 'expression en erreur : laissée telle quelle');
        comp.select();
        assert.ok(/Aucune expression active/.test(call('bakeExpressions', {}).status.text));
    });

    // ------------------------------------------------------------------------
    //  scaleKeep et moveKeep : l'animation garde sa forme
    // ------------------------------------------------------------------------

    const LINEAR = KeyframeInterpolationType.LINEAR, BEZIER = KeyframeInterpolationType.BEZIER;
    /** Comp 301 « Autre » rendue active, avec un calque X sélectionné : le piège d'un geste qui lirait la comp active. */
    function otherActive() {
        const other = new FakeComp(301, 'Autre');
        app.project.items.push(other);
        const X = other.addLayer('X');
        other.select(X);
        app.project.activeItem = other;
        return { other, X, view: other.layer(1) };
    }
    /** Comp 302 « Externe » dont un calque est la précompo `comp` : `comp.usedIn` n'est plus vide. */
    function nestInOther(comp) {
        const outer = new FakeComp(302, 'Externe');
        app.project.items.push(outer);
        outer.addLayer('Rig', { source: comp });
    }
    const boxLeft = (r, st, t) => r.L(st).position.valueAtTime(t || 0, false)[0] + st.rect.left;
    const boxRight = (r, st, t) => boxLeft(r, st, t) + st.rect.width;

    test('API scaleKeep : l\'animation garde sa forme (0 → 100 devient 0 → 75), un seul groupe d\'annulation, position intacte', () => {
        const r = rig();
        r.comp.time = 1;
        const A = r.L(r.A);
        A.scale.setValueAtTime(0, [0, 0]); A.scale.setValueAtTime(1, [100, 100]);
        const idA = r.A.id;
        const { call } = host();
        const st = call('scaleKeep', { compId: 300, layerIds: [idA], factor: 0.75 });
        assert.deepEqual([A.scale.keyValue(1), A.scale.keyValue(2)].map((v) => v[0]), [0, 75]);
        assert.deepEqual(A.scale.keyValue(2), [75, 75]);
        assert.strictEqual(st.report.layers[0].keys, 2);
        assert.strictEqual(A.scale.numKeys, 2, 'aucune keyframe créée ou perdue');
        assert.deepEqual([A.scale.keyTime(1), A.scale.keyTime(2)], [0, 1]);
        assert.deepEqual(A.position.value, [100, 100], 'autour de son point d\'ancrage : la position ne bouge pas');
        assert.strictEqual(st.status.level, 'ok', st.status.text);
        assert.strictEqual(st.report.done, 1);
        assert.deepEqual(st.report.skipped, []);
        assert.deepEqual(st.report.layers, [{ id: idA, name: 'A', before: [100, 100], after: [75, 75], keys: 2 }], 'valeurs à comp.time');
        assert.deepEqual(app.undoGroups, ['Boîte à outils : mettre à l\'échelle']);
    });

    test('API scaleKeep : calque sans clé (valeur × factor), calque 3D (X, Y et Z), calque doublé dans layerIds compté une fois', () => {
        const r = rig();
        const D = r.comp.addLayer('D', { threeD: true });
        r.L(r.B).scale.setValue([80, 60]);
        const { call } = host();
        const st = call('scaleKeep', { compId: 300, layerIds: [r.B.id, r.B.id, D.id], factor: 0.5 });
        assert.deepEqual(r.L(r.B).scale.value, [40, 30], 'une seule fois : 80 × 0,5 et non × 0,25');
        assert.deepEqual(r.L(D).scale.value, [50, 50, 50], 'Z comme X et Y');
        assert.deepEqual(r.L(r.A).scale.value, [100, 100], 'hors liste : intact');
        assert.strictEqual(st.report.done, 2);
        assert.deepEqual(st.report.layers.map((l) => [l.name, l.keys]), [['B', 0], ['D', 0]]);
        assert.deepEqual(st.report.layers[0].before, [80, 60]);
        assert.deepEqual(st.report.layers[0].after, [40, 30]);
    });

    test('API scaleKeep : vitesses des lissages × factor, influences, interpolations et marques de keyframe inchangées', () => {
        const r = rig();
        const s = r.L(r.A).scale;
        s.setValueAtTime(0, [0, 0]); s.setValueAtTime(1, [100, 100]);
        s.setInterpolationTypeAtKey(1, LINEAR, BEZIER);
        s.setTemporalEaseAtKey(1, [new KeyframeEase(0, 20), new KeyframeEase(0, 20)], [new KeyframeEase(40, 75), new KeyframeEase(60, 75)]);
        s.setInterpolationTypeAtKey(2, BEZIER, BEZIER);
        s.setTemporalEaseAtKey(2, [new KeyframeEase(100, 30), new KeyframeEase(-80, 30)], [new KeyframeEase(0, 10), new KeyframeEase(0, 10)]);
        s.setTemporalContinuousAtKey(2, true);
        const { call } = host();
        call('scaleKeep', { compId: 300, layerIds: [r.A.id], factor: 0.5 });
        const speeds = (list) => list.map((e) => e.speed), infl = (list) => list.map((e) => e.influence);
        assert.deepEqual(speeds(s.keyOutTemporalEase(1)), [20, 30], 'sortie de la clé 1 : 40 et 60 × 0,5');
        assert.deepEqual(infl(s.keyOutTemporalEase(1)), [75, 75]);
        assert.deepEqual(speeds(s.keyInTemporalEase(1)), [0, 0]);
        assert.deepEqual(infl(s.keyInTemporalEase(1)), [20, 20]);
        assert.deepEqual(speeds(s.keyInTemporalEase(2)), [50, -40], 'entrée de la clé 2, signe gardé');
        assert.deepEqual(infl(s.keyInTemporalEase(2)), [30, 30]);
        assert.deepEqual(infl(s.keyOutTemporalEase(2)), [10, 10]);
        assert.deepEqual([s.keyInInterpolationType(1), s.keyOutInterpolationType(1)], [LINEAR, BEZIER]);
        assert.deepEqual([s.keyInInterpolationType(2), s.keyOutInterpolationType(2)], [BEZIER, BEZIER]);
        assert.strictEqual(s.keyTemporalContinuous(2), true);
        assert.strictEqual(s.keyTemporalContinuous(1), false);
        assert.deepEqual(s.keyValue(2), [50, 50]);
    });

    test('API scaleKeep (faux AE strict) : clés mixtes (linéaire / Bézier, Bézier / maintien) : interpolations inchangées de chaque côté, vitesse du côté Bézier × factor', () => {
        const r = rig();
        const s = r.L(r.A).scale;
        s.setValueAtTime(0, [0, 0]); s.setValueAtTime(1, [50, 50]); s.setValueAtTime(2, [100, 100]);
        s._state.strictEase = true;   // comme AE : changer l'interpolation remet les lissages par défaut, écrire un lissage passe le côté en Bézier
        const HOLD = KeyframeInterpolationType.HOLD;
        const e = (speed, infl) => [new KeyframeEase(speed, infl), new KeyframeEase(speed, infl)];
        const dflt = 16.666666667;
        s.setInterpolationTypeAtKey(1, LINEAR, BEZIER);
        s.setTemporalEaseAtKey(1, e(0, dflt), e(60, 75));
        s._state.keys[0].inEase = e(40, dflt);   // AE rend la vitesse réelle d'un côté linéaire, pas 0
        s.setInterpolationTypeAtKey(2, BEZIER, BEZIER);
        s.setTemporalEaseAtKey(2, e(100, 30), e(20, 60));
        s.setInterpolationTypeAtKey(3, BEZIER, HOLD);
        s.setTemporalEaseAtKey(3, e(80, 40), e(0, dflt));
        const types = () => [1, 2, 3].map((k) => [s.keyInInterpolationType(k), s.keyOutInterpolationType(k)]);
        const before = types();
        assert.deepEqual(before, [[LINEAR, BEZIER], [BEZIER, BEZIER], [BEZIER, HOLD]], 'mise en place');
        const { call } = host();
        call('scaleKeep', { compId: 300, layerIds: [r.A.id], factor: 0.75 });
        assert.deepEqual(types(), before, 'interpolations inchangées de chaque côté');
        const sp = (list) => list[0].speed, inf = (list) => list[0].influence;
        assert.deepEqual([sp(s.keyOutTemporalEase(1)), inf(s.keyOutTemporalEase(1))], [45, 75], 'sortie Bézier de la clé mixte : 60 × 0,75, influence gardée');
        assert.deepEqual([sp(s.keyInTemporalEase(2)), inf(s.keyInTemporalEase(2))], [75, 30]);
        assert.deepEqual([sp(s.keyOutTemporalEase(2)), inf(s.keyOutTemporalEase(2))], [15, 60]);
        assert.deepEqual([sp(s.keyInTemporalEase(3)), inf(s.keyInTemporalEase(3))], [60, 40], 'entrée Bézier avant un maintien');
        assert.deepEqual([s.keyValue(1)[0], s.keyValue(2)[0], s.keyValue(3)[0]], [0, 37.5, 75]);
    });

    test('API scaleKeep : échelle pilotée par une expression sautée avec sa raison, les autres faites', () => {
        const r = rig();
        r.L(r.B).scale.expression = 'value';
        const { call } = host();
        const st = call('scaleKeep', { compId: 300, layerIds: [r.A.id, r.B.id, r.C.id], factor: 0.5 });
        assert.deepEqual(r.L(r.B).scale.value, [100, 100], 'intact');
        assert.deepEqual([r.L(r.A).scale.value, r.L(r.C).scale.value], [[50, 50], [50, 50]]);
        assert.strictEqual(st.report.done, 2);
        assert.deepEqual(st.report.skipped, ['B : échelle pilotée par une expression']);
        assert.strictEqual(st.status.level, 'warn');
    });

    test('API scaleKeep : factor 1, 0, négatif, trop grand ou pas un nombre → avertissement, rien d\'écrit', () => {
        const r = rig();
        const { call } = host();
        for (const factor of [1, 0, -2, 10.5, 'x', '0.5', null, undefined, NaN, Infinity]) {
            const st = call('scaleKeep', { compId: 300, layerIds: [r.A.id], factor });
            assert.strictEqual(st.status.level, 'warn', 'factor ' + String(factor) + ' : ' + st.status.text);
            assert.strictEqual(st.report, null);
        }
        assert.deepEqual(r.L(r.A).scale.value, [100, 100]);
        assert.deepEqual(app.undoGroups, [], 'aucun groupe d\'annulation ouvert');
        assert.strictEqual(call('scaleKeep', { compId: 300, layerIds: [r.A.id], factor: 10 }).status.level, 'ok', '10 est permis');
        assert.deepEqual(r.L(r.A).scale.value, [1000, 1000]);
    });

    test('API scaleKeep : layerIds inconnu ou compId inconnu → erreur qui le nomme, rien d\'écrit', () => {
        const r = rig();
        const { call } = host();
        let st = call('scaleKeep', { compId: 300, layerIds: [r.A.id, 987654], factor: 0.5 });
        assert.strictEqual(st.status.level, 'error');
        assert.ok(/987654/.test(st.status.text), st.status.text);
        assert.deepEqual(r.L(r.A).scale.value, [100, 100], 'même le calque connu reste intact');
        st = call('scaleKeep', { compId: 424242, layerIds: [r.A.id], factor: 0.5 });
        assert.strictEqual(st.status.level, 'error');
        assert.ok(/424242/.test(st.status.text), st.status.text);
        assert.deepEqual(app.undoGroups, []);
    });

    test('API scaleKeep et moveKeep : une comp utilisée dans une autre → erreur ; faite avec allowNested: true', () => {
        const r = rig();
        nestInOther(r.comp);
        const { call } = host();
        const msg = 'cette composition sert dans une autre : passe allowNested: true si c\'est voulu';
        let st = call('scaleKeep', { compId: 300, layerIds: [r.A.id], factor: 0.5 });
        assert.strictEqual(st.status.level, 'error');
        assert.strictEqual(st.status.text, msg);
        st = call('moveKeep', { compId: 300, layerIds: [r.A.id], dx: 10, dy: 0 });
        assert.strictEqual(st.status.level, 'error');
        assert.strictEqual(st.status.text, msg);
        assert.deepEqual([r.L(r.A).scale.value, r.L(r.A).position.value], [[100, 100], [100, 100]], 'rien n\'est écrit');
        assert.deepEqual(app.undoGroups, []);
        st = call('scaleKeep', { compId: 300, layerIds: [r.A.id], factor: 0.5, allowNested: false });
        assert.strictEqual(st.status.level, 'error', 'seul true autorise');
        call('scaleKeep', { compId: 300, layerIds: [r.A.id], factor: 0.5, allowNested: true });
        call('moveKeep', { compId: 300, layerIds: [r.A.id], dx: 10, dy: 5, allowNested: true });
        assert.deepEqual([r.L(r.A).scale.value, r.L(r.A).position.value], [[50, 50], [110, 105]]);
    });

    test('API scaleKeep et moveKeep : compId et layerIds donnés → ni la comp active ni la sélection n\'y changent rien', () => {
        const r = rig();
        r.comp.select(r.B);
        const o = otherActive();
        const { call } = host();
        call('scaleKeep', { compId: 300, layerIds: [r.A.id], factor: 0.5 });
        call('moveKeep', { compId: 300, layerIds: [r.A.id], dx: 20, dy: 30 });
        assert.deepEqual([r.L(r.A).scale.value, r.L(r.A).position.value], [[50, 50], [120, 130]]);
        assert.deepEqual([r.L(r.B).scale.value, r.L(r.B).position.value], [[100, 100], [500, 300]], 'sélectionné dans Rig : pas touché');
        assert.deepEqual([o.view.scale.value, o.view.position.value], [[100, 100], [0, 0]], 'comp active : pas touchée');
        const st = call('scaleKeep', { compId: 300, layerIds: [r.A.id], factor: 0.5 });
        assert.strictEqual(st.comp.id, 300, 'la réponse parle de la comp visée');
    });

    test('API scaleKeep et moveKeep : sans compId ni layerIds, la comp active et sa sélection ; sans sélection, avertissement', () => {
        const r = rig();
        const { call } = host();
        let st = call('scaleKeep', { factor: 0.5 });
        assert.strictEqual(st.status.level, 'warn');
        assert.ok(/Aucun calque/.test(st.status.text), st.status.text);
        st = call('moveKeep', { dx: 1, dy: 1 });
        assert.strictEqual(st.status.level, 'warn');
        assert.ok(/Aucun calque/.test(st.status.text), st.status.text);
        assert.deepEqual(app.undoGroups, []);
        r.comp.select(r.A, r.C);
        call('scaleKeep', { factor: 0.5 });
        call('moveKeep', { dx: 10, dy: 0 });
        assert.deepEqual([r.A, r.B, r.C].map((s) => r.L(s).scale.value[0]), [50, 100, 50]);
        assert.deepEqual([r.A, r.B, r.C].map((s) => r.L(s).position.value[0]), [110, 500, 910]);
        app.project.activeItem = null;
        assert.strictEqual(call('scaleKeep', { factor: 0.5 }).status.level, 'error', 'aucune comp active');
        assert.strictEqual(call('moveKeep', { dx: 1, dy: 1 }).status.level, 'error');
    });

    test('API scaleKeep et moveKeep : calque verrouillé déverrouillé le temps d\'écrire, puis reverrouillé', () => {
        const r = rig();
        r.A.locked = true;
        const { call } = host();
        const s = call('scaleKeep', { compId: 300, layerIds: [r.A.id], factor: 0.5 });
        const m = call('moveKeep', { compId: 300, layerIds: [r.A.id], dx: 10, dy: 10 });
        assert.strictEqual(s.report.done + m.report.done, 2, JSON.stringify([s.report, m.report]));
        assert.deepEqual([r.L(r.A).scale.value, r.L(r.A).position.value], [[50, 50], [110, 110]]);
        assert.strictEqual(r.A.locked, true, 'reverrouillé');
    });

    test('API moveKeep { edges } : le bord gauche du bloc A + B arrive à 56, B garde son écart avec A', () => {
        const r = rig();
        const { call } = host();
        const idA = r.A.id, idB = r.B.id;
        const st = call('moveKeep', { compId: 300, layerIds: [idA, idB], edges: { left: 56 }, time: 0 });
        const posA = r.L(r.A).position.value, posB = r.L(r.B).position.value;
        near(boxLeft(r, r.A), 56); near(posB[0] - posA[0], 400);
        assert.deepEqual([posA[1], posB[1]], [100, 300], 'axe vertical intact');
        assert.deepEqual(r.L(r.C).position.value, [900, 900], 'hors liste : intact');
        assert.strictEqual(st.status.level, 'ok', st.status.text);
        assert.deepEqual(st.report.delta, [-44, 0]);
        assert.strictEqual(st.report.done, 2);
        assert.deepEqual(st.report.skipped, []);
        assert.deepEqual(st.report.layers, [
            { id: idA, name: 'A', before: [100, 100], after: [56, 100], keys: 0 },
            { id: idB, name: 'B', before: [500, 300], after: [456, 300], keys: 0 },
        ]);
        assert.deepEqual(app.undoGroups, ['Boîte à outils : déplacer']);
    });

    test('API moveKeep { dx, dy } : clés de position toutes décalées du même vecteur, sans clé créée, interpolations et tangentes gardées', () => {
        const r = rig();
        const p = r.L(r.A).position;
        p.setValueAtTime(0, [100, 100]); p.setValueAtTime(1, [200, 100]); p.setValueAtTime(2, [300, 150]);
        p.setInterpolationTypeAtKey(2, LINEAR, BEZIER);
        p.setSpatialTangentsAtKey(2, [-10, 0], [25, 5]);
        const { call } = host();
        const st = call('moveKeep', { compId: 300, layerIds: [r.A.id, r.B.id], dx: 30, dy: -10 });
        assert.strictEqual(p.numKeys, 3, 'aucune clé créée');
        assert.deepEqual([1, 2, 3].map((k) => p.keyValue(k)), [[130, 90], [230, 90], [330, 140]]);
        assert.deepEqual([1, 2, 3].map((k) => p.keyTime(k)), [0, 1, 2]);
        assert.deepEqual([p.keyInInterpolationType(2), p.keyOutInterpolationType(2)], [LINEAR, BEZIER]);
        assert.deepEqual([p.keyInSpatialTangent(2), p.keyOutSpatialTangent(2)], [[-10, 0], [25, 5]], 'tangentes relatives : inchangées');
        assert.deepEqual(r.L(r.B).position.value, [530, 290], 'calque sans clé : sa valeur');
        assert.deepEqual(st.report.delta, [30, -10]);
        assert.deepEqual(st.report.layers.map((l) => l.keys), [3, 0]);
        assert.deepEqual(st.report.layers[0].before, [100, 100], 'position à comp.time');
        assert.deepEqual(st.report.layers[0].after, [130, 90]);
    });

    test('API moveKeep : enfant d\'un parent tourné de 90° → le dx de la comp devient un dy dans l\'espace du parent', () => {
        const r = rig();
        const P = r.comp.addLayer('P');
        const D = r.comp.addLayer('D');
        r.L(P).position.setValue([0, 0]);
        r.L(P).rotation.setValue(90);
        r.L(D).parent = r.L(P);
        r.L(D).position.setValue([50, 50]);
        const { call } = host();
        call('moveKeep', { compId: 300, layerIds: [D.id], dx: 30, dy: 10 });
        const v = r.L(D).position.value;
        near(v[0], 60); near(v[1], 20);   // (30, 10) de la comp = (10, -30) dans l'espace du parent
        assert.deepEqual(r.L(P).position.value, [0, 0], 'le parent ne bouge pas');
    });

    test('API moveKeep : dimensions séparées, clés de X et de Y décalées sans clé créée', () => {
        const r = rig();
        const D = r.comp.addLayer('D');
        const d = r.L(D);
        d.position.dimensionsSeparated = true;
        const X = d.transform.property('ADBE Position_0'), Y = d.transform.property('ADBE Position_1');
        X.setValueAtTime(0, 200); X.setValueAtTime(1, 300);
        Y.setValue(300);
        const { call } = host();
        const st = call('moveKeep', { compId: 300, layerIds: [D.id], dx: 10, dy: 20 });
        assert.deepEqual([X.numKeys, X.keyValue(1), X.keyValue(2), Y.numKeys, Y.value], [2, 210, 310, 0, 320]);
        assert.strictEqual(st.report.layers[0].keys, 2);
        assert.deepEqual(st.report.layers[0].before, [200, 300]);
        assert.deepEqual(st.report.layers[0].after, [210, 320]);
    });

    test('API moveKeep { edges } : un nul sans boîte compte par ses enfants ; sans enfant, aucune boîte à mesurer', () => {
        const r = rig();
        const N = r.comp.addLayer('N', { nullLayer: true });
        const E1 = r.comp.addLayer('E1');
        const E2 = r.comp.addLayer('E2');
        const lone = r.comp.addLayer('Seul', { nullLayer: true });
        r.L(N).position.setValue([1000, 500]);
        r.L(E1).parent = r.L(N); r.L(E1).position.setValue([0, 0]);
        r.L(E2).parent = r.L(N); r.L(E2).position.setValue([200, 0]);
        const { call } = host();
        // boîte des enfants : de 1000 à 1300 (centre 1150)
        const st = call('moveKeep', { compId: 300, layerIds: [N.id], edges: { centerX: 960 } });
        near(r.L(N).position.value[0], 810);
        assert.deepEqual([r.L(E1).position.value, r.L(E2).position.value], [[0, 0], [200, 0]], 'les enfants suivent leur parent');
        near(r.L(N).position.value[0] + r.L(E1).position.value[0], 810, 'la boîte de E1 est maintenant à 810');
        assert.deepEqual(st.report.delta, [-190, 0]);
        assert.deepEqual(st.report.layers.map((l) => l.name), ['N']);
        const none = call('moveKeep', { compId: 300, layerIds: [lone.id], edges: { left: 0 } });
        assert.strictEqual(none.status.level, 'warn');
        assert.ok(/aucune boîte à mesurer/.test(none.status.text), none.status.text);
        assert.deepEqual(r.L(lone).position.value, [0, 0], 'rien d\'écrit');
        assert.deepEqual(app.undoGroups, ['Boîte à outils : déplacer'], 'un seul groupe : celui du premier appel');
    });

    test('API moveKeep { edges } : seules les racines bougent, mais la boîte d\'un descendant listé (ou non) compte', () => {
        const r = rig();
        const K = r.comp.addLayer('K');
        r.L(K).parent = r.L(r.A);
        r.L(K).position.setValue([300, 0]);   // boîte de K dans la comp : de 400 à 500
        const { call } = host();
        let st = call('moveKeep', { compId: 300, layerIds: [r.A.id, K.id], edges: { right: 600 } });
        assert.deepEqual(r.L(r.A).position.value, [200, 100], 'bloc A + K : bord droit 500 → 600');
        assert.deepEqual(r.L(K).position.value, [300, 0], 'K suit A : pas déplacé en plus');
        assert.deepEqual(st.report.layers.map((l) => l.name), ['A']);
        st = call('moveKeep', { compId: 300, layerIds: [r.A.id], edges: { right: 700 } });   // K non listé : compte quand même
        assert.deepEqual(r.L(r.A).position.value, [300, 100], 'bord droit du bloc 600 → 700');
        assert.deepEqual(r.L(K).position.value, [300, 0]);
        st = call('moveKeep', { compId: 300, layerIds: [r.A.id], edges: { right: 700 }, asBlock: false });
        assert.deepEqual(r.L(r.A).position.value, [600, 100], 'asBlock: false : A seul, son bord droit 400 → 700');
    });

    test('API moveKeep { edges, asBlock: false } : chaque calque avec sa propre boîte', () => {
        const r = rig();
        const { call } = host();
        const st = call('moveKeep', { compId: 300, layerIds: [r.A.id, r.B.id], edges: { left: 56 }, asBlock: false });
        assert.deepEqual([r.L(r.A).position.value, r.L(r.B).position.value], [[56, 100], [56, 300]]);
        assert.strictEqual(st.report.delta, null, 'pas de décalage commun');
        assert.deepEqual(st.report.layers.map((l) => l.delta), [[-44, 0], [-444, 0]]);
        near(boxLeft(r, r.A), 56); near(boxLeft(r, r.B), 56);
    });

    test('API moveKeep { edges } : centre, haut et bas ; time : la boîte est mesurée à cet instant', () => {
        const r = rig();
        const p = r.L(r.A).position;
        p.setValueAtTime(0, [100, 100]); p.setValueAtTime(1, [300, 100]);
        const { call } = host();
        call('moveKeep', { compId: 300, layerIds: [r.A.id], edges: { left: 0 }, time: 1 });
        assert.deepEqual([p.keyValue(1), p.keyValue(2)], [[-200, 100], [0, 100]], 'à 1 s le bord gauche était à 300 : décalage de -300');
        r.comp.time = 0;
        call('moveKeep', { compId: 300, layerIds: [r.A.id], edges: { left: 10 } });   // sans time : comp.time = 0, bord gauche à -200
        assert.deepEqual([p.keyValue(1), p.keyValue(2)], [[10, 100], [210, 100]]);
        call('moveKeep', { compId: 300, layerIds: [r.B.id], edges: { centerY: 0 } });   // B : 300 → 400, centre 350
        assert.deepEqual(r.L(r.B).position.value, [500, -50]);
        call('moveKeep', { compId: 300, layerIds: [r.B.id], edges: { bottom: 1080 } });
        assert.deepEqual(r.L(r.B).position.value, [500, 980], 'haut -50, bas 50 → 1080');
        call('moveKeep', { compId: 300, layerIds: [r.B.id], edges: { top: 0, right: 0 } });
        assert.deepEqual(r.L(r.B).position.value, [-100, 0], 'un bord par axe : top et right ensemble');
    });

    test('API moveKeep : position pilotée par une expression, ou parent à l\'échelle nulle → sauté avec sa raison, les autres faits', () => {
        const r = rig();
        r.L(r.B).position.expression = 'value';
        const Z = r.comp.addLayer('Z');
        const K = r.comp.addLayer('K');
        r.L(Z).scale.setValue([0, 0]);
        r.L(K).parent = r.L(Z);
        r.L(K).position.setValue([5, 5]);
        const { call } = host();
        const st = call('moveKeep', { compId: 300, layerIds: [r.A.id, r.B.id, K.id], dx: 10, dy: 0 });
        assert.deepEqual(r.L(r.A).position.value, [110, 100]);
        assert.deepEqual(r.L(r.B).position.value, [500, 300]);
        assert.deepEqual(r.L(K).position.value, [5, 5]);
        assert.strictEqual(st.report.done, 1);
        assert.deepEqual(st.report.skipped, ['B : position pilotée par une expression', 'K : son parent est à l\'échelle nulle']);
        assert.strictEqual(st.status.level, 'warn');
        assert.deepEqual(st.report.layers.map((l) => l.name), ['A']);
    });

    test('API moveKeep : arguments incohérents → avertissement, rien d\'écrit', () => {
        const r = rig();
        const { call } = host();
        const bad = [
            {},                                              // ni dx / dy ni edges
            { edges: { left: 1, right: 2 } },                // deux bords sur l'axe X
            { edges: { left: 1, centerX: 2 } },
            { edges: { top: 1, bottom: 2 } },                // deux bords sur l'axe Y
            { edges: { middle: 3 } },                        // bord inconnu
            { edges: { left: 'x' } },                        // pas un nombre
            { edges: {} },
            { edges: { left: 5 }, dx: 3 },                   // dx et edges ensemble
            { dx: 'x', dy: 0 },
            { dx: 0, dy: 0 },                                // rien à déplacer
            { edges: { left: 5 }, time: 'x' },
        ];
        for (const a of bad) {
            const st = call('moveKeep', Object.assign({ compId: 300, layerIds: [r.A.id] }, a));
            assert.strictEqual(st.status.level, 'warn', JSON.stringify(a) + ' : ' + st.status.text);
            assert.strictEqual(st.report, null);
        }
        assert.deepEqual(r.L(r.A).position.value, [100, 100]);
        assert.deepEqual(app.undoGroups, []);
        const ok = call('moveKeep', { compId: 300, layerIds: [r.A.id], dx: 5 });   // dy absent : 0
        assert.deepEqual(ok.report.delta, [5, 0]);
    });

    test('API moveKeep : layerIds inconnu → erreur qui le nomme, rien d\'écrit', () => {
        const r = rig();
        const { call } = host();
        const st = call('moveKeep', { compId: 300, layerIds: [r.A.id, 777777], dx: 10, dy: 10 });
        assert.strictEqual(st.status.level, 'error');
        assert.ok(/777777/.test(st.status.text), st.status.text);
        assert.deepEqual(r.L(r.A).position.value, [100, 100]);
        assert.deepEqual(app.undoGroups, []);
    });

    test('API moveKeep : { edges } déjà en place → information, rien d\'écrit', () => {
        const r = rig();
        const { call } = host();
        const st = call('moveKeep', { compId: 300, layerIds: [r.A.id], edges: { left: 100 } });
        assert.strictEqual(st.status.level, 'info', st.status.text);
        assert.deepEqual(r.L(r.A).position.value, [100, 100]);
        assert.deepEqual(app.undoGroups, []);
    });

    // --- Vague de corrections après la relecture d'ensemble (I8, I11) ---

    /** Remplace le temps d'un test une méthode des propriétés du faux AE (toutes les poignées la partagent). */
    function patchProps(name, wrap, fn) {
        const proto = P.PropertyRef.prototype, orig = proto[name];
        proto[name] = wrap(orig);
        try { return fn(); } finally { proto[name] = orig; }
    }

    test('API moveKeep { edges } : la boîte du bloc ne compte que les calques activés et dans leur entrée / sortie à time ; time et box dans le compte rendu', () => {
        const r = rig();
        const N = r.comp.addLayer('N', { nullLayer: true });
        const E1 = r.comp.addLayer('E1', { outPoint: 4 });
        const E2 = r.comp.addLayer('E2', { inPoint: 4 });
        r.L(N).position.setValue([500, 500]);
        r.L(E1).parent = r.L(N); r.L(E1).position.setValue([0, 0]);      // visible à 2 s : boîte 500 → 600
        r.L(E2).parent = r.L(N); r.L(E2).position.setValue([-300, 0]);   // pas encore là à 2 s : boîte 200 → 300
        const { call } = host();
        const st = call('moveKeep', { compId: 300, layerIds: [N.id], edges: { left: 56 }, time: 2 });
        near(r.L(N).position.value[0], 56, 'E1, seul visible, a son bord gauche à 56');
        assert.deepEqual(st.report.delta, [-444, 0]);
        assert.strictEqual(st.report.time, 2);
        assert.deepEqual(st.report.box, { left: 500, top: 500, right: 600, bottom: 600 }, 'la boîte mesurée, avant le déplacement');
        E2.enabled = false;
        // à 2 s : E1 seul (E2 éteint et pas encore entré) ; à 5 s : aucun visible, donc tous comptent
        const late = call('moveKeep', { compId: 300, layerIds: [N.id], edges: { left: 0 }, time: 5 });
        assert.deepEqual(late.report.box, { left: -244, top: 500, right: 156, bottom: 600 }, 'aucun calque visible à 5 s : la boîte de tous');
        near(r.L(N).position.value[0], 300);
    });

    test('API moveKeep { edges } : un calque 3D ne compte pas dans la boîte, il est nommé dans unmeasured ; que du 3D → avertissement, rien d\'écrit', () => {
        const r = rig();
        const N = r.comp.addLayer('N', { nullLayer: true });
        const F = r.comp.addLayer('Plat');
        const T = r.comp.addLayer('Tel', { threeD: true });
        r.L(N).position.setValue([500, 500]);
        r.L(F).parent = r.L(N); r.L(F).position.setValue([0, 0]);
        r.L(T).parent = r.L(N); r.L(T).position.setValue([-400, 0, 0]);
        const { call } = host();
        const st = call('moveKeep', { compId: 300, layerIds: [N.id], edges: { left: 100 }, time: 0 });
        near(r.L(N).position.value[0], 100, 'seule la boîte de « Plat » compte');
        assert.deepEqual(st.report.unmeasured, [{ id: T.id, name: 'Tel', why: '3D' }]);
        const lone = r.comp.addLayer('Seul3D', { threeD: true });
        const before = r.L(lone).position.value;
        const none = call('moveKeep', { compId: 300, layerIds: [lone.id], edges: { left: 0 }, time: 0 });
        assert.strictEqual(none.status.level, 'warn');
        assert.ok(/aucune boîte à mesurer/.test(none.status.text) && /Seul3D/.test(none.status.text), none.status.text);
        assert.deepEqual(r.L(lone).position.value, before, 'rien d\'écrit');
    });

    test('API moveKeep { dx } : la conversion dans l\'espace du parent se fait à time (et non à la tête de lecture), time dans le compte rendu', () => {
        const r = rig();
        const N = r.comp.addLayer('N', { nullLayer: true });
        const C = r.comp.addLayer('C2');
        r.L(N).scale.setValueAtTime(0, [20, 20]); r.L(N).scale.setValueAtTime(1, [100, 100]);
        r.L(C).parent = r.L(N); r.L(C).position.setValue([0, 0]);
        r.comp.time = 0;   // tête de lecture où le parent est à 20 %
        const { call } = host();
        const st = call('moveKeep', { compId: 300, layerIds: [C.id], dx: 100, dy: 0, time: 1 });
        near(r.L(C).position.value[0], 100, 'à 1 s le parent est à 100 % : 100 px de la comp = 100 dans son espace');
        assert.strictEqual(st.report.time, 1);
        const st2 = call('moveKeep', { compId: 300, layerIds: [C.id], dx: 100, dy: 0 });
        assert.strictEqual(st2.report.time, 0, 'sans time : la tête de lecture, dite dans le compte rendu');
    });

    test('API scaleKeep : une interpolation que l\'écriture a changée est dite (layers[].changed), pas réparée, statut d\'avertissement', () => {
        const r = rig();
        const s = r.L(r.A).scale;
        s.setValueAtTime(0, [0, 0]); s.setValueAtTime(1, [100, 100]);
        s.setInterpolationTypeAtKey(1, LINEAR, BEZIER);
        const { call } = host();
        // After qui appliquerait le côté linéaire rendu tel quel : il passe en Bézier
        const st = patchProps('setTemporalEaseAtKey', (orig) => function (i, a, b) { orig.call(this, i, a, b); this._key(i).inType = BEZIER; },
            () => call('scaleKeep', { compId: 300, layerIds: [r.A.id], factor: 0.5 }));
        assert.strictEqual(st.report.done, 1);
        assert.deepEqual(st.report.layers[0].changed, [{ key: 1, was: { in: 'linear', out: 'bezier' }, now: { in: 'bezier', out: 'bezier' } }],
            'clé 1 dite ; la clé 2 (linéaire des deux côtés) n\'a pas de lissage réécrit');
        assert.strictEqual(s.keyInInterpolationType(1), BEZIER, 'pas réparée : réparer remettrait le lissage à zéro');
        assert.strictEqual(st.status.level, 'warn', st.status.text);
        assert.ok(/interpolation changée/.test(st.status.text), st.status.text);
        const plain = call('scaleKeep', { compId: 300, layerIds: [r.B.id], factor: 0.5 });
        assert.strictEqual(plain.report.layers[0].changed, undefined, 'rien de changé : pas de champ');
    });

    test('API scaleKeep : exception au milieu des clés d\'un calque → dans partial (pas skipped), « écriture partielle : annule avec Ctrl+Z » ; exception avant toute écriture → skipped', () => {
        const r = rig();
        const s = r.L(r.A).scale;
        s.setValueAtTime(0, [0, 0]); s.setValueAtTime(1, [50, 50]); s.setValueAtTime(2, [100, 100]);
        const c = r.L(r.C).scale;
        c.setValueAtTime(0, [10, 10]); c.setValueAtTime(1, [20, 20]);
        const { call } = host();
        const boom = (orig) => function (i, v) {
            if (this._state.matchName === 'ADBE Scale' && i === 2 && this._ctx.layerState.name === 'A') throw new Error('boum');
            if (this._state.matchName === 'ADBE Scale' && i === 1 && this._ctx.layerState.name === 'C') throw new Error('refus');
            return orig.call(this, i, v);
        };
        const st = patchProps('setValueAtKey', boom, () => call('scaleKeep', { compId: 300, layerIds: [r.A.id, r.B.id, r.C.id], factor: 0.5 }));
        assert.deepEqual(st.report.partial, ['A : écriture partielle : annule avec Ctrl+Z (boum)']);
        assert.deepEqual(st.report.skipped, ['C : refus'], 'rien écrit sur C : ignoré comme avant');
        assert.strictEqual(st.report.done, 1, 'B seul fini');
        assert.deepEqual(s.keyValue(1), [0, 0]);
        assert.deepEqual(c.keyValue(1), [10, 10]);
        assert.strictEqual(st.status.level, 'warn');
        assert.ok(/à moitié/.test(st.status.text) && /Ctrl\+Z/.test(st.status.text), st.status.text);
    });

    test('API scaleKeep : compId et layerIds donnés en texte ("300") valent leurs nombres, comme dans layout et mcp', () => {
        const r = rig();
        const { call } = host();
        const st = call('scaleKeep', { compId: '300', layerIds: [String(r.A.id)], factor: 0.5 });
        assert.strictEqual(st.status.level, 'ok', st.status.text);
        assert.deepEqual(r.L(r.A).scale.value, [50, 50]);
        const bad = call('scaleKeep', { compId: 300, layerIds: ['abc'], factor: 0.5 });
        assert.strictEqual(bad.status.level, 'error');
        assert.ok(/abc/.test(bad.status.text), bad.status.text);
    });

    test('API moveKeep : exception au milieu des clés → partial ; interpolation changée par l\'écriture → layers[].changed', () => {
        const r = rig();
        const p = r.L(r.A).position;
        p.setValueAtTime(0, [100, 100]); p.setValueAtTime(1, [200, 100]); p.setValueAtTime(2, [300, 100]);
        const q = r.L(r.B).position;
        q.setValueAtTime(0, [500, 300]); q.setValueAtTime(1, [600, 300]);
        const { call } = host();
        const HOLD = KeyframeInterpolationType.HOLD;
        const wrap = (orig) => function (i, v) {
            if (this._state.matchName === 'ADBE Position' && i === 2 && this._ctx.layerState.name === 'A') throw new Error('boum');
            orig.call(this, i, v);
            if (this._state.matchName === 'ADBE Position' && i === 1 && this._ctx.layerState.name === 'B') this._key(i).outType = HOLD;
        };
        const st = patchProps('setValueAtKey', wrap, () => call('moveKeep', { compId: 300, layerIds: [r.A.id, r.B.id], dx: 10, dy: 0, time: 0 }));
        assert.deepEqual(st.report.partial, ['A : écriture partielle : annule avec Ctrl+Z (boum)']);
        assert.deepEqual(st.report.skipped, []);
        assert.strictEqual(st.report.done, 1);
        assert.deepEqual(st.report.layers.map((l) => l.name), ['B']);
        assert.deepEqual(st.report.layers[0].changed, [{ key: 1, was: { in: 'linear', out: 'linear' }, now: { in: 'linear', out: 'hold' } }]);
        assert.strictEqual(st.status.level, 'warn');
    });
};
