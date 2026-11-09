'use strict';
/* Import PSD, styles de calque (js/psd/styles.js) : descripteurs lfx2 -> styles JSON. */
const assert = require('assert');
const fs = require('fs');
const styles = require('../extension/client/js/psd/styles.js');
const { read } = require('../extension/client/js/psd/reader.js');

// Fichier réel d'un projet client : jamais copié dans le dépôt, le test est sauté s'il manque.
const REAL_PSD = 'E:/SIMON_PRO/STELLANTIS/STELLANTIS_07_BF/02_RESSOURCES/02_ASSET/7.psd';

const blend = (v) => ({ enum: 'BlnM', v });
const prc = (v) => ({ unit: '#Prc', v });
const px = (v) => ({ unit: '#Pxl', v });
const near = (actual, expected, label) => {
    assert.strictEqual(actual.length, expected.length, label);
    expected.forEach((e, i) => assert.ok(Math.abs(actual[i] - e) < 0.001, label + ' : ' + actual[i] + ' != ' + e));
};

const dropShadow = (enab) => ({
    _class: 'DrSh', enab, present: enab, 'Md  ': blend('normal'),
    'Clr ': { _class: 'RGBC', 'Rd  ': 79, 'Grn ': 179, 'Bl  ': 235 },
    Opct: prc(99), uglg: true, lagl: { unit: '#Ang', v: 90 }, Dstn: px(2), Ckmt: px(0), blur: px(49), Nose: prc(0),
});

function findLayer(layers, name) {
    for (const l of layers) {
        if (l.name === name) return l;
        const inside = l.children && findLayer(l.children, name);
        if (inside) return inside;
    }
    return null;
}

module.exports = function (test) {
    test('styles : lueur externe en flottants (7.psd)', () => {
        const out = styles({
            masterFXSwitch: true,
            OrGl: {
                _class: 'OrGl', enab: true, present: true, 'Md  ': blend('screen'),
                'Clr ': { _class: 'RGBC', redFloat: 0.99999988, greenFloat: 0.99999869, blueFloat: 1.0000001 },
                Opct: prc(43), Ckmt: px(0), blur: px(29), Nose: prc(0),
            },
        });
        assert.strictEqual(out.length, 1);
        assert.strictEqual(out[0].kind, 'outerGlow');
        assert.strictEqual(out[0].blend, 'screen');
        near(out[0].color, [1, 1, 1], 'couleur');
        assert.strictEqual(out[0].opacity, 43);
        assert.strictEqual(out[0].size, 29);
    });

    test('styles : lfx2 absent ou sans style actif donne []', () => {
        assert.deepStrictEqual(styles(undefined), []);
        assert.deepStrictEqual(styles(null), []);
        assert.deepStrictEqual(styles({ dropShadowMulti: [dropShadow(false)] }), []);
        assert.deepStrictEqual(styles({ masterFXSwitch: true, DrSh: dropShadow(false) }), []);
    });

    test('styles : interrupteur général coupé donne []', () => {
        assert.deepStrictEqual(styles({ masterFXSwitch: false, dropShadowMulti: [dropShadow(true)] }), []);
    });

    test('styles : motif actif donne null, motif décoché est ignoré', () => {
        assert.strictEqual(styles({ patternFill: { _class: 'patternFill', enab: true } }), null);
        assert.strictEqual(styles({ patternFillMulti: [{ _class: 'patternFill', enab: true }] }), null);
        assert.deepStrictEqual(styles({ patternFill: { _class: 'patternFill', enab: false } }), []);
    });

    test('styles : ombre portée (liste et forme simple), couleur 0-255', () => {
        for (const lfx2 of [{ dropShadowMulti: [dropShadow(true)] }, { DrSh: dropShadow(true) }]) {
            const out = styles(lfx2);
            assert.strictEqual(out.length, 1);
            const s = out[0];
            assert.strictEqual(s.kind, 'dropShadow');
            assert.strictEqual(s.opacity, 99);
            assert.strictEqual(s.angle, 90);
            assert.strictEqual(s.distance, 2);
            assert.strictEqual(s.size, 49);
            assert.strictEqual(s.spread, 0);
            assert.strictEqual(s.useGlobalLight, true);
            assert.strictEqual(s.blend, 'normal');
            near(s.color, [79 / 255, 179 / 255, 235 / 255], 'couleur');
        }
    });

    test('styles : superpositions, contour et lueur au dégradé', () => {
        const out = styles({
            SoFi: { _class: 'SoFi', enab: true, 'Md  ': blend('normal'), 'Clr ': { _class: 'RGBC', 'Rd  ': 255, 'Grn ': 0, 'Bl  ': 0 }, Opct: prc(100) },
            gradientFillMulti: [{
                _class: 'GrFl', enab: true, 'Md  ': blend('normal'), Opct: prc(80), Angl: { unit: '#Ang', v: 92 },
                Type: { enum: 'GrdT', v: 'Lnr ' }, Rvrs: false,
                Grad: {
                    _class: 'Grdn', Clrs: [
                        { _class: 'Clrt', 'Clr ': { _class: 'RGBC', 'Rd  ': 255, 'Grn ': 0, 'Bl  ': 0 }, Lctn: 0 },
                        { _class: 'Clrt', 'Clr ': { _class: 'RGBC', 'Rd  ': 0, 'Grn ': 0, 'Bl  ': 255 }, Lctn: 4096 },
                    ],
                },
            }],
            frameFXMulti: [{
                _class: 'FrFX', enab: true, Styl: { enum: 'FStl', v: 'InsF' }, PntT: { enum: 'FrFl', v: 'SClr' },
                'Md  ': blend('normal'), Opct: prc(100), 'Sz  ': px(4), 'Clr ': { _class: 'RGBC', 'Rd  ': 0, 'Grn ': 255, 'Bl  ': 0 },
            }],
        });
        assert.deepStrictEqual(out.map((s) => s.kind), ['colorOverlay', 'gradientOverlay', 'stroke']);
        assert.deepStrictEqual(out[0].color, [1, 0, 0]);
        assert.strictEqual(out[1].opacity, 80);
        assert.deepStrictEqual(out[1].stops.map((s) => s.location), [0, 1]);
        assert.deepStrictEqual(out[1].stops[1].color, [0, 0, 1]);
        assert.strictEqual(out[2].size, 4);
        assert.strictEqual(out[2].position, 'inside');
        // contour au dégradé, lueur au dégradé : non reproductibles
        assert.strictEqual(styles({ frameFXMulti: [{ _class: 'FrFX', enab: true, PntT: { enum: 'FrFl', v: 'GrFl' } }] }), null);
        assert.strictEqual(styles({ IrGl: { _class: 'IrGl', enab: true, Grad: { _class: 'Grdn' } } }), null);
    });

    test('styles : « Rectangle » de 7.psd = une lueur externe à 43 % (sauté si le fichier manque)', () => {
        if (!fs.existsSync(REAL_PSD)) return;
        const layer = findLayer(read(fs.readFileSync(REAL_PSD)).layers, 'Rectangle ');
        assert.ok(layer, 'calque « Rectangle » introuvable');
        const out = styles(layer.blocks.lfx2);
        assert.strictEqual(out.length, 1);
        assert.strictEqual(out[0].kind, 'outerGlow');
        assert.strictEqual(out[0].opacity, 43);
    });
};
