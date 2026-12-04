/*
 * Simi-ni : espace de noms du panneau (registre des outils, réglages, utilitaires).
 * Complété par les autres fichiers de js/ (bridge, ui, hub, standalone).
 */
(function (global) {
    'use strict';

    const SIMINI = global.SIMINI = global.SIMINI || {};

    /** Définitions des outils côté panneau : id -> { help, mount(view, ctx) }. */
    SIMINI.toolDefs = SIMINI.toolDefs || {};

    SIMINI.registerTool = function (id, def) {
        SIMINI.toolDefs[id] = def;
    };

    /** "1 enfant", "3 enfants". */
    SIMINI.plural = function (n, one, many) {
        return n + ' ' + (n === 1 ? one : many);
    };

    /** Déplace l'élément d'indice from à l'indice to (copie du tableau). */
    SIMINI.moveItem = function (items, from, to) {
        const out = items.slice();
        const [it] = out.splice(from, 1);
        out.splice(Math.max(0, Math.min(out.length, to)), 0, it);
        return out;
    };

    /** Réglages du panneau (localStorage, clés préfixées « simini. »). */
    SIMINI.settings = {
        get(key, fallback) {
            try {
                const v = global.localStorage.getItem('simini.' + key);
                return v === null || v === undefined ? fallback : v;
            } catch (e) {
                return fallback;
            }
        },
        set(key, value) {
            try { global.localStorage.setItem('simini.' + key, String(value)); } catch (e) { /* pas de stockage */ }
        },
    };

    /** Règles de l'outil Libellés (réglage JSON « labels.rules ») ; null si absentes ou illisibles : l'hôte
     *  prend alors les siennes. Lues par l'import des PSD (panneau et geste de Claude Code). */
    SIMINI.labelRules = function (store) {
        try {
            const r = JSON.parse((store || SIMINI.settings).get('labels.rules', ''));
            return (r && typeof r === 'object') ? r : null;
        } catch (e) { return null; }
    };

    // --- Thème : suivre la couleur de panneau d'After Effects --------------------
    // Gris de la charte (valeur 0-255 d'un gris neutre), décalés ensemble.
    const SHADES = {
        '--bg-deep': 0x16, '--bg-inset': 0x1B, '--bg-bar': 0x1D, '--bg-panel': 0x23,
        '--bg-hover': 0x2A, '--bg-surface': 0x2C, '--bg-control': 0x34, '--segment-on': 0x3E, '--line': 0x3B,
    };
    const BASE = 0x23;
    const MAX_DELTA = 16;   // au-delà, le texte clair de la charte deviendrait illisible

    /** Décale les gris de la charte vers la couleur de panneau d'AE. Renvoie le décalage appliqué. */
    SIMINI.setPanelColor = function (r, g, b) {
        const grey = Math.round((r + g + b) / 3);
        const delta = Math.max(-MAX_DELTA, Math.min(MAX_DELTA, grey - BASE));
        const style = global.document.documentElement.style;
        for (const [name, v] of Object.entries(SHADES)) {
            const x = Math.max(0, Math.min(255, v + delta));
            style.setProperty(name, 'rgb(' + x + ', ' + x + ', ' + x + ')');
        }
        return delta;
    };

    /** Applique la couleur de panneau d'AE et suit ses changements (cs = CSInterface). */
    SIMINI.applyTheme = function (cs) {
        function apply() {
            try {
                const c = cs.getHostEnvironment().appSkinInfo.panelBackgroundColor.color;
                SIMINI.setPanelColor(c.red, c.green, c.blue);
            } catch (e) { /* hors After Effects : on garde la charte */ }
        }
        apply();
        try { cs.addEventListener('com.adobe.csxs.events.ThemeColorChanged', apply); } catch (e) { /* idem */ }
    };

    /** Réclame à After Effects les touches des raccourcis du panneau (sinon il garde pour lui
     *  les combinaisons avec Ctrl, Alt ou Cmd), puis suit chaque changement de raccourci.
     *  Renvoie false hors CEP ou sans registerKeyEventsInterest. */
    SIMINI.claimKeys = function (cs) {
        if (!cs || typeof cs.registerKeyEventsInterest !== 'function' || !SIMINI.keys) return false;
        let os = 'win';
        try { if (/mac/i.test(cs.getOSInformation())) os = 'mac'; } catch (e) { /* Windows par défaut */ }
        const push = () => {
            try { cs.registerKeyEventsInterest(JSON.stringify(SIMINI.keys.interest(os))); } catch (e) { /* hôte sans cette fonction */ }
        };
        SIMINI.keys.onChange(push);
        push();
        return true;
    };

    /** require de Node dans le panneau (CEP avec --enable-nodejs, contexte séparé : cep_node), ou null. */
    SIMINI.nodeRequire = function () {
        if (global.cep_node && typeof global.cep_node.require === 'function') return global.cep_node.require;
        return typeof global.require === 'function' ? global.require : null;
    };

    /** Lance un programme du système et attend sa fin (Node de CEP : --enable-nodejs dans le
     *  manifeste). Arguments passés tels quels, sans shell ni fenêtre. Rejette avec
     *  code 'NO_NODE' si Node n'est pas dans le panneau (navigateur, tests).
     *  opts.anyExit : un code de sortie non nul n'est pas une erreur (explorer.exe rend 1). */
    SIMINI.runProgram = function (file, args, opts) {
        const req = SIMINI.nodeRequire();
        if (!req) return Promise.reject(Object.assign(new Error('Node indisponible dans le panneau'), { code: 'NO_NODE' }));
        const anyExit = !!(opts && opts.anyExit);
        return new Promise((resolve, reject) => {
            req('child_process').execFile(file, args || [], { windowsHide: true, timeout: 20000 }, (err, stdout, stderr) => {
                if (err && !(anyExit && typeof err.code === 'number')) reject(new Error(String(stderr || err.message).trim() || 'échec de ' + file));
                else resolve(String(stdout));
            });
        });
    };

    /** Conditions d'un outil (« requires » dans tools.json) : nom -> fonction qui dit si la
     *  machine les remplit. Un outil les déclare en se chargeant (ex. VFX : SIMINI.requirements.vfx). */
    SIMINI.requirements = SIMINI.requirements || {};

    /** La liste sans les outils dont la condition n'est pas remplie ici (condition inconnue :
     *  outil masqué aussi). Le hub l'applique ; le panneau isolé d'un tel outil explique pourquoi. */
    SIMINI.availableTools = function (list) {
        const ok = (t) => {
            if (!t.requires) return true;
            const check = SIMINI.requirements[t.requires];
            try { return typeof check === 'function' && !!check(); } catch (e) { return false; }
        };
        return Object.assign({}, list, { tools: list.tools.filter(ok) });
    };

    // --- Démarrage des pages ----------------------------------------------------

    /** Lit un JSON local (XHR synchrone ; un fichier local répond avec le statut 0). */
    SIMINI.readJson = function (url) {
        const xhr = new global.XMLHttpRequest();
        xhr.open('GET', url, false);
        xhr.send(null);
        if (xhr.status !== 0 && xhr.status !== 200) throw new Error('Lecture impossible : ' + url);
        return JSON.parse(xhr.responseText);
    };

    SIMINI.loadScript = function (src) {
        return new Promise((resolve, reject) => {
            const s = global.document.createElement('script');
            s.src = src;
            s.onload = () => resolve();
            s.onerror = () => reject(new Error('Script introuvable : ' + src));
            global.document.head.append(s);
        });
    };

    /** Outil d'un panneau isolé : identifiant d'extension com.simini.tool.<id>, sinon ?tool=<id>. */
    SIMINI.standaloneToolId = function (cs) {
        try {
            const m = /^com\.simini\.tool\.(.+)$/.exec(cs.getExtensionID());
            if (m) return m[1];
        } catch (e) { /* pas de CSInterface */ }
        try {
            return new global.URLSearchParams(global.location.search).get('tool');
        } catch (e) {
            return null;
        }
    };

    /** Démarre la page : mode « hub » (index.html) ou « standalone » (tool.html). */
    SIMINI.boot = async function (mode) {
        const root = global.document.getElementById('app');
        let cs = null;
        try { cs = new global.CSInterface(); } catch (e) { cs = null; }
        if (cs) SIMINI.applyTheme(cs);

        const errors = [];
        let list;
        try {
            list = SIMINI.readJson('tools.json');
        } catch (e) {
            root.textContent = 'Simi-ni : liste des outils illisible (' + e.message + ')';
            return null;
        }

        const evalScript = cs
            ? (script, cb) => cs.evalScript(script, cb)
            : (script, cb) => cb('EvalScript error.');
        const bridge = SIMINI.bridge = SIMINI.createBridge(evalScript);

        for (const tool of list.tools) {
            try { await SIMINI.loadScript(tool.script); } catch (e) { errors.push(e.message); }
        }

        try {
            const extRoot = cs ? cs.getSystemPath(global.SystemPath.EXTENSION) : '';
            const host = await bridge.call('simini', 'init', { root: extRoot });
            if (host && host.errors) errors.push(...host.errors);
        } catch (e) {
            errors.push('Cœur hôte : ' + e.message);
        }

        let app;
        try {
            if (mode !== 'standalone') list = SIMINI.availableTools(list);
            app = mode === 'standalone'
                ? SIMINI.startStandalone({ root, list, bridge, toolId: SIMINI.standaloneToolId(cs) })
                : SIMINI.startHub({
                    root, list, bridge, openExtension: cs ? (id) => cs.requestOpenExtension(id, '') : null,
                    claude: (SIMINI.mcp && SIMINI.mcp.hubEnv) ? SIMINI.mcp.hubEnv(cs) : null,
                });
            await app.ready;
        } catch (e) {
            // Sans cela, une erreur ici laisse un panneau vide sans explication.
            root.textContent = 'Simi-ni : démarrage impossible (' + e.message + ')';
            return null;
        }
        SIMINI.claimKeys(cs);
        const migrated = SIMINI.migrate ? SIMINI.migrate.statusText(SIMINI.migrate.last) : '';
        if (errors.length) app.status.set(errors.join(' · '), 'warn');
        else if (migrated) app.status.set(migrated, 'ok');
        return app;
    };
})(window);
