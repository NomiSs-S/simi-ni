'use strict';
/* Hub : rail, pile de vues, réglages, à propos, outils cassés, clavier, débordement, thème. */
const assert = require('assert');
const { loadHost, makeDom, hostEvalScript } = require('./helpers');

const SCRIPTS = ['js/simini.js', 'js/icons.js', 'js/ui/dom.js', 'js/ui/controls.js', 'js/ui/rail.js',
    'js/bridge.js', 'js/keys.js', 'js/psd/settings.js', 'js/hub.js', 'tools/unparent.js'];

const LIST = {
    version: '1.0.0', repository: 'OWNER/simi-ni',
    tools: [
        { id: 'unparent', name: 'Unparent', icon: 'delier', version: '2.0.0', script: 'tools/unparent.js' },
        { id: 'demo', name: 'Démo', icon: 'ancre', version: '0.1.0', script: 'tools/demo.js' },
        { id: 'casse', name: 'Cassé', icon: 'null', version: '0.1.0', script: 'tools/casse.js' },
        { id: 'absent', name: 'Absent', icon: 'menu', version: '0.1.0', script: 'tools/absent.js' },
    ],
};

function setup(opts) {
    opts = opts || {};
    const { sandbox } = loadHost();
    const win = opts.win || makeDom(SCRIPTS);
    win.SIMINI.registerTool('demo', { help: 'aide démo', mount(view, ctx) { view.append('vue démo'); win.demoCtx = ctx; return {}; } });
    win.SIMINI.registerTool('casse', { help: '', mount() { throw new Error('boum'); } });
    const opened = [];
    const hub = win.SIMINI.startHub({
        root: win.document.getElementById('app'), list: LIST,
        bridge: win.SIMINI.createBridge(hostEvalScript(sandbox)),
        openExtension: opts.noOpen ? null : (id) => opened.push(id),
    });
    const $ = (sel) => win.document.querySelector(sel);
    return { win, hub, opened, $ };
}
const visible = (hub) => Array.from(hub.views.entries()).filter(([, v]) => !v.hidden).map(([k]) => k);

