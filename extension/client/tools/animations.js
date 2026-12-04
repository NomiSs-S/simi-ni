/*
 * Simi-ni : vue de l'outil Animations (entrées et sorties sur la sélection).
 * Toute la logique After Effects est côté hôte (host/tools/animations.jsx) : un clic
 * sur une animation appelle l'API avec la recette, le sens et la durée, qui renvoie un
 * compte rendu et un statut. Outil de gestes rapides : pas de bouton principal, le
 * dernier geste est cerclé d'accent et Entrée le rejoue sur la nouvelle sélection.
 * La liste des recettes reprend celle de l'hôte (un test vérifie qu'elles concordent).
 */
(function (global) {
    'use strict';

    const SIMINI = global.SIMINI;
    const ui = SIMINI.ui;
    const h = ui.h;

    /** Les recettes, dans l'ordre des boutons ; `on` : ce qu'elles animent. */
    const RECIPES = [
        { id: 'fade',        name: 'Fondu lettre à lettre',   on: 'text',  title: 'Les lettres apparaissent en fondu, l\'une après l\'autre' },
        { id: 'grow',        name: 'Lettres qui grossissent', on: 'text',  title: 'Les lettres grossissent, l\'une après l\'autre' },
        { id: 'bounce',      name: 'Rebond',                  on: 'text',  title: 'Chaque lettre grossit et rebondit' },
        { id: 'bounceUp',    name: 'Rebond du bas',           on: 'text',  title: 'Chaque lettre monte du bas et rebondit' },
        { id: 'bounceDown',  name: 'Rebond du haut',          on: 'text',  title: 'Chaque lettre descend du haut et rebondit' },
        { id: 'bounceTight', name: 'Rebond resserré',         on: 'text',  title: 'Chaque lettre grossit et rebondit, lettres resserrées au départ' },
        { id: 'bounceSpin',  name: 'Rebond tournant',         on: 'text',  title: 'Chaque lettre monte en tournant et rebondit' },
        { id: 'popElastic',  name: 'Pop élastique',           on: 'layer', title: 'Le calque grossit avec un rebond élastique' },
        { id: 'popSoft',     name: 'Pop doux',                on: 'layer', title: 'Le calque grossit avec un dépassement doux' },
    ];

    const HELP = {
        intro: 'Une entrée ou une sortie sur les calques sélectionnés : un clic, un Ctrl+Z.',
        groups: [
            { title: 'Poser', items: [
                { icon: 'ressort', name: 'Une animation', text: 'Choisis Entrée ou Sortie, sélectionne des calques, clique. Les animations de texte ne touchent que les calques de texte.' },
                { icon: 'fermer', name: 'Retirer', text: 'Enlève des calques sélectionnés tout ce que l\'outil a posé, entrée et sortie.' },
            ] },
            { title: 'Régler', items: [
                { icon: 'ressort', name: 'La durée', text: 'Un marqueur sur le calque donne la fin de l\'entrée, ou le début de la sortie : déplace-le. Le champ Durée ne sert qu\'à la pose (vide : la durée habituelle).' },
                { icon: 'ressort', name: 'Les options', text: 'Dans l\'effet « Simi-ni In · … » ou « Simi-ni Out · … » du calque, fenêtre Effets. Reposer une animation garde le marqueur en place.' },
            ] },
            { title: 'Rejouer', items: [
                { icon: 'eclair', name: 'Dernier geste', text: 'Cerclé de bleu : rejoué sur la nouvelle sélection.', keys: [{ k: ['Entrée'], t: 'rejouer' }] },
            ] },
        ],
        footer: 'Raccourcis de chaque animation : Réglages › Raccourcis.',
    };

    function mount(view, ctx) {
        let state = null;
        let busy = null;
        let last = null;   // { el, replay } : dernier geste, rejoué par Entrée
        const settings = ctx.settings;
        const keys = ctx.keys || SIMINI.keys;
        const labelRow = (label, hint) => h('div', { class: 's-label-row' }, ui.sectionTitle(label),
            hint ? h('span', { class: 's-label-hint', text: hint }) : null);

        const focusRoot = view.closest('.s-view') || view;
        const group = (ctx.meta && ctx.meta.name) || 'Animations';
        const action = (id, label, run, defaultKey) => keys.register({
            id: 'animations.' + id, label, group, defaultKey: defaultKey || null, run, when: () => !focusRoot.hidden,
        });

        /** Lance un geste et s'en souvient : el est cerclé, replay le relance (Entrée). */
        function gesture(el, replay) {
            if (busy) return busy;
            if (last && last.el !== el) last.el.classList.remove('is-last');
            last = { el, replay };
            el.classList.add('is-last');
            return replay();
        }
        action('replay', 'Rejouer le dernier geste', () => { if (last && !busy) last.replay(); }, 'Enter');

        // --- Sens ---------------------------------------------------------------------
        const seg = ui.segmented({
            role: 'direction', labels: ['Entrée', 'Sortie'],
            onChange: (i) => settings.set('animations.direction', i === 1 ? 'out' : 'in'),
        });
        seg.select(settings.get('animations.direction', 'in') === 'out' ? 1 : 0);
        const direction = () => (seg.selected === 1 ? 'out' : 'in');

        // --- Durée --------------------------------------------------------------------
        const frames = h('input', {
            class: 's-input', type: 'number', min: '1', step: '1', placeholder: 'auto', 'data-role': 'frames',
            title: 'Durée en images. Vide : la durée habituelle de l\'animation', 'aria-label': 'Durée en images',
        });
        const duration = () => {
            const n = parseInt(frames.value, 10);
            return n > 0 ? n : null;
        };
        frames.value = settings.get('animations.frames', '') || '';
        frames.addEventListener('input', () => settings.set('animations.frames', duration() || ''));

        // --- Animations -----------------------------------------------------------------
        // Le sens et la durée sont lus au moment du geste (et de chaque rejeu).
        const recipeButton = (r) => {
            const replay = () => run('apply', { recipe: r.id, direction: direction(), frames: duration() });
            const b = h('button', {
                class: 's-btn', type: 'button', 'data-role': 'recipe-' + r.id, title: r.title,
                onclick: () => gesture(b, replay),
            }, h('span', { text: r.name }));
            action('recipe.' + r.id, 'Animation : ' + r.name, () => gesture(b, replay));
            return b;
        };
        const grid = (on) => h('div', { class: 's-anim-grid', 'data-role': 'recipes-' + on },
            RECIPES.filter((r) => r.on === on).map(recipeButton));

        const remove = h('button', {
            class: 's-btn s-btn-square', type: 'button', 'data-role': 'remove',
            title: 'Retirer des calques sélectionnés les animations posées par cet outil', 'aria-label': 'Retirer les animations',
            onclick: () => gesture(remove, () => run('remove', {})),
        }, ui.icon('fermer', 16));
        action('remove', 'Retirer les animations', () => gesture(remove, () => run('remove', {})));

        view.append(
            h('div', { class: 's-stack' }, labelRow('Sens'), seg),
            h('div', { class: 's-stack' }, labelRow('Texte'), grid('text')),
            h('div', { class: 's-stack' }, labelRow('Calque'), grid('layer')),
            h('div', { class: 's-stack' }, labelRow('Durée', 'images ; vide = habituelle'),
                h('div', { class: 's-gesture-row', 'data-role': 'duration-row' }, frames, remove)));

        // --- Appels à l'hôte -------------------------------------------------------------
        function setBusy(on) {
            view.classList.toggle('is-busy', on);
            view.querySelectorAll('button').forEach((b) => { b.disabled = on; });
        }

        function run(fn, args) {
            if (busy) return busy;
            setBusy(true);
            busy = ctx.bridge.call('animations', fn, args || {})
                .then(render)
                .catch((e) => { ctx.status.set(e.message, 'error'); })
                .finally(() => { busy = null; setBusy(false); });
            return busy;
        }

        function render(s) {
            state = s;
            ctx.status.set(s.status.text, s.status.level);
            const skipped = s.report && s.report.skipped;
            if (skipped && skipped.length) {
                ui.dialog({
                    title: 'Calques ignorés',
                    message: SIMINI.plural(skipped.length, 'calque n\'a pas été animé :', 'calques n\'ont pas été animés :'),
                    items: skipped,
                });
            }
            return s;
        }

        const ready = run('init', {});
        return {
            ready,
            idle: () => busy || Promise.resolve(state),
            getState: () => state,
        };
    }

    SIMINI.registerTool('animations', { help: HELP, mount });
})(window);
