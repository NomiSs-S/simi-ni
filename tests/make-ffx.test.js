'use strict';
/* Fabrication des pseudo-effets (.ffx) de l'outil Animations : tools/make-ffx.js. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { ROOT } = require('./helpers');

const PRESETS = path.join(ROOT, 'extension', 'host', 'presets');
const elastic = () => fs.readFileSync(path.join(PRESETS, 'ElasticController.ffx'));
const tool = () => require('../tools/make-ffx');

/** Nombre d'occurrences d'un texte ASCII dans un tampon. */
function count(buf, text) {
    let n = 0;
    for (let i = buf.indexOf(text); i >= 0; i = buf.indexOf(text, i + 1)) n++;
    return n;
}

module.exports = function (test) {
    test('make-ffx : refait ElasticController.ffx à l\'octet près', async () => {
        const tpl = elastic();
        const rifx = tpl.slice(0, tpl.readUInt32BE(4) + 8);
        const out = tool().buildFfx(tpl, {
            matchName: 'Pseudo/MDS Elastic Controller', name: 'Elastic Controller',
            params: [
                { name: 'Amplitude', value: 20, sliderMax: 100, validMax: 10000 },
                { name: 'Frequency', value: 40, sliderMax: 100, validMax: 10000 },
                { name: 'Decay', value: 60, sliderMax: 100, validMax: 10000 },
            ],
        });
        assert.strictEqual(out.length, rifx.length);
        assert.ok(out.equals(rifx), 'le fichier refait diffère de l\'original');
    });

    test('make-ffx : un pseudo-effet à deux curseurs (Rebond)', async () => {
        const { buildFfx, DEFS } = tool();
        const out = buildFfx(elastic(), DEFS.bounce);
        assert.strictEqual(out.slice(0, 4).toString('latin1'), 'RIFX');
        assert.strictEqual(out.readUInt32BE(4) + 8, out.length, 'taille RIFX incohérente');
        assert.strictEqual(count(out, 'Elastic'), 0, 'il reste du texte du modèle');
        assert.strictEqual(count(out, 'pard'), 3, 'un bloc pard pour le calque, un par curseur');
        assert.ok(out.includes('Pseudo/SIMING Bounce-0002'));
        assert.ok(!out.includes('Pseudo/SIMING Bounce-0003'));
        assert.ok(out.includes('Delai\0'));
        assert.ok(out.includes('Ordre inverse\0'));
        // nombre de paramètres : le calque + 2 curseurs
        const parn = out.indexOf('parn');
        assert.strictEqual(out.readUInt32BE(parn + 8), 3);
        // valeur par défaut du premier curseur (Delai = 50) : double au début de son cdat
        const firstSlider = out.indexOf('tdsn', out.indexOf('Pseudo/SIMING Bounce-0001', out.indexOf('tdgp')));
        const cdat = out.indexOf('cdat', firstSlider);
        assert.strictEqual(out.readDoubleBE(cdat + 8), 50);
    });

    test('make-ffx : les trois préréglages livrés sont ceux que le script fabrique', async () => {
        const { buildFfx, DEFS, FILES } = tool();
        assert.deepStrictEqual(Object.keys(FILES).sort(), ['bounce', 'pop', 'reveal']);
        for (const key of Object.keys(FILES)) {
            const file = path.join(PRESETS, FILES[key]);
            assert.ok(fs.existsSync(file), FILES[key] + ' absent : lancer node tools/make-ffx.js');
            assert.ok(fs.readFileSync(file).equals(buildFfx(elastic(), DEFS[key])), FILES[key] + ' n\'est pas à jour');
        }
    });
};
