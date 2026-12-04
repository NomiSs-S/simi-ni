/*
 * Simi-ni : gestes de Claude Code qui passent par le panneau (outils de SIMINI.mcp.PANEL_TOOLS). Ils font ce que font
 * les boutons, avec le même code : une étape côté panneau (lecture des PSD par Node : SIMINI.psd.readItems ; réglages
 * du panneau : SIMINI.psdSettings, SIMINI.labelRules) autour des fonctions de l'hôte (psdimport.list, importBatch ;
 * labels.analyze, apply). Chargé par claude.html (service MCP) après protocol.js ; testé sans After Effects.
 *
 *   SIMINI.mcp.PANEL_GESTURES.psdimport.list(args, ctx)   -> { folder, files, status }
 *   SIMINI.mcp.PANEL_GESTURES.psdimport.import(args, ctx) -> { folder, imported, totals, status, report }
 *   SIMINI.mcp.PANEL_GESTURES.labels.apply(args, ctx)     -> { comp, changed, status, report? }
 *     ctx : { call(tool, fn, args, { timeoutMs }?), timeoutMs, fs? (Node), settings? (défaut SIMINI.settings) }
 *   SIMINI.mcp.resolvePsdFiles(files, wanted) -> { items: [{ path, dir }], missing: [raison…] } (fonction pure)
 *
 * Réglages : ceux du panneau qui fait tourner le service (localStorage de l'extension com.simini.mcp) ; s'il ne
 * partage pas celui du hub, les valeurs par défaut s'appliquent (02_RESSOURCES/02_ASSET, 02_ASSET, toutes les
 * étapes, règles de Libellés par défaut).
 */
