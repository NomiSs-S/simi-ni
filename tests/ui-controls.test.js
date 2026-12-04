'use strict';
/* Composants de la charte, sur jsdom. */
const assert = require('assert');
const { makeDom } = require('./helpers');

const SCRIPTS = ['js/simini.js', 'js/icons.js', 'js/ui/dom.js', 'js/ui/controls.js'];

function setup() {
    const win = makeDom(SCRIPTS);
    return { win, ui: win.SIMINI.ui, doc: win.document };
}

module.exports = function (test) {
    test('sectionTitle et toolHeader', () => {
        const { ui } = setup();
        const sec = ui.sectionTitle('Enfants', { counter: true });
        assert.strictEqual(sec.querySelector('.s-section-label').textContent, 'Enfants');
        assert.ok(sec.counter);
        assert.strictEqual(ui.sectionTitle('Parent').counter, null);
        let help = 0, open = 0;
        const head = ui.toolHeader({ title: 'Unparent', onHelp: () => help++, onOpenStandalone: () => open++ });
        assert.strictEqual(head.querySelector('.s-title').textContent, 'Unparent');
        head.querySelector('[data-role=help]').click();
        head.querySelector('[data-role=open-standalone]').click();
        assert.deepEqual([help, open], [1, 1]);
        assert.strictEqual(ui.toolHeader({ title: 'X', onHelp() {} }).querySelector('[data-role=open-standalone]'), null);
    });

    test('primaryButton : libellé, activation, clic', () => {
        const { ui } = setup();
        let clicks = 0;
        const b = ui.primaryButton({ label: 'Détacher', onClick: () => clicks++ });
        assert.strictEqual(b.getAttribute('data-role'), 'primary');
        b.set({ label: 'Détacher les 3 enfants', enabled: false });
        b.click();
        assert.strictEqual(clicks, 0, 'désactivé : aucun effet');
        b.set({ enabled: true });
        b.click();
        assert.strictEqual(clicks, 1);
        assert.strictEqual(b.textContent, 'Détacher les 3 enfants');
    });

    test('card : états vide et rempli, clic', () => {
        const { ui } = setup();
        let clicks = 0;
        const c = ui.card({ onClick: () => clicks++ });
        c.set({ title: 'Prendre le calque sélectionné', subtitle: 'aide', empty: true, color: '#B53838' });
        assert.ok(c.classList.contains('is-empty'));
        assert.ok(c.querySelector('.s-card-icon svg'));
        const swatch = c.querySelector('.s-card-swatch');
        assert.strictEqual(swatch.hidden, true, 'carte vide : pas de carré de couleur');
        c.set({ title: 'CTRL_Main', subtitle: '6 enfants · Rig', empty: false, color: '#E4D84C' });
        assert.ok(!c.classList.contains('is-empty'));
        assert.strictEqual(c.querySelector('.s-card-title').textContent, 'CTRL_Main');
        assert.strictEqual(c.querySelector('.s-card-sub').textContent, '6 enfants · Rig');
        assert.strictEqual(swatch.hidden, false, 'carré de la couleur d\'étiquette');
        assert.ok(/#E4D84C|rgb\(228, 216, 76\)/i.test(swatch.style.backgroundColor), swatch.style.backgroundColor);
        c.set({ title: 'CTRL_Main', subtitle: '6 enfants · Rig', empty: false, color: null });
        assert.strictEqual(swatch.hidden, true, 'étiquette « Aucune » : pas de carré');
        c.click();
        assert.strictEqual(clicks, 1);
    });

    test('banner : absent quand vide, présent avec un texte', () => {
        const { ui } = setup();
        const b = ui.banner();
        assert.strictEqual(b.hidden, true);
        b.set('2 enfants détachés sur 3');
        assert.strictEqual(b.hidden, false);
        assert.strictEqual(b.querySelector('.s-banner-text').textContent, '2 enfants détachés sur 3');
        b.set('');
        assert.strictEqual(b.hidden, true);
    });

    test('segmented : sélection au clic, onChange, libellés avec nombres', () => {
        const { ui } = setup();
        const picked = [];
        const seg = ui.segmented({ labels: ['Tous', 'Liés', 'Détachés'], onChange: (i) => picked.push(i) });
        const btns = seg.querySelectorAll('.s-seg-btn');
        assert.strictEqual(btns.length, 3);
        assert.ok(btns[0].classList.contains('is-on'));
        btns[2].click();
        assert.strictEqual(seg.selected, 2);
        assert.deepEqual(picked, [2]);
        assert.strictEqual(btns[2].getAttribute('aria-selected'), 'true');
        seg.setLabels([{ label: 'Tous', count: 3 }, { label: 'Liés', count: 2 }, 'Détachés']);
        assert.strictEqual(btns[0].textContent, 'Tous3');
        assert.strictEqual(btns[0].querySelector('.s-seg-count').textContent, '3');
        assert.strictEqual(btns[2].textContent, 'Détachés');
        seg.select(1);
        assert.deepEqual(picked, [2], 'select() ne déclenche pas onChange');
    });

    test('rowList : lignes cliquables, tonalité, vide', () => {
        const { ui } = setup();
        const got = [];
        const list = ui.rowList({ emptyText: 'Rien ici', onRow: (r, i) => got.push([r.key, i, r.extra]) });
        list.setRows([
            { key: '1', name: 'A', icon: 'lier', tone: 'linked', pill: 'lié', action: 'Détacher', title: 'Détacher « A »', extra: 'x' },
            { key: '2', name: '<i>B</i>', icon: 'delier', tone: 'detached', pill: 'détaché', action: 'Rattacher' },
        ]);
        const rows = list.querySelectorAll('.s-row');
        assert.strictEqual(rows.length, 2);
        assert.ok(rows[0].querySelector('.s-pill').classList.contains('is-linked'));
        assert.strictEqual(rows[0].title, 'Détacher « A »');
        assert.strictEqual(rows[1].querySelector('.s-row-name').textContent, '<i>B</i>');
        assert.strictEqual(rows[1].querySelector('i'), null);
        rows[0].click();
        assert.deepEqual(got, [['1', 0, 'x']]);
        list.setRows([]);
        assert.strictEqual(list.querySelector('.s-empty').textContent, 'Rien ici');
    });

    test('statusLine : texte, niveau, niveau inconnu -> info', () => {
        const { ui } = setup();
        const st = ui.statusLine({ right: 'v1.0.0' });
        st.set('fait', 'ok');
        assert.strictEqual(st.text, 'fait');
        assert.strictEqual(st.level, 'ok');
        assert.strictEqual(st.getAttribute('data-level'), 'ok');
        assert.strictEqual(st.querySelector('.s-status-right').textContent, 'v1.0.0');
        st.set('oups', 'inconnu');
        assert.strictEqual(st.level, 'info');
    });

    test('dialog : titre, message, liste, fermeture par OK et par Échap', async () => {
        const { ui, doc, win } = setup();
        const done = ui.dialog({ title: 'Calques ignorés', message: '1 calque :', items: ['A : calque verrouillé'] });
        const box = doc.querySelector('[data-role=dialog]');
        assert.strictEqual(box.querySelector('.s-dialog-title').textContent, 'Calques ignorés');
        assert.strictEqual(box.querySelectorAll('li').length, 1);
        doc.querySelector('[data-role=dialog-ok]').click();
        await done;
        assert.strictEqual(doc.querySelector('[data-role=dialog]'), null);
        const second = ui.dialog({ title: 'Aide', message: 'ligne 1\nligne 2' });
        doc.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await second;
        assert.strictEqual(doc.querySelector('.s-dialog-backdrop'), null);
    });

    test('valueBar : rendu, bornes, set, molette, clavier', () => {
        const { ui, win } = setup();
        const changes = [];
        const bar = ui.valueBar({ label: 'Entrée', min: 1, max: 100, unit: ' %', value: 33, defaultValue: 33, onChange: (v) => changes.push(v) });
        assert.strictEqual(bar.querySelector('.s-bar-label').textContent, 'Entrée');
        assert.strictEqual(bar.querySelector('.s-bar-value').textContent, '33 %');
        assert.strictEqual(bar.value, 33);
        bar.set(250);
        assert.strictEqual(bar.value, 100, 'borné au maximum');
        assert.strictEqual(bar.querySelector('.s-bar-fill').style.width, '100%');
        assert.deepEqual(changes, [], 'set() ne déclenche pas onChange');
        bar.dispatchEvent(new win.WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true }));                  // vers le bas : -1
        assert.strictEqual(bar.value, 99);
        bar.dispatchEvent(new win.WheelEvent('wheel', { deltaY: -100, shiftKey: true, bubbles: true, cancelable: true })); // haut + Maj : +10, borné
        assert.strictEqual(bar.value, 100);
        bar.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
        assert.strictEqual(bar.value, 99);
        bar.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowLeft', shiftKey: true, bubbles: true }));
        assert.strictEqual(bar.value, 89);
        bar.dispatchEvent(new win.WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true }));
        bar.set(1);
        bar.dispatchEvent(new win.WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true }));                  // déjà au minimum : rien
        assert.deepEqual(changes, [99, 100, 99, 89, 88]);
    });

    test('valueBar : glissé (clic = saut, Maj = précision), Alt + clic = défaut, double-clic = saisie', () => {
        const { ui, win, doc } = setup();
        const inputs = [], changes = [];
        const bar = ui.valueBar({ label: 'Sortie', min: 0, max: 100, value: 10, defaultValue: 33, onInput: (v) => inputs.push(v), onChange: (v) => changes.push(v) });
        doc.body.append(bar);
        bar.getBoundingClientRect = () => ({ left: 0, width: 200, top: 0, height: 30, right: 200, bottom: 30 });
        const pe = (type, x, extra) => bar.dispatchEvent(new win.MouseEvent(type.replace('pointer', 'mouse'), Object.assign({ clientX: x, button: 0, bubbles: true, cancelable: true }, extra || {})));
        pe('pointerdown', 100);
        assert.strictEqual(bar.value, 50, 'clic = saut à la position');
        assert.ok(bar.classList.contains('is-dragging'));
        pe('pointermove', 150);
        assert.strictEqual(bar.value, 75);
        pe('pointermove', 170, { shiftKey: true });
        assert.strictEqual(bar.value, 76, 'Maj : dixième du déplacement');
        pe('pointerup', 170);
        assert.ok(!bar.classList.contains('is-dragging'));
        assert.deepEqual(inputs, [50, 75, 76]);
        assert.deepEqual(changes, [76], 'onChange une fois, au relâchement');
        pe('pointerdown', 20, { altKey: true });
        assert.strictEqual(bar.value, 33, 'Alt + clic = valeur par défaut');
        assert.deepEqual(changes, [76, 33]);
        bar.dispatchEvent(new win.MouseEvent('dblclick', { bubbles: true }));
        const input = bar.querySelector('.s-bar-input');
        assert.strictEqual(input.hidden, false);
        assert.strictEqual(input.value, '33');
        input.value = '42,5';
        input.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        assert.strictEqual(input.hidden, true);
        assert.strictEqual(bar.value, 42.5);
        assert.deepEqual(changes, [76, 33, 42.5]);
        bar.dispatchEvent(new win.MouseEvent('dblclick', { bubbles: true }));
        input.value = '7';
        input.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        assert.strictEqual(bar.value, 42.5, 'Échap annule');
        assert.strictEqual(input.hidden, true);
    });

    test('valueBar entière et segmenté étroit : valeurs arrondies à l\'unité, libellé dans un span avec infobulle', () => {
        const { ui, win } = setup();
        const changes = [];
        const bar = ui.valueBar({ label: 'Écart', min: 0, max: 30, unit: ' im', integer: true, value: 2.6, onChange: (v) => changes.push(v) });
        assert.strictEqual(bar.value, 3);
        assert.strictEqual(bar.querySelector('.s-bar-value').textContent, '3 im');
        bar.dispatchEvent(new win.WheelEvent('wheel', { deltaY: -100, bubbles: true, cancelable: true }));
        assert.deepEqual(changes, [4]);
        bar.set(7.4);
        assert.strictEqual(bar.value, 7);
        const seg = ui.segmented({ labels: ['Cascade', 'Aléatoire'] });
        const btn = seg.querySelectorAll('.s-seg-btn')[1];
        assert.strictEqual(btn.querySelector('.s-seg-label').textContent, 'Aléatoire');
        assert.strictEqual(btn.title, 'Aléatoire', 'libellé complet au survol quand il est coupé');
    });

    test('valueBar par pas de 5 : glisser de 5 en 5, Maj = à l\'unité (glisser, flèches, molette), saisie libre', () => {
        const { ui, win, doc } = setup();
        const changes = [];
        const bar = ui.valueBar({ label: 'Entrée', min: 1, max: 100, unit: ' %', integer: true, snap: 5, value: 33, defaultValue: 33, onChange: (v) => changes.push(v) });
        doc.body.append(bar);
        bar.getBoundingClientRect = () => ({ left: 0, width: 200, top: 0, height: 30, right: 200, bottom: 30 });
        const pe = (type, x, extra) => bar.dispatchEvent(new win.MouseEvent(type.replace('pointer', 'mouse'), Object.assign({ clientX: x, button: 0, bubbles: true, cancelable: true }, extra || {})));
        const kd = (key, shiftKey) => bar.dispatchEvent(new win.KeyboardEvent('keydown', { key, shiftKey: !!shiftKey, bubbles: true }));
        const wheel = (deltaY, shiftKey) => bar.dispatchEvent(new win.WheelEvent('wheel', { deltaY, shiftKey: !!shiftKey, bubbles: true, cancelable: true }));
        assert.strictEqual(bar.value, 33, 'valeur gardée telle quelle');
        pe('pointerdown', 100);                          // 50,5
        assert.strictEqual(bar.value, 50);
        pe('pointermove', 137);                          // 68,8
        assert.strictEqual(bar.value, 70);
        pe('pointermove', 141, { shiftKey: true });      // Maj : +0,2 depuis 70
        assert.strictEqual(bar.value, 70, 'Maj : pas de saut');
        pe('pointermove', 161, { shiftKey: true });      // +1 de plus : le petit reste est gardé
        assert.strictEqual(bar.value, 71, 'Maj : à l\'unité');
        pe('pointermove', 180);                          // 90,1
        assert.strictEqual(bar.value, 90);
        pe('pointerup', 180);
        assert.deepEqual(changes, [90], 'glissé : appliqué au relâchement');
        kd('ArrowUp');
        assert.strictEqual(bar.value, 95);
        kd('ArrowUp', true);
        assert.strictEqual(bar.value, 96, 'Maj + flèche : +1');
        kd('ArrowDown');
        assert.strictEqual(bar.value, 95, 'flèche : multiple de 5 suivant');
        wheel(100);
        assert.strictEqual(bar.value, 90);
        wheel(-100, true);
        assert.strictEqual(bar.value, 91, 'Maj + molette : +1');
        bar.set(3);
        kd('ArrowDown');
        assert.strictEqual(bar.value, 1, 'borné au minimum');
        bar.dispatchEvent(new win.MouseEvent('dblclick', { bubbles: true }));
        const input = bar.querySelector('.s-bar-input');
        input.value = '37';
        input.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        assert.strictEqual(bar.value, 37, 'saisie : valeur exacte');
        assert.deepEqual(changes, [90, 95, 96, 95, 90, 91, 1, 37]);
    });

    test('valueBar : un clic applique après un court délai, un double-clic ouvre la saisie sans rien appliquer', async () => {
        const { ui, win, doc } = setup();
        ui.DOUBLE_CLICK_MS = 30;
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const changes = [];
        const bar = ui.valueBar({ label: 'Entrée', min: 0, max: 100, integer: true, snap: 5, value: 33, onChange: (v) => changes.push(v) });
        doc.body.append(bar);
        bar.getBoundingClientRect = () => ({ left: 0, width: 200, top: 0, height: 30, right: 200, bottom: 30 });
        const pe = (type, x) => bar.dispatchEvent(new win.MouseEvent(type.replace('pointer', 'mouse'), { clientX: x, button: 0, bubbles: true, cancelable: true }));
        pe('pointerdown', 100);
        pe('pointerup', 100);
        assert.strictEqual(bar.value, 50, 'saut affiché tout de suite');
        assert.deepEqual(changes, [], 'pas encore appliqué : peut-être un double-clic');
        await wait(60);
        assert.deepEqual(changes, [50], 'clic simple : appliqué');
        pe('pointerdown', 20);
        pe('pointerup', 20);
        pe('pointerdown', 20);
        pe('pointerup', 20);
        bar.dispatchEvent(new win.MouseEvent('dblclick', { bubbles: true }));
        assert.strictEqual(bar.value, 50, 'valeur d\'avant le double-clic');
        const input = bar.querySelector('.s-bar-input');
        assert.strictEqual(input.hidden, false);
        assert.strictEqual(input.value, '50');
        await wait(60);
        assert.deepEqual(changes, [50], 'le double-clic n\'applique rien');
        input.value = '42';
        input.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        assert.deepEqual(changes, [50, 42]);
    });

    test('orderGrip : réordonner au clavier (↑ ↓, focus gardé) et au glisser (ordre rendu au relâchement)', () => {
        const { ui, win, doc } = setup();
        const list = doc.createElement('div');
        doc.body.append(list);
        let order = ['a', 'b', 'c'];
        const orders = [];
        function render() {
            list.replaceChildren(...order.map((k) => ui.h('div', { class: 's-order-row', 'data-k': k },
                ui.orderGrip({ list, attr: 'data-k', label: 'Déplacer ' + k, onOrder: (o) => { orders.push(o.join('')); order = o; render(); } }))));
            list.querySelectorAll('[data-k]').forEach((r) => {   // lignes de 34 px empilées
                r.getBoundingClientRect = () => { const i = Array.from(r.parentNode.children).indexOf(r); return { top: i * 34, height: 34, bottom: i * 34 + 34 }; };
            });
        }
        render();
        const grip = (k) => list.querySelector('[data-k="' + k + '"] [data-role=order-grip]');
        const kd = (el, key) => el.dispatchEvent(new win.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
        assert.strictEqual(grip('a').getAttribute('aria-label'), 'Déplacer a');
        kd(grip('c'), 'ArrowUp');
        assert.deepEqual(order, ['a', 'c', 'b']);
        assert.strictEqual(doc.activeElement, grip('c'), 'le focus suit la ligne déplacée');
        kd(grip('a'), 'ArrowUp');
        kd(grip('b'), 'ArrowDown');
        assert.deepEqual(orders, ['acb'], 'premier ↑ et dernier ↓ : rien');
        let g = grip('a');
        const ptr = (type, y) => g.dispatchEvent(new win.MouseEvent(type, { bubbles: true, button: 0, clientY: y }));
        ptr('pointerdown', 10);
        assert.ok(g.closest('[data-k]').classList.contains('is-dragging'));
        ptr('pointermove', 100);
        assert.deepEqual(orders, ['acb'], 'pendant le glissé : rien d\'enregistré');
        ptr('pointerup', 100);
        assert.deepEqual(order, ['c', 'b', 'a']);
        assert.deepEqual(orders, ['acb', 'cba']);
        g = grip('b');
        ptr('pointerdown', 40);
        ptr('pointerup', 40);
        assert.strictEqual(orders.length, 2, 'lâché à sa place : rien');
    });

    test('point9 : neuf cases dans l\'ordre du pavé, clic et set', () => {
        const { ui } = setup();
        const picks = [];
        const p9 = ui.point9({ value: 5, onPick: (n) => picks.push(n) });
        const cells = Array.from(p9.querySelectorAll('.s-point9-cell'));
        assert.deepEqual(cells.map((c) => c.getAttribute('data-cell')), ['7', '8', '9', '4', '5', '6', '1', '2', '3']);
        assert.ok(cells[4].classList.contains('is-on'), 'centre choisi au départ');
        cells[8].click();
        assert.deepEqual(picks, [3]);
        assert.ok(cells[8].classList.contains('is-on') && !cells[4].classList.contains('is-on'));
        assert.strictEqual(p9.value, 3);
        p9.set(7);
        assert.ok(cells[0].classList.contains('is-on'));
        assert.strictEqual(cells[0].title, 'Haut gauche');
    });

    test('labelSwatch et labelPicker : pastilles, ouvrir / refermer, flèches, clic dehors, un seul ouvert', () => {
        const { win, ui, doc } = setup();
        const palette = [{ index: 0, color: null, name: 'Aucune' }];
        for (let i = 1; i <= 16; i++) palette.push({ index: i, color: '#0000' + (i < 10 ? '0' : '') + i, name: 'Couleur ' + i });
        assert.ok(ui.swatch(palette, 0).classList.contains('is-none'));
        assert.ok(ui.swatch(palette, -1).classList.contains('is-keep'));
        assert.strictEqual(ui.swatch(palette, 3).style.backgroundColor, 'rgb(0, 0, 3)');
        assert.strictEqual(ui.labelName(palette, -1), 'Ne pas changer');
        const picked = [];
        const sw = ui.labelSwatch({ palette, value: 2, withName: true, title: 'Texte', onChange: (v) => picked.push(v) });
        doc.body.append(sw);
        assert.strictEqual(sw.value, 2);
        assert.strictEqual(sw.title, 'Texte : Couleur 2');
        assert.strictEqual(sw.querySelector('.s-swatch-name').textContent, 'Couleur 2');
        const picker = () => doc.querySelector('[data-role=label-picker]');
        sw.click();
        assert.ok(picker());
        assert.strictEqual(picker().querySelector('[data-label="-1"]'), null, 'sans allowKeep : pas de « Ne pas changer »');
        assert.strictEqual(doc.activeElement.getAttribute('data-label'), '2', 'focus sur la couleur courante');
        const arrow = (k) => doc.activeElement.dispatchEvent(new win.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
        arrow('ArrowDown');
        assert.strictEqual(doc.activeElement.getAttribute('data-label'), '6');
        arrow('ArrowLeft');
        assert.strictEqual(picker().querySelector('.s-picker-name').textContent, 'Couleur 5', 'nom de la couleur visée');
        sw.click();
        assert.strictEqual(picker(), null, 'second clic : refermé');
        sw.click();
        doc.body.dispatchEvent(new win.MouseEvent('pointerdown', { bubbles: true }));
        assert.strictEqual(picker(), null, 'clic dehors : refermé');
        sw.click();
        const other = ui.labelPicker({ palette, value: 0, allowKeep: true, anchor: null });
        assert.strictEqual(doc.querySelectorAll('[data-role=label-picker]').length, 1, 'un seul à la fois');
        assert.ok(picker().querySelector('[data-label="0"]').classList.contains('is-on'));
        other();
        sw.click();
        picker().querySelector('[data-label="9"]').click();
        assert.deepEqual(picked, [9]);
        assert.strictEqual(sw.value, 9);
        sw.setPalette(palette.map((p) => Object.assign({}, p, { name: p.name.toUpperCase() })));
        assert.strictEqual(sw.querySelector('.s-swatch-name').textContent, 'COULEUR 9');
    });

    test('labelSwatch : geste en un clic (appuyer, glisser, relâcher sur une couleur), simple clic, relâcher ailleurs', () => {
        const { win, ui, doc } = setup();
        const palette = [{ index: 0, color: null, name: 'Aucune' }];
        for (let i = 1; i <= 16; i++) palette.push({ index: i, color: '#101010', name: 'Couleur ' + i });
        const picked = [];
        const sw = ui.labelSwatch({ palette, value: 2, onChange: (v) => picked.push(v) });
        doc.body.append(sw);
        const ptr = (type, target) => {
            const e = new win.MouseEvent(type, { bubbles: true, cancelable: true, button: 0 });
            target.dispatchEvent(e);
            return e;
        };
        const picker = () => doc.querySelector('[data-role=label-picker]');
        const down = ptr('pointerdown', sw);
        assert.ok(picker(), 'bouton enfoncé : couleurs ouvertes');
        assert.strictEqual(down.defaultPrevented, true);
        ptr('pointerup', picker().querySelector('[data-label="7"]'));
        assert.deepEqual(picked, [7], 'relâché sur une couleur : choisie');
        assert.strictEqual(picker(), null);
        ptr('pointerdown', sw);
        ptr('pointerup', sw);
        sw.dispatchEvent(new win.MouseEvent('click', { bubbles: true, detail: 1 }));
        assert.ok(picker(), 'simple clic : reste ouvert, le clic souris qui suit ne le referme pas');
        picker().querySelector('[data-label="3"]').click();
        assert.deepEqual(picked, [7, 3], 'puis clic sur une couleur');
        ptr('pointerdown', sw);
        ptr('pointerup', doc.body);
        assert.strictEqual(picker(), null, 'relâché ailleurs : refermé sans choix');
        assert.deepEqual(picked, [7, 3]);
        sw.disabled = true;
        ptr('pointerdown', sw);
        assert.strictEqual(picker(), null, 'désactivé : rien');
    });

    test('toolHeader : aide puis « Ouvrir dans un panneau » au picto fenêtre', () => {
        const { ui } = setup();
        const head = ui.toolHeader({ title: 'X', onHelp() {}, onOpenStandalone() {} });
        assert.deepEqual(Array.from(head.querySelectorAll('.s-icon-btn')).map((b) => b.getAttribute('data-role')), ['help', 'open-standalone']);
        assert.strictEqual(head.querySelector('[data-role=open-standalone] rect').getAttribute('height'), '9', 'fenêtre et barre de titre');
    });

    test('checkList : lignes à cocher, pastille, cochées renvoyées dans l\'ordre, Tout / Rien, onChange, vide', () => {
        const { ui, doc } = setup();
        const seen = [];
        const list = ui.checkList({ role: 'psd-list', emptyText: 'Aucun PSD', onChange: (keys) => seen.push(keys) });
        doc.body.append(list);   // jsdom ne notifie une case que dans le document
        assert.strictEqual(list.getAttribute('data-role'), 'psd-list');
        assert.strictEqual(list.querySelector('.s-empty').textContent, 'Aucun PSD', 'vide avant les lignes');
        assert.deepEqual(list.checked(), []);
        list.setRows([
            { key: 'a.psd', name: 'a.psd', checked: true, title: 'C:/a.psd' },
            { key: 'b.psd', name: '<i>b.psd</i>', pill: 'déjà importé', tone: 'done', checked: false },
            { key: 'c.psd', name: 'c.psd', checked: true },
        ]);
        const rows = Array.from(list.querySelectorAll('.s-check-row'));
        assert.strictEqual(rows.length, 3);
        assert.strictEqual(rows[0].tagName, 'LABEL', 'ligne entière cliquable');
        assert.strictEqual(rows[0].title, 'C:/a.psd');
        assert.strictEqual(rows[1].querySelector('.s-row-name').textContent, '<i>b.psd</i>');
        assert.strictEqual(rows[1].querySelector('i'), null);
        assert.strictEqual(rows[1].querySelector('.s-pill').textContent, 'déjà importé');
        assert.ok(rows[1].querySelector('.s-pill').classList.contains('is-done'));
        assert.strictEqual(rows[0].querySelector('.s-pill'), null, 'pas de pastille sans texte');
        assert.deepEqual(rows.map((r) => r.querySelector('input').checked), [true, false, true]);
        assert.deepEqual(rows.map((r) => r.getAttribute('data-key')), ['a.psd', 'b.psd', 'c.psd']);
        assert.deepEqual(list.checked(), ['a.psd', 'c.psd']);
        assert.deepEqual(seen, [], 'setRows ne notifie pas');
        rows[1].querySelector('input').click();
        assert.deepEqual(seen, [['a.psd', 'b.psd', 'c.psd']]);
        rows[0].querySelector('input').click();
        assert.deepEqual(list.checked(), ['b.psd', 'c.psd']);
        assert.deepEqual(seen[1], ['b.psd', 'c.psd']);
        list.setAll(false);
        assert.deepEqual(list.checked(), []);
        assert.deepEqual(seen[2], []);
        list.setAll(true);
        assert.deepEqual(list.checked(), ['a.psd', 'b.psd', 'c.psd']);
        assert.deepEqual(seen[3], ['a.psd', 'b.psd', 'c.psd']);
        list.setRows([]);
        assert.strictEqual(list.querySelector('.s-empty').textContent, 'Aucun PSD');
        assert.deepEqual(list.checked(), []);
        assert.strictEqual(ui.checkList({}).querySelector('.s-empty').textContent, 'Rien à afficher');
    });

    test('checkList : un intitulé de groupe n\'a pas de case et ne compte pas, Tout / Rien l\'ignorent', () => {
        const { ui } = setup();
        const seen = [];
        const list = ui.checkList({ role: 'g', allLabel: 'Tous', onChange: (keys) => seen.push(keys) });
        list.setRows([
            { key: 'a', name: 'a.psd', checked: true },
            { heading: 'VIDEO_A', title: 'tout le chemin' },
            { key: 'b', name: 'b.psd', checked: false },
            { heading: 'VIDEO_A/V2' },
            { key: 'c', name: 'c.psd', checked: true },
        ]);
        const heads = Array.from(list.querySelectorAll('[data-role=check-group]'));
        assert.deepEqual(heads.map((e) => e.textContent), ['VIDEO_A', 'VIDEO_A/V2']);
        assert.strictEqual(heads[0].title, 'tout le chemin');
        assert.strictEqual(heads[1].title, 'VIDEO_A/V2', 'sans title : le texte');
        assert.strictEqual(heads[0].querySelector('input'), null);
        assert.deepEqual(list.checked(), ['a', 'c']);
        assert.strictEqual(list.querySelector('.s-check-count').textContent, '2 / 3');
        list.setAll(true);
        assert.deepEqual(list.checked(), ['a', 'b', 'c']);
        assert.strictEqual(list.querySelectorAll('.s-check-row:not(.is-all)').length, 3);
        assert.deepEqual(list.children.length, 6, 'tout, 3 lignes, 2 intitulés dans l\'ordre donné');
        assert.deepEqual(Array.from(list.children).map((e) => e.className.split(' ')[0]), ['s-check-row', 's-check-row', 's-check-group', 's-check-row', 's-check-group', 's-check-row']);
    });

    test('textField : valeur, onCommit à la validation (change) seulement, set() sans onCommit, Échap rend la valeur d\'avant', () => {
        const { ui, win } = setup();
        const got = [];
        const f = ui.textField({ role: 'champ', value: 'départ', placeholder: 'ex.', label: 'Chemin', onCommit: (v) => got.push(v) });
        assert.strictEqual(f.getAttribute('data-role'), 'champ');
        assert.strictEqual(f.value, 'départ');
        assert.strictEqual(f.input.getAttribute('aria-label'), 'Chemin');
        assert.strictEqual(f.input.placeholder, 'ex.');
        f.input.value = 'a/b';
        f.input.dispatchEvent(new win.Event('input', { bubbles: true }));
        assert.deepEqual(got, [], 'rien tant que la saisie n\'est pas validée');
        f.input.dispatchEvent(new win.Event('change', { bubbles: true }));
        assert.deepEqual(got, ['a/b']);
        f.set('autre');
        assert.strictEqual(f.value, 'autre');
        assert.deepEqual(got, ['a/b'], 'set ne valide pas');
        f.input.value = 'brouillon';
        f.input.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        assert.strictEqual(f.value, 'autre');
        assert.strictEqual(ui.textField({}).value, '', 'sans valeur : vide');
    });
};
