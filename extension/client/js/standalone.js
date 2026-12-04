/*
 * Simi-ni : page d'un outil seul (panneau « Simi-ni – <Outil> »).
 *   SIMINI.startStandalone({ root, list, bridge, toolId }) -> { status, view, mounted, ready }
 */
(function (global) {
    'use strict';

    const SIMINI = global.SIMINI;
    const ui = SIMINI.ui;
    const h = ui.h;

    SIMINI.startStandalone = function ({ root, list, bridge, toolId }) {
        const meta = list.tools.find((t) => t.id === toolId);
        const status = ui.statusLine({ right: 'v' + list.version });
        const view = h('section', { class: 's-view', tabindex: '-1' });
        root.replaceChildren(h('div', { class: 's-app is-standalone' }, h('main', { class: 's-views' }, view), status));
        if (!meta) {
            view.append(h('div', { class: 's-error', text: 'Outil introuvable : ' + toolId }));
            status.set('Outil introuvable : ' + toolId, 'error');
            return { status, view, mounted: null, ready: Promise.resolve() };
        }
        if (meta.hubOnly) {   // onglet du hub seulement (Claude) : pas de panneau isolé
            view.append(h('div', { class: 's-error', text: '« ' + meta.name + ' » s\'ouvre dans le panneau Simi-ni (Fenêtre › Extensions › Simi-ni).' }));
            status.set('« ' + meta.name + ' » : dans le panneau Simi-ni seulement', 'warn');
            return { status, view, mounted: null, ready: Promise.resolve() };
        }
        const mounted = SIMINI.mountTool(view, meta, { bridge, ui, status, settings: SIMINI.settings, keys: SIMINI.keys }, {});
        SIMINI.keys.attach(global.document);   // raccourcis de l'outil (réglés dans le hub, mémoire commune)
        return { status, view, mounted, ready: (mounted && mounted.ready) || Promise.resolve() };
    };
})(window);
