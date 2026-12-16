'use strict';
/* Outil VFX : cœur pur de l'hôte (cadre, noms, dossier du projet, morceau du rush) et API sur le
 * faux AE (refus). La lecture d'un vrai rush, le calcul et l'import se vérifient dans After
 * Effects (docs/TESTS-MANUELS.md). */
const assert = require('assert');
const { loadHost, callHost, app } = require('./helpers');
const { FakeComp } = require('./fake-ae');

function core() {
    const { S } = loadHost();
    const tool = S.getTool('vfx');
    if (!tool) throw new Error('outil hôte « vfx » non chargé');
    return tool._core;
}

module.exports = function (test) {
    test('vfx : le cadre qui entoure un masque, arrondi vers l\'extérieur et gardé dans l\'image', () => {
        const c = core();
        assert.deepStrictEqual(Array.from(c.boxFromPoints([[100.4, 50.6], [300.2, 50.6], [300.2, 200.9], [100.4, 200.9]], 1920, 1080)), [100, 50, 301, 201]);
        assert.deepStrictEqual(Array.from(c.boxFromPoints([[-20, -5], [2000, 1200]], 1920, 1080)), [0, 0, 1919, 1079]);
        assert.strictEqual(c.boxFromPoints([[10, 10], [14, 40]], 1920, 1080), null, 'moins de 8 px de large');
        assert.strictEqual(c.boxFromPoints([[10, 10]], 1920, 1080), null);
    });

    test('vfx : noms du rush et de l\'objet', () => {
        const c = core();
        assert.strictEqual(c.rushName('plan 12_[0000-0120].png'), 'PLAN_12');
        assert.strictEqual(c.rushName('A001_C003_0912.mov'), 'A001_C003_0912');
        assert.strictEqual(c.rushName('Prise été.mp4'), 'PRISE_T');
        assert.strictEqual(c.objectName('Masque 1'), 'objet');
        assert.strictEqual(c.objectName('Mask 3'), 'objet');
        assert.strictEqual(c.objectName('Ballon'), 'ballon');
        assert.strictEqual(c.objectName('le pot de fleur'), 'le_pot_de_fleur');
        assert.strictEqual(c.objectName('Masque 1', 'T-shirt rouge'), 't-shirt_rouge', 'masque sans nom : le mot écrit');
        assert.strictEqual(c.objectName('Ballon', 'femme'), 'ballon', 'le nom du masque l\'emporte');
        assert.strictEqual(c.objectName('', '  '), 'objet');
    });

    test('vfx : cadre, texte (SAM 3) ou rien pour savoir quoi détourer', () => {
        const c = core();
        assert.strictEqual(c.promptMode(true, '', false), 'cadre');
        assert.strictEqual(c.promptMode(true, 'femme', true), 'cadre', 'le masque l\'emporte sur les mots');
        assert.strictEqual(c.promptMode(false, 'femme', true), 'texte');
        assert.strictEqual(c.promptMode(false, 'femme', false), null, 'sans SAM 3, les mots ne suffisent pas');
        assert.strictEqual(c.promptMode(false, '   ', true), null);
    });

    test('vfx : séquence d\'images ou vidéo', () => {
        const c = core();
        assert.strictEqual(c.isSequence('plan_0000.png', false), true);
        assert.strictEqual(c.isSequence('plan_0000.EXR', false), true);
        assert.strictEqual(c.isSequence('plan.mov', false), false);
        assert.strictEqual(c.isSequence('photo.png', true), false, 'image fixe');
    });

    test('vfx : le dossier du projet, en remontant depuis le .aep jusqu\'à 02_RESSOURCES', () => {
        const c = core();
        const parent = (p) => (p.lastIndexOf('/') > 0 ? p.slice(0, p.lastIndexOf('/')) : null);
        const has = (set) => (p) => set.includes(p);
        assert.strictEqual(c.projectRoot('/D/AXA/AXA_03/03_PROJET', parent, has(['/D/AXA/AXA_03'])), '/D/AXA/AXA_03');
        assert.strictEqual(c.projectRoot('/D/KIABI_52', parent, has(['/D/KIABI_52'])), '/D/KIABI_52');
        assert.strictEqual(c.projectRoot('/D/X/03_PROJET', parent, has([])), null);
    });

    test('vfx : le morceau du rush, avec une marge, dans le rush', () => {
        const c = core();
        assert.deepStrictEqual(Array.from(c.frameRange(40, 160, 250)), [40 - c.MARGE, 160 + c.MARGE]);
        assert.deepStrictEqual(Array.from(c.frameRange(2, 248, 250)), [0, 249]);
        assert.deepStrictEqual(Array.from(c.frameRange(100, 90, 250)), [90 - c.MARGE, 100 + c.MARGE], 'calque à l\'envers');
    });

    test('API vfx : init, puis sans composition -> erreur, sans sélection -> avertissement', () => {
        const { sandbox } = loadHost();
        const call = (fn, args) => {
            const env = callHost(sandbox, 'vfx', fn, args);
            assert.strictEqual(env.ok, true, env.error && env.error.message);
            return env.data;
        };
        assert.strictEqual(call('init', {}).status.level, 'info');
        app.project.activeItem = null;
        assert.strictEqual(call('inspect', {}).status.level, 'error');
        const comp = new FakeComp(500, 'Montage');
        app.project.activeItem = comp;
        app.project.items.push(comp);
        comp.addLayer('Titre', { kind: 'text', text: 'Bonjour' });
        assert.ok(/masque/.test(call('init', {}).status.text));
        assert.ok(/Écris/.test(call('init', { parTexte: true }).status.text), 'avec SAM 3, l\'aide parle des mots');
        const st = call('inspect', {});
        assert.strictEqual(st.status.level, 'warn');
        assert.strictEqual(call('inspect', { objet: 'femme', parTexte: true }).status.level, 'warn', 'un titre n\'est pas un rush');
        assert.strictEqual(st.job, null);
        assert.strictEqual(call('importer', {}).status.level, 'error', 'import sans manifeste');
    });
};
