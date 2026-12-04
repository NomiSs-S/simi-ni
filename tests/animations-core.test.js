'use strict';
/* Cœur pur de l'outil Animations : recettes, durées, marqueur, textes d'expression.
 * Les expressions sont exécutées pour de bon, dans un bac à sable qui imite ce
 * qu'After Effects leur donne (thisLayer, time, effect, value, textIndex, textTotal). */
const assert = require('assert');
const vm = require('vm');
const { loadHost } = require('./helpers');

function core() {
    const { S } = loadHost();
    const tool = S.getTool('animations');
    if (!tool) throw new Error('outil hôte « animations » non chargé');
    return tool._core;
}
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, (msg || '') + ' attendu ' + b + ', obtenu ' + a);

/** Un marqueur Simi-ni tel que l'expression le voit. */
const mark = (time, anim, recipe) => ({ time, parameters: { siminiAnim: anim, siminiRecipe: recipe } });
/** Calque de 2 s à 10 s, avec ses marqueurs. */
const layer = (markers) => ({ inPoint: 2, outPoint: 10, marker: { numKeys: markers.length, key: (i) => markers[i - 1] } });
/** effect(nom)(rang).value ; `byName` : { nom: [valeurs] }. Un effet absent lève une erreur, comme dans After. */
const effects = (byName) => (name) => {
    if (!byName || !byName[name]) throw new Error('effet absent : ' + name);
    return (i) => ({ value: byName[name][i - 1] });
};
function run(src, env) {
    const out = vm.runInContext(src, vm.createContext(Object.assign({ Math }, env)));
    return (out && typeof out === 'object' && 'length' in out) ? Array.from(out) : out;
}

