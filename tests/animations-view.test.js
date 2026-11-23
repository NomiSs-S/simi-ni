'use strict';
/* Vue Animations montée sur jsdom, branchée sur le vrai cœur hôte via le pont (faux AE). */
const assert = require('assert');
const { loadHost, makeDom, hostEvalScript, app } = require('./helpers');
const { FakeComp } = require('./fake-ae');

const SCRIPTS = ['js/siming.js', 'js/icons.js', 'js/ui/dom.js', 'js/ui/controls.js', 'js/bridge.js', 'js/keys.js', 'tools/animations.js'];

async function setup() {
    const comp = new FakeComp(500, 'Anim');
    app.project.activeItem = comp;
    app.project.items.push(comp);
    const T = comp.addLayer('Titre', { kind: 'text', text: 'Bonjour' });
    const F = comp.addLayer('Forme', { kind: 'shape' });
    const { sandbox, S } = loadHost();
    const win = makeDom(SCRIPTS);
    const bridge = win.SIMING.createBridge(hostEvalScript(sandbox));
    // espion : ce que la vue demande à l'hôte
    const calls = [];
    const call = bridge.call;
    bridge.call = (tool, fn, args) => { calls.push({ tool, fn, args }); return call(tool, fn, args); };
    const status = win.SIMING.ui.statusLine();
    const section = win.document.createElement('section');
    section.className = 's-view';
    section.tabIndex = -1;
    const view = win.document.createElement('div');
    view.className = 's-view-body';
    section.append(view);
    win.document.body.append(section, status);
    const keys = win.SIMING.keys;
    keys.attach(win.document);
    const api = win.SIMING.toolDefs.animations.mount(view, {
        bridge, ui: win.SIMING.ui, status, settings: win.SIMING.settings, keys,
        meta: { id: 'animations', name: 'Animations', icon: 'ressort', version: '0.1.0' },
    });
    await api.ready;
    const $ = (sel) => view.querySelector(sel);
    const $$ = (sel) => Array.from(view.querySelectorAll(sel));
    const click = async (el) => { el.click(); await api.idle(); };
    const key = async (init) => { win.document.dispatchEvent(new win.KeyboardEvent('keydown', Object.assign({ bubbles: true, cancelable: true }, init))); await api.idle(); };
    // copie simple : les objets créés dans la fenêtre jsdom n'ont pas le même prototype que ceux du test
    const applied = () => calls.filter((c) => c.fn === 'apply').map((c) => JSON.parse(JSON.stringify(c.args)));
    return { comp, T, F, S, win, view, api, status, calls, applied, $, $$, click, key };
}

module.exports = function (test) {
    test('vue animations : neuf boutons (ceux de l\'hôte), sens, durée, retirer, pas de bouton principal', async () => {
        const t = await setup();
        const core = t.S.getTool('animations')._core;
        const buttons = t.$$('[data-role^=recipe-]');
        assert.deepStrictEqual(buttons.map((b) => b.getAttribute('data-role').replace('recipe-', '')), Array.from(core.RECIPE_IDS));
        assert.deepStrictEqual(buttons.map((b) => b.textContent), Array.from(core.RECIPE_IDS).map((id) => core.RECIPES[id].name));
        assert.deepStrictEqual(t.$$('.s-section-label').map((e) => e.textContent), ['Sens', 'Texte', 'Calque', 'Durée']);
        assert.deepStrictEqual(t.$$('[data-role=direction] .s-seg-btn').map((e) => e.textContent), ['Entrée', 'Sortie']);
        assert.ok(t.$('[data-role=frames]'), 'champ Durée');
        assert.strictEqual(t.$('[data-role=remove]').getAttribute('aria-label'), 'Retirer les animations');
        assert.strictEqual(t.$('[data-role=primary]'), null, 'pas de bouton principal');
        assert.strictEqual(t.calls[0].fn, 'init');
    });

    test('vue animations : un clic demande la recette, le sens et la durée ; le dernier geste est cerclé', async () => {
        const t = await setup();
        const fade = t.$('[data-role=recipe-fade]');
        await t.click(fade);
        assert.deepStrictEqual(t.applied()[0], { recipe: 'fade', direction: 'in', frames: null });
        assert.ok(fade.classList.contains('is-last'));
        assert.ok(/Aucun calque sélectionné/.test(t.status.textContent), t.status.textContent);
        // Sortie, 12 images
        t.$$('[data-role=direction] .s-seg-btn')[1].click();
        const frames = t.$('[data-role=frames]');
        frames.value = '12';
        frames.dispatchEvent(new t.win.Event('input', { bubbles: true }));
        const pop = t.$('[data-role=recipe-popSoft]');
        await t.click(pop);
        assert.deepStrictEqual(t.applied()[1], { recipe: 'popSoft', direction: 'out', frames: 12 });
        assert.ok(pop.classList.contains('is-last') && !fade.classList.contains('is-last'));
        // durée vidée : retour à la durée habituelle
        frames.value = '';
        frames.dispatchEvent(new t.win.Event('input', { bubbles: true }));
        await t.click(pop);
        assert.strictEqual(t.applied()[2].frames, null);
    });

    test('vue animations : Entrée rejoue le dernier geste, Retirer appelle remove', async () => {
        const t = await setup();
        await t.click(t.$('[data-role=recipe-bounceUp]'));
        await t.key({ key: 'Enter', code: 'Enter' });
        assert.strictEqual(t.applied().length, 2);
        assert.deepStrictEqual(t.applied()[1], t.applied()[0]);
        await t.click(t.$('[data-role=remove]'));
        assert.strictEqual(t.calls[t.calls.length - 1].fn, 'remove');
        assert.ok(t.$('[data-role=remove]').classList.contains('is-last'));
    });

    test('vue animations : un calque refusé est annoncé (statut et liste des ignorés)', async () => {
        const t = await setup();
        t.comp.select(t.F);
        await t.click(t.$('[data-role=recipe-fade]'));
        assert.ok(/1 ignoré/.test(t.status.textContent), t.status.textContent);
        assert.ok(/pas un calque de texte/.test(t.win.document.body.textContent));
    });
};
