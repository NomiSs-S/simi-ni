/*
 * Simi-ni : vue de l'outil VFX (roto d'un objet dans un rush, par les outils de SIMI).
 *
 * Le panneau fait le lien entre After Effects et Python :
 *  1. l'hôte lit le calque sélectionné et son masque (host/tools/vfx.jsx : inspect) ;
 *  2. le panneau écrit le travail dans 02_RESSOURCES/04_VFX/<RUSH>/travail.json et lance
 *     Python (vfx/lancer_roto.py de SIMING_MAX), détaché : After reste libre pendant le calcul ;
 *  3. il lit etat.json chaque seconde (barre d'avancement) ; le panneau peut être fermé et
 *     rouvert, le travail en cours est retrouvé (réglage vfx.job) ;
 *  4. à la fin, l'hôte importe (importer) : précomp RUSH_<rush> qui remplace le rush.
 *
 * L'outil n'apparaît que sur une machine où les outils VFX sont installés
 * (SIMINI.vfx.config() : fichier simi-vfx.json écrit par vfx/installer.sh).
 */
(function (global) {
    'use strict';

    const SIMINI = global.SIMINI;
    const ui = SIMINI.ui;
    const h = ui.h;

    // --- Configuration de la machine (partagée avec le démarrage : outil masqué sans elle) ----

    SIMINI.vfx = SIMINI.vfx || {};
    SIMINI.requirements = SIMINI.requirements || {};
    SIMINI.requirements.vfx = () => !!SIMINI.vfx.config();

    /** Chemin du fichier simi-vfx.json selon le système (même dossier que l'environnement Python). */
    SIMINI.vfx.configPath = function (platform, home, appData) {
        if (platform === 'win32') return (appData || (home + '\\AppData\\Roaming')) + '\\SIMI\\outils\\vision\\simi-vfx.json';
        return home + '/Library/Application Support/SIMI/outils/vision/simi-vfx.json';
    };

    /** { python, scripts } si les outils VFX sont installés ici (Node du panneau), sinon null. */
    SIMINI.vfx.config = function (req) {
        req = req || SIMINI.nodeRequire();
        if (!req) return null;
        try {
            const fs = req('fs');
            const os = req('os');
            const proc = global.process || (global.cep_node && global.cep_node.process) || {};
            const p = SIMINI.vfx.configPath(os.platform(), os.homedir(), (proc.env || {}).APPDATA);
            const c = JSON.parse(fs.readFileSync(p, 'utf8'));
            if (!c || !c.python || !c.scripts) return null;
            if (!fs.existsSync(c.python) || !fs.existsSync(c.scripts + '/lancer_roto.py')) return null;
            return { python: c.python, scripts: c.scripts };
        } catch (e) {
            return null;
        }
    };

    /** « SAM suit l'objet · 34 % · 2 min » */
    SIMINI.vfx.progressText = function (etat, now) {
        if (!etat) return 'Démarrage…';
        const pct = Math.round(100 * Math.max(0, Math.min(1, etat.avancement || 0)));
        const min = etat.depuis ? Math.floor(Math.max(0, now / 1000 - etat.depuis) / 60) : 0;
        return (etat.message || 'En cours') + ' · ' + pct + ' %' + (min > 0 ? ' · ' + min + ' min' : '');
    };

    const HELP = {
        intro: 'Détoure un objet dans un rush : SAM le suit, une relecture corrige ses fautes, le bord est affiné au sous-pixel. Le résultat revient en précomp RUSH_, à la place du rush.',
        groups: [
            { title: 'Détourer', items: [
                { icon: 'masque', name: 'Le cadre', text: 'Sur le calque du rush, trace un masque rectangle autour de l\'objet, à l\'image où il se voit le mieux. Nomme le masque (« ballon ») pour nommer l\'objet.' },
                { icon: 'masque', name: 'Lancer', text: 'Laisse la tête de lecture sur cette image, sélectionne le calque, Détourer. Seul le morceau du rush utilisé dans la comp est calculé.' },
                { icon: 'attention', name: 'Pendant le calcul', text: 'Continue à travailler, ferme même le panneau : le calcul se poursuit, l\'import se fait à sa réouverture. Environ 10 minutes pour 2 secondes sur le Mac.' },
            ] },
            { title: 'Le résultat', items: [
                { icon: 'dossier', name: 'RUSH_', text: 'Précomp à la durée du rush : plaque, « objet (détouré) » (ce qui est glissé dessous passe derrière l\'objet), cache. Étalonne toute la précomp, pas la plaque.' },
                { icon: 'attention', name: 'À relire', text: 'Les images que la relecture n\'a pas pu trancher portent un marqueur « SIMI · roto à relire ». La planche montre tout ce qui a été fait.' },
            ] },
        ],
        footer: 'Fichiers dans 02_RESSOURCES/04_VFX/<RUSH>/ du projet.',
    };

    function mount(view, ctx) {
        const settings = ctx.settings;
        const req = ctx.nodeRequire ? ctx.nodeRequire() : SIMINI.nodeRequire();
        const cfg = ctx.vfxConfig !== undefined ? ctx.vfxConfig : SIMINI.vfx.config(req);
        const timers = ctx.timers || global;
        const now = ctx.now || (() => Date.now());
        let busy = null;
        let poll = null;

        const banner = ui.banner({ role: 'missing' });
        const primary = ui.primaryButton({ label: 'Détourer le calque', role: 'primary', onClick: () => start() });
        const bar = h('div', { class: 's-progress', 'data-role': 'progress' }, h('div', { class: 's-progress-fill' }));
        const barText = h('div', { class: 's-hint', 'data-role': 'progress-text' });
        const cancel = h('button', { class: 's-btn', type: 'button', 'data-role': 'cancel', text: 'Annuler', onclick: () => stop() });
        const running = h('div', { class: 's-stack', 'data-role': 'running', hidden: true }, bar, barText, cancel);
        const report = h('pre', { class: 's-hint s-report', 'data-role': 'report', hidden: true });
        const planche = h('button', { class: 's-btn', type: 'button', 'data-role': 'planche', text: 'Voir la planche', hidden: true });
        const hint = h('div', { class: 's-hint', text: 'Un masque autour de l\'objet sur le calque du rush, la tête de lecture sur cette image.' });

        view.append(banner, h('div', { class: 's-stack' }, hint, primary), running, report, planche);

        if (!cfg) {
            banner.set('Outils VFX non installés sur cette machine (vfx/installer.sh de SIMING_MAX)');
            primary.set({ enabled: false });
            ctx.status.set('Outils VFX non installés', 'warn');
            return { ready: Promise.resolve(), idle: () => Promise.resolve(), getJob: () => null };
        }
        const fs = req('fs');
        const path = req('path');

        // --- Travail en cours (survit à la fermeture du panneau) -------------------------
        const loadJob = () => { try { return JSON.parse(settings.get('vfx.job', '') || 'null'); } catch (e) { return null; } };
        const saveJob = (j) => settings.set('vfx.job', j ? JSON.stringify(j) : '');
        const readEtat = (j) => { try { return JSON.parse(fs.readFileSync(path.join(j.dossier, 'etat.json'), 'utf8')); } catch (e) { return null; } };

        function showRunning(on) {
            running.hidden = !on;
            primary.set({ enabled: !on });
        }

        function setProgress(etat) {
            bar.firstChild.style.width = Math.round(100 * Math.max(0, Math.min(1, (etat && etat.avancement) || 0))) + '%';
            barText.textContent = SIMINI.vfx.progressText(etat, now());
        }

        function watch(job) {
            showRunning(true);
            if (poll) timers.clearInterval(poll);
            const tick = () => {
                const etat = readEtat(job);
                setProgress(etat);
                if (etat && etat.erreur) {
                    finish();
                    ctx.status.set('Le roto s\'est arrêté : ' + etat.erreur, 'error');
                } else if (etat && etat.fini) {
                    finish();
                    importJob(job, etat);
                }
            };
            poll = timers.setInterval(tick, 1000);
            tick();
        }

        function finish() {
            if (poll) timers.clearInterval(poll);
            poll = null;
            showRunning(false);
            saveJob(null);
        }

        // --- Lancer ------------------------------------------------------------------------
        async function start() {
            if (busy || loadJob()) return busy;
            busy = (async () => {
                const st = await ctx.bridge.call('vfx', 'inspect', {});
                ctx.status.set(st.status.text, st.status.level);
                if (!st.job) return;
                const job = st.job;
                fs.mkdirSync(job.dossier, { recursive: true });
                const travail = path.join(job.dossier, 'travail.json');
                fs.writeFileSync(travail, JSON.stringify(job.travail, null, 1), 'utf8');
                try { fs.unlinkSync(path.join(job.dossier, 'etat.json')); } catch (e) { /* première fois */ }
                const child = req('child_process').spawn(cfg.python, ['-I', path.join(cfg.scripts, 'lancer_roto.py'), travail], {
                    cwd: job.dossier, detached: true, stdio: 'ignore', windowsHide: true,
                });
                child.unref();
                const saved = { dossier: job.dossier, sourceId: job.sourceId, remplacer: job.remplacer, pid: child.pid, rush: job.travail.rush };
                saveJob(saved);
                report.hidden = true;
                planche.hidden = true;
                watch(saved);
            })().catch((e) => ctx.status.set(e.message, 'error')).finally(() => { busy = null; });
            return busy;
        }

        function stop() {
            const job = loadJob();
            const proc = global.process || (global.cep_node && global.cep_node.process);
            if (job && job.pid && proc) { try { proc.kill(job.pid); } catch (e) { /* déjà fini */ } }
            finish();
            ctx.status.set('Roto annulé', 'warn');
        }

        // --- Importer ----------------------------------------------------------------------
        async function importJob(job, etat) {
            try {
                const st = await ctx.bridge.call('vfx', 'importer', {
                    scripts: cfg.scripts, manifeste: etat.manifeste, sourceId: job.sourceId, remplacer: job.remplacer,
                });
                ctx.status.set(st.status.text, st.status.level);
                report.textContent = st.report || '';
                report.hidden = !st.report;
                const p = path.join(job.dossier, 'ROTO');
                const jpg = fs.existsSync(p) ? fs.readdirSync(p).filter((f) => /_relecture\.jpg$/.test(f)) : [];
                if (jpg.length) {
                    planche.hidden = false;
                    planche.onclick = () => SIMINI.runProgram(global.navigator && /Win/.test(global.navigator.platform) ? 'explorer.exe' : 'open',
                        [path.join(p, jpg[0])], { anyExit: true });
                }
            } catch (e) {
                ctx.status.set('Import du roto : ' + e.message, 'error');
            }
        }

        const pending = loadJob();
        if (pending) {
            ctx.status.set('Roto en cours sur ' + (pending.rush || 'un rush') + '…', 'info');
            watch(pending);
        }
        const ready = pending ? Promise.resolve() : ctx.bridge.call('vfx', 'init', {})
            .then((st) => ctx.status.set(st.status.text, st.status.level))
            .catch((e) => ctx.status.set(e.message, 'error'));
        return {
            ready,
            idle: () => busy || Promise.resolve(),
            getJob: loadJob,
            _tick: () => { const j = loadJob(); if (j) watch(j); },
        };
    }

    SIMINI.registerTool('vfx', { help: HELP, mount });
})(window);
