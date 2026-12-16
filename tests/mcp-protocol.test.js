'use strict';
/* Claude Code, protocole MCP (js/mcp/protocol.js) : JSON-RPC, outils, erreurs, file d'attente. */
const assert = require('assert');
const { makeDom } = require('./helpers');

/** Gestionnaire avec un faux cœur hôte : answers[`${tool}.${fn}`] = données ou fonction(args). */
function setup(answers, opts) {
    const win = makeDom(['js/simini.js', 'js/mcp/server.js', 'js/mcp/protocol.js']);
    const mcp = win.SIMINI.mcp;
    const calls = [];
    const activity = [];
    const call = async (tool, fn, args, o) => {
        calls.push({ tool, fn, args, timeoutMs: o && o.timeoutMs });
        const a = answers[tool + '.' + fn];
        if (a === undefined) throw new Error('Fonction inconnue : ' + tool + '.' + fn);
        return typeof a === 'function' ? a(args) : a;
    };
    const handle = mcp.createHandler(Object.assign({ call, version: '9.9.9', onActivity: (x) => activity.push(x) }, opts || {}));
    let id = 0;
    const rpc = (method, params) => handle({ jsonrpc: '2.0', id: ++id, method, params });
    const tool = async (name, args) => (await rpc('tools/call', { name, arguments: args })).result;
    return { mcp, handle, rpc, tool, calls, activity };
}

