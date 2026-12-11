'use strict';
/* Outil hôte « layout » : cœur de mesure (visibilité, boîte, nature), sur le faux AE. */
const assert = require('assert');
const { loadHost } = require('./helpers');
const { FakeComp } = require('./fake-ae');

function core() {
    const { S } = loadHost();
    const tool = S.getTool('layout');
    if (!tool) throw new Error('outil hôte « layout » non chargé');
    return tool._core;
}

/** Comp vide + fabrique de calques qui rend la poignée du calque ajouté. */
function maker() {
    const comp = new FakeComp(1, 'C');
    const mk = (name, opts) => {
        const st = comp.addLayer(name, opts);
        return comp.layer(comp.layers.indexOf(st) + 1);
    };
    return { comp, mk };
}

module.exports = function (test) {
    test('layout isContent : texte et calque ordinaire oui ; nul, repère, calque d\'effets, caméra, lumière, sans vidéo, désactivé non', () => {
        const c = core();
        const { mk } = maker();
        assert.strictEqual(c.isContent(mk('Texte', { kind: 'text', text: 'a' })), true);
        assert.strictEqual(c.isContent(mk('Fond')), true);
        assert.strictEqual(c.isContent(mk('Forme', { kind: 'shape' })), true);
        assert.strictEqual(c.isContent(mk('Nul', { nullLayer: true })), false);
        assert.strictEqual(c.isContent(mk('Repère', { guideLayer: true })), false);
        assert.strictEqual(c.isContent(mk('Effets', { adjustmentLayer: true })), false);
        assert.strictEqual(c.isContent(mk('Cam', { kind: 'camera' })), false);
        assert.strictEqual(c.isContent(mk('Lum', { kind: 'light' })), false);
        assert.strictEqual(c.isContent(mk('Son', { hasVideo: false })), false);
        assert.strictEqual(c.isContent(mk('Caché', { enabled: false })), false);
    });

    test('layout visibleAt : dans [entrée, sortie[, opacité au-dessus de 0, échelle non nulle ; lit par valueAtTime sans dépendre de comp.time', () => {
        const c = core();
        const { comp, mk } = maker();
        const L = mk('A', { inPoint: 1, outPoint: 3 });
        assert.strictEqual(c.visibleAt(L, 0.96), false, 'avant l\'entrée');
        assert.strictEqual(c.visibleAt(L, 1), true, 'à l\'entrée');
        assert.strictEqual(c.visibleAt(L, 2.96), true);
        assert.strictEqual(c.visibleAt(L, 3), false, 'la sortie est exclue');
        L.opacity.setValueAtTime(1, 0);
        L.opacity.setValueAtTime(2, 100);
        assert.strictEqual(c.visibleAt(L, 1), false, 'opacité 0');
        assert.strictEqual(c.visibleAt(L, 1.5), true);
        comp.time = 1;                                       // la tête de lecture ne change rien
        assert.strictEqual(c.visibleAt(L, 2), true);
        const S = mk('B');
        S.scale.setValue([0, 100]);
        assert.strictEqual(c.visibleAt(S, 1), false, 'échelle nulle en largeur');
        S.scale.setValue([100, 0]);
        assert.strictEqual(c.visibleAt(S, 1), false, 'échelle nulle en hauteur');
        S.scale.setValue([40, 40]);
        assert.strictEqual(c.visibleAt(S, 1), true);
        assert.strictEqual(c.visibleAt(mk('Nul', { nullLayer: true }), 1), false, 'un nul n\'est jamais visible');
    });

    test('layout measurable : 3D et précomposition refusées avec leur raison, caméra « sans boîte »', () => {
        const c = core();
        const { mk } = maker();
        assert.deepEqual(c.measurable(mk('A')), { ok: true });
        assert.deepEqual(c.measurable(mk('T', { kind: 'text', text: 'x' })), { ok: true });
        assert.deepEqual(c.measurable(mk('3D', { threeD: true })), { ok: false, why: '3D' });
        assert.deepEqual(c.measurable(mk('Pré', { source: new FakeComp(9, 'Pré') })), { ok: false, why: 'précomposition' });
        assert.deepEqual(c.measurable(mk('Cam', { kind: 'camera' })), { ok: false, why: 'sans boîte' });
    });

    test('layout boxAt : boîte en pixels de la comp (position, échelle, parent) ; null si non mesurable, vide ou en erreur', () => {
        const c = core();
        const { mk } = maker();
        const A = mk('A', { rect: { top: 0, left: 0, width: 200, height: 50 } });
        A.position.setValue([100, 50]);
        assert.deepEqual(c.boxAt(A, 0), { left: 100, top: 50, right: 300, bottom: 100 });
        A.scale.setValue([50, 50]);
        assert.deepEqual(c.boxAt(A, 0), { left: 100, top: 50, right: 200, bottom: 75 });
        const P = mk('P', { nullLayer: true });
        P.position.setValue([10, 20]);
        A.parent = P;
        assert.deepEqual(c.boxAt(A, 0), { left: 110, top: 70, right: 210, bottom: 95 }, 'le parent compte');
        assert.strictEqual(c.boxAt(mk('3D', { threeD: true }), 0), null, '3D : pas de boîte');
        assert.strictEqual(c.boxAt(mk('Pré', { source: new FakeComp(9, 'Pré') }), 0), null, 'précomposition');
        assert.strictEqual(c.boxAt(mk('Vide', { rect: { top: 0, left: 0, width: 0, height: 0 } }), 0), null, 'boîte vide');
        assert.strictEqual(c.boxAt(mk('Casse', { rectThrows: true }), 0), null, 'erreur attrapée');
    });

    test('layout kindOf : « text » pour un texte, sinon la nature de l\'outil Libellés', () => {
        const c = core();
        const { mk } = maker();
        assert.strictEqual(c.kindOf(mk('T', { kind: 'text', text: 'x' })), 'text');
        assert.strictEqual(c.kindOf(mk('S', { kind: 'shape' })), 'shape');
        assert.strictEqual(c.kindOf(mk('Cam', { kind: 'camera' })), 'camera');
        assert.strictEqual(c.kindOf(mk('Pré', { source: new FakeComp(9, 'Pré') })), 'precomp');
        assert.strictEqual(c.kindOf(mk('F')), 'other');
    });

    test('layout twins : même nom et inPoint à une image près ; sans jumeau = absent ; doublons mariés dans l\'ordre de la pile', () => {
        const c = core();
        const a = new FakeComp(1, 'A'), b = new FakeComp(2, 'B');
        const a1 = a.addLayer('FOND_TXT'), a2 = a.addLayer('FOND_TXT'), aSeul = a.addLayer('Seul', { inPoint: 1 });
        a.addLayer('Parti');
        const b1 = b.addLayer('FOND_TXT'), b2 = b.addLayer('FOND_TXT'), bSeul = b.addLayer('Seul', { inPoint: 1.03 });
        const bTard = b.addLayer('Parti', { inPoint: 0.5 }), bNeuf = b.addLayer('Nouveau');
        const t = c.twins(a, b);
        assert.strictEqual(t[b1.id].id, a1.id, 'le premier doublon de la cible avec le premier de la source');
        assert.strictEqual(t[b2.id].id, a2.id, 'le second avec le second');
        assert.strictEqual(t[bSeul.id].id, aSeul.id, '1,03 s contre 1 s : moins d\'une image (0,04 s)');
        assert.ok(!(bTard.id in t), 'inPoint trop éloigné : pas de jumeau');
        assert.ok(!(bNeuf.id in t), 'calque nouveau : pas de jumeau');
        assert.strictEqual(Object.keys(t).length, 3);
    });

    test('layout twins : plus de doublons dans la cible que dans la source, les derniers n\'ont pas de jumeau', () => {
        const c = core();
        const a = new FakeComp(1, 'A'), b = new FakeComp(2, 'B');
        const a1 = a.addLayer('X');
        const b1 = b.addLayer('X'), b2 = b.addLayer('X');
        const t = c.twins(a, b);
        assert.strictEqual(t[b1.id].id, a1.id);
        assert.ok(!(b2.id in t));
    });

    test('layout fingerprint : une chaîne ; change si une clé, un nom, un point d\'entrée / de sortie, un parent ou une valeur fixe change', () => {
        const c = core();
        const { comp, mk } = maker();
        const A = mk('A', { inPoint: 1, outPoint: 5 });
        const P = mk('P', { nullLayer: true });
        A.position.setValueAtTime(0, [0, 0]);
        A.position.setValueAtTime(2, [100, 50]);
        A.scale.setValue([80, 80]);
        const base = c.fingerprint(comp);
        assert.strictEqual(typeof base, 'string');
        assert.strictEqual(c.fingerprint(comp), base, 'deux lectures, même chaîne');
        const changed = (fn) => { fn(); const now = c.fingerprint(comp); return now !== base; };
        assert.ok(changed(() => A.position.setValueAtKey(2, [100, 51])), 'valeur d\'une clé');
        A.position.setValueAtKey(2, [100, 50]);
        assert.strictEqual(c.fingerprint(comp), base);
        assert.ok(changed(() => A.position.setValueAtTime(3, [100, 50])), 'une clé de plus');
        A.position.removeKey(3);
        assert.strictEqual(c.fingerprint(comp), base, 'clé retirée : retour à l\'état de départ');
        assert.ok(changed(() => A.scale.setValue([81, 80])), 'valeur fixe');
        A.scale.setValue([80, 80]);
        assert.ok(changed(() => { A.name = 'B'; }), 'nom');
        A.name = 'A';
        assert.ok(changed(() => { A.inPoint = 1.5; }), 'inPoint');
        A.inPoint = 1;
        assert.ok(changed(() => { A.outPoint = 6; }), 'outPoint');
        A.outPoint = 5;
        assert.ok(changed(() => { A.parent = P; }), 'parent');
        assert.ok(changed(() => { A.opacity.setValueAtTime(0, 0); A.opacity.setValueAtTime(1, 100); }), 'opacité animée');
    });

    test('layout fingerprint : change aussi avec la durée et la taille de la comp, l\'orientation et les rotations X / Y d\'un calque 3D', () => {
        const c = core();
        const { comp, mk } = maker();
        const T = mk('Tel', { threeD: true });
        const base = c.fingerprint(comp);
        const changed = (fn, undo) => { fn(); const now = c.fingerprint(comp); undo(); return now !== base; };
        assert.ok(changed(() => { comp.duration = 12; }, () => { comp.duration = 10; }), 'durée');
        assert.ok(changed(() => { comp.width = 1080; }, () => { comp.width = 1920; }), 'largeur');
        assert.ok(changed(() => T.transform.property('ADBE Rotate Y').setValue(30), () => T.transform.property('ADBE Rotate Y').setValue(0)), 'rotation Y');
        assert.ok(changed(() => T.transform.property('ADBE Rotate X').setValue(30), () => T.transform.property('ADBE Rotate X').setValue(0)), 'rotation X');
        assert.ok(changed(() => T.transform.property('ADBE Orientation').setValue([0, 45, 0]), () => T.transform.property('ADBE Orientation').setValue([0, 0, 0])), 'orientation');
        assert.strictEqual(c.fingerprint(comp), base);
    });

    test('layout fingerprint : une expression compte par son texte, jamais par sa valeur (comp.time ne la fait pas changer)', () => {
        const c = core();
        const { comp, mk } = maker();
        const A = mk('A');
        A.position._state.exprFn = (t) => [comp.time * 10 + t, 100];
        A.position.expression = 'wiggle(2, 10)';
        const base = c.fingerprint(comp);
        comp.time = 3;
        assert.strictEqual(c.fingerprint(comp), base, 'la valeur de l\'expression suit la tête de lecture : elle ne compte pas');
        A.position.expression = 'wiggle(3, 10)';
        assert.notStrictEqual(c.fingerprint(comp), base, 'le texte de l\'expression compte');
    });
};