module.exports = function (test) {
    test('hub : rail dans l\'ordre de tools.json + Réglages, premier outil affiché', async () => {
        const t = setup();
        await t.hub.ready;
        const ids = Array.from(t.win.document.querySelectorAll('.s-rail-btn[data-tool]')).map((b) => b.getAttribute('data-tool'));
        assert.deepEqual(ids, ['unparent', 'demo', 'casse', 'absent', '__settings']);
        assert.strictEqual(t.hub.current, 'unparent');
        assert.deepEqual(visible(t.hub), ['unparent']);
        assert.ok(t.$('.s-rail-btn[data-tool=unparent]').classList.contains('is-active'));
        assert.strictEqual(t.$('.s-status-right').textContent, 'v1.0.0');
    });

    test('hub : clic sur le rail change d\'outil et mémorise le dernier', () => {
        const t = setup();
        t.$('.s-rail-btn[data-tool=demo]').click();
        assert.strictEqual(t.hub.current, 'demo');
        assert.deepEqual(visible(t.hub), ['demo']);
        assert.strictEqual(t.win.localStorage.getItem('simini.lastTool'), 'demo');
        const again = setup({ win: t.win });
        assert.strictEqual(again.hub.current, 'demo', 'redémarre sur le dernier outil');
    });

    test('hub : réglage « outil au lancement »', () => {
        const t = setup();
        t.$('.s-rail-btn[data-tool=__settings]').click();
        const select = t.$('[data-role=start-tool]');
        assert.deepEqual(Array.from(select.options).map((o) => o.value), ['last', 'unparent', 'demo', 'casse', 'absent']);
        assert.strictEqual(select.value, 'last');
        select.value = 'unparent';
        select.dispatchEvent(new t.win.Event('change'));
        assert.strictEqual(t.win.localStorage.getItem('simini.startTool'), 'unparent');
        t.$('.s-rail-btn[data-tool=demo]').click();
        const again = setup({ win: t.win });
        assert.strictEqual(again.hub.current, 'unparent');
    });

    test('hub : touches 1…n (rangée de chiffres) changent d\'outil, sauf dans un champ ou au pavé numérique', () => {
        const t = setup();
        t.win.document.dispatchEvent(new t.win.KeyboardEvent('keydown', { key: '2', code: 'Digit2', bubbles: true }));
        assert.strictEqual(t.hub.current, 'demo');
        const input = t.$('[data-role=keys-search] input');
        input.dispatchEvent(new t.win.KeyboardEvent('keydown', { key: '1', code: 'Digit1', bubbles: true }));
        assert.strictEqual(t.hub.current, 'demo');
        t.win.document.dispatchEvent(new t.win.KeyboardEvent('keydown', { key: '1', code: 'Numpad1', bubbles: true }));
        assert.strictEqual(t.hub.current, 'demo', 'le pavé numérique est réservé aux outils');
    });

    test('hub : orderTools, ids inconnus ignorés, oubliés à la fin', () => {
        const t = setup();
        const ids = (order) => t.win.SIMINI.orderTools(LIST.tools, order).map((x) => x.id);
        assert.deepEqual(ids(''), ['unparent', 'demo', 'casse', 'absent']);
        assert.deepEqual(ids('casse, demo,inconnu,demo'), ['casse', 'demo', 'unparent', 'absent']);
    });

    test('hub : Réglages › ordre des outils (poignée au clavier et au glisser) : rail, touches et infobulles suivent, mémorisé', () => {
        const t = setup();
        const doc = t.win.document;
        t.$('.s-rail-btn[data-tool=__settings]').click();
        const rows = () => Array.from(doc.querySelectorAll('[data-role=tool-order] .s-order-row')).map((r) => r.getAttribute('data-tool'));
        const railIds = () => Array.from(doc.querySelectorAll('.s-rail-btn[data-tool]')).map((b) => b.getAttribute('data-tool'));
        const grip = (id) => doc.querySelector('[data-role=tool-order] [data-tool="' + id + '"] [data-role=order-grip]');
        const keydown = (el, key) => el.dispatchEvent(new t.win.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
        assert.deepEqual(rows(), ['unparent', 'demo', 'casse', 'absent']);
        assert.deepEqual(Array.from(doc.querySelectorAll('[data-role=tool-key]')).map((k) => k.textContent), ['1', '2', '3', '4']);
        keydown(grip('demo'), 'ArrowUp');                    // Démo monte
        assert.deepEqual(rows(), ['demo', 'unparent', 'casse', 'absent']);
        assert.strictEqual(doc.activeElement, grip('demo'), 'le focus reste sur la poignée');
        assert.deepEqual(railIds(), ['demo', 'unparent', 'casse', 'absent', '__settings']);
        assert.strictEqual(t.win.localStorage.getItem('simini.toolOrder'), 'demo,unparent,casse,absent');
        keydown(grip('absent'), 'ArrowDown');
        assert.deepEqual(rows(), ['demo', 'unparent', 'casse', 'absent'], 'dernier : ↓ inerte');
        doc.dispatchEvent(new t.win.KeyboardEvent('keydown', { key: '1', code: 'Digit1', bubbles: true, cancelable: true }));
        assert.strictEqual(t.hub.current, 'demo', 'la touche 1 suit le rail');
        assert.strictEqual(t.$('.s-rail-btn[data-tool=demo]').title, 'Démo (1)');
        assert.strictEqual(t.$('.s-rail-btn[data-tool=unparent]').title, 'Unparent (2)');
        assert.deepEqual(Array.from(doc.querySelectorAll('[data-role=shortcuts] [data-action^="hub.show."]')).map((b) => b.textContent), ['1', '2', '3', '4']);
        // Glisser : lignes de 34 px empilées ; « Absent » lâché en haut
        t.$('.s-rail-btn[data-tool=__settings]').click();
        doc.querySelectorAll('[data-role=tool-order] .s-order-row').forEach((r) => {
            r.getBoundingClientRect = () => { const i = Array.from(r.parentNode.children).indexOf(r); return { top: i * 34, height: 34, bottom: i * 34 + 34 }; };
        });
        const g = grip('absent');
        const ptr = (type, y) => g.dispatchEvent(new t.win.MouseEvent(type, { bubbles: true, button: 0, clientY: y }));
        ptr('pointerdown', 110);
        assert.ok(g.closest('.s-order-row').classList.contains('is-dragging'));
        ptr('pointermove', 5);
        ptr('pointerup', 5);
        assert.deepEqual(rows(), ['absent', 'demo', 'unparent', 'casse']);
        assert.strictEqual(t.win.localStorage.getItem('simini.toolOrder'), 'absent,demo,unparent,casse');
        assert.strictEqual(t.hub.status.text, 'Ordre des outils enregistré');
        const again = setup({ win: t.win });
        assert.deepEqual(again.hub.tools().map((x) => x.id), ['absent', 'demo', 'unparent', 'casse']);
    });

    test('hub : Réglages › masquer un outil du rail : touches décalées, jamais tous, mémorisé', () => {
        const t = setup();
        const doc = t.win.document;
        t.$('.s-rail-btn[data-tool=__settings]').click();
        const eye = (id) => doc.querySelector('[data-role=tool-order] [data-tool="' + id + '"] [data-role=tool-visible]');
        const shownRail = () => Array.from(doc.querySelectorAll('.s-rail-btn[data-tool]:not([hidden])')).map((b) => b.getAttribute('data-tool'));
        eye('unparent').click();
        assert.deepEqual(t.hub.hidden(), ['unparent']);
        assert.deepEqual(shownRail(), ['demo', 'casse', 'absent', '__settings']);
        assert.strictEqual(t.win.localStorage.getItem('simini.hiddenTools'), 'unparent');
        assert.ok(doc.querySelector('.s-order-row[data-tool="unparent"]').classList.contains('is-off'));
        assert.strictEqual(t.$('[data-pane=tools] .s-counter').textContent, '4 · 1 masqué');
        assert.deepEqual(Array.from(doc.querySelectorAll('[data-role=tool-key]')).map((k) => k.textContent), ['', '1', '2', '3']);
        assert.ok(!Array.from(t.$('[data-role=start-tool]').options).some((o) => o.value === 'unparent'), 'outil masqué absent du lancement');
        doc.dispatchEvent(new t.win.KeyboardEvent('keydown', { key: '1', code: 'Digit1', bubbles: true, cancelable: true }));
        assert.strictEqual(t.hub.current, 'demo');
        eye('demo').click(); eye('casse').click();
        assert.strictEqual(eye('absent').disabled, true, 'le dernier outil visible ne se masque pas');
        t.hub.show('unparent');
        assert.strictEqual(t.hub.current, 'absent', "un outil masqué ne s'affiche pas");
        eye('unparent').click();
        assert.deepEqual(t.hub.hidden(), ['demo', 'casse']);
        const again = setup({ win: t.win });
        assert.deepEqual(again.hub.hidden(), ['demo', 'casse']);
    });

    test('hub : Réglages › onglets mémorisés, recherche des raccourcis et des outils', () => {
        const t = setup();
        const doc = t.win.document;
        const pane = (id) => doc.querySelector('[data-pane=' + id + ']');
        t.$('.s-rail-btn[data-tool=__settings]').click();
        assert.deepEqual(['tools', 'keys', 'general'].map((id) => pane(id).hidden), [false, true, true]);
        doc.querySelectorAll('[data-role=settings-tabs] .s-seg-btn')[1].click();
        assert.deepEqual(['tools', 'keys', 'general'].map((id) => pane(id).hidden), [true, false, true]);
        assert.strictEqual(t.win.localStorage.getItem('simini.settingsTab'), 'keys');
        const search = t.$('[data-role=keys-search] input');
        search.value = 'cassé';
        search.dispatchEvent(new t.win.Event('input'));
        assert.deepEqual(Array.from(doc.querySelectorAll('[data-role=shortcuts] [data-action]')).map((b) => b.getAttribute('data-action')), ['hub.show.casse']);
        search.value = 'zzz';
        search.dispatchEvent(new t.win.Event('input'));
        assert.strictEqual(t.$('[data-role=shortcuts] .s-empty').textContent, 'Aucune action ne correspond');
        search.dispatchEvent(new t.win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        assert.strictEqual(search.value, '');
        assert.strictEqual(doc.querySelectorAll('[data-role=shortcuts] [data-action]').length, 5);
        assert.strictEqual(t.$('[data-role=tools-search]').hidden, true, "peu d'outils : pas de recherche");
        const again = setup({ win: t.win });
        assert.strictEqual(again.$('[data-pane=keys]').hidden, false, 'onglet retrouvé');
        // Beaucoup d'outils : recherche, poignées inertes pendant le filtre, pas de chiffre au-delà de 9
        const win = makeDom(SCRIPTS);
        const extra = [1, 2, 3, 4, 5, 6].map((n) => ({ id: 'x' + n, name: 'Outil ' + n, icon: 'ancre', version: '1.0.0', script: 'tools/x.js' }));
        const many = Object.assign({}, LIST, { tools: LIST.tools.concat(extra) });
        win.SIMINI.registerTool('demo', { mount() { return {}; } });
        win.SIMINI.startHub({ root: win.document.getElementById('app'), list: many, bridge: win.SIMINI.createBridge(() => {}) });
        const ts = win.document.querySelector('[data-role=tools-search]');
        assert.strictEqual(ts.hidden, false);
        assert.deepEqual(Array.from(win.document.querySelectorAll('[data-role=tool-key]')).map((k) => k.textContent).slice(8), ['9', ''], '10e outil : pas de chiffre');
        ts.querySelector('input').value = 'outil 3';
        ts.querySelector('input').dispatchEvent(new win.Event('input'));
        assert.deepEqual(Array.from(win.document.querySelectorAll('[data-role=tool-order] .s-order-row:not([hidden])')).map((r) => r.getAttribute('data-tool')), ['x3']);
        assert.strictEqual(win.document.querySelector('[data-tool=x3] [data-role=order-grip]').disabled, true);
    });

    test('hub : moveItem et fold', () => {
        const t = setup();
        assert.deepEqual(t.win.SIMINI.moveItem(['a', 'b', 'c'], 2, 0), ['c', 'a', 'b']);
        assert.deepEqual(t.win.SIMINI.moveItem(['a', 'b', 'c'], 0, 9), ['b', 'c', 'a']);
        assert.strictEqual(t.win.SIMINI.fold('Élastique Déjà'), 'elastique deja');
    });

    test('hub : Réglages › raccourcis : capture, conflit signalé, infobulle du rail, Retour, Échap, rétablir', () => {
        const t = setup();
        const doc = t.win.document;
        const press = (init) => doc.dispatchEvent(new t.win.KeyboardEvent('keydown', Object.assign({ bubbles: true, cancelable: true }, init)));
        const keyBtn = (id) => t.$('[data-role=shortcuts] [data-action="' + id + '"]');
        t.$('.s-rail-btn[data-tool=__settings]').click();
        assert.deepEqual(Array.from(doc.querySelectorAll('[data-role=shortcuts] .s-keys-group-name')).map((g) => g.textContent), ['Panneau']);
        assert.strictEqual(keyBtn('hub.show.demo').textContent, '2');
        assert.strictEqual(keyBtn('hub.settings').textContent, '—');
        keyBtn('hub.show.demo').click();
        assert.strictEqual(keyBtn('hub.show.demo').textContent, 'Appuie sur une touche…');
        press({ key: 'q', code: 'KeyQ', ctrlKey: true });
        assert.strictEqual(keyBtn('hub.show.demo').textContent, 'Ctrl + Q');
        assert.strictEqual(t.$('.s-rail-btn[data-tool=demo]').title, 'Démo (Ctrl + Q)');
        assert.strictEqual(t.hub.current, '__settings', 'la frappe capturée n\'a pas changé d\'outil');
        press({ key: 'q', code: 'KeyQ', ctrlKey: true });
        assert.strictEqual(t.hub.current, 'demo');
        t.$('.s-rail-btn[data-tool=__settings]').click();
        press({ key: '2', code: 'Digit2' });
        assert.strictEqual(t.hub.current, '__settings', 'l\'ancienne touche ne fait plus rien');
        // Conflit : « Afficher Cassé » prend la touche 1 d'Unparent, qui perd la sienne
        keyBtn('hub.show.casse').click();
        press({ key: '1', code: 'Digit1' });
        assert.strictEqual(t.hub.status.level, 'warn');
        assert.ok(/Raccourci repris à : Afficher Unparent/.test(t.hub.status.text), t.hub.status.text);
        assert.strictEqual(keyBtn('hub.show.unparent').textContent, '—');
        assert.strictEqual(t.$('.s-rail-btn[data-tool=unparent]').title, 'Unparent');
        assert.strictEqual(keyBtn('hub.show.casse').textContent, '1');
        // Retour arrière = aucun ; Échap = annuler
        keyBtn('hub.show.casse').click();
        press({ key: 'Backspace', code: 'Backspace' });
        assert.strictEqual(keyBtn('hub.show.casse').textContent, '—');
        assert.strictEqual(t.hub.status.level, 'ok');
        keyBtn('hub.show.absent').click();
        press({ key: 'Escape', code: 'Escape' });
        assert.strictEqual(keyBtn('hub.show.absent').textContent, '4', 'annulé : inchangé');
        // Mémoire sur une autre page, puis rétablir
        const again = setup({ win: t.win });
        assert.strictEqual(again.$('.s-rail-btn[data-tool=demo]').title, 'Démo (Ctrl + Q)');
        again.$('[data-role=keys-reset]').click();
        assert.strictEqual(again.$('[data-role=shortcuts] [data-action="hub.show.demo"]').textContent, '2');
        assert.strictEqual(again.$('[data-role=shortcuts] [data-action="hub.show.unparent"]').textContent, '1');
        assert.strictEqual(again.$('.s-rail-btn[data-tool=demo]').title, 'Démo (2)');
        assert.strictEqual(t.win.localStorage.getItem('simini.keys'), '{}');
    });

    test('hub : outil cassé ou sans script isolé, les autres fonctionnent', async () => {
        const t = setup();
        await t.hub.ready;
        assert.ok(/Erreur au démarrage de « Cassé » : boum/.test(t.hub.views.get('casse').textContent));
        assert.ok(/introuvable/.test(t.hub.views.get('absent').textContent));
        t.$('.s-rail-btn[data-tool=demo]').click();
        assert.ok(/vue démo/.test(t.hub.views.get('demo').textContent));
    });

    test('hub : à propos liste Simi-ni et chaque outil avec sa version', () => {
        const t = setup();
        const about = t.$('[data-role=about]').textContent;
        assert.ok(about.includes('Simi-ni') && about.includes('1.0.0'));
        assert.ok(about.includes('Unparent') && about.includes('2.0.0'));
    });

    test('hub : « Ouvrir dans un panneau » et aide', () => {
        const t = setup();
        t.hub.views.get('unparent').querySelector('[data-role=open-standalone]').click();
        assert.deepEqual(t.opened, ['com.simini.tool.unparent']);
        t.hub.views.get('demo').querySelector('[data-role=help]').click();
        const dlg = t.$('[data-role=dialog]');
        assert.ok(/Démo 0\.1\.0/.test(dlg.querySelector('.s-dialog-title').textContent));
        assert.strictEqual(dlg.querySelector('.s-dialog-msg').textContent, 'aide démo');
        t.win.document.querySelector('[data-role=dialog-ok]').click();
        // Aide en fiches : en-tête de l'outil, groupes, fiches (picto, numéro, touches), Échap ferme
        t.win.SIMINI.toolDefs.demo.help = { intro: 'Pour essayer.', groups: [
            { title: 'Gestes', items: [{ icon: 'ancre', name: 'Ancrer', text: 'Place l\'ancrage.', keys: [{ k: ['Alt', 'clic'], t: 'au centre' }] }, { step: 2, name: 'Ensuite' }] },
        ], footer: 'Un Ctrl+Z par geste.' };
        t.hub.views.get('demo').querySelector('[data-role=help]').click();
        const help = t.$('[data-role=help-dialog]');
        assert.ok(help, 'aide en fiches');
        assert.strictEqual(help.querySelector('.s-help-title').textContent, 'Démo');
        assert.strictEqual(help.querySelector('.s-help-version').textContent, 'v0.1.0');
        assert.strictEqual(help.querySelector('.s-help-intro').textContent, 'Pour essayer.');
        assert.deepEqual(Array.from(help.querySelectorAll('.s-help-name')).map((n) => n.textContent), ['Ancrer', 'Ensuite']);
        assert.deepEqual(Array.from(help.querySelectorAll('.s-help-key kbd')).map((k) => k.textContent), ['Alt', 'clic']);
        assert.strictEqual(help.querySelector('.s-help-icon.is-step').textContent, '2');
        assert.strictEqual(help.querySelector('.s-help-foot-text').textContent, 'Un Ctrl+Z par geste.');
        t.win.document.dispatchEvent(new t.win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        assert.strictEqual(t.$('[data-role=help-dialog]'), null, 'Échap ferme');
        const sansPanneau = setup({ noOpen: true });
        assert.strictEqual(sansPanneau.hub.views.get('unparent').querySelector('[data-role=open-standalone]'), null);
    });

    test('rail : débordement vers le menu « … »', () => {
        const t = setup();
        const rail = t.hub.rail;
        Object.defineProperty(rail, 'clientWidth', { value: 4 * 46, configurable: true });
        rail.layout();
        assert.strictEqual(t.$('[data-role=rail-more]').hidden, false);
        assert.deepEqual(rail.overflow.map((x) => x.id), ['demo', 'casse', 'absent']);
        assert.ok(!t.$('[data-role=rail-more]').classList.contains('is-active'), 'outil affiché visible dans le rail');
        t.hub.show('casse');
        assert.ok(t.$('[data-role=rail-more]').classList.contains('is-active'), 'outil affiché rangé dans « … » : « … » allumé');
        t.hub.show('unparent');
        t.$('[data-role=rail-more]').click();
        const items = t.win.document.querySelectorAll('[data-role=rail-menu] .s-menu-item');
        assert.strictEqual(items.length, 3);
        items[0].click();
        assert.strictEqual(t.hub.current, 'demo');
        assert.strictEqual(t.$('[data-role=rail-menu]').hidden, true);
    });

    test('thème : setPanelColor décale les gris, borné à ±16', () => {
        const t = setup();
        const style = t.win.document.documentElement.style;
        assert.strictEqual(t.win.SIMINI.setPanelColor(35, 35, 35), 0);
        assert.strictEqual(style.getPropertyValue('--bg-panel'), 'rgb(35, 35, 35)');
        assert.strictEqual(t.win.SIMINI.setPanelColor(60, 60, 60), 16);
        assert.strictEqual(style.getPropertyValue('--bg-panel'), 'rgb(51, 51, 51)');
        const handlers = [];
        let color = { red: 40, green: 40, blue: 40 };
        const cs = {
            getHostEnvironment: () => ({ appSkinInfo: { panelBackgroundColor: { color } } }),
            addEventListener: (name, fn) => handlers.push([name, fn]),
        };
        t.win.SIMINI.applyTheme(cs);
        assert.strictEqual(style.getPropertyValue('--bg-panel'), 'rgb(40, 40, 40)');
        assert.strictEqual(handlers[0][0], 'com.adobe.csxs.events.ThemeColorChanged');
        color = { red: 30, green: 30, blue: 30 };
        handlers[0][1]();
        assert.strictEqual(style.getPropertyValue('--bg-panel'), 'rgb(30, 30, 30)');
    });

    test('hub : Réglages › onglet « Import PSD » (dossier des PSD, chutier, étapes) avec ses valeurs par défaut', () => {
        const t = setup();
        const tabs = Array.from(t.win.document.querySelectorAll('[data-role=settings-tabs] .s-seg-btn')).map((b) => b.textContent);
        assert.deepEqual(tabs, ['Outils', 'Raccourcis', 'Général', 'Import PSD']);
        const pane = t.$('[data-pane=psd]');
        assert.ok(pane);
        assert.strictEqual(pane.querySelector('[data-role=psd-sourcePath] input').value, '02_RESSOURCES/02_ASSET');
        assert.strictEqual(pane.querySelector('[data-role=psd-bin] input').value, '02_ASSET');
        assert.strictEqual(pane.querySelectorAll('[data-role=psd-steps] input:checked').length, 5);
        // un réglage change : relu quand les réglages sont rafraîchis (ordre ou masquage d'un outil)
        t.win.localStorage.setItem('simini.psd.bin', 'Dépose');
        t.hub.openSettings('psd');
        assert.strictEqual(pane.querySelector('[data-role=psd-bin] input').value, 'Dépose', 'relu à l\'ouverture de l\'onglet');
        pane.querySelector('[data-role=psd-bin] input').value = 'Autre';
        pane.querySelector('[data-role=psd-bin] input').dispatchEvent(new t.win.Event('change', { bubbles: true }));
        assert.strictEqual(t.win.localStorage.getItem('simini.psd.bin'), 'Autre');
    });

    test('hub : sans js/psd/settings.js, pas d\'onglet « Import PSD »', () => {
        const win = makeDom(SCRIPTS.filter((s) => s !== 'js/psd/settings.js'));
        const t = setup({ win });
        const tabs = Array.from(win.document.querySelectorAll('[data-role=settings-tabs] .s-seg-btn')).map((b) => b.textContent);
        assert.deepEqual(tabs, ['Outils', 'Raccourcis', 'Général']);
        assert.strictEqual(t.$('[data-pane=psd]'), null);
    });

    test('hub : ctx.openSettings(onglet) d\'un outil ouvre Réglages sur cet onglet (mémorisé) ; sans onglet, celui d\'avant', () => {
        const t = setup();
        t.$('.s-rail-btn[data-tool=demo]').click();
        assert.strictEqual(typeof t.win.demoCtx.openSettings, 'function');
        t.win.demoCtx.openSettings('psd');
        assert.strictEqual(t.hub.current, '__settings');
        assert.deepEqual(visible(t.hub), ['__settings']);
        assert.strictEqual(t.$('[data-pane=psd]').hidden, false);
        assert.strictEqual(t.$('[data-pane=tools]').hidden, true);
        assert.strictEqual(t.win.localStorage.getItem('simini.settingsTab'), 'psd');
        assert.ok(t.$('[data-role=settings-tabs] .s-seg-btn:nth-child(4)').classList.contains('is-on'));
        t.$('.s-rail-btn[data-tool=demo]').click();
        t.win.demoCtx.openSettings();
        assert.strictEqual(t.hub.current, '__settings');
        assert.strictEqual(t.$('[data-pane=psd]').hidden, false, 'même onglet qu\'avant');
        t.win.demoCtx.openSettings('claude');   // onglet absent : repli sur le premier
        assert.strictEqual(t.$('[data-pane=tools]').hidden, false);
    });
    test('hub : outil « hubOnly » sans bouton « panneau », ctx.claude = accès au service Claude', () => {
        const win = makeDom(SCRIPTS);
        const { sandbox } = loadHost();
        win.SIMINI.registerTool('seul', { help: '', mount(view, ctx) { win.seulCtx = ctx; return {}; } });
        const env = { marque: 1, on() {}, emit() {} };
        const list = { version: '1.0.0', repository: 'OWNER/simi-ni', tools: [
            { id: 'unparent', name: 'Unparent', icon: 'delier', version: '2.0.0', script: 'tools/unparent.js' },
            { id: 'seul', name: 'Hub seul', icon: 'aide', version: '0.1.0', script: 'tools/seul.js', hubOnly: true },
        ] };
        const hub = win.SIMINI.startHub({
            root: win.document.getElementById('app'), list, claude: env,
            bridge: win.SIMINI.createBridge(hostEvalScript(sandbox)), openExtension: () => {},
        });
        assert.ok(hub.views.get('unparent').querySelector('[data-role=open-standalone]'));
        assert.strictEqual(hub.views.get('seul').querySelector('[data-role=open-standalone]'), null);
        assert.strictEqual(win.seulCtx.claude, env);
    });
};
