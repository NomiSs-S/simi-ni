/*
 * Simi-ni : composants de la charte (docs/CHARTE-GRAPHIQUE.md § 6).
 * Chaque fonction crée et renvoie un élément DOM, enrichi de quelques méthodes.
 */
(function (global) {
    'use strict';

    const SIMINI = global.SIMINI;
    const ui = SIMINI.ui;
    const h = ui.h;

    /** Titre de section en petites majuscules, compteur facultatif à droite. */
    ui.sectionTitle = function (label, opts) {
        const counter = (opts && opts.counter) ? h('span', { class: 's-counter' }) : null;
        const el = h('div', { class: 's-section' }, h('span', { class: 's-section-label', text: label }), counter);
        el.counter = counter;
        return el;
    };

    /** En-tête d'outil : titre, aide, « Ouvrir dans un panneau » (facultatif, picto fenêtre). */
    ui.toolHeader = function ({ title, onHelp, onOpenStandalone }) {
        const actions = h('div', { class: 's-header-actions' });
        actions.append(h('button', {
            class: 's-icon-btn', type: 'button', title: 'Aide', 'aria-label': 'Aide', 'data-role': 'help', onclick: onHelp,
        }, ui.icon('aide')));
        if (onOpenStandalone) {
            actions.append(h('button', {
                class: 's-icon-btn', type: 'button', title: 'Ouvrir dans un panneau',
                'aria-label': 'Ouvrir dans un panneau', 'data-role': 'open-standalone', onclick: onOpenStandalone,
            }, ui.icon('panneau')));
        }
        return h('div', { class: 's-header' }, h('span', { class: 's-title', text: title }), actions);
    };

    /** Bouton secondaire (32 px, pleine largeur). */
    ui.button = function ({ label, onClick, role }) {
        return h('button', { class: 's-btn', type: 'button', 'data-role': role, onclick: onClick, text: label || '' });
    };

    /** Bouton principal (40 px, bleu). Un seul par outil. */
    ui.primaryButton = function ({ label, onClick, role }) {
        const b = h('button', { class: 's-btn s-btn-primary', type: 'button', 'data-role': role || 'primary', onclick: onClick, text: label || '' });
        b.set = function ({ label: text, enabled }) {
            if (text !== undefined) b.textContent = text;
            if (enabled !== undefined) b.disabled = !enabled;
        };
        return b;
    };

    /** Carte cliquable (56 px) : vide = invitation à agir, remplie = objet courant
     *  (avec, s'il y en a une, sa couleur d'étiquette en carré devant le titre). */
    ui.card = function ({ onClick, role, icon: iconName, emptyIcon, tip, emptyTip }) {
        const icon = h('span', { class: 's-card-icon' });
        const swatch = h('span', { class: 's-card-swatch', hidden: true });
        const title = h('span', { class: 's-card-title' });
        const sub = h('span', { class: 's-card-sub' });
        const el = h('button', { class: 's-card', type: 'button', 'data-role': role || 'card', onclick: onClick },
            icon, swatch, h('span', { class: 's-card-text' }, title, sub));
        el.set = function ({ title: t, subtitle, empty, color }) {
            title.textContent = t || '';
            sub.textContent = subtitle || '';
            swatch.hidden = !!empty || !color;
            swatch.style.backgroundColor = (!empty && color) ? color : '';
            el.classList.toggle('is-empty', !!empty);
            icon.replaceChildren(ui.icon(empty ? (emptyIcon || 'cibler') : (iconName || 'rafraichir'), empty ? 20 : 16));
            const t2 = empty ? (emptyTip || 'Prendre le calque sélectionné dans la timeline') : (tip || 'Reprendre la sélection');
            el.title = typeof t2 === 'function' ? t2() : t2;
        };
        return el;
    };

    /** Bandeau ambre ; absent (hidden) quand il n'a rien à dire. */
    ui.banner = function (opts) {
        const text = h('span', { class: 's-banner-text' });
        const el = h('div', { class: 's-banner', 'data-role': (opts && opts.role) || 'banner', hidden: true },
            ui.icon('delier', 14), text);
        el.set = function (t) {
            text.textContent = t || '';
            el.hidden = !t;
        };
        return el;
    };

    /** Sélecteur segmenté (2 à 4 choix courts). Un choix : texte, ou { label, count?, icon?, title? } ;
     *  avec icon, le segment montre le picto seul (label en infobulle et pour les lecteurs d'écran). */
    ui.segmented = function ({ labels, onChange, role }) {
        const el = h('div', { class: 's-seg', role: 'tablist', 'data-role': role || 'segmented' });
        const buttons = labels.map((label, i) => h('button', {
            class: 's-seg-btn', type: 'button', role: 'tab', 'data-index': i,
            onclick: () => { el.select(i); if (onChange) onChange(i); },
        }));
        el.append(...buttons);
        el.selected = 0;
        el.setLabels = function (items) {
            items.forEach((item, i) => {
                const b = buttons[i];
                if (!b) return;
                const label = typeof item === 'string' ? item : item.label;
                b.title = (typeof item !== 'string' && item.title) || label;
                if (typeof item !== 'string' && item.icon) {
                    b.replaceChildren(ui.icon(item.icon, 16));
                    b.setAttribute('aria-label', label);
                    b.setAttribute('data-icon', item.icon);
                    return;
                }
                b.replaceChildren(h('span', { class: 's-seg-label', text: label }));   // span : points de suspension si étroit
                if (typeof item !== 'string' && item.count !== undefined && item.count !== null) {
                    b.append(h('span', { class: 's-seg-count', text: String(item.count) }));
                }
            });
        };
        el.select = function (i) {
            el.selected = i;
            buttons.forEach((b, k) => {
                b.classList.toggle('is-on', k === i);
                b.setAttribute('aria-selected', String(k === i));
            });
        };
        el.setLabels(labels);
        el.select(0);
        return el;
    };

    /** Champ de recherche (30 px) : loupe, texte, croix pour vider (Échap vide aussi).
     *  onInput(texte) à chaque frappe. el.value, el.clear(). */
    ui.searchField = function ({ placeholder, onInput, role }) {
        const input = h('input', { class: 's-search-input', type: 'search', placeholder: placeholder || 'Chercher', 'aria-label': placeholder || 'Chercher', spellcheck: 'false' });
        const clear = h('button', { class: 's-search-clear', type: 'button', title: 'Vider', 'aria-label': 'Vider la recherche', hidden: true }, ui.icon('fermer', 12));
        const el = h('div', { class: 's-search', 'data-role': role || 'search' }, ui.icon('chercher', 14), input, clear);
        const changed = () => { clear.hidden = !input.value; if (onInput) onInput(input.value); };
        input.addEventListener('input', changed);
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && input.value) { e.preventDefault(); e.stopPropagation(); el.clear(); }
        });
        clear.addEventListener('click', () => { el.clear(); input.focus(); });
        el.clear = () => { input.value = ''; changed(); };
        el.input = input;
        Object.defineProperty(el, 'value', { get: () => input.value });
        return el;
    };

    /** Champ de texte (30 px, pleine largeur) pour une valeur courte (un chemin…). onCommit(texte) quand
     *  la saisie est validée (Entrée, ou sortie du champ après une modification) ; Échap rend la valeur d'avant.
     *  el.input, el.value, el.set(texte) (sans appeler onCommit). */
    ui.textField = function ({ value, placeholder, onCommit, role, label }) {
        const input = h('input', { class: 's-field-input', type: 'text', placeholder: placeholder || '', 'aria-label': label || placeholder || 'Texte', spellcheck: 'false', autocomplete: 'off' });
        const el = h('div', { class: 's-field', 'data-role': role || 'text-field' }, input);
        let kept = '';
        el.set = (text) => { kept = String(text === undefined || text === null ? '' : text); input.value = kept; };
        input.addEventListener('change', () => { if (onCommit) onCommit(input.value); });
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && input.value !== kept) { e.preventDefault(); e.stopPropagation(); input.value = kept; }
        });
        el.input = input;
        Object.defineProperty(el, 'value', { get: () => input.value });
        el.set(value);
        return el;
    };

    /** Menu déroulant (30 px, pleine largeur) : options [{ value, label }].
     *  onChange(value) au choix. el.setOptions(options, value), el.value. */
    ui.select = function ({ options, value, onChange, role, label }) {
        const el = h('select', { class: 's-select', 'data-role': role || 'select', 'aria-label': label || '' });
        el.addEventListener('change', () => { if (onChange) onChange(el.value); });
        el.setOptions = function (opts, current) {
            el.replaceChildren(...opts.map((o) => h('option', { value: o.value, text: o.label })));
            if (current !== undefined) el.value = current;
            if (el.selectedIndex < 0 && opts.length) el.selectedIndex = 0;
        };
        el.setOptions(options || [], value);
        return el;
    };

    /** Liste à lignes de 32 px, chaque ligne entièrement cliquable. */
    ui.rowList = function ({ onRow, emptyText, role }) {
        const el = h('div', { class: 's-rows', 'data-role': role || 'rows' });
        el.setRows = function (rows) {
            el.replaceChildren();
            if (rows.length === 0) {
                el.append(h('div', { class: 's-empty', text: emptyText || 'Rien à afficher' }));
                return;
            }
            rows.forEach((row, i) => {
                const tone = row.tone ? ' is-' + row.tone : '';
                el.append(h('button', {
                    class: 's-row', type: 'button', 'data-key': row.key, title: row.title,
                    onclick: () => { if (onRow) onRow(row, i); },
                },
                h('span', { class: 's-row-icon' + tone }, ui.icon(row.icon, 14)),
                h('span', { class: 's-row-name', text: row.name }),
                h('span', { class: 's-pill' + tone, text: row.pill }),
                h('span', { class: 's-row-action' + tone, text: row.action })));
            });
        };
        return el;
    };

    /** Liste à cocher (lignes de 32 px, toute la ligne bascule la case). rows : [{ key, name, pill,
     *  tone, checked, title }] ; pill (facultative) en pastille à droite. onChange(clés cochées) quand
     *  une case change (à la main ou par setAll), pas à setRows. el.setRows(rows, vide?) : vide remplace
     *  emptyText pour cette liste-là. el.checked() : clés cochées, dans l'ordre des lignes ;
     *  el.setAll(bool) : tout cocher / décocher. allLabel (facultatif) : une ligne « tout » en tête, case à
     *  trois états et compte « cochés / total ». Une ligne { heading: 'texte' } est un intitulé de groupe,
     *  sans case, qui ne compte pas. */
    ui.checkList = function ({ onChange, emptyText, role, allLabel }) {
        const el = h('div', { class: 's-rows', 'data-role': role || 'check-list' });
        const boxes = () => Array.from(el.querySelectorAll('.s-check-row:not(.is-all) input'));
        el.checked = () => boxes().filter((b) => b.checked).map((b) => b.closest('.s-check-row').getAttribute('data-key'));
        // Case « tout » (allLabel) au-dessus des lignes : cochée, vide ou à moitié, avec le compte « 2 / 5 ».
        let all = null, allCount = null;
        const syncAll = () => {
            if (!all) return;
            const n = boxes().length, k = boxes().filter((b) => b.checked).length;
            all.checked = n > 0 && k === n;
            all.indeterminate = k > 0 && k < n;
            allCount.textContent = k + ' / ' + n;
        };
        const changed = () => { syncAll(); if (onChange) onChange(el.checked()); };
        el.setRows = function (rows, empty) {
            el.replaceChildren();
            all = null;
            if (rows.length === 0) {
                el.append(h('div', { class: 's-empty', text: empty || emptyText || 'Rien à afficher' }));
                return;
            }
            if (allLabel) {
                all = h('input', { type: 'checkbox', 'aria-label': allLabel, onchange: () => el.setAll(all.checked) });
                allCount = h('span', { class: 's-check-count' });
                el.append(h('label', { class: 's-check-row is-all', 'data-role': 'check-all' }, all,
                    h('span', { class: 's-row-name', text: allLabel }), allCount));
            }
            for (const row of rows) {
                if (row.heading !== undefined) {
                    el.append(h('div', { class: 's-check-group', 'data-role': 'check-group', title: row.title || row.heading, text: row.heading }));
                    continue;
                }
                const box = h('input', { type: 'checkbox', 'aria-label': row.name, onchange: changed });
                box.checked = !!row.checked;
                el.append(h('label', { class: 's-check-row', 'data-key': row.key, title: row.title },
                    box,
                    h('span', { class: 's-row-name', text: row.name }),
                    row.pill ? h('span', { class: 's-pill' + (row.tone ? ' is-' + row.tone : ''), text: row.pill }) : null));
            }
            syncAll();
        };
        el.setAll = function (on) {
            boxes().forEach((b) => { b.checked = !!on; });
            changed();
        };
        el.setRows([]);
        return el;
    };

    /** Ligne de statut : pastille, message, texte à droite. Niveaux info / ok / warn / error. */
    ui.statusLine = function (opts) {
        const text = h('span', { class: 's-status-text' });
        const right = (opts && opts.right) ? h('span', { class: 's-status-right', text: opts.right }) : null;
        const el = h('div', { class: 's-status', 'data-role': (opts && opts.role) || 'status' },
            h('span', { class: 's-dot' }), text, right);
        el.set = function (message, level) {
            const lv = ['info', 'ok', 'warn', 'error'].includes(level) ? level : 'info';
            el.text = message || '';
            el.level = lv;
            text.textContent = el.text;
            text.title = el.text;
            el.setAttribute('data-level', lv);
        };
        el.set('', 'info');
        return el;
    };

    /** Fenêtre de dialogue de la charte (remplace alert et confirm). Résout la promesse à la
     *  fermeture : true par OK (ou Entrée), false par Annuler, Échap ou clic dehors.
     *  cancelLabel : ajoute le bouton Annuler (confirmation). */
    ui.dialog = function ({ title, message, items, okLabel, cancelLabel }) {
        const doc = global.document;
        return new Promise((resolve) => {
            let backdrop = null;
            const onKey = (e) => {
                if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); close(e.key === 'Enter' || !cancelLabel); }
            };
            function close(result) {
                if (!backdrop) return;
                backdrop.remove();
                backdrop = null;
                doc.removeEventListener('keydown', onKey);
                resolve(result === true);
            }
            const ok = h('button', { class: 's-btn s-btn-primary', type: 'button', 'data-role': 'dialog-ok', onclick: () => close(true), text: okLabel || 'OK' });
            const cancel = cancelLabel ? h('button', { class: 's-btn', type: 'button', 'data-role': 'dialog-cancel', onclick: () => close(false), text: cancelLabel }) : null;
            const box = h('div', { class: 's-dialog', role: 'dialog', 'aria-modal': 'true', 'data-role': 'dialog' },
                h('div', { class: 's-dialog-title', text: title || '' }),
                message ? h('div', { class: 's-dialog-msg', text: message }) : null,
                (items && items.length) ? h('ul', { class: 's-dialog-list' }, items.map((it) => h('li', { text: it }))) : null,
                h('div', { class: 's-dialog-actions' }, cancel, ok));
            backdrop = h('div', { class: 's-dialog-backdrop', onclick: (e) => { if (e.target === backdrop) close(!cancelLabel); } }, box);
            doc.body.append(backdrop);
            doc.addEventListener('keydown', onKey);
            ok.focus();
        });
    };

    /** Aide d'un outil, en fiches lisibles d'un coup d'œil : en-tête (picto de l'outil, nom,
     *  version), une phrase d'introduction, puis des groupes de fiches. Une fiche :
     *    { icon | ease ('in' | 'out' | 'both') | step (numéro), name, text?, keys?: [{ k: [touches…], t }] }
     *  footer : une ligne en bas. Échap, Entrée, clic dehors ou « Compris » ferment ;
     *  la promesse est résolue à la fermeture. */
    ui.helpDialog = function ({ title, version, icon, intro, groups, footer }) {
        const doc = global.document;
        return new Promise((resolve) => {
            let backdrop = null;
            const onKey = (e) => {
                if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); close(); }
            };
            function close() {
                if (!backdrop) return;
                backdrop.remove();
                backdrop = null;
                doc.removeEventListener('keydown', onKey, true);
                resolve();
            }
            const visual = (it) => {
                if (it.step !== undefined) return h('span', { class: 's-help-icon is-step', text: String(it.step) });
                return h('span', { class: 's-help-icon' }, it.ease ? ui.easeKey(it.ease, 16) : ui.icon(it.icon || 'aide', 16));
            };
            const combo = (keys) => keys.map((k, i) => [i ? h('span', { class: 's-help-plus', text: '+' }) : null, h('kbd', { class: 's-kbd', text: k })]);
            const card = (it) => h('div', { class: 's-help-item', 'data-role': 'help-item' }, visual(it),
                h('div', { class: 's-help-copy' },
                    h('div', { class: 's-help-name', text: it.name }),
                    it.text ? h('div', { class: 's-help-text', text: it.text }) : null,
                    (it.keys && it.keys.length) ? h('div', { class: 's-help-keys' },
                        it.keys.map((tip) => h('span', { class: 's-help-key' }, combo(tip.k), h('span', { class: 's-help-key-text', text: tip.t })))) : null));
            const ok = h('button', { class: 's-btn s-btn-primary s-help-ok', type: 'button', 'data-role': 'help-ok', onclick: close, text: 'Compris' });
            const box = h('div', { class: 's-dialog s-help', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Aide ' + (title || ''), 'data-role': 'help-dialog' },
                h('div', { class: 's-help-head' },
                    h('span', { class: 's-help-badge' }, ui.icon(icon || 'aide', 18)),
                    h('span', { class: 's-help-title', text: title || '' }),
                    version ? h('span', { class: 's-help-version', text: 'v' + version }) : null),
                h('div', { class: 's-help-body' },
                    intro ? h('p', { class: 's-help-intro', text: intro }) : null,
                    (groups || []).map((g) => h('section', { class: 's-help-group' },
                        g.title ? h('div', { class: 's-section s-help-group-title', text: g.title }) : null,
                        (g.items || []).map(card)))),
                h('div', { class: 's-help-foot' },
                    footer ? h('span', { class: 's-help-foot-text', text: footer }) : h('span'), ok));
            backdrop = h('div', { class: 's-dialog-backdrop s-help-backdrop', onclick: (e) => { if (e.target === backdrop) close(); } }, box);
            doc.body.append(backdrop);
            doc.addEventListener('keydown', onKey, true);
            ok.focus();
        });
    };

    /** Délai d'un double-clic : un clic simple sur une barre n'est validé qu'après. */
    ui.DOUBLE_CLICK_MS = 350;

    /** Barre de valeur (30 px) : libellé et valeur dedans ; glisser n'importe où (clic =
     *  saut, Maj = précision), molette ±step (Maj ×10), flèches ±step (Maj ×10),
     *  double-clic = saisie au clavier, Alt + clic = valeur par défaut.
     *  onInput pendant le geste, onChange au relâchement, à la molette, au clavier et à la saisie ;
     *  un clic sans glisser n'est validé qu'après ui.DOUBLE_CLICK_MS (un double-clic l'annule).
     *  integer : valeurs entières (sinon au dixième).
     *  snap : glisser, molette et flèches par multiples de snap ; Maj = à l'unité ; saisie libre. */
    ui.valueBar = function ({ label, min, max, step, unit, value, defaultValue, onInput, onChange, role, integer, snap }) {
        const lo = (min === undefined) ? 0 : min;
        const hi = (max === undefined) ? 100 : max;
        const inc = step || 1;
        const grid = snap > 0 ? snap : 0;
        const base = (defaultValue === undefined) ? lo : defaultValue;
        const fill = h('span', { class: 's-bar-fill' });
        const mark = h('span', { class: 's-bar-mark' });
        const lab = h('span', { class: 's-bar-label', text: label || '' });
        const val = h('span', { class: 's-bar-value' });
        const input = h('input', { class: 's-bar-input', type: 'text', inputmode: 'decimal', hidden: true, 'aria-label': label || '' });
        const el = h('div', {
            class: 's-bar', role: 'slider', tabindex: '0', 'data-role': role || 'value-bar',
            'aria-label': label || '', 'aria-valuemin': String(lo), 'aria-valuemax': String(hi),
        }, fill, mark, lab, val, input);
        let current = clamp(value === undefined ? base : value);

        function clamp(v) {
            v = integer ? Math.round(Number(v)) : Math.round(Number(v) * 10) / 10;
            if (isNaN(v)) v = base;
            return Math.min(hi, Math.max(lo, v));
        }
        function render() {
            const pct = hi > lo ? (current - lo) / (hi - lo) * 100 : 0;
            fill.style.width = pct + '%';
            mark.style.left = pct + '%';
            val.textContent = current + (unit || '');
            el.setAttribute('aria-valuenow', String(current));
        }
        /** fire : 'input' (geste en cours), 'change' (valeur finale), 'changed' (seulement si différente), null. */
        function set(v, fire) {
            const next = clamp(v);
            const changed = next !== current;
            current = next;
            render();
            if (fire === 'input' && onInput) onInput(current);
            if ((fire === 'change' || (fire === 'changed' && changed)) && onChange) onChange(current);
        }
        function valueAt(clientX) {
            const r = el.getBoundingClientRect();
            const t = r.width ? (clientX - r.left) / r.width : 0;
            return lo + Math.min(1, Math.max(0, t)) * (hi - lo);
        }

        /** Valeur de position, au multiple de snap le plus proche si la barre en a un. */
        const snapped = (v) => (grid ? Math.round(v / grid) * grid : v);
        /** Un cran (dir = ±1) : multiple de snap suivant (Maj : à l'unité), sinon ±step (Maj ×10). */
        function notch(dir, shift) {
            if (!grid) return current + dir * inc * (shift ? 10 : 1);
            if (shift) return current + dir;
            return dir > 0 ? Math.floor(current / grid) * grid + grid : Math.ceil(current / grid) * grid - grid;
        }

        // Événements souris, suivis sur le document : sur Mac, le CEF d'After Effects ne livre pas
        // pointerdown à la barre (le clic ne faisait rien, la molette marchait).
        const doc = el.ownerDocument || document;
        let drag = null;      // { x, from, lastRaw, fine, moved }
        let pending = null;   // { timer, from } : clic simple en attente de validation
        el.addEventListener('mousedown', (e) => {
            if (e.button !== 0 || !input.hidden) return;
            e.preventDefault();   // pas de sélection de texte pendant le glissé…
            el.focus();           // …mais le focus, comme un clic normal (flèches ensuite)
            // Deuxième clic d'un double-clic : on garde la valeur d'avant le premier.
            const from = pending ? pending.from : current;
            if (pending) { clearTimeout(pending.timer); pending = null; }
            if (e.altKey) { set(base, 'change'); return; }
            const raw = valueAt(e.clientX);
            drag = { x: e.clientX, from, lastRaw: raw, fine: null, moved: false };
            doc.addEventListener('mousemove', onMove, true);
            doc.addEventListener('mouseup', endDrag, true);
            el.classList.add('is-dragging');
            set(e.shiftKey ? raw : snapped(raw), 'input');
        });
        function onMove(e) {
            if (!drag) return;
            const raw = valueAt(e.clientX);
            if (Math.abs(e.clientX - drag.x) > 3) drag.moved = true;
            if (e.shiftKey) {
                // Précision : un dixième du déplacement, cumulé (sinon l'arrondi à l'unité le mangerait).
                drag.fine = (drag.fine === null ? current : drag.fine) + (raw - drag.lastRaw) * 0.1;
                set(drag.fine, 'input');
            } else {
                drag.fine = null;
                set(snapped(raw), 'input');
            }
            drag.lastRaw = raw;
        }
        function endDrag() {
            doc.removeEventListener('mousemove', onMove, true);
            doc.removeEventListener('mouseup', endDrag, true);
            if (!drag) return;
            const d = drag;
            drag = null;
            el.classList.remove('is-dragging');
            if (d.moved) { set(current, 'change'); return; }
            const timer = setTimeout(() => { pending = null; set(current, 'change'); }, ui.DOUBLE_CLICK_MS);
            pending = { timer, from: d.from };
        }
        el.addEventListener('wheel', (e) => {
            if (!input.hidden) return;
            e.preventDefault();
            set(notch(e.deltaY < 0 ? 1 : -1, e.shiftKey), 'changed');
        }, { passive: false });
        el.addEventListener('keydown', (e) => {
            if (!input.hidden) return;
            if (e.key === 'ArrowUp' || e.key === 'ArrowRight') { e.preventDefault(); set(notch(1, e.shiftKey), 'changed'); }
            else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') { e.preventDefault(); set(notch(-1, e.shiftKey), 'changed'); }
        });
        el.addEventListener('dblclick', () => {
            // Le clic qui précède n'est pas validé : la saisie part de la valeur d'avant.
            if (pending) { clearTimeout(pending.timer); set(pending.from, null); pending = null; }
            input.value = String(current);
            input.hidden = false;
            lab.hidden = true;
            val.hidden = true;
            input.focus();
            input.select();
        });
        function closeEdit(commit) {
            if (input.hidden) return;
            input.hidden = true;
            lab.hidden = false;
            val.hidden = false;
            if (commit) {
                const n = parseFloat(String(input.value).replace(',', '.'));
                if (!isNaN(n)) set(n, 'change');
            }
            el.focus();
        }
        input.addEventListener('keydown', (e) => {
            e.stopPropagation();   // Entrée et Échap restent dans le champ (pas de bouton principal, pas de dialogue)
            if (e.key === 'Enter') { e.preventDefault(); closeEdit(true); }
            else if (e.key === 'Escape') { e.preventDefault(); closeEdit(false); }
        });
        input.addEventListener('blur', () => closeEdit(true));

        el.set = (v) => set(v, null);
        Object.defineProperty(el, 'value', { get: () => current });
        render();
        return el;
    };

    /** Poignée pour réordonner les lignes d'une liste : glisser (la ligne suit le pointeur,
     *  ordre rendu au relâchement) ou ↑ ↓ au clavier. Les lignes sont les enfants de list qui
     *  portent l'attribut attr (leur clé) ; onOrder(clés dans le nouvel ordre) n'est appelé que
     *  si l'ordre change : à l'appelant d'enregistrer et de redessiner (le focus revient ensuite
     *  sur la poignée de la ligne déplacée). */
    ui.orderGrip = function ({ list, attr, label, title, disabled, onOrder }) {
        const grip = h('button', {
            class: 's-grip', type: 'button', 'data-role': 'order-grip', disabled: !!disabled,
            title: title || 'Glisser pour déplacer (↑ ↓ au clavier)', 'aria-label': label || 'Déplacer',
        }, ui.icon('poignee', 16));
        const rows = () => Array.from(list.children).filter((r) => r.hasAttribute(attr));
        const keysOf = (rs) => rs.map((r) => r.getAttribute(attr));
        const rowOf = () => rows().find((r) => r.contains(grip));

        grip.addEventListener('keydown', (e) => {
            const dir = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
            const rs = rows();
            const i = rs.indexOf(rowOf());
            if (!dir || i < 0 || i + dir < 0 || i + dir >= rs.length) return;
            e.preventDefault();
            onOrder(SIMINI.moveItem(keysOf(rs), i, i + dir));
            const again = rows()[i + dir];
            const g = again && again.querySelector('[data-role=order-grip]');
            if (g) g.focus();
        });

        grip.addEventListener('pointerdown', (e) => {
            const row = rowOf();
            if (e.button !== 0 || grip.disabled || !row) return;
            const before = keysOf(rows());
            row.classList.add('is-dragging');
            if (grip.setPointerCapture) { try { grip.setPointerCapture(e.pointerId); } catch (err) { /* hors navigateur */ } }
            const move = (ev) => {
                const others = rows().filter((r) => r !== row);
                const next = others.find((r) => { const b = r.getBoundingClientRect(); return ev.clientY < b.top + b.height / 2; });
                if (next) { if (row.nextSibling !== next) list.insertBefore(row, next); }
                else {
                    const last = others[others.length - 1];
                    if (last && row.previousSibling !== last) last.after(row);
                }
            };
            const end = () => {
                grip.removeEventListener('pointermove', move);
                grip.removeEventListener('pointerup', end);
                grip.removeEventListener('pointercancel', end);
                row.classList.remove('is-dragging');
                const after = keysOf(rows());
                if (after.join('\n') !== before.join('\n')) onOrder(after);
            };
            grip.addEventListener('pointermove', move);
            grip.addEventListener('pointerup', end);
            grip.addEventListener('pointercancel', end);
        });
        return grip;
    };

    const SVG_NS = 'http://www.w3.org/2000/svg';
    // Les modes parlent du mouvement : « entrée » (in) = il part de la keyframe, donc son
    // côté droit (sortant) est lissé ; « sortie » (out) = il arrive sur la keyframe, côté gauche.
    const EASE_FILLS = {
        in:   'M8 2.5l5.5 5.5L8 13.5z',           // moitié droite : le mouvement part d'ici
        out:  'M8 2.5L2.5 8 8 13.5z',            // moitié gauche : le mouvement arrive ici
        both: 'M8 2.5l5.5 5.5L8 13.5 2.5 8z',
    };

    /** Picto de keyframe (16) pour le lissage : contour du losange, moitié lissée remplie
     *  (in = droite, out = gauche, both = entier), comme l'icône de la keyframe obtenue
     *  dans After Effects. Couleur = currentColor. */
    ui.easeKey = function (mode, size) {
        const doc = global.document;
        const px = String(size || 16);
        const node = (tag, attrs) => {
            const n = doc.createElementNS(SVG_NS, tag);
            for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
            return n;
        };
        const svg = node('svg', { class: 's-icon s-ease-key', width: px, height: px, viewBox: '0 0 16 16', 'aria-hidden': 'true', 'data-mode': mode });
        svg.append(
            node('path', { class: 's-ease-key-fill', d: EASE_FILLS[mode] || EASE_FILLS.both, fill: 'currentColor' }),
            node('path', { d: 'M8 2.5l5.5 5.5L8 13.5 2.5 8z', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.5', 'stroke-linejoin': 'round' }));
        return svg;
    };

    const POINT9_TITLES = { 7: 'Haut gauche', 8: 'Haut centre', 9: 'Haut droite', 4: 'Milieu gauche', 5: 'Centre',
        6: 'Milieu droite', 1: 'Bas gauche', 2: 'Bas centre', 3: 'Bas droite' };

    /** Carré 3 × 3 de positions (108 × 108) : neuf cases cliquables numérotées comme le
     *  pavé numérique (7 8 9 en haut). onPick(cell) au clic ; el.set(cell) ; el.value. */
    ui.point9 = function ({ value, onPick, role }) {
        const el = h('div', { class: 's-point9', role: 'group', 'data-role': role || 'point9', 'aria-label': 'Point d\'ancrage' });
        const cells = {};
        for (const n of [7, 8, 9, 4, 5, 6, 1, 2, 3]) {
            cells[n] = h('button', {
                class: 's-point9-cell', type: 'button', 'data-cell': String(n), title: POINT9_TITLES[n],
                onclick: () => { el.set(n); if (onPick) onPick(n); },
            }, h('span', { class: 's-point9-dot' }));
            el.append(cells[n]);
        }
        el.set = function (n) {
            el.value = Number(n);
            for (const k of Object.keys(cells)) cells[k].classList.toggle('is-on', Number(k) === el.value);
        };
        el.set(value || 5);
        return el;
    };

    // --- Étiquettes de couleur d'After Effects -------------------------------------
    // palette : [{ index, color, name }] lue par l'hôte (0 = Aucune, 1 à 16) ; -1 = « Ne pas changer ».
    const KEEP = -1;
    const labelOf = (palette, value) => (palette || []).find((p) => p.index === value) || null;

    /** Nom affiché d'une étiquette (ou « Ne pas changer »). */
    ui.labelName = function (palette, value) {
        if (value === KEEP) return 'Ne pas changer';
        const p = labelOf(palette, value);
        return p && p.name ? p.name : 'Étiquette ' + value;
    };

    function paintSwatch(el, palette, value) {
        const p = labelOf(palette, value);
        el.classList.toggle('is-none', value === 0);
        el.classList.toggle('is-keep', value === KEEP);
        el.style.backgroundColor = (value > 0 && p && p.color) ? p.color : '';
    }

    /** Carré de couleur d'une étiquette : Aucune = barré, Ne pas changer = pointillés. */
    ui.swatch = function (palette, value) {
        const el = h('span', { class: 's-swatch', 'data-label': String(value) });
        paintSwatch(el, palette, value);
        return el;
    };

    let closeOpenPicker = null;

    /** Place la fenêtre flottante sous anchor (au-dessus s'il n'y a pas la place), dans la fenêtre. */
    function placePopover(box, anchor) {
        const r = anchor ? anchor.getBoundingClientRect() : { left: 4, top: 4, bottom: 4 };
        const w = box.offsetWidth, ht = box.offsetHeight;
        let top = r.bottom + 4;
        if (top + ht > global.innerHeight - 4 && r.top - ht - 4 >= 4) top = r.top - ht - 4;
        box.style.top = Math.max(4, top) + 'px';
        box.style.left = Math.max(4, Math.min(r.left, global.innerWidth - w - 4)) + 'px';
    }

    /** Sélecteur d'étiquette flottant sous anchor : 16 couleurs en 4 × 4, puis Aucune et, si
     *  allowKeep, « Ne pas changer » ; le nom de la couleur survolée s'affiche en haut.
     *  onPick(index) ; Échap ou clic dehors ferme ; flèches pour se déplacer. Un seul ouvert
     *  à la fois. press : ouvert au bouton enfoncé (geste en un clic) : relâcher sur une couleur
     *  la choisit, relâcher sur anchor laisse le sélecteur ouvert, relâcher ailleurs le ferme.
     *  value absente ou null : aucune couleur cochée (plusieurs calques de couleurs différentes).
     *  Renvoie close() (close.isOpen() dit s'il est encore ouvert). */
    ui.labelPicker = function ({ palette, value, allowKeep, anchor, onPick, press }) {
        if (closeOpenPicker) closeOpenPicker();
        const doc = global.document;
        let open = true;
        const name = h('div', { class: 's-picker-name' });
        const show = (v) => { name.textContent = (v === null || v === undefined) ? 'Plusieurs couleurs' : ui.labelName(palette, v); };
        const cells = [];
        const cell = (v, wide) => {
            const label = ui.labelName(palette, v);
            const b = h('button', {
                class: 's-picker-cell' + (v === value ? ' is-on' : '') + (wide ? ' is-wide' : ''), type: 'button',
                'data-label': String(v), title: label, 'aria-label': label, 'aria-pressed': String(v === value),
                onclick: () => { close(); if (onPick) onPick(v); },
                onmouseenter: () => show(v), onfocus: () => show(v),
            }, ui.swatch(palette, v), wide ? h('span', { text: label }) : null);
            cells.push(b);
            return b;
        };
        const grid = h('div', { class: 's-picker-grid' });
        for (let v = 1; v <= 16; v++) grid.append(cell(v));
        const extra = h('div', { class: 's-picker-extra' }, cell(0, true), allowKeep ? cell(KEEP, true) : null);
        const box = h('div', { class: 's-popover', role: 'dialog', 'aria-label': 'Choisir une étiquette', 'data-role': 'label-picker' },
            name, grid, extra);
        box.addEventListener('mouseleave', () => show(value));
        show(value);

        const onKey = (e) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                close();
                if (anchor && anchor.focus) anchor.focus();
                return;
            }
            const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 4, ArrowUp: -4 }[e.key];
            if (!step) return;
            e.preventDefault();
            e.stopPropagation();
            const i = cells.indexOf(doc.activeElement);
            if (i < 0) { (box.querySelector('.is-on') || cells[0]).focus(); return; }   // ouvert à la souris
            cells[Math.max(0, Math.min(cells.length - 1, i + step))].focus();
        };
        const onDown = (e) => {
            if (!box.contains(e.target) && !(anchor && anchor.contains(e.target))) close();
        };
        /** Fin du geste en un clic : la couleur sous le pointeur au relâchement est choisie. */
        const onUp = (e) => {
            doc.removeEventListener('pointerup', onUp, true);
            const t = e.target && e.target.closest ? e.target : null;
            const c = t ? t.closest('.s-picker-cell') : null;
            if (c && box.contains(c)) { e.preventDefault(); c.click(); return; }
            if (t && (box.contains(t) || (anchor && anchor.contains(t)))) return;   // simple clic : reste ouvert
            close();
        };
        function close() {
            if (!open) return;
            open = false;
            box.remove();
            doc.removeEventListener('keydown', onKey, true);
            doc.removeEventListener('pointerdown', onDown, true);
            doc.removeEventListener('pointerup', onUp, true);
            if (closeOpenPicker === close) closeOpenPicker = null;
        }
        close.isOpen = () => open;
        doc.body.append(box);
        placePopover(box, anchor);
        doc.addEventListener('keydown', onKey, true);
        doc.addEventListener('pointerdown', onDown, true);
        if (press) doc.addEventListener('pointerup', onUp, true);
        closeOpenPicker = close;
        if (!press) (box.querySelector('.is-on') || cells[0]).focus();   // clavier : flèches tout de suite
        return close;
    };

    /** Ouvre un sélecteur au bouton enfoncé sur el (geste en un clic) et au clic clavier
     *  (Entrée, Espace : detail 0). open(press) ouvre, ou referme s'il est déjà ouvert ;
     *  skip(e) : ignorer ce pointeur (modificateurs pour la sélection, par exemple). */
    ui.pressToOpen = function (el, open, skip) {
        el.addEventListener('pointerdown', (e) => {
            if (e.button !== 0 || el.disabled || (skip && skip(e))) return;
            e.preventDefault();   // garde le focus sur le sélecteur qui s'ouvre
            open(true);
        });
        el.addEventListener('click', (e) => {
            if (e.detail === 0 && !(skip && skip(e))) open(false);
        });
    };

    /** Bouton pastille d'étiquette (30 px) : bouton enfoncé = sélecteur ouvert, relâché sur une
     *  couleur = choisie (un seul geste) ; un simple clic l'ouvre, un second le ferme.
     *  withName : nom de la couleur et chevron à côté du carré. onChange(index).
     *  el.value, el.set(index), el.setPalette(palette). */
    ui.labelSwatch = function ({ palette, value, allowKeep, withName, onChange, role, title }) {
        let pal = palette || [];
        let current = value;
        let close = null;
        const dot = h('span', { class: 's-swatch' });
        const name = withName ? h('span', { class: 's-swatch-name' }) : null;
        const el = h('button', { class: 's-swatch-btn' + (withName ? ' is-named' : ''), type: 'button', 'data-role': role || 'label-swatch' },
            dot, name, withName ? ui.icon('deplier', 12) : null);
        function render() {
            paintSwatch(dot, pal, current);
            const n = ui.labelName(pal, current);
            if (name) name.textContent = n;
            el.title = (title ? title + ' : ' : '') + n;
            el.setAttribute('aria-label', el.title);
            el.setAttribute('data-label', String(current));
        }
        ui.pressToOpen(el, (press) => {
            if (close && close.isOpen()) { close(); return; }
            close = ui.labelPicker({
                palette: pal, value: current, allowKeep, anchor: el, press,
                onPick: (v) => { el.set(v); if (onChange) onChange(v); },
            });
        });
        el.set = (v) => { current = v; render(); };
        el.setPalette = (p) => { pal = p || []; render(); };
        Object.defineProperty(el, 'value', { get: () => current });
        render();
        return el;
    };
})(window);