module.exports = function (test) {
    test('animations : les neuf recettes, leur moteur et leur durée habituelle', () => {
        const c = core();
        const expected = {
            fade: ['reveal', 20], grow: ['reveal', 35],
            bounce: ['bounce', 32], bounceUp: ['bounce', 32], bounceDown: ['bounce', 32], bounceTight: ['bounce', 70], bounceSpin: ['bounce', 32],
            popElastic: ['pop', 13], popSoft: ['pop', 18],
        };
        assert.deepStrictEqual(Array.from(c.RECIPE_IDS), Object.keys(expected));
        for (const id of Object.keys(expected)) {
            assert.strictEqual(c.RECIPES[id].engine, expected[id][0], id);
            assert.strictEqual(c.RECIPES[id].frames, expected[id][1], id);
            assert.ok(c.RECIPES[id].name.length > 0, id);
        }
        assert.strictEqual(c.RECIPES.bounceUp.start.position[1], 100, 'du bas : 100 px plus bas');
        assert.strictEqual(c.RECIPES.bounceDown.start.position[1], -100);
        assert.strictEqual(c.RECIPES.bounceTight.start.tracking, -26);
        assert.strictEqual(c.RECIPES.bounceSpin.start.rotation, 120);
        assert.strictEqual(c.RECIPES.grow.start.easeHigh, -100);
    });

    test('animations : durée (habituelle à 25 i/s, ou nombre d\'images de la comp)', () => {
        const c = core();
        near(c.durationSeconds('fade', null, 1 / 25), 0.8);
        near(c.durationSeconds('fade', null, 1 / 50), 0.8, 'la durée habituelle garde sa valeur en secondes');
        near(c.durationSeconds('fade', 10, 1 / 50), 0.2, 'un nombre d\'images suit la cadence de la comp');
        near(c.durationSeconds('popElastic', 0, 1 / 25), 13 / 25, '0 ou vide : durée habituelle');
        near(c.durationSeconds('popElastic', 'abc', 1 / 25), 13 / 25);
    });

    test('animations : place du marqueur, bornée au calque', () => {
        const c = core();
        near(c.markerTime('in', 2, 10, 0.8), 2.8);
        near(c.markerTime('out', 2, 10, 0.8), 9.2);
        near(c.markerTime('in', 2, 2.5, 0.8), 2.5, 'entrée plus longue que le calque');
        near(c.markerTime('out', 2, 2.5, 0.8), 2, 'sortie plus longue que le calque');
    });

    test('animations : nom de l\'effet et de l\'animateur, reconnaissance de nos expressions', () => {
        const c = core();
        assert.strictEqual(c.effectName('in', 'fade'), 'Simi-ni In · Fondu lettre à lettre');
        assert.strictEqual(c.effectName('out', 'popSoft'), 'Simi-ni Out · Pop doux');
        assert.strictEqual(c.directionOfName('Simi-ni Out · Pop doux'), 'out');
        assert.strictEqual(c.directionOfName('Simi-ni In · Rebond'), 'in');
        assert.strictEqual(c.directionOfName('Elastic Controller'), null);
        assert.ok(c.isOurs(c.popScaleSource()));
        assert.ok(c.isOurs(c.revealOffsetSource('in', 'x')));
        assert.ok(!c.isOurs('wiggle(2, 30)'));
        assert.ok(!c.isOurs(''));
    });

    test('animations : Révélé en entrée, décalage de -100 à 100 jusqu\'au marqueur', () => {
        const c = core(), name = c.effectName('in', 'fade');
        const src = c.revealOffsetSource('in', name);
        const env = (time) => ({ thisLayer: layer([mark(4, 'in', 'fade')]), time, effect: effects({ [name]: [0] }) });
        near(run(src, env(2)), -100, 'au point d\'entrée');
        near(run(src, env(3)), 0, 'au milieu');
        near(run(src, env(4)), 100, 'au marqueur');
        near(run(src, env(7)), 100, 'après');
        near(run(src, env(0)), -100, 'avant le calque');
        assert.strictEqual(run(c.revealModeSource('in', name), env(3)), 1, 'mode Ajouter');
    });

    test('animations : Révélé, sans marqueur ou marqueur hors du calque : état normal, sans erreur', () => {
        const c = core(), name = c.effectName('in', 'fade');
        const src = c.revealOffsetSource('in', name);
        near(run(src, { thisLayer: layer([]), time: 3, effect: effects({ [name]: [0] }) }), 100, 'sans marqueur');
        near(run(src, { thisLayer: layer([mark(1, 'in', 'fade')]), time: 3, effect: effects({ [name]: [0] }) }), 100, 'marqueur avant le point d\'entrée');
        near(run(src, { thisLayer: layer([mark(9, 'out', 'fade')]), time: 3, effect: effects({ [name]: [0] }) }), 100, 'seul un marqueur de sortie');
        near(run(src, { thisLayer: { inPoint: 2, outPoint: 10 }, time: 3, effect: effects(null) }), 100, 'calque sans marqueurs lisibles, effet absent');
    });

    test('animations : Révélé en sortie, les lettres partent dans l\'ordre de lecture (mode Soustraire)', () => {
        const c = core(), name = c.effectName('out', 'fade');
        const src = c.revealOffsetSource('out', name);
        const env = (time) => ({ thisLayer: layer([mark(8, 'out', 'fade')]), time, effect: effects({ [name]: [0] }) });
        near(run(src, env(5)), -100, 'avant la sortie');
        near(run(src, env(8)), -100, 'au marqueur');
        near(run(src, env(9)), 0, 'au milieu');
        near(run(src, env(10)), 100, 'au point de sortie');
        assert.strictEqual(run(c.revealModeSource('out', name), env(9)), 2, 'mode Soustraire');
    });

    test('animations : Révélé, « Ordre inverse » échange les deux familles', () => {
        const c = core(), nameIn = c.effectName('in', 'fade'), nameOut = c.effectName('out', 'fade');
        const envIn = (time) => ({ thisLayer: layer([mark(4, 'in', 'fade')]), time, effect: effects({ [nameIn]: [1] }) });
        near(run(c.revealOffsetSource('in', nameIn), envIn(2)), 100);
        near(run(c.revealOffsetSource('in', nameIn), envIn(4)), -100);
        assert.strictEqual(run(c.revealModeSource('in', nameIn), envIn(3)), 2);
        const envOut = (time) => ({ thisLayer: layer([mark(8, 'out', 'fade')]), time, effect: effects({ [nameOut]: [1] }) });
        near(run(c.revealOffsetSource('out', nameOut), envOut(8)), 100);
        near(run(c.revealOffsetSource('out', nameOut), envOut(10)), -100);
        assert.strictEqual(run(c.revealModeSource('out', nameOut), envOut(9)), 1);
        // le lissage change de signe avec la case
        near(run(c.revealEaseSource(nameIn), Object.assign(envIn(3), { value: -100 })), 100);
        near(run(c.revealEaseSource(nameIn), { thisLayer: layer([]), time: 3, value: -100, effect: effects({ [nameIn]: [0] }) }), -100);
    });

    test('animations : Rebond, chaque lettre part de 100 %, dépasse, se pose à 0', () => {
        const c = core(), name = c.effectName('in', 'bounce');
        const src = c.bounceAmountSource('in', name);
        const env = (time, index, total, fx) => ({ thisLayer: layer([mark(4, 'in', 'bounce')]), time, textIndex: index, textTotal: total,
            effect: effects(fx === undefined ? { [name]: [50, 0] } : fx) });
        const at = (time, index, total, fx) => run(src, env(time, index, total, fx));
        assert.deepStrictEqual(at(2, 1, 5).map(Math.round), [100, 100, 100], 'départ : 3 valeurs à 100');
        assert.deepStrictEqual(at(4, 1, 5).map(Math.round), [0, 0, 0], 'fin, première lettre');
        assert.deepStrictEqual(at(4, 5, 5).map(Math.round), [0, 0, 0], 'fin, dernière lettre');
        assert.deepStrictEqual(at(9, 3, 5).map(Math.round), [0, 0, 0], 'après');
        // la première lettre part avant la dernière
        assert.ok(at(2.3, 1, 5)[0] < 100, 'la première lettre a commencé');
        near(at(2.3, 5, 5)[0], 100, 'la dernière attend');
        // dépassement : une valeur négative quelque part pour la première lettre
        let min = 100;
        for (let t = 2; t <= 4; t += 0.02) min = Math.min(min, at(t, 1, 5)[0]);
        assert.ok(min < -1, 'pas de dépassement (minimum ' + min + ')');
    });

    test('animations : Rebond, cas limites (une lettre, texte vide, sans marqueur, effet absent, ordre inverse)', () => {
        const c = core(), name = c.effectName('in', 'bounce');
        const src = c.bounceAmountSource('in', name);
        const base = (o) => Object.assign({ thisLayer: layer([mark(4, 'in', 'bounce')]), time: 3, textIndex: 1, textTotal: 1, effect: effects({ [name]: [50, 0] }) }, o);
        for (const total of [1, 0]) {
            const v = run(src, base({ textTotal: total }));
            assert.ok(v.every((x) => typeof x === 'number' && isFinite(x)), 'valeur non finie pour ' + total + ' lettre(s) : ' + v);
        }
        assert.deepStrictEqual(run(src, base({ thisLayer: layer([]) })).map(Math.round), [0, 0, 0], 'sans marqueur : état normal');
        const noFx = run(src, base({ effect: effects(null), time: 2, textTotal: 5 }));
        assert.deepStrictEqual(noFx.map(Math.round), [100, 100, 100], 'effet absent : valeurs d\'origine, pas d\'erreur');
        // ordre inverse : c'est la dernière lettre qui part la première
        const rev = (index) => run(src, base({ time: 2.3, textIndex: index, textTotal: 5, effect: effects({ [name]: [50, 1] }) }))[0];
        assert.ok(rev(5) < 100 && Math.abs(rev(1) - 100) < 1e-6);
        // sortie : la première lettre part la première
        const nameOut = c.effectName('out', 'bounce'), srcOut = c.bounceAmountSource('out', nameOut);
        const out = (time, index) => run(srcOut, { thisLayer: layer([mark(8, 'out', 'bounce')]), time, textIndex: index, textTotal: 5, effect: effects({ [nameOut]: [50, 0] }) })[0];
        near(out(8, 1), 0); near(out(8, 5), 0);
        assert.ok(Math.abs(out(8.3, 1)) > 1e-6, 'la première lettre a commencé à partir');
        near(out(8.3, 5), 0, 'la dernière n\'a pas bougé');
        near(out(10, 1), 100); near(out(10, 5), 100);
    });

    test('animations : Pop, de l\'échelle de départ à la taille, avec dépassement', () => {
        const c = core(), src = c.popScaleSource();
        const nameIn = c.effectName('in', 'popElastic');
        const env = (time, o) => Object.assign({ thisLayer: layer([mark(4, 'in', 'popElastic')]), time, value: [80, 60], effect: effects({ [nameIn]: [0, 2] }) }, o);
        const s = (time, o) => run(src, env(time, o));
        near(s(2)[0], 0); near(s(2)[1], 0);
        near(s(4)[0], 80); near(s(4)[1], 60);
        near(s(7)[0], 80, 'après');
        let max = 0;
        for (let t = 2; t <= 4; t += 0.01) max = Math.max(max, s(t)[0]);
        assert.ok(max > 80.5, 'pas de dépassement (maximum ' + max + ')');
        // échelle de départ à 50 % : le calque part de la moitié de sa taille
        near(s(2, { effect: effects({ [nameIn]: [50, 2] }) })[0], 40);
        // 3D : trois valeurs gardées
        assert.strictEqual(s(3, { value: [80, 60, 100] }).length, 3);
        // effet absent : valeurs d'origine (départ à 0), sans erreur
        near(s(2, { effect: effects(null) })[0], 0);
        // sans marqueur : échelle de l'utilisateur
        assert.deepStrictEqual(s(3, { thisLayer: layer([]) }), [80, 60]);
    });

    test('animations : Pop, entrée et sortie sur le même calque', () => {
        const c = core(), src = c.popScaleSource();
        const fx = effects({ [c.effectName('in', 'popSoft')]: [0, 2], [c.effectName('out', 'popElastic')]: [0, 2] });
        const s = (time) => run(src, { thisLayer: layer([mark(3, 'in', 'popSoft'), mark(9, 'out', 'popElastic')]), time, value: [100, 100], effect: fx })[0];
        near(s(2), 0, 'début de l\'entrée');
        near(s(3), 100, 'fin de l\'entrée');
        near(s(6), 100, 'entre les deux');
        near(s(9), 100, 'début de la sortie');
        near(s(10), 0, 'fin de la sortie');
        assert.ok(s(9.5) !== 100, 'la sortie bouge');
    });
};
