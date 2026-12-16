/*
 * Simi-ni : vue de l'outil VFX (roto d'un objet dans un rush, par les outils de SIMI).
 *
 * Le panneau fait le lien entre After Effects et Python :
 *  1. l'hôte lit le calque sélectionné et son masque (host/tools/vfx.jsx : inspect) ;
 *  2. le panneau écrit le travail dans 02_RESSOURCES/04_VFX/<RUSH>/travail.json et lance
 *     Python (vfx/lancer_roto.py de SIMI), détaché : After reste libre pendant le calcul ;
 *  3. il lit etat.json chaque seconde (barre d'avancement) ; le panneau peut être fermé et
 *     rouvert, le travail en cours est retrouvé (réglage vfx.job) ;
 *  4. à la fin, l'hôte importe (importer) : précomp RUSH_<rush> qui remplace le rush.
 *
 * L'outil n'apparaît que sur une machine où les outils VFX sont installés
 * (SIMINI.vfx.config() : fichier simi-vfx.json écrit par vfx/installer.sh).
 *
 * SAM 3 (PC à carte NVIDIA, préparé par vfx/PREPARER_SAM3.bat) : l'objet peut être décrit par
 * des mots, sans masque (« t-shirt rouge » -> « red t-shirt », un seul objet ou tous), et le
 * suivi d'un cadre passe par SAM 3 au lieu de SAM 2.1.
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

    /** { python, scripts, sam3, preparer } si les outils VFX sont installés ici (Node du panneau), sinon null.
     *  sam3 : SAM 3 prêt sur ce poste (« sam3.pret » écrit par vfx/preparer_sam3.py, PC à carte NVIDIA).
     *  preparer : le double-clic qui prépare SAM 3 (PC seulement), s'il existe et que SAM 3 n'est pas prêt. */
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
            const out = { python: c.python, scripts: c.scripts, sam3: !!(c.sam3 && c.sam3.pret) };
            const bat = c.scripts + '\\PREPARER_SAM3.bat';
            if (!out.sam3 && os.platform() === 'win32' && fs.existsSync(bat)) out.preparer = bat;
            return out;
        } catch (e) {
            return null;
        }
    };

    // --- Des mots pour SAM 3 ------------------------------------------------------------
    // SAM 3 comprend de courts groupes nominaux en anglais (« red t-shirt »). Simon écrit en
    // français : les mots courants du motion design sont traduits ici, le reste part tel quel.

    const PHRASES = {
        'pot de fleur': 'flower pot', 'pot de fleurs': 'flower pot', 'sac a main': 'handbag', 'verre d eau': 'glass of water',
        'chariot de courses': 'shopping cart', 'caddie': 'shopping cart', 'boite de conserve': 'can',
        'paire de chaussures': 'pair of shoes', 'feu d artifice': 'firework',
        'plaque d immatriculation': 'license plate', 'brosse a dents': 'toothbrush', 'tasse de cafe': 'coffee cup',
    };
    const NOUNS = {
        personne: 'person', personnes: 'people', gens: 'people', homme: 'man', femme: 'woman', enfant: 'child', bebe: 'baby',
        fille: 'girl', garcon: 'boy', mannequin: 'model', visage: 'face', tete: 'head', cheveux: 'hair', main: 'hand',
        bras: 'arm', jambe: 'leg', pied: 'foot', corps: 'body', silhouette: 'person', chien: 'dog', chat: 'cat',
        oiseau: 'bird', cheval: 'horse', poisson: 'fish', voiture: 'car', moto: 'motorcycle', velo: 'bicycle',
        camion: 'truck', bus: 'bus', avion: 'airplane', bateau: 'boat', train: 'train', roue: 'wheel', ballon: 'ball',
        balle: 'ball', bouteille: 'bottle', flacon: 'bottle', verre: 'glass', tasse: 'cup', mug: 'mug', canette: 'can',
        boite: 'box', carton: 'cardboard box', paquet: 'package', emballage: 'packaging', produit: 'product', pot: 'jar',
        tube: 'tube', sac: 'bag', valise: 'suitcase', chaussure: 'shoe', basket: 'sneaker', botte: 'boot',
        tshirt: 't-shirt', vetement: 'clothing', vetements: 'clothes', chemise: 'shirt', pull: 'sweater', sweat: 'sweatshirt',
        veste: 'jacket', manteau: 'coat', robe: 'dress', jupe: 'skirt', pantalon: 'pants', jean: 'jeans', short: 'shorts',
        pyjama: 'pajamas', maillot: 'swimsuit', casquette: 'cap', chapeau: 'hat', bonnet: 'beanie', echarpe: 'scarf',
        lunettes: 'glasses', montre: 'watch', bijou: 'jewelry', collier: 'necklace', cintre: 'hanger', etiquette: 'label',
        telephone: 'phone', smartphone: 'phone', portable: 'phone', ordinateur: 'laptop', ecran: 'screen',
        television: 'television', tele: 'television', tablette: 'tablet', logo: 'logo', affiche: 'poster', panneau: 'sign',
        drapeau: 'flag', livre: 'book', jouet: 'toy', peluche: 'stuffed animal', fleur: 'flower', plante: 'plant',
        arbre: 'tree', feuille: 'leaf', herbe: 'grass', ciel: 'sky', nuage: 'cloud', soleil: 'sun', mer: 'sea', eau: 'water',
        montagne: 'mountain', route: 'road', batiment: 'building', maison: 'house', fenetre: 'window', porte: 'door',
        mur: 'wall', sol: 'floor', table: 'table', chaise: 'chair', canape: 'sofa', lit: 'bed', lampe: 'lamp',
        assiette: 'plate', nourriture: 'food', gateau: 'cake', pomme: 'apple', fruit: 'fruit', burger: 'burger',
        pizza: 'pizza', glace: 'ice cream', parapluie: 'umbrella', fumee: 'smoke', feu: 'fire', ombre: 'shadow',
        tableau: 'painting', cadre: 'frame', miroir: 'mirror', bougie: 'candle', cadeau: 'gift', guitare: 'guitar',
    };
    const ADJECTIVES = {
        rouge: 'red', bleu: 'blue', vert: 'green', jaune: 'yellow', noir: 'black', blanc: 'white', blanche: 'white',
        gris: 'gray', rose: 'pink', orange: 'orange', violet: 'purple', violette: 'purple', marron: 'brown',
        beige: 'beige', dore: 'gold', argente: 'silver', blond: 'blonde', brun: 'brown-haired', roux: 'red-haired',
        grand: 'big', petit: 'small', raye: 'striped', fleuri: 'floral', transparent: 'transparent', gauche: 'left',
        droite: 'right', premier: 'first', jeune: 'young', vieux: 'old', vieille: 'old',
    };
    const DROP = { le: 1, la: 1, les: 1, l: 1, un: 1, une: 1, des: 1, du: 1, de: 1, d: 1, the: 1, a: 1, an: 1 };
    const ENGLISH = new Set([].concat(Object.values(NOUNS), Object.values(ADJECTIVES), Object.values(PHRASES))
        .join(' ').split(/[\s-]+/));

    const plain = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, ' ').trim();
    /** Un mot du lexique, au singulier comme au pluriel ou au féminin (« rouges », « vertes »). */
    function lookup(dict, w) {
        if (dict[w]) return dict[w];
        for (const cut of [/s$/, /x$/, /e$/, /es$/]) {
            const r = w.replace(cut, '');
            if (r !== w && dict[r]) return dict[r];
        }
        return null;
    }

    /** « le t-shirt rouge » -> { prompt: 'red t-shirt', known: true }. known : tous les mots compris
     *  (traduits, ou déjà en anglais) ; sinon le texte part tel quel pour les mots inconnus. */
    SIMINI.vfx.toPrompt = function (text) {
        const all = plain(text).replace(/\b(tee|t) shirts?\b/g, 'tshirt').replace(/\bsweat shirts?\b/g, 'sweat');
        if (!all) return { prompt: '', known: false };
        if (PHRASES[all]) return { prompt: PHRASES[all], known: true };
        const lead = all.split(' ');
        while (lead.length > 1 && DROP[lead[0]]) lead.shift();   // « un pot de fleurs » -> « pot de fleurs »
        if (PHRASES[lead.join(' ')]) return { prompt: PHRASES[lead.join(' ')], known: true };
        const words = lead.filter((w) => !DROP[w]);
        const rest = words.join(' ');
        const adj = [];
        const nouns = [];
        let known = true;
        for (const w of words) {
            const a = lookup(ADJECTIVES, w);
            const n = lookup(NOUNS, w);
            if (n) nouns.push(n);
            else if (a) adj.push(a);
            else { nouns.push(w); if (!ENGLISH.has(w)) known = false; }
        }
        return { prompt: adj.concat(nouns).join(' ') || rest, known };
    };

    /** Champs du moteur ajoutés à travail.json (lus par vfx/lancer_roto.py de SIMI).
     *  Cadre : « auto » (SAM 3 s'il est prêt, sinon SAM 2.1) ; les mots, s'il y en a, ne servent
     *  qu'à nommer. Texte : SAM 3 obligatoire, avec les mots traduits et un seul objet ou tous. */
    SIMINI.vfx.engineFields = function (mode, typed, all, sam3) {
        if (mode === 'texte') return { moteur: 'sam3', texte: SIMINI.vfx.toPrompt(typed).prompt, tous: !!all };
        return { moteur: sam3 ? 'auto' : 'sam2', texte: null, tous: false };
    };

    /** « SAM suit l'objet · 34 % · 2 min » */
    SIMINI.vfx.progressText = function (etat, now) {
        if (!etat) return 'Démarrage…';
        const pct = Math.round(100 * Math.max(0, Math.min(1, etat.avancement || 0)));
        const min = etat.depuis ? Math.floor(Math.max(0, now / 1000 - etat.depuis) / 60) : 0;
        return (etat.message || 'En cours') + ' · ' + pct + ' %' + (min > 0 ? ' · ' + min + ' min' : '');
    };

    const HELP = {
        intro: 'Détoure un objet dans un rush : SAM le suit, une relecture corrige ses fautes, le bord est affiné au sous-pixel. Le résultat revient en précomp RUSH_, à la place du rush. Sur le PC, SAM 3 trouve aussi l\'objet par son nom.',
        groups: [
            { title: 'Détourer', items: [
                { icon: 'chercher', name: 'Par son nom (SAM 3)', text: 'Écris ce qu\'il faut détourer (« t-shirt rouge », « femme »), sélectionne le rush, Détourer : pas de masque. Un seul : le plus net ; Tous : chacun son cache.' },
                { icon: 'masque', name: 'Par un cadre', text: 'Un masque autour de l\'objet, la tête de lecture sur cette image. Le cadre l\'emporte sur le nom : pour un objet précis parmi d\'autres. Le nom du masque nomme l\'objet.' },
                { icon: 'attention', name: 'Pendant le calcul', text: 'Continue à travailler, ferme même le panneau : le calcul se poursuit, l\'import se fait à sa réouverture. Seul le morceau utilisé dans la comp est calculé.' },
            ] },
            { title: 'Le résultat', items: [
                { icon: 'dossier', name: 'RUSH_', text: 'Précomp à la durée du rush : plaque, « objet (détouré) » (ce qui est glissé dessous passe derrière l\'objet), cache. Étalonne toute la précomp, pas la plaque.' },
                { icon: 'attention', name: 'À relire', text: 'Les images que la relecture n\'a pas pu trancher portent un marqueur « SIMI · roto à relire ». La planche montre tout ce qui a été fait.' },
            ] },
            { title: 'SAM 3', items: [
                { icon: 'reglages', name: 'Préparer', text: 'Une fois sur le PC : Préparer SAM 3, puis colle ton jeton Hugging Face (accès à facebook/sam3) dans la fenêtre. Le modèle se télécharge, puis tout tourne hors ligne.' },
                { icon: 'chercher', name: 'Les mots', text: 'SAM 3 lit l\'anglais : les mots courants sont traduits (« t-shirt rouge » devient « red t-shirt »). Un mot inconnu part tel quel : écris-le en anglais.' },
            ] },
        ],
        footer: 'Fichiers dans 02_RESSOURCES/04_VFX/<RUSH>/ du projet.',
    };

    const COUNT = ['Un seul', 'Tous'];

    function mount(view, ctx) {
        const settings = ctx.settings;
        const req = ctx.nodeRequire ? ctx.nodeRequire() : SIMINI.nodeRequire();
        const readConfig = () => (ctx.vfxConfig !== undefined ? ctx.vfxConfig : SIMINI.vfx.config(req));
        let cfg = readConfig();
        const timers = ctx.timers || global;
        const now = ctx.now || (() => Date.now());
        let busy = null;
        let poll = null;
        let waitSam3 = null;

        const banner = ui.banner({ role: 'missing' });
        const subject = ui.textField({
            value: settings.get('vfx.subject', ''), placeholder: 'Que détourer ? ex. t-shirt rouge, femme', label: 'Ce qu\'il faut détourer',
            role: 'subject', onCommit: (t) => { settings.set('vfx.subject', t.trim()); refresh(); },
        });
        subject.input.addEventListener('input', () => refresh());
        subject.input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); start(); } });
        const count = ui.segmented({ labels: COUNT, role: 'count', onChange: (i) => { settings.set('vfx.all', i === 1 ? '1' : ''); refresh(); } });
        count.select(settings.get('vfx.all', '') ? 1 : 0);
        const translated = h('div', { class: 's-hint', 'data-role': 'prompt' });
        const textBox = h('div', { class: 's-stack', 'data-role': 'by-text' }, subject, count, translated);
        const primary = ui.primaryButton({ label: 'Détourer le calque', role: 'primary', onClick: () => start() });
        const bar = h('div', { class: 's-progress', 'data-role': 'progress' }, h('div', { class: 's-progress-fill' }));
        const barText = h('div', { class: 's-hint', 'data-role': 'progress-text' });
        const cancel = h('button', { class: 's-btn', type: 'button', 'data-role': 'cancel', text: 'Annuler', onclick: () => stop() });
        const running = h('div', { class: 's-stack', 'data-role': 'running', hidden: true }, bar, barText, cancel);
        const report = h('pre', { class: 's-hint s-report', 'data-role': 'report', hidden: true });
        const planche = h('button', { class: 's-btn', type: 'button', 'data-role': 'planche', text: 'Voir la planche', hidden: true });
        const hint = h('div', { class: 's-hint', 'data-role': 'hint' });
        const engine = h('div', { class: 's-hint', 'data-role': 'engine' });
        const prepare = h('button', { class: 's-btn', type: 'button', 'data-role': 'prepare', text: 'Préparer SAM 3', hidden: true, onclick: () => prepareSam3() });

        view.append(banner, h('div', { class: 's-stack' }, textBox, hint, primary), running, report, planche,
            h('div', { class: 's-stack' }, engine, prepare));

        /** Mots écrits -> ce que SAM 3 lira ; l'état des boutons et des aides. */
        function refresh() {
            const sam3 = !!(cfg && cfg.sam3);
            textBox.hidden = !sam3;
            const typed = subject.value.trim();
            const p = SIMINI.vfx.toPrompt(typed);
            translated.textContent = !typed ? '' : (p.known ? 'SAM 3 cherchera « ' + p.prompt + ' »' : 'SAM 3 cherchera « ' + p.prompt + ' » (mot inconnu : écris-le en anglais si besoin)');
            hint.textContent = sam3
                ? (typed ? 'Sélectionne le rush. Un masque sur le calque l\'emporte sur le nom.' : 'Écris ce qu\'il faut détourer, ou trace un masque autour de l\'objet.')
                : 'Un masque autour de l\'objet sur le calque du rush, la tête de lecture sur cette image.';
            const label = sam3 && typed ? 'Détourer ' + (count.selected === 1 ? 'tous les « ' + typed + ' »' : '« ' + typed + ' »') : 'Détourer le calque';
            primary.set({ label });
            engine.textContent = !cfg ? '' : (sam3 ? 'Moteur : SAM 3 (carte NVIDIA)' : 'Moteur : SAM 2.1' + (cfg.preparer ? ' · SAM 3 pas encore prêt sur ce PC' : ''));
            prepare.hidden = !(cfg && !sam3 && cfg.preparer);
        }

        if (!cfg) {
            banner.set('Outils VFX non installés sur cette machine (vfx/installer.sh de SIMI)');
            textBox.hidden = true;
            primary.set({ enabled: false });
            ctx.status.set('Outils VFX non installés', 'warn');
            return { ready: Promise.resolve(), idle: () => Promise.resolve(), getJob: () => null };
        }
        refresh();
        const fs = req('fs');
        const path = req('path');

        // --- Travail en cours (survit à la fermeture du panneau) -------------------------
        const loadJob = () => { try { return JSON.parse(settings.get('vfx.job', '') || 'null'); } catch (e) { return null; } };
        const saveJob = (j) => settings.set('vfx.job', j ? JSON.stringify(j) : '');
        const readEtat = (j) => { try { return JSON.parse(fs.readFileSync(path.join(j.dossier, 'etat.json'), 'utf8')); } catch (e) { return null; } };

        function showRunning(on) {
            running.hidden = !on;
            primary.set({ enabled: !on });
            subject.input.disabled = on;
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
                cfg = readConfig() || cfg;   // SAM 3 a pu être préparé depuis l'ouverture du panneau
                refresh();
                const sam3 = !!cfg.sam3;
                const typed = sam3 ? subject.value.trim() : '';
                settings.set('vfx.subject', typed || subject.value.trim());
                const st = await ctx.bridge.call('vfx', 'inspect', { objet: typed, parTexte: sam3 });
                ctx.status.set(st.status.text, st.status.level);
                if (!st.job) return;
                const job = st.job;
                const travail = Object.assign({}, job.travail, SIMINI.vfx.engineFields(job.mode, typed, count.selected === 1, sam3));
                fs.mkdirSync(job.dossier, { recursive: true });
                const fichier = path.join(job.dossier, 'travail.json');
                fs.writeFileSync(fichier, JSON.stringify(travail, null, 1), 'utf8');
                try { fs.unlinkSync(path.join(job.dossier, 'etat.json')); } catch (e) { /* première fois */ }
                const child = req('child_process').spawn(cfg.python, ['-I', path.join(cfg.scripts, 'lancer_roto.py'), fichier], {
                    cwd: job.dossier, detached: true, stdio: 'ignore', windowsHide: true,
                });
                child.unref();
                const saved = { dossier: job.dossier, sourceId: job.sourceId, remplacer: job.remplacer, pid: child.pid, rush: travail.rush, objet: travail.objet };
                saveJob(saved);
                report.hidden = true;
                planche.hidden = true;
                watch(saved);
            })().catch((e) => ctx.status.set(e.message, 'error')).finally(() => { busy = null; });
            return busy;
        }

        /** Ouvre la fenêtre qui prépare SAM 3 (jeton Hugging Face, téléchargement), puis guette
         *  la fin : dès que simi-vfx.json dit SAM 3 prêt, le panneau passe à SAM 3. */
        function prepareSam3() {
            if (!cfg || !cfg.preparer) return;
            try {
                const child = req('child_process').spawn('cmd.exe', ['/c', cfg.preparer], { detached: true, stdio: 'ignore' });
                child.unref();
            } catch (e) {
                ctx.status.set('Préparation de SAM 3 : ' + e.message, 'error');
                return;
            }
            ctx.status.set('Fenêtre ouverte : colle ton jeton Hugging Face, le panneau passe à SAM 3 tout seul', 'info');
            if (waitSam3) timers.clearInterval(waitSam3);
            let tries = 0;
            waitSam3 = timers.setInterval(() => {
                tries += 1;
                const c = readConfig();
                if (c && c.sam3) {
                    timers.clearInterval(waitSam3);
                    waitSam3 = null;
                    cfg = c;
                    refresh();
                    ctx.status.set('SAM 3 prêt : écris ce qu\'il faut détourer', 'ok');
                } else if (tries > 400) {   // 20 minutes
                    timers.clearInterval(waitSam3);
                    waitSam3 = null;
                }
            }, 3000);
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
                    // Plusieurs objets (SAM 3, « Tous ») : une planche chacun, on ouvre le dossier.
                    planche.hidden = false;
                    planche.textContent = jpg.length > 1 ? 'Voir les ' + jpg.length + ' planches' : 'Voir la planche';
                    planche.onclick = () => SIMINI.runProgram(global.navigator && /Win/.test(global.navigator.platform) ? 'explorer.exe' : 'open',
                        [jpg.length > 1 ? p : path.join(p, jpg[0])], { anyExit: true });
                }
            } catch (e) {
                ctx.status.set('Import du roto : ' + e.message, 'error');
            }
        }

        const pending = loadJob();
        if (pending) {
            ctx.status.set('Roto en cours' + (pending.objet ? ' de « ' + pending.objet + ' »' : '') + ' sur ' + (pending.rush || 'un rush') + '…', 'info');
            watch(pending);
        }
        const ready = pending ? Promise.resolve() : ctx.bridge.call('vfx', 'init', { parTexte: !!cfg.sam3 })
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