module.exports = function (test) {
    test('mcp protocole : initialize (version négociée), ping, notifications et réponses ignorées', async () => {
        const t = setup({});
        const init = (await t.rpc('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'claude-code' } })).result;
        assert.strictEqual(init.protocolVersion, '2025-03-26');
        assert.deepEqual(init.capabilities, { tools: { listChanged: false } });
        assert.strictEqual(init.serverInfo.name, 'simini');
        assert.strictEqual(init.serverInfo.version, '9.9.9');
        assert.ok(/ExtendScript = JavaScript ES3/.test(init.instructions));
        assert.ok(/SVG importé qui contient du texte/.test(init.instructions), 'plantage SVG d\'After Effects 2026 signalé');
        assert.ok(/After Effects a sans doute planté/.test(init.instructions));
        assert.strictEqual((await t.rpc('initialize', { protocolVersion: '1999-01-01' })).result.protocolVersion, t.mcp.PROTOCOL_VERSIONS[0]);
        assert.deepEqual((await t.rpc('ping')).result, {});
        assert.strictEqual(await t.handle({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
        assert.strictEqual(await t.handle({ jsonrpc: '2.0', id: 4, result: {} }), null);
    });

    test('mcp protocole : le mode d\'emploi nomme les outils de mesure et les gestes qui gardent l\'animation', async () => {
        const t = setup({});
        const ins = (await t.rpc('initialize', { protocolVersion: '2025-06-18' })).result.instructions;
        for (const word of ['get_scenes', 'check_layout', 'capture_sheet', 'scaleKeep', 'moveKeep']) assert.ok(ins.indexOf(word) >= 0, word + ' dans INSTRUCTIONS');
        const lines = ins.split('\n');
        const at = (start) => lines.findIndex((l) => l.indexOf(start) === 0);
        const verify = at('- Vérifie : ');
        assert.ok(verify >= 0);
        assert.strictEqual(lines[verify + 1], '- Mesure au lieu de juger à l\'œil : get_scenes donne les scènes d\'une comp et leurs instants (entrée, repos, sortie) ; check_layout contrôle une comp, ou une déclinaison face à sa source (texte hors cadre ou hors marge, calque perdu, fond détaché, keyframes aplaties) ; capture_sheet montre plusieurs instants en une planche, marges dessinées, la source en face. Regarde tous les instants d\'une scène, pas un seul.');
        assert.strictEqual(lines[verify + 2], '- Ne pose jamais la même valeur sur toutes les keyframes d\'une propriété animée, et n\'arrondis pas une valeur lue : pour réduire ou déplacer un calque animé, simini_tool toolbox / scaleKeep et toolbox / moveKeep gardent l\'animation.');
        assert.ok(/^- Avant chaque relecture .*check_method.*forbidden, clientAssets, animated/.test(lines[verify + 3]), 'check_method juste après : ' + lines[verify + 3]);
        const gestures = lines[at('- Les gestes Simi-ni')];
        const ending = ' ; scaleKeep, moveKeep et nullFor acceptent compId et layerIds, duplicateFormats accepte compId.';
        assert.ok(gestures.endsWith(ending), gestures);
        const d = t.mcp.TOOLS.find((x) => x.name === 'simini_tool').description;
        assert.ok(d.indexOf(ending) >= 0, 'même ajout à la description de simini_tool');
    });

    test('mcp protocole : requête invalide, méthode inconnue, outil inconnu', async () => {
        const t = setup({});
        assert.strictEqual((await t.handle([1])).error.code, -32600);
        assert.strictEqual((await t.handle({ jsonrpc: '2.0', id: 3 })).error.code, -32600);
        const unknown = await t.rpc('resources/list');
        assert.strictEqual(unknown.error.code, -32601);
        assert.ok(/resources\/list/.test(unknown.error.message));
        assert.strictEqual((await t.rpc('tools/call', { name: 'nope' })).error.code, -32602);
    });

    test('mcp protocole : ask_user rend la réponse de ask, client transmis ; sans ask : personne pour répondre', async () => {
        const asked = [];
        const t = setup({}, { ask: async (q, meta) => { asked.push([q, meta]); return 'Oui, prends-la'; } });
        const msg = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'ask_user', arguments: {
            question: 'Je prends STORY_9x16 ?', options: [{ label: 'Oui' }, { label: 'Non', description: 'laisse-la' }, 'pas un objet'], multiple: true } } };
        const r = (await t.handle(msg, { client: 'tab-42' })).result;
        assert.strictEqual(r.content[0].text, 'Oui, prends-la');
        assert.deepEqual(asked[0][0], { question: 'Je prends STORY_9x16 ?', options: [{ label: 'Oui' }, { label: 'Non', description: 'laisse-la' }], multiple: true, allowText: true });
        assert.deepEqual(asked[0][1], { client: 'tab-42' });
        assert.ok(/question/.test(t.activity[0].text), t.activity[0].text);
        const alone = setup({});
        const none = await alone.tool('ask_user', { question: 'Alors ?' });
        assert.strictEqual(none.content[0].text, alone.mcp.NOBODY);
        assert.ok(/Personne ne peut répondre/.test(alone.mcp.NOBODY));
        const empty = await alone.tool('ask_user', {});
        assert.strictEqual(empty.isError, true, 'question manquante');
    });

    test('mcp protocole : une question en attente ne bloque pas les appels à After Effects', async () => {
        let release = null;
        const t = setup({ 'mcp.run': { ok: true, value: 1, undo: 'Claude : x', logs: [] } }, { ask: () => new Promise((r) => { release = r; }) });
        const pending = t.tool('ask_user', { question: 'Tu es là ?' });
        const run = await t.tool('run_extendscript', { code: 'return 1;' });
        assert.strictEqual(JSON.parse(run.content[0].text).value, 1, 'run_extendscript passe pendant la question');
        release('oui');
        assert.strictEqual((await pending).content[0].text, 'oui');
    });

    test('mcp protocole : tools/list, treize outils décrits, sans détail interne', async () => {
        const t = setup({});
        const { tools } = (await t.rpc('tools/list')).result;
        assert.deepEqual(tools.map((x) => x.name), ['get_project', 'get_comp', 'get_properties', 'run_extendscript', 'capture_frame', 'capture_sheet', 'get_scenes', 'check_layout', 'check_method', 'render_comp', 'render_status', 'simini_tool', 'ask_user']);
        for (const x of tools) {
            assert.strictEqual(x.inputSchema.type, 'object', x.name);
            assert.ok(x.description.length > 40, x.name);
            assert.ok(!('host' in x), 'champ interne « host » retiré : ' + x.name);
        }
        assert.deepEqual(tools[3].inputSchema.required, ['code']);
        assert.strictEqual(tools[0].annotations.readOnlyHint, true);
        assert.strictEqual(tools[3].annotations.destructiveHint, true);
        const gesture = tools.find((x) => x.name === 'simini_tool');
        assert.ok(/quicktools \/ ease/.test(gesture.description) && /toolbox \/ nullFor/.test(gesture.description));
    });

    test('mcp protocole : check_layout est une lecture seule qui appelle mcp.layout avec ses arguments', async () => {
        const t = setup({ 'mcp.layout': (a) => ({ totals: { errors: 0, warnings: 0 }, got: a }) });
        const { tools } = (await t.rpc('tools/list')).result;
        const def = tools.find((x) => x.name === 'check_layout');
        assert.strictEqual(def.annotations.readOnlyHint, true);
        assert.deepEqual(Object.keys(def.inputSchema.properties), ['compId', 'sourceCompId', 'from', 'to', 'times', 'margin', 'tolerance', 'textMinRatio', 'resetSource', 'infos', 'budgetSeconds', 'timeoutSeconds']);
        assert.strictEqual(def.inputSchema.properties.times.type, 'array');
        assert.strictEqual(def.inputSchema.properties.textMinRatio.type, 'number');
        assert.ok(/hauteur/.test(def.inputSchema.properties.textMinRatio.description), 'décrit en français');
        const args = { compId: 710, sourceCompId: 700, times: [1, 2.5], margin: 0.05, tolerance: 4, textMinRatio: 0.5, resetSource: true, timeoutSeconds: 90 };
        const r = await t.tool('check_layout', args);
        assert.deepEqual(JSON.parse(r.content[0].text).got, args);
        assert.deepEqual([t.calls[0].tool, t.calls[0].fn, t.calls[0].timeoutMs], ['mcp', 'layout', 90000]);
        assert.strictEqual(t.activity[0].text, 'Claude : contrôle une composition');
    });

    test('mcp protocole : get_scenes est une lecture seule qui appelle mcp.scenes avec ses arguments', async () => {
        const t = setup({ 'mcp.scenes': (a) => ({ scenes: [], got: a }) });
        const { tools } = (await t.rpc('tools/list')).result;
        const def = tools.find((x) => x.name === 'get_scenes');
        assert.strictEqual(def.annotations.readOnlyHint, true);
        assert.deepEqual(Object.keys(def.inputSchema.properties), ['compId', 'from', 'to', 'step', 'budgetSeconds', 'timeoutSeconds']);
        const r = await t.tool('get_scenes', { compId: 500, from: 1, to: 4, step: 0.1, timeoutSeconds: 120 });
        assert.deepEqual(JSON.parse(r.content[0].text).got, { compId: 500, from: 1, to: 4, step: 0.1, timeoutSeconds: 120 });
        assert.deepEqual([t.calls[0].tool, t.calls[0].fn, t.calls[0].timeoutMs], ['mcp', 'scenes', 120000]);
        assert.strictEqual(t.activity[0].text, 'Claude : liste les scènes');
    });

    test('mcp protocole : outils de lecture = fonction du cœur hôte, réponse en JSON', async () => {
        const t = setup({ 'mcp.comp': (a) => ({ id: a.compId, layers: [] }), 'mcp.project': { open: true } });
        const r = await t.tool('get_comp', { compId: 7 });
        assert.deepEqual(JSON.parse(r.content[0].text), { id: 7, layers: [] });
        assert.strictEqual(r.isError, undefined);
        assert.deepEqual(t.calls[0], { tool: 'mcp', fn: 'comp', args: { compId: 7 }, timeoutMs: 60000 });
        await t.tool('get_project');
        assert.deepEqual(t.calls[1].args, {}, 'arguments absents = objet vide');
        assert.deepEqual(t.activity.map((a) => [a.text, a.level]), [['Claude : lit une composition', 'ok'], ['Claude : lit le projet', 'ok']]);
    });

    test('mcp protocole : erreur du cœur hôte ou délai dépassé -> résultat en erreur, pas d\'exception', async () => {
        const t = setup({ 'mcp.comp': () => { throw new Error('Composition introuvable : 9'); } });
        const r = await t.tool('get_comp', { compId: 9 });
        assert.strictEqual(r.isError, true);
        assert.strictEqual(r.content[0].text, 'Erreur : Composition introuvable : 9');
        assert.strictEqual(t.activity[0].level, 'warn');
    });

    test('mcp protocole : run_extendscript, réussite, échec (ligne, rappel ES3, journal), délai', async () => {
        let next;
        const t = setup({ 'mcp.run': () => next });
        next = { ok: true, value: { n: 3 }, logs: ['salut'], undo: 'Claude : Titre' };
        const ok = await t.tool('run_extendscript', { code: 'return 3;', undoName: 'Titre', timeoutSeconds: 1000 });
        assert.deepEqual(JSON.parse(ok.content[0].text), { value: { n: 3 }, undo: 'Claude : Titre', logs: ['salut'] });
        assert.deepEqual(t.calls[0].args, { code: 'return 3;', undoName: 'Titre' });
        assert.strictEqual(t.calls[0].timeoutMs, 600000, 'délai borné à 600 s');
        assert.strictEqual(t.activity[0].text, 'Claude : Titre');
        next = { ok: false, error: 'undefined is not an object', line: 4, logs: ['avant'], undo: 'Claude : script' };
        const bad = await t.tool('run_extendscript', { code: 'x.y = 1;' });
        assert.strictEqual(bad.isError, true);
        const text = bad.content[0].text;
        assert.ok(/^Erreur : undefined is not an object \(ligne 4\)/.test(text), text);
        assert.ok(/reste en place, dans le groupe « Claude : script »/.test(text));
        assert.ok(/Journal :\navant/.test(text));
        assert.ok(!/Cause fréquente/.test(text), 'pas de rappel sans cause connue');
        next = { ok: false, error: 'Erreur : résultat numérique incorrect (diviser par zéro ?)', line: 5, undo: 'Claude : script' };
        assert.ok(/toString\(\)/.test((await t.tool('run_extendscript', { code: 'return "a"+[1,2];' })).content[0].text));
        // Les lignes où un texte est collé à une valeur qui peut être un tableau sont montrées (KIABI_84 : 17 fois).
        const code = 'var l = comp.layer(1);\nvar p = l.transform.position.value;\nlog("pos " + l.transform.position.value);\nlog("ok " + l.name);\nreturn "s=" + l.scale.valueAtTime(1, false).toString();';
        const div = (await t.tool('run_extendscript', { code })).content[0].text;
        assert.ok(/Lignes suspectes/.test(div) && /  3 : log\("pos " \+ l\.transform\.position\.value\);/.test(div), div);
        assert.ok(!/  4 :/.test(div) && !/  5 :/.test(div), 'ni un nom, ni une valeur déjà en texte');
        assert.ok(/log\('texte', valeur\)/.test(div));
        next = { ok: false, error: 'After Effects (erreur) : Opération impossible car la propriété ou une propriété parent est masquée.', line: 9, undo: 'Claude : script' };
        assert.ok(/copyToComp/.test((await t.tool('run_extendscript', { code: 'x();' })).content[0].text));
        next = { ok: false, syntax: true, error: 'Erreur de syntaxe : Expected: ;', logs: [] };
        assert.ok(/ES3/.test((await t.tool('run_extendscript', { code: 'let a = 1' })).content[0].text));
        const empty = await t.tool('run_extendscript', { code: '  ' });
        assert.strictEqual(empty.isError, true);
        assert.strictEqual(t.calls.length, 6, 'code vide : After Effects pas dérangé');
    });

    test('mcp protocole : simini_tool, geste connu, inconnu, statut d\'erreur', async () => {
        let next = { status: { text: 'Lissé 4 keyframes', level: 'ok' }, report: { done: 4 }, comp: { id: 1 } };
        const t = setup({ 'quicktools.ease': () => next });
        const ok = await t.tool('simini_tool', { tool: 'quicktools', action: 'ease', args: { mode: 'both', influence: 60 } });
        assert.deepEqual(JSON.parse(ok.content[0].text), { status: { text: 'Lissé 4 keyframes', level: 'ok' }, report: { done: 4 } });
        assert.deepEqual(t.calls[0].args, { mode: 'both', influence: 60 });
        next = { status: { text: 'Aucune keyframe sélectionnée', level: 'error' } };
        assert.strictEqual((await t.tool('simini_tool', { tool: 'quicktools', action: 'ease' })).isError, true);
        const unknown = await t.tool('simini_tool', { tool: 'quicktools', action: 'presetPath' });
        assert.strictEqual(unknown.isError, true);
        assert.ok(/geste inconnu/.test(unknown.content[0].text));
        assert.strictEqual(t.calls.length, 2, 'geste hors catalogue jamais appelé');
        assert.strictEqual((await t.tool('simini_tool', { tool: 'unparent', action: 'detach' })).isError, true);
    });

    test('mcp protocole : toolbox / nullFor et duplicateFormats décrivent leurs nouveaux arguments', async () => {
        const t = setup({});
        const { tools } = (await t.rpc('tools/list')).result;
        const d = tools.find((x) => x.name === 'simini_tool').description;
        assert.ok(d.indexOf('toolbox / nullFor { compId?, layerIds?, name?, time? } null au centre des calques (sélectionnés, ou layerIds), relié à eux, sur leur durée ; rend son id') >= 0, 'nullFor');
        assert.ok(d.indexOf('toolbox / duplicateFormats { compId?, ratio? } déclinaisons de la comp (active, ou compId) dans d\'autres formats (toutes sans ratio), contenu recentré ; un nom en « _16-9 » donne « _1-1 » ; rend l\'id de chaque comp créée ; ne remplace jamais une comp existante') >= 0, 'duplicateFormats');
    });

    test('mcp protocole : toolbox / scaleKeep et moveKeep sont au catalogue, décrits avec leurs arguments, et rendent leur rapport entier', async () => {
        const report = { done: 1, skipped: [], delta: [-44, 0], layers: [{ id: 5, name: 'A', before: [100, 100], after: [56, 100], keys: 0 }] };
        const t = setup({ 'toolbox.scaleKeep': () => ({ status: { text: 'ok', level: 'ok' }, report }), 'toolbox.moveKeep': () => ({ status: { text: 'ok', level: 'ok' }, report }) });
        const { tools } = (await t.rpc('tools/list')).result;
        const def = tools.find((x) => x.name === 'simini_tool');
        assert.ok(/toolbox \/ scaleKeep \{ compId\?, layerIds\?, factor \} multiplie l'échelle et chacune de ses keyframes par factor : l'animation garde sa forme \(0 → 100 devient 0 → 75\)/.test(def.description), 'scaleKeep');
        assert.ok(/nullFor\) puis scaleKeep sur le null\. Sans compId \/ layerIds : comp active et sélection/.test(def.description), 'scaleKeep, fin');
        assert.ok(/toolbox \/ moveKeep \{ compId\?, layerIds\?, dx, dy \} ou \{ edges: \{ left \| right \| centerX, top \| bottom \| centerY: pixels de la comp \}, time\? \}/.test(def.description), 'moveKeep');
        assert.ok(/la boîte d'un null est celle de ses enfants/.test(def.description), 'moveKeep, fin');
        const args = { compId: 300, layerIds: [5], edges: { left: 56 }, time: 0 };
        const r = await t.tool('simini_tool', { tool: 'toolbox', action: 'moveKeep', args });
        assert.deepEqual(t.calls[0].args, args);
        assert.deepEqual(JSON.parse(r.content[0].text).report, report);
        const s = await t.tool('simini_tool', { tool: 'toolbox', action: 'scaleKeep', args: { factor: 0.75 } });
        assert.ok(!s.isError);
        assert.deepEqual(t.calls[1].args, { factor: 0.75 });
    });

    test('mcp protocole : allowExisting est réservé au panneau : retiré de duplicateFormats, jamais des autres gestes', async () => {
        const t = setup({ 'toolbox.duplicateFormats': { status: { text: 'ok', level: 'ok' } }, 'toolbox.scaleKeep': { status: { text: 'ok', level: 'ok' } } });
        const given = { ratio: '1:1', allowExisting: true };
        await t.tool('simini_tool', { tool: 'toolbox', action: 'duplicateFormats', args: given });
        assert.deepEqual(t.calls[0].args, { ratio: '1:1' }, 'ratio gardé');
        assert.ok(!Object.prototype.hasOwnProperty.call(t.calls[0].args, 'allowExisting'), 'allowExisting retiré');
        assert.deepEqual(given, { ratio: '1:1', allowExisting: true }, 'les arguments reçus ne sont pas modifiés');
        await t.tool('simini_tool', { tool: 'toolbox', action: 'duplicateFormats', args: { allowExisting: true } });
        assert.deepEqual(t.calls[1].args, {});
        await t.tool('simini_tool', { tool: 'toolbox', action: 'duplicateFormats', args: { compId: 300, ratio: '9:16' } });
        assert.deepEqual(t.calls[2].args, { compId: 300, ratio: '9:16' }, 'sans allowExisting : inchangé');
        await t.tool('simini_tool', { tool: 'toolbox', action: 'scaleKeep', args: { factor: 0.75, allowExisting: true } });
        assert.deepEqual(t.calls[3].args, { factor: 0.75, allowExisting: true }, 'un autre geste garde tous ses arguments');
    });

    test('mcp protocole : capture_frame rend une image ; sans capture, une erreur', async () => {
        const seen = [];
        const t = setup({}, { capture: async (a) => { seen.push(a); return { info: { frame: 12 }, data: 'iVBOR', mimeType: 'image/png' }; } });
        const r = await t.tool('capture_frame', { compId: 3, time: 0.5, maxSize: 5000 });
        assert.deepEqual(seen, [{ compId: 3, time: 0.5, maxSize: 2048 }]);
        assert.deepEqual(r.content[1], { type: 'image', data: 'iVBOR', mimeType: 'image/png' });
        assert.deepEqual(JSON.parse(r.content[0].text), { frame: 12 });
        const none = setup({});
        assert.strictEqual((await none.tool('capture_frame', {})).isError, true);
    });

    test('mcp protocole : un appel à la fois, réponse trop longue tronquée', async () => {
        let running = 0, most = 0;
        const slow = async () => { running++; most = Math.max(most, running); await new Promise((r) => setTimeout(r, 15)); running--; return { big: 'x'.repeat(130000) }; };
        const t = setup({ 'mcp.comp': slow, 'mcp.project': slow });
        const [a] = await Promise.all([t.tool('get_comp'), t.tool('get_project'), t.tool('get_comp')]);
        assert.strictEqual(most, 1, 'appels jamais simultanés');
        assert.ok(a.content[0].text.length < 121000);
        assert.ok(/réponse tronquée/.test(a.content[0].text));
    });

    test('mcp protocole : check_layout dit erreur contre avertissement, ses angles morts, layer-missing / layer-hidden, budgetSeconds et infos ; get_scenes dit moving, unproven, partial et budgetSeconds', async () => {
        const t = setup({});
        const { tools } = (await t.rpc('tools/list')).result;
        const check = tools.find((x) => x.name === 'check_layout').description;
        for (const word of ['layer-missing', 'layer-hidden', 'budgetSeconds', 'infos: false', 'approximate', 'notChecked', 'moving: true', 'à corriger avant de montrer', 'peut être voulu', 'précompositions', '3D', 'caches', 'effets', 'animation de texte', 'times']) {
            assert.ok(check.indexOf(word) >= 0, 'check_layout : ' + word);
        }
        const scenes = tools.find((x) => x.name === 'get_scenes').description;
        for (const word of ['moving: true', 'unproven', 'milieu', 'précomposition', 'budgetSeconds', 'partial', 'until']) {
            assert.ok(scenes.indexOf(word) >= 0, 'get_scenes : ' + word);
        }
        const margin = tools.find((x) => x.name === 'check_layout').inputSchema.properties.margin.description;
        assert.ok(/0\.05 pour 5 %/.test(margin), 'margin est une part');
    });

    test('mcp protocole (calibrage) : get_scenes dit le repos des textes à 2 px et ambient ; check_layout dit digest d\'abord, les erreurs moving en avertissements, cover-lost = le cadre, layer-lost et keys-flattened en avertissement', async () => {
        const t = setup({});
        const { tools } = (await t.rpc('tools/list')).result;
        const scenes = tools.find((x) => x.name === 'get_scenes').description;
        for (const word of ['textes visibles ne bougent pas', '2 px', 'ambient: true', 'aucun repos de texte']) assert.ok(scenes.indexOf(word) >= 0, 'get_scenes : ' + word);
        const check = tools.find((x) => x.name === 'check_layout').description;
        for (const word of ['digest', 'Lis d\'abord', 'mesuré en mouvement', 'le cadre n\'est plus couvert', 'masque ou un cache', 'parent a changé', 'mouvement lent', 'la phrase dit pourquoi']) {
            assert.ok(check.indexOf(word) >= 0, 'check_layout : ' + word);
        }
        assert.ok(check.indexOf('digest') < check.indexOf('Erreurs :'), 'digest est dit avant les codes');
    });

    test('mcp protocole : get_scenes et check_layout relaient budgetSeconds et infos tels quels', async () => {
        const t = setup({ 'mcp.layout': (a) => ({ got: a }), 'mcp.scenes': (a) => ({ got: a }) });
        const c = await t.tool('check_layout', { compId: 7, budgetSeconds: 20, infos: false });
        assert.deepEqual(JSON.parse(c.content[0].text).got, { compId: 7, budgetSeconds: 20, infos: false });
        const s = await t.tool('get_scenes', { compId: 7, budgetSeconds: 300, timeoutSeconds: 400 });
        assert.deepEqual(JSON.parse(s.content[0].text).got, { compId: 7, budgetSeconds: 300, timeoutSeconds: 400 });
    });

    test('mcp protocole : le budgetSeconds envoyé à l\'hôte tient sous l\'attente (attente effective − 5 s, au moins 5) ; sans budget, rien n\'est ajouté tant que le défaut de l\'hôte (40) y tient', async () => {
        const t = setup({ 'mcp.layout': (a) => ({ got: a }), 'mcp.scenes': (a) => ({ got: a }) });
        const got = async (name, args) => JSON.parse((await t.tool(name, args)).content[0].text).got;
        for (const name of ['get_scenes', 'check_layout']) {
            assert.strictEqual((await got(name, { compId: 7, timeoutSeconds: 20 })).budgetSeconds, 15, name + ' : attente 20 s, sans budget : 15');
            assert.strictEqual((await got(name, { compId: 7, budgetSeconds: 120 })).budgetSeconds, 55, name + ' : budget 120, attente par défaut (60) : 55');
            assert.strictEqual((await got(name, { compId: 7, budgetSeconds: 30 })).budgetSeconds, 30, name + ' : budget 30 tient : relayé');
            assert.strictEqual('budgetSeconds' in (await got(name, { compId: 7 })), false, name + ' : sans budget, attente par défaut : rien d\'ajouté');
            assert.strictEqual((await got(name, { compId: 7, timeoutSeconds: 5 })).budgetSeconds, 5, name + ' : jamais sous 5 s');
        }
    });

    test('mcp protocole : réponse tronquée de get_scenes et check_layout : dit de réduire from / to, passer times, infos: false (pas limit, depth, path)', async () => {
        const big = () => ({ big: 'x'.repeat(130000) });
        const t = setup({ 'mcp.layout': big, 'mcp.scenes': big, 'mcp.comp': big });
        for (const name of ['check_layout', 'get_scenes']) {
            const text = (await t.tool(name, {})).content[0].text;
            assert.ok(/réponse tronquée/.test(text), name);
            if (name === 'check_layout') assert.ok(/from \/ to/.test(text) && /times/.test(text) && /infos: false/.test(text), name + ' : quoi faire');
            else {
                // get_scenes n'a ni times ni infos : son conseil ne parle que de ses arguments
                assert.ok(text.indexOf('réduis from / to, ou élargis step') >= 0, name + ' : quoi faire : ' + text.slice(-120));
                assert.ok(!/times/.test(text) && !/infos/.test(text), name + ' : pas les arguments de check_layout');
            }
            assert.ok(!/limit, depth, path/.test(text), name + ' : pas les arguments d\'un autre outil');
        }
        assert.ok(/limit, depth, path/.test((await t.tool('get_comp', {})).content[0].text), 'les autres outils gardent leur conseil');
    });

    test('mcp protocole : toolbox / moveKeep avec edges et compId mais sans time : avertissement, rien envoyé à After Effects ; avec time ou sans compId : envoyé', async () => {
        const t = setup({ 'toolbox.moveKeep': { status: { text: 'ok', level: 'ok' }, report: { done: 1 } } });
        const r = await t.tool('simini_tool', { tool: 'toolbox', action: 'moveKeep', args: { compId: 300, edges: { left: 56 } } });
        assert.strictEqual(t.calls.length, 0, 'rien envoyé');
        assert.ok(!r.isError, 'un avertissement, pas une erreur');
        const out = JSON.parse(r.content[0].text);
        assert.strictEqual(out.status.level, 'warn');
        assert.ok(/time/.test(out.status.text) && /repos/.test(out.status.text), out.status.text);
        assert.strictEqual(out.report, null);
        await t.tool('simini_tool', { tool: 'toolbox', action: 'moveKeep', args: { compId: 300, edges: { left: 56 }, time: 2 } });
        await t.tool('simini_tool', { tool: 'toolbox', action: 'moveKeep', args: { edges: { left: 56 } } });
        await t.tool('simini_tool', { tool: 'toolbox', action: 'moveKeep', args: { compId: 300, dx: 10, dy: 0 } });
        assert.strictEqual(t.calls.length, 3, 'avec time, sans compId, ou dx / dy : envoyé');
    });

    test('mcp protocole : nullFor et moveKeep disent que time vaut la tête de lecture et demandent un instant de repos ; capture_sheet dit que saveTo écrit un fichier et l\'attente de 30 s', async () => {
        const t = setup({});
        const { tools } = (await t.rpc('tools/list')).result;
        const d = tools.find((x) => x.name === 'simini_tool').description;
        const line = (name) => d.split('\n').find((l) => l.indexOf('- toolbox / ' + name + ' ') === 0);
        for (const name of ['nullFor', 'moveKeep']) {
            assert.ok(/tête de lecture/.test(line(name)) && /instant de repos/.test(line(name)), name);
        }
        assert.ok(/edges avec compId : time obligatoire/.test(line('moveKeep')), 'moveKeep : time obligatoire');
        const sheet = tools.find((x) => x.name === 'capture_sheet');
        assert.ok(/saveTo écrit un fichier/.test(sheet.description), 'saveTo écrit');
        assert.ok(/30 s/.test(sheet.inputSchema.properties.timeoutSeconds.description), 'attente du fichier : 30 s');
    });
};
