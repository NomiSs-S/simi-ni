'use strict';
/* API publique de l'outil Animations, appelée comme par le pont (SIMINI.call), sur le faux AE.
 * Le faux AE ne connaît ni les animateurs de texte ni les marqueurs de calque : ces tests
 * couvrent les refus ; la pose elle-même est vérifiée dans After Effects (docs/SUIVI.md). */
const assert = require('assert');
const { loadHost, callHost, app } = require('./helpers');
const { FakeComp } = require('./fake-ae');

function host() {
    const { sandbox } = loadHost();
    const call = (fn, args) => {
        const env = callHost(sandbox, 'animations', fn, args);
        assert.strictEqual(env.ok, true, env.error && env.error.message);
        return env.data;
    };
    return { call, sandbox };
}

/** Comp « Anim » active : un texte, une forme, une caméra. */
function stage() {
    const comp = new FakeComp(500, 'Anim');
    app.project.activeItem = comp;
    app.project.items.push(comp);
    const T = comp.addLayer('Titre', { kind: 'text', text: 'Bonjour' });
    const F = comp.addLayer('Forme', { kind: 'shape' });
    const C = comp.addLayer('Vue', { kind: 'camera' });
    return { comp, T, F, C };
}

module.exports = function (test) {
    test('API animations : init, puis sans composition -> erreur', () => {
        const { call } = host();
        const st = call('init', {});
        assert.strictEqual(st.status.level, 'info');
        assert.strictEqual(st.report, null);
        assert.strictEqual(call('apply', { recipe: 'fade', direction: 'in' }).status.level, 'error');
        assert.strictEqual(call('remove', {}).status.level, 'error');
    });

    test('API animations : sans sélection, ou recette inconnue -> avertissement', () => {
        const s = stage();
        const { call } = host();
        let st = call('apply', { recipe: 'fade', direction: 'in' });
        assert.strictEqual(st.status.level, 'warn');
        assert.ok(/Aucun calque sélectionné/.test(st.status.text), st.status.text);
        st = call('remove', {});
        assert.ok(/Aucun calque sélectionné/.test(st.status.text), st.status.text);
        s.comp.select(s.T);
        st = call('apply', { recipe: 'tornade', direction: 'in' });
        assert.strictEqual(st.status.level, 'warn');
        assert.ok(/Animation inconnue/.test(st.status.text), st.status.text);
    });

    test('API animations : une animation de texte ignore les calques qui ne sont pas du texte', () => {
        const s = stage();
        s.comp.select(s.F);
        const { call } = host();
        const st = call('apply', { recipe: 'bounceUp', direction: 'in' });
        assert.strictEqual(st.report.done, 0);
        assert.strictEqual(st.report.skipped.length, 1);
        assert.ok(/^Forme : .*texte/.test(st.report.skipped[0]), st.report.skipped[0]);
        assert.strictEqual(st.status.level, 'warn');
    });

    test('API animations : calque verrouillé ignoré, Pop refusé sur une caméra', () => {
        const s = stage();
        s.T.locked = true;
        s.comp.select(s.T, s.C);
        const { call } = host();
        let st = call('apply', { recipe: 'fade', direction: 'out' });
        assert.ok(st.report.skipped.some((x) => /^Titre : .*verrouillé/.test(x)), st.report.skipped.join(' | '));
        st = call('apply', { recipe: 'popSoft', direction: 'in' });
        assert.ok(st.report.skipped.some((x) => /^Vue : .*échelle/.test(x)), st.report.skipped.join(' | '));
        assert.strictEqual(st.report.done, 0);
    });
};
