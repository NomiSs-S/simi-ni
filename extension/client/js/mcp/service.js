/*
 * Simi-ni : service Claude Code. Tourne dans l'extension invisible com.simini.mcp (page
 * claude.html), démarrée avec After Effects ou à la demande du hub.
 *
 * Lit les réglages (écrits par Réglages › Claude du hub), ouvre ou ferme le serveur MCP
 * local, et dialogue avec le hub par événements CEP (SIMINI.mcp.EVENTS) :
 *   reçoit  reload (relire les réglages), ping (renvoyer l'état), tab (onglet Claude actif),
 *           answer (réponse à une question) ;
 *   publie  state (après chaque changement), activity (après chaque appel de Claude),
 *           ask (question de Claude pour l'onglet actif).
 *
 *   SIMINI.mcp.startService({ cs, req, readJson? }) -> Promise(service)
 *   service : { apply(), state, stop() }
 */
(function (global) {
    'use strict';

    const SIMINI = global.SIMINI;
    const mcp = SIMINI.mcp;

    /** Promesse rejetée si p ne répond pas à temps : After Effects bloqué (boîte de dialogue, rendu). */
    mcp.withTimeout = function (p, ms) {
        let timer = null;
        const late = new Promise((resolve, reject) => {
            timer = global.setTimeout(() => reject(new Error('After Effects n\'a pas répondu en ' + Math.round(ms / 1000) +
                ' s (boîte de dialogue ouverte, rendu en cours ?). L\'action peut encore s\'exécuter quand il sera libre : vérifie avant de la relancer.')), ms);
        });
        return Promise.race([p, late]).finally(() => global.clearTimeout(timer));
    };

    /** Image à envoyer : le PNG tel quel s'il est assez petit, sinon réduit par un canevas
     *  (PNG, ou JPEG s'il reste trop lourd). */
    mcp.MAX_IMAGE_BYTES = 3.5 * 1024 * 1024;

    /** decorate(g, largeur, hauteur) : facultatif, peint par-dessus l'image (marges de capture_frame) ; l'image
     *  passe alors toujours par le canevas. Sans lui : exactement comme avant. */
    mcp.shrinkPng = function (doc, buf, maxSize, decorate) {
        const size = mcp.pngSize(buf);
        const base64 = buf.toString('base64');
        if (!decorate && size.width <= maxSize && size.height <= maxSize && base64.length <= mcp.MAX_IMAGE_BYTES) {
            return Promise.resolve({ data: base64, mimeType: 'image/png', width: size.width, height: size.height });
        }
        return new Promise((resolve, reject) => {
            const img = new (doc.defaultView.Image)();
            img.onload = () => {
                const k = Math.min(1, maxSize / Math.max(img.width, img.height));
                const canvas = doc.createElement('canvas');
                canvas.width = Math.max(1, Math.round(img.width * k));
                canvas.height = Math.max(1, Math.round(img.height * k));
                const g = canvas.getContext('2d');
                if (!g) { reject(new Error('réduction de l\'image impossible (pas de canevas)')); return; }
                g.drawImage(img, 0, 0, canvas.width, canvas.height);
                if (decorate) decorate(g, canvas.width, canvas.height);
                let url = canvas.toDataURL('image/png');
                if (url.length > mcp.MAX_IMAGE_BYTES) url = canvas.toDataURL('image/jpeg', 0.85);
                resolve({ data: url.slice(url.indexOf(',') + 1), mimeType: url.slice(5, url.indexOf(';')), width: canvas.width, height: canvas.height });
            };
            img.onerror = () => reject(new Error('PNG illisible'));
            img.src = 'data:image/png;base64,' + base64;
        });
    };

    /** Attente maximale d'une réponse à ask_user (Claude Code attend 15 min : MCP_TOOL_TIMEOUT). */
    mcp.ASK_TIMEOUT = 14 * 60 * 1000;

    mcp.startService = async function (opts) {
        const o = opts || {};
        let cs = o.cs;
        if (!cs) { try { cs = new global.CSInterface(); } catch (e) { cs = null; } }
        const req = o.req || SIMINI.nodeRequire();
        if (!cs || !req) return null;   // hors After Effects ou sans Node : rien à servir
        const fs = req('fs'), http = req('http'), path = req('path');
        const file = mcp.configFile(path, cs.getSystemPath(global.SystemPath.USER_DATA));
        const bridge = SIMINI.createBridge((script, cb) => cs.evalScript(script, cb));
        const readJson = o.readJson || SIMINI.readJson;
        let version = '0.0.0';
        try { version = readJson('tools.json').version; } catch (e) { /* version inconnue */ }

        const state = { enabled: false, running: false, port: null, error: null, errorCode: null, calls: 0, version };
        let server = null;
        let hostError = null;

        function emit(type, data) {
            try {
                const ev = new global.CSEvent(type, 'APPLICATION');
                ev.data = JSON.stringify(data);
                cs.dispatchEvent(ev);
            } catch (e) { /* hub absent : rien à prévenir */ }
        }
        const publish = () => emit(mcp.EVENTS.state, state);

        try {
            await bridge.call('simini', 'init', { root: cs.getSystemPath(global.SystemPath.EXTENSION) });
        } catch (e) {
            hostError = 'Cœur hôte : ' + e.message;
        }

        const call = (tool, fn, args, callOpts) => mcp.withTimeout(bridge.call(tool, fn, args),
            (callOpts && callOpts.timeoutMs) || mcp.DEFAULT_TIMEOUT * 1000);

        async function capture(a) {
            const r = await call('mcp', 'frame', { compId: a.compId, time: a.time });
            const buf = await mcp.waitForPng(fs, r.path, { timeoutMs: 30000 });
            try { fs.unlinkSync(r.path); } catch (e) { /* le cœur hôte la retirera au prochain rendu */ }
            const rendered = mcp.pngSize(buf);
            const img = await mcp.shrinkPng(global.document, buf, a.maxSize || mcp.CAPTURE_SIZE,
                a.margins ? (g, w, h) => mcp.drawMargins(g, 0, 0, w, h) : undefined);
            return {
                info: { comp: r.comp, time: r.time, frame: r.frame, rendered: [rendered.width, rendered.height], sent: [img.width, img.height] },
                data: img.data, mimeType: img.mimeType,
            };
        }

        // Questions de Claude (ask_user) : relayées à l'onglet Claude actif seulement
        // (en-tête X-Simini-Client) ; un Claude Code de terminal n'a personne pour répondre.
        let activeTab = '';
        let askSeq = 0;
        const pending = new Map();   // id -> { resolve, timer }
        function settle(id, text) {
            const p = pending.get(id);
            if (!p) return;
            pending.delete(id);
            global.clearTimeout(p.timer);
            p.resolve(text);
        }
        function ask(q, meta) {
            const client = (meta && meta.client) || '';
            if (!activeTab || client !== activeTab) return Promise.resolve(mcp.NOBODY);
            const id = 'q' + (++askSeq);
            return new Promise((resolve) => {
                const timer = global.setTimeout(() => settle(id, mcp.NO_ANSWER), mcp.ASK_TIMEOUT);
                pending.set(id, { resolve, timer });
                emit(mcp.EVENTS.ask, Object.assign({ id, client }, q));
            });
        }
        cs.addEventListener(mcp.EVENTS.answer, (e) => {
            const d = mcp.eventData(e);
            if (!d || !d.id) return;
            settle(d.id, d.cancelled || typeof d.text !== 'string' ? mcp.NO_ANSWER : d.text);
        });
        cs.addEventListener(mcp.EVENTS.tab, (e) => {
            const d = mcp.eventData(e);
            const next = (d && typeof d.client === 'string') ? d.client : '';
            if (next !== activeTab) for (const id of Array.from(pending.keys())) settle(id, mcp.NO_ANSWER);
            activeTab = next;
        });

        // Gestes du panneau (js/mcp/gestures.js) : fs de Node pour lire les PSD, réglages du panneau ;
        // capture_sheet : fs, path et le document (canevas) pour lire les frames, dessiner et écrire la planche
        const handle = mcp.createHandler({
            call, capture, version, ask,
            env: { fs, path, doc: global.document, settings: SIMINI.settings },
            onActivity: (a) => { state.calls++; emit(mcp.EVENTS.activity, a); },
        });

        // Réglages appliqués l'un après l'autre (deux clics rapides dans le hub)
        let busy = Promise.resolve();
        async function applyNow() {
            const cfg = mcp.readConfig(fs, file);
            const wanted = cfg.enabled && !!cfg.token;
            if (server && (!wanted || server.port !== cfg.port || server.token !== cfg.token)) {
                await server.stop();
                server = null;
            }
            state.error = hostError;
            state.errorCode = null;
            if (wanted && !server) {
                const s = mcp.createServer({ http, port: cfg.port, token: cfg.token, handle });
                try {
                    await s.start();
                    server = s;
                } catch (e) {
                    state.errorCode = e.code || 'ERROR';
                    state.error = e.code === 'EADDRINUSE'
                        ? 'Port ' + cfg.port + ' déjà pris par un autre programme'
                        : 'Serveur : ' + e.message;
                }
            }
            state.enabled = cfg.enabled;
            state.running = !!server;
            state.port = server ? cfg.port : null;
            publish();
        }
        function apply() {
            busy = busy.then(applyNow, applyNow);
            return busy;
        }

        cs.addEventListener(mcp.EVENTS.reload, () => { apply(); });
        cs.addEventListener(mcp.EVENTS.ping, publish);
        await apply();

        return {
            state,
            apply,
            handle,
            stop: async () => { if (server) await server.stop(); server = null; state.running = false; },
        };
    };
})(window);