(function (global) {
    'use strict';

    const SIMINI = global.SIMINI;
    const mcp = SIMINI.mcp;

    /** Attente minimale de l'import (un lot de PSD lourds prend plusieurs minutes dans After Effects). */
    mcp.IMPORT_TIMEOUT = 600 * 1000;

    const settingsOf = (ctx) => (ctx && ctx.settings) || SIMINI.settings;
    const keyOf = (p) => String(p).replace(/\\/g, '/').replace(/\/+/g, '/').toLowerCase();
    const isAbsolute = (p) => /^([A-Za-z]:)?[\\/]/.test(String(p));
    const relOf = (f) => (f.dir ? f.dir + '/' : '') + f.name;

    /**
     * PSD demandés (chemin absolu, chemin relatif au dossier des PSD « SOUS/3.psd », ou nom seul) retrouvés dans la
     * liste de psdimport.list. Majuscules et séparateurs (« / », « \ ») ignorés. Un chemin absolu hors de la liste est
     * gardé tel quel (dir '' : racine du chutier) ; un nom porté par plusieurs PSD, ou introuvable, est rendu dans
     * missing avec la raison. Doublons ignorés.
     */
    mcp.resolvePsdFiles = function (files, wanted) {
        const list = Array.isArray(files) ? files : [];
        const items = [], missing = [], taken = {};
        const add = (path, dir) => {
            const k = keyOf(path);
            if (taken[k]) return;
            taken[k] = true;
            items.push({ path, dir });
        };
        for (const raw of Array.isArray(wanted) ? wanted : []) {
            if (typeof raw !== 'string' || !raw.trim()) continue;
            const w = raw.trim(), k = keyOf(w);
            const byPath = list.filter((f) => keyOf(f.path) === k);
            if (byPath.length) { add(byPath[0].path, byPath[0].dir || ''); continue; }
            if (isAbsolute(w)) { add(w, ''); continue; }
            const byRel = list.filter((f) => keyOf(relOf(f)) === k);
            if (byRel.length) { add(byRel[0].path, byRel[0].dir || ''); continue; }
            const byName = /[\\/]/.test(w) ? [] : list.filter((f) => String(f.name).toLowerCase() === k);
            if (byName.length === 1) { add(byName[0].path, byName[0].dir || ''); continue; }
            if (byName.length > 1) {
                missing.push(w + ' : plusieurs PSD portent ce nom (' + byName.map(relOf).join(', ') + ') : donne le chemin');
                continue;
            }
            missing.push(w + ' : introuvable dans le dossier des PSD');
        }
        return { items, missing };
    };

    /** psdimport.list sur folder, sinon sur le réglage « Dossier des PSD » ; sans dossier : erreur qui dit quoi faire. */
    async function listPsds(args, ctx) {
        const a = (args && args.folder) ? { folder: String(args.folder) } : { sourcePath: SIMINI.psdSettings.read(settingsOf(ctx)).sourcePath };
        const l = await ctx.call('psdimport', 'list', a);
        const files = Array.isArray(l.files) ? l.files : [];
        if (!l.folder) {
            const why = String((l.status && l.status.text) || 'Dossier des PSD introuvable').replace(/ : choisis le dossier des PSD$/, '');
            return Object.assign({}, l, { files, status: { text: why + ' : passe folder (chemin absolu du dossier des PSD)', level: 'error' } });
        }
        let text = l.status.text;
        if (files.length) text += ' · ' + files.filter((f) => !f.imported).length + ' à importer';
        return Object.assign({}, l, { files, status: { text, level: l.status.level } });
    }

    const psdimport = {
        list: listPsds,

        async import(args, ctx) {
            const settings = settingsOf(ctx);
            const cfg = SIMINI.psdSettings.read(settings);
            const l = await listPsds(args, ctx);
            const wanted = Array.isArray(args && args.files) ? args.files.filter((s) => typeof s === 'string' && s.trim()) : [];
            const none = (status, skipped) => ({ folder: l.folder || null, imported: [], totals: { psds: 0, comps: 0, layers: 0 }, status, report: { skipped: skipped || [] } });
            let items, missing = [];
            if (wanted.length) {
                const found = mcp.resolvePsdFiles(l.files, wanted);
                items = found.items;
                missing = found.missing;
                if (!items.length) {
                    const text = 'Aucun PSD retrouvé' + (l.folder ? '' : ' (' + l.status.text + ')');
                    return none({ text, level: 'error' }, missing);
                }
            } else {
                if (!l.folder) return none(l.status);
                items = l.files.filter((f) => !f.imported).map((f) => ({ path: f.path, dir: f.dir || '' }));
                if (!items.length) {
                    return none({
                        text: l.files.length
                            ? 'Aucun PSD à importer : ' + SIMINI.plural(l.files.length, 'PSD du dossier est déjà importé', 'PSD du dossier sont déjà importés') + ' (files : les réimporter)'
                            : 'Aucun PSD dans ' + l.folder,
                        level: 'warn',
                    });
                }
            }
            const dirs = {};
            for (const it of items) dirs[it.path] = it.dir;
            const read = await SIMINI.psd.readItems(items.map((it) => it.path), { dirs, steps: cfg.steps, fs: ctx.fs });
            const r = await ctx.call('psdimport', 'importBatch', { items: read, rules: SIMINI.labelRules(settings), bin: cfg.bin, steps: cfg.steps },
                { timeoutMs: Math.max(ctx.timeoutMs || 0, mcp.IMPORT_TIMEOUT) });
            const imported = Array.isArray(r.imported) ? r.imported : [];
            const totals = { psds: imported.length, comps: 0, layers: 0 };
            for (const i of imported) { totals.comps += i.comps || 0; totals.layers += i.layers || 0; }
            const status = { text: r.status.text, level: r.status.level };
            if (missing.length) {
                status.text += ' · ' + SIMINI.plural(missing.length, 'PSD introuvable', 'PSD introuvables');
                if (status.level === 'ok') status.level = 'warn';
            }
            const skipped = missing.concat((r.report && r.report.skipped) || []);
            return { folder: l.folder || null, imported, totals, status, report: { skipped } };
        },
    };

    const labels = {
        /** Comme « Analyser et appliquer » de l'outil Libellés : analyse, puis pose ce que proposent les règles. */
        async apply(args, ctx) {
            const settings = settingsOf(ctx);
            const scope = (args && args.scope === 'comp') ? 'comp' : 'selection';
            const rules = SIMINI.labelRules(settings);
            const a = await ctx.call('labels', 'analyze', { scope, rules });
            if (!a.comp || !a.entries.length) {
                const text = (a.comp && scope === 'selection')
                    ? 'Aucun calque sélectionné dans « ' + a.comp.name + ' » : sélectionne des calques, ou passe scope: "comp" pour toute la comp'
                    : a.status.text;
                return { comp: a.comp, changed: [], status: { text, level: 'error' } };
            }
            const nameOf = (n) => { const p = (a.palette || [])[n]; return p ? p.name : String(n); };
            const todo = a.entries.filter((e) => e.proposed !== a.keep && e.proposed !== e.current);
            if (!todo.length) return { comp: a.comp, changed: [], status: a.status };
            const r = await ctx.call('labels', 'apply', {
                compId: a.comp.id, ids: a.ids, scope, rules,
                changes: todo.map((e) => ({ id: e.id, label: e.proposed })),
            });
            const now = {};
            for (const e of (r.entries || [])) now[e.id] = e.current;
            const changed = todo.filter((e) => now[e.id] === e.proposed)
                .map((e) => ({ id: e.id, name: e.name, from: nameOf(e.current), to: nameOf(e.proposed), reason: e.reason }));
            return { comp: r.comp, changed, status: r.status, report: r.report };
        },
    };

    mcp.PANEL_GESTURES = { psdimport, labels };
})(window);
