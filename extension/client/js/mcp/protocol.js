/*
 * Simi-ni : protocole MCP du service Claude Code (JSON-RPC 2.0, transport HTTP « streamable »
 * sans flux SSE : chaque POST reçoit sa réponse JSON). Ni navigateur ni Node : testé tel quel.
 *
 *   const handle = SIMINI.mcp.createHandler({ call, capture, version, onActivity, ask, gestures?, env? });
 *   const response = await handle(message, meta);   // null pour une notification
 *   meta : { client } (en-tête X-Simini-Client : l'onglet Claude du hub qui a lancé Claude Code)
 *
 *   call(tool, fn, args, { timeoutMs }) -> Promise(données) : cœur hôte (pont + délai d'attente)
 *   capture({ compId, time, maxSize }) -> Promise({ info, data, mimeType }) : frame en image
 *   onActivity({ tool, text, level }) : chaque appel d'outil terminé (ligne de statut du hub)
 *   ask({ question, options, multiple, allowText }, meta) -> Promise(texte) : question posée dans
 *     l'onglet Claude ; absent : personne pour répondre (mcp.NOBODY)
 *   gestures : gestes qui passent par le panneau, tool -> action -> async (args, ctx) -> données ({ status, … }) ;
 *     défaut SIMINI.mcp.PANEL_GESTURES (js/mcp/gestures.js). Seuls les outils de mcp.PANEL_TOOLS y passent ;
 *     les autres gestes appellent la fonction de l'hôte du même nom.
 *   env : ce que le panneau prête à ces gestes (fs de Node, settings du panneau) ; ctx = env + { call, timeoutMs }.
 *     capture_sheet (js/mcp/sheet.js) y lit aussi path (de Node) et doc (le document, pour son canevas)
 */
(function (global) {
    'use strict';

    const SIMINI = global.SIMINI = global.SIMINI || {};
    const mcp = SIMINI.mcp = SIMINI.mcp || {};

    mcp.PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];   // la plus récente d'abord
    mcp.MAX_TEXT = 120000;          // caractères d'une réponse texte
    mcp.DEFAULT_TIMEOUT = 60;       // secondes
    mcp.CAPTURE_SIZE = 1568;
    mcp.RENDER_TIMEOUT = 6 * 3600 * 1000;   // un rendu peut durer : six heures au plus        // grand côté d'une frame envoyée (taille utile pour Claude)

    mcp.INSTRUCTIONS = [
        'Tu pilotes After Effects, ouvert sur l\'ordinateur de l\'utilisateur, à travers l\'extension Simi-ni.',
        '- Lis d\'abord : get_project (éléments, comp active), get_comp (calques, sélection), get_properties (arbre d\'un calque, matchNames, keyframes).',
        '- Agis avec run_extendscript : du code ExtendScript exécuté d\'un bloc dans After Effects, dans un seul groupe d\'annulation « Claude : <undoName> » (Ctrl+Z ou Cmd+Z l\'annule d\'un coup). Un appel par étape logique, avec un undoName parlant.',
        '- ExtendScript = JavaScript ES3 : var seulement (ni let ni const), pas de fonctions fléchées ni de gabarits `…`, pas de forEach / map / filter / indexOf sur les tableaux, pas de JSON, pas de trim. Calques et éléments du projet sont numérotés à partir de 1. Les matchNames (« ADBE Position ») marchent quelle que soit la langue d\'After Effects, les noms affichés non.',
        '- Vérifie : relis avec get_comp ou get_properties, et regarde l\'image avec capture_frame quand le rendu compte.',
        '- Mesure au lieu de juger à l\'œil : get_scenes donne les scènes d\'une comp et leurs instants (entrée, repos, sortie) ; check_layout contrôle une comp, ou une déclinaison face à sa source (texte hors cadre ou hors marge, calque perdu, fond détaché, keyframes aplaties) ; capture_sheet montre plusieurs instants en une planche, marges dessinées, la source en face. Regarde tous les instants d\'une scène, pas un seul.',
        '- Ne pose jamais la même valeur sur toutes les keyframes d\'une propriété animée, et n\'arrondis pas une valeur lue : pour réduire ou déplacer un calque animé, simini_tool toolbox / scaleKeep et toolbox / moveKeep gardent l\'animation.',
        '- Avant chaque relecture et avant de montrer une version : check_method sur la comp principale, avec la durée du brief et les motifs de la fiche du client (forbidden, clientAssets, animated). Corrige chaque erreur ; un avertissement se regarde.',
        '- Rendu, toujours après l\'accord de l\'utilisateur : render_comp { compId, file, overwrite } ; le fichier porte le nom de la composition, sans numéro de version, et overwrite: true remplace le précédent ; puis render_status { wait: 120 } jusqu\'à done, et contrôle le fichier (ffprobe, images extraites) avant de le montrer. Jamais de rendu par run_extendscript.',
        '- Les gestes Simi-ni (lissage, ancrage, aligner, répartir, séquencer, null, fond, formats, import des PSD, libellés…) passent par simini_tool ; ils agissent sur la comp active et sa sélection ; scaleKeep, moveKeep et nullFor acceptent compId et layerIds, duplicateFormats accepte compId.',
        '- N\'ouvre jamais de boîte de dialogue (alert, confirm, prompt, fenêtre ScriptUI) : After Effects resterait bloqué. Écris avec log(), les valeurs séparées par des virgules : log(\'pos\', p), jamais \'pos \' + p (un tableau collé à un texte lève « diviser par zéro »).',
        '- Demande à l\'utilisateur avant une action lourde ou difficile à défaire : enregistrer, fermer ou ouvrir un projet, supprimer des éléments du projet, écrire ou effacer des fichiers, lancer un rendu, quitter After Effects.',
        '- SVG : After Effects 2026 peut planter (moteur SVG, polices) en dessinant un SVG importé qui contient du texte. N\'importe que des SVG sans texte (texte retiré ou vectorisé) et recrée les textes en calques texte. Essaie d\'abord un seul fichier.',
        '- Un plantage d\'After Effects perd tout ce qui n\'est pas enregistré : avant un import de nombreux fichiers ou une construction longue, propose à l\'utilisateur d\'enregistrer.',
        '- Si la connexion à simini se coupe d\'un coup (connexion fermée, aucune réponse), After Effects a sans doute planté : dis-le à l\'utilisateur et attends qu\'il le relance, sans réessayer en boucle.',
    ].join('\n');

    /** Réponses de ask_user quand personne ne répond. */
    mcp.NOBODY = 'Personne ne peut répondre dans Simi-ni : décide prudemment ou arrête-toi et explique.';
    mcp.NO_ANSWER = 'L\'utilisateur n\'a pas répondu (conversation arrêtée ou onglet fermé) : arrête-toi et explique où tu en es.';

    mcp.SYNTAX_HINT = 'Rappel : ExtendScript est en ES3 (var seulement, pas de =>, de gabarits `…`, de let / const, ni de forEach, map, filter, indexOf, JSON, trim).';

    /**
     * Causes fréquentes d'erreurs d'After au message obscur, rappelées au moment de l'échec.
     * Vu dans KIABI_84 (08/12/2026) : cinq « diviser par zéro » sur de simples lectures, et une voix off
     * renommée et tronquée parce que comp.layer(1) n'était pas la copie attendue.
     */
    mcp.ERROR_HINTS = [
        { test: /diviser par z[ée]ro|divide by zero|bad numeric result/i,
          hint: 'Cause fréquente : un tableau (position, échelle, couleur, valueAtTime…) collé à du texte par « + ». Écris tableau.toString(). La ligne indiquée par After peut être plus loin que l\'instruction fautive.' },
        { test: /masqu[ée]e|is hidden/i,
          hint: 'Cause fréquente : ce n\'est pas le calque que tu crois (un calque son n\'a pas d\'opacité). Après copyToComp ou layers.add, ne prends pas comp.layer(1) : copyToComp pose la copie au-dessus du calque sélectionné. Retrouve le calque par son nom ou son id, et relis ce que l\'appel a déjà changé.' }
    ];

    /**
     * Lignes du code où un texte est collé par « + » à une valeur qui peut être un tableau (position, échelle,
     * couleur, valueAtTime…) : la cause du « diviser par zéro » revenue 17 fois dans les deux KIABI_84
     * (08 au 15/12/2026), malgré le rappel. Rend [{ line, text }] (au plus 5), à montrer avec l'erreur.
     */
    mcp.suspectConcats = function (code) {
        const ARRAYISH = /(\.value\b|valueAtTime\s*\(|\.position\b|\.scale\b|\.anchorPoint\b|\.color\b|sourceRectAtTime\s*\(|\.keyValue\s*\(|toComp\s*\(|fromComp\s*\()/;
        const QUOTE_PLUS = /(['"])[^'"]*\1\s*\+|\+\s*(['"])/;
        const out = [];
        String(code || '').split('\n').forEach((text, i) => {
            if (out.length < 5 && QUOTE_PLUS.test(text) && ARRAYISH.test(text) && !/\.toString\s*\(|String\s*\(|\.join\s*\(/.test(text)) {
                out.push({ line: i + 1, text: text.trim().slice(0, 160) });
            }
        });
        return out;
    };

    /** Gestes Simi-ni joignables par simini_tool : outil -> action -> arguments et effet. */
    mcp.GESTURES = {
        quicktools: {
            ease: '{ mode: "in" | "out" | "both", influence: 0.1-100 } lisse les keyframes sélectionnées (Bézier, vitesse 0). « in » = départ du mouvement (côté sortant de la keyframe), « out » = arrivée',
            elastic: '{} pose l\'expression Elastic (et son effet de réglage) sur les propriétés animées sélectionnées',
            elasticRemove: '{} retire l\'expression Elastic des propriétés sélectionnées',
            anchor: '{ cell: 1-9 } point d\'ancrage des calques sélectionnés sur leur boîte visible, comme le pavé numérique (7 = haut gauche, 5 = centre, 3 = bas droite) ; rien ne bouge à l\'image',
            align: '{ edge: "left" | "centerX" | "right" | "top" | "centerY" | "bottom", relative: "selection" | "comp" } aligne les calques sélectionnés (un seul : sur la comp)',
            distribute: '{ edge } répartit les calques sélectionnés (au moins 3)',
        },
        toolbox: {
            sequence: '{ target: "layers" | "keys", mode: "cascade" | "reverse" | "random", gap: écart en images, group: par paquets de } décale dans le temps les calques ou keyframes sélectionnés',
            nullFor: '{ compId?, layerIds?, name?, time? } null au centre des calques (sélectionnés, ou layerIds), relié à eux, sur leur durée ; rend son id. time : instant de la mesure (tête de lecture par défaut) : donne un instant de repos',
            background: '{ color: "#RRGGBB" } calque de forme « Fond » tout en bas, qui suit la taille de la comp',
            format: '{ ratio: "16:9" | "4:5" | "1:1" | "9:16" } change le format de la comp, contenu recentré',
            duplicateFormats: '{ compId?, ratio? } déclinaisons de la comp (active, ou compId) dans d\'autres formats (toutes sans ratio), contenu recentré ; un nom en « _16-9 » donne « _1-1 » ; rend l\'id de chaque comp créée ; ne remplace jamais une comp existante',
            workArea: '{ mode: "selection" | "trim" } zone de travail sur les calques sélectionnés, ou rogner la comp à sa zone de travail',
            cropToLayers: '{} recadre la comp sur la boîte visible des calques sélectionnés',
            bakeExpressions: '{} convertit en keyframes les expressions actives (propriétés sélectionnées, sinon calques sélectionnés)',
            revealSource: '{} sélectionne la source des calques sélectionnés dans le panneau Projet',
            convertPsdText: '{} convertit en texte modifiable les calques texte d\'un Photoshop importé',
            scaleKeep: '{ compId?, layerIds?, factor } multiplie l\'échelle et chacune de ses keyframes par factor : l\'animation garde sa forme (0 → 100 devient 0 → 75). Chaque calque autour de son point d\'ancrage ; pour un bloc, un null porteur (nullFor) puis scaleKeep sur le null. Sans compId / layerIds : comp active et sélection',
            moveKeep: '{ compId?, layerIds?, dx, dy } ou { edges: { left | right | centerX, top | bottom | centerY: pixels de la comp }, time? } déplace les calques, keyframes comprises, en bloc (asBlock: false : un par un). edges pose un bord de leur boîte visible à l\'endroit donné ; la boîte d\'un null est celle de ses enfants ; seuls comptent les calques allumés à time, la 3D ne compte pas. time : instant de la mesure (tête de lecture par défaut) : donne un instant de repos ; edges avec compId : time obligatoire',
        },
        animations: {
            apply: '{ recipe: "fade" | "grow" | "bounce" | "bounceUp" | "bounceDown" | "bounceTight" | "bounceSpin" | "popElastic" | "popSoft", direction: "in" | "out", frames?: durée en images } pose une animation d\'entrée ou de sortie sur les calques sélectionnés (fade à bounceSpin : calques de texte, lettre par lettre ; popElastic et popSoft : tout calque, sur l\'échelle). Un marqueur de calque donne la fin de l\'entrée ou le début de la sortie ; les options sont dans l\'effet « Simi-ni In · … » du calque',
            remove: '{} retire des calques sélectionnés les animations posées par cet outil (entrée et sortie)',
        },
        psdimport: {
            list: '{ folder?: chemin absolu d\'un dossier } liste les PSD que l\'import trouverait, sans rien changer : le dossier lu (par défaut 02_RESSOURCES/02_ASSET, cherché depuis le dossier du projet enregistré, sous-dossiers compris ; folder en impose un autre) et chaque fichier { name, path, dir : sous-dossier, imported : déjà dans le projet }',
            import: '{ files?: [chemins absolus, ou noms / chemins relatifs au dossier des PSD], folder? } importe les PSD en compositions rangées dans le chutier 02_ASSET du panneau Projet (sous-dossiers recréés), textes convertis en texte modifiable, formes recréées, libellés posés, précompos recadrées, ancres centrées (un groupe d\'annulation) ; sans files : tous les PSD pas encore importés. Rend les compos créées, les totaux { psds, comps, layers } et report.skipped : ce qui a été ignoré et pourquoi. Long : propose d\'enregistrer avant',
        },
        labels: {
            apply: '{ scope: "selection" | "comp" } pose l\'étiquette de couleur des calques sélectionnés (selection, par défaut) ou de tous les calques de la comp active (comp), d\'après les règles de l\'outil Libellés (mots-clés dans le nom du calque ou de sa source, sinon nature : texte, forme, image, vidéo, précompo…) ; rend les calques changés (ancienne et nouvelle couleur, règle appliquée)',
        },
    };

    /** Outils dont les gestes passent par le panneau (js/mcp/gestures.js : SIMINI.mcp.PANEL_GESTURES) : une étape
     *  se fait côté panneau (lecture des PSD par Node, réglages du panneau) avant ou autour de l'appel à l'hôte. */
    mcp.PANEL_TOOLS = { psdimport: true, labels: true };

    function gestureCatalog() {
        const lines = [];
        for (const tool of Object.keys(mcp.GESTURES)) {
            for (const action of Object.keys(mcp.GESTURES[tool])) lines.push('- ' + tool + ' / ' + action + ' ' + mcp.GESTURES[tool][action]);
        }
        return lines.join('\n');
    }

    const READ_ONLY = { readOnlyHint: true, openWorldHint: false };
    const COMP_ID = { type: 'integer', description: 'id de la composition (voir get_project) ; par défaut la comp active' };
    const TIME = { type: 'number', description: 'instant en secondes (temps de la comp) ; par défaut la tête de lecture' };

    /** Outils MCP. `host` : fonction du cœur hôte appelée telle quelle (outils de lecture). */
    mcp.TOOLS = [
        {
            name: 'get_project',
            title: 'Projet After Effects',
            description: 'Aperçu du projet ouvert dans After Effects : fichier, élément actif, sélection du panneau Projet, et ses éléments (id, nom, nature, dossier ; taille, durée, cadence et nombre de calques des comps ; fichier des métrages). Filtres facultatifs.',
            inputSchema: {
                type: 'object',
                properties: {
                    kind: { type: 'string', enum: ['comp', 'folder', 'solid', 'image', 'video', 'audio', 'placeholder', 'other'], description: 'ne garder qu\'une nature d\'élément' },
                    name: { type: 'string', description: 'ne garder que les éléments dont le nom contient ce texte (sans casse)' },
                    limit: { type: 'integer', minimum: 1, maximum: 2000, description: 'nombre maximal d\'éléments (300 par défaut)' },
                },
            },
            annotations: READ_ONLY,
            host: 'project',
        },
        {
            name: 'get_comp',
            title: 'Composition',
            description: 'Une composition (la comp active par défaut) : format, durée, cadence, tête de lecture, zone de travail ; chaque calque (index, id, nom, nature, parent, source, temps, interrupteurs qui diffèrent du défaut, étiquette, transformation à l\'instant donné, effets avec leur matchName, masques, propriétés animées avec leur nombre de keyframes, expressions actives) ; la sélection (calques, propriétés, keyframes).',
            inputSchema: {
                type: 'object',
                properties: {
                    compId: COMP_ID,
                    time: TIME,
                    limit: { type: 'integer', minimum: 1, maximum: 1000, description: 'nombre maximal de calques (200 par défaut)' },
                },
            },
            annotations: READ_ONLY,
            host: 'comp',
        },
        {
            name: 'get_properties',
            title: 'Propriétés d\'un calque',
            description: 'Arbre des propriétés d\'un calque : nom affiché, matchName (à utiliser dans le code), index, valeur à l\'instant donné, nombre de keyframes, expression. path descend dans un groupe (noms, matchNames ou index, ex. ["ADBE Transform Group", "ADBE Position"] ou ["ADBE Effect Parade", 1]) ; keys: true détaille les keyframes (temps, valeur, interpolations, ease).',
            inputSchema: {
                type: 'object',
                properties: {
                    compId: COMP_ID,
                    layerIndex: { type: 'integer', minimum: 1, description: 'index du calque (1 = en haut de la pile)' },
                    layerId: { type: 'integer', description: 'id du calque (stable quand on réordonne)' },
                    layerName: { type: 'string', description: 'nom du calque (unique dans la comp)' },
                    path: { type: 'array', items: { type: ['string', 'integer'] }, description: 'chemin depuis le calque : noms, matchNames ou index' },
                    depth: { type: 'integer', minimum: 1, maximum: 10, description: 'niveaux dépliés (3 par défaut)' },
                    keys: { type: 'boolean', description: 'détailler les keyframes' },
                    time: TIME,
                },
            },
            annotations: READ_ONLY,
            host: 'properties',
        },
        {
            name: 'run_extendscript',
            title: 'Exécuter dans After Effects',
            description: 'Exécute du code ExtendScript (JavaScript ES3) dans After Effects : tout ce qu\'un script peut faire (créer comps, calques, formes, textes, effets, keyframes, expressions, masques, rendu…). Le code est le corps d\'une fonction : `return` renvoie une valeur (données simples ; un objet d\'After Effects revient décrit par { $type, name, index, id }), `log(…)` écrit une ligne dans le journal rendu avec le résultat. Tout le code forme un seul groupe d\'annulation « Claude : <undoName> ». ES3 : ni let / const, ni =>, ni gabarits, ni forEach / map / filter / indexOf, ni JSON ; index à partir de 1 ; jamais alert / confirm / prompt. Aides Simi-ni dans la variable globale Simi-ni : SIMINI.ae.getActiveComp(), SIMINI.ae.findCompById(id), SIMINI.ae.findLayerById(comp, id), SIMINI.ae.layerBox(layer, time)… $.global garde des valeurs d\'un appel à l\'autre.',
            inputSchema: {
                type: 'object',
                properties: {
                    code: { type: 'string', description: 'corps de fonction ExtendScript' },
                    undoName: { type: 'string', description: 'nom court de l\'action, visible dans Édition › Annuler (ex. « Titre animé »)' },
                    timeoutSeconds: { type: 'integer', minimum: 5, maximum: 600, description: 'attente maximale de la réponse (60 par défaut)' },
                },
                required: ['code'],
            },
            annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
        },
        {
            name: 'capture_frame',
            title: 'Voir une frame',
            description: 'Rend une frame d\'une composition et la renvoie en image (réduite à maxSize pixels sur le grand côté), pour vérifier visuellement un résultat. After Effects doit autoriser les scripts à écrire des fichiers (Préférences › Scripts et expressions).',
            inputSchema: {
                type: 'object',
                properties: {
                    compId: COMP_ID,
                    time: TIME,
                    maxSize: { type: 'integer', minimum: 256, maximum: 2048, description: 'grand côté maximal en pixels (' + mcp.CAPTURE_SIZE + ' par défaut)' },
                    margins: { type: 'boolean', description: 'trace les marges de sécurité sur l\'image : actions à 5 % en cyan, titres à 10 % en jaune, sur chaque côté (faux par défaut)' },
                },
            },
            annotations: READ_ONLY,
        },
        {
            name: 'capture_sheet',
            title: 'Voir une planche d\'images',
            description: 'Planche contact : plusieurs instants d\'une composition en une seule image, pour voir le mouvement et comparer des formats. Chaque vue porte une étiquette « format · instant » (ex. « 16-9 · 7,56 s » ; « source » / « cible » si les deux comps ont le même format) et, par défaut, les marges de sécurité : actions à 5 % en cyan, titres à 10 % en jaune (margins: false les retire). Instants : times (au plus 24), sinon count instants (6 par défaut, de 2 à 24) répartis de from à to, bornes comprises (par défaut la zone de travail de la comp). Avec sourceCompId (la comp d\'origine), chaque instant donne une ligne [source, cible], les mêmes instants dans les deux comps, 3 lignes par image ; sans, 3 colonnes et 2 lignes par image. Plus d\'instants que la place : plusieurs images. Réponse : un texte JSON { comp, source, images: [{ index, views: [{ role, time, frame }] }], saved } puis une image par planche. saveTo : un nom simple en .png ou .jpg, écrit dans le dossier 00_DOCUMENTS/IA/captures du projet enregistré (une planche : nom.png ; plusieurs : nom-1.png, nom-2.png…) ; un fichier existant n\'est jamais remplacé (nom-2.png…), et rien n\'est écrit ni rendu si le nom ou le dossier est refusé. Ne change pas le projet ; seul saveTo écrit un fichier. After Effects doit autoriser les scripts à écrire des fichiers (Préférences › Scripts et expressions).',
            inputSchema: {
                type: 'object',
                properties: {
                    compId: COMP_ID,
                    sourceCompId: { type: 'integer', description: 'id de la composition d\'origine : les mêmes instants sont rendus dans les deux comps, côte à côte' },
                    times: { type: 'array', items: { type: 'number', minimum: 0 }, minItems: 1, maxItems: 24, description: 'instants en secondes (au plus 24, triés, sans doublon) ; au lieu de count / from / to' },
                    from: { type: 'number', minimum: 0, description: 'premier instant en secondes (début de la zone de travail par défaut)' },
                    to: { type: 'number', minimum: 0, description: 'dernier instant en secondes (dernière image de la zone de travail par défaut)' },
                    count: { type: 'integer', minimum: 2, maximum: 24, description: 'nombre d\'instants répartis de from à to (6 par défaut)' },
                    margins: { type: 'boolean', description: 'trace les marges de sécurité (actions 5 % cyan, titres 10 % jaune) ; vrai par défaut' },
                    maxSize: { type: 'integer', minimum: 256, maximum: 2048, description: 'grand côté maximal de chaque image en pixels (' + mcp.CAPTURE_SIZE + ' par défaut)' },
                    saveTo: { type: 'string', description: 'nom de fichier à écrire dans 00_DOCUMENTS/IA/captures du projet (lettres, chiffres, point, tiret, tiret bas ; .png ou .jpg), sans dossier' },
                    timeoutSeconds: { type: 'integer', minimum: 5, maximum: 600, description: 'attente maximale de chaque appel à After Effects (60 par défaut) ; le fichier de chaque image est attendu 30 s au plus' },
                },
            },
            annotations: READ_ONLY,
        },
        {
            name: 'get_scenes',
            title: 'Scènes d\'une composition',
            description: 'Découpe une composition en scènes (suite de moments où les mêmes textes sont visibles) et donne, pour chaque moment, les instants où regarder : entrée, repos (au moins 0,3 s prouvées où les textes visibles ne bougent pas, à 2 px et 2 points d\'opacité près ; ambient: true sur un repos où autre chose bouge : fond, 3D, caméra ; moment sans texte : rien ne bouge) et sortie. moving: true : aucun repos de texte, rest ne tient que le milieu du moment, pas un vrai repos ; unproven: true : pas au-delà de 0,15 s, aucun repos prouvé. Ne voit pas le mouvement dans une précomposition. Les textes de chaque scène, et unmeasured : les calques non mesurés (3D, précomposition, sans boîte à un instant). budgetSeconds (40 par défaut, de 5 à 300, sous timeoutSeconds) : au-delà, arrêt avec capped, partial et until (dernier instant analysé). Lecture seule, indépendante de la tête de lecture. Sert à vérifier une déclinaison de format en mesurant : choisis les instants ici, puis lis ou capture-les.',
            inputSchema: {
                type: 'object',
                properties: {
                    compId: COMP_ID,
                    from: { type: 'number', minimum: 0, description: 'début de l\'analyse en secondes (0 par défaut)' },
                    to: { type: 'number', minimum: 0, description: 'fin de l\'analyse en secondes (la durée de la comp par défaut)' },
                    step: { type: 'number', minimum: 0.0001, description: 'pas d\'échantillonnage en secondes (2 images par défaut ; élargi au-delà de 2000 échantillons, capped: true)' },
                    budgetSeconds: { type: 'integer', minimum: 5, maximum: 300, description: 'temps réel accordé au découpage en secondes (40 par défaut), sous timeoutSeconds ; au-delà : réponse partielle' },
                    timeoutSeconds: { type: 'integer', minimum: 5, maximum: 600, description: 'attente maximale de la réponse (60 par défaut)' },
                },
            },
            annotations: READ_ONLY,
            host: 'scenes',
            tooLong: 'réduis from / to, ou élargis step',
        },
        {
            name: 'check_layout',
            title: 'Contrôle de mise en page',
            description: 'Contrôle une composition par des mesures, instant par instant (les instants de repos de get_scenes sur [from, to], ou exactement times : passer ceux de get_scenes évite de remesurer). Une erreur est à corriger avant de montrer ; un avertissement est à regarder et à dire, il peut être voulu (Simon réduit fort et laisse parfois un élément coupé) : ne le « corrige » pas sans raison. Lis d\'abord digest (juste après totals) : une ligne par code et calque, level, count (nombre d\'instants, 0 pour une ligne globale), from / to, text ; au plus 200 lignes (digestTruncated). Erreurs : text-out-of-frame (texte coupé par le cadre de plus de 1 px), text-out-of-margin (texte dans la marge de sécurité : margin × largeur et × hauteur, tolérance en px) ; un texte entièrement dehors n\'a ni l\'un ni l\'autre. Avec sourceCompId (la comp d\'origine, ex. le 16:9 d\'un 1:1), compare les deux comps, calques mariés par leur nom : layer-lost (visible dans la source, entièrement hors du cadre ici ; avertissement si la source a un masque ou un cache), background-detached (un bandeau ne tient plus son texte), cover-lost (le cadre n\'est plus couvert : la phrase donne la part sans aucun calque), keys-flattened (position, échelle, rotation ou opacité animées dans la source, plus ici ; avertissement si le parent a changé ou si ce n\'était qu\'un mouvement lent), la phrase dit pourquoi une ligne est en avertissement ; source-changed (la source a été retouchée depuis le premier contrôle ; resetSource: true la reprend comme référence). Avertissements par instant (avec la source) : text-small (texte sous textMinRatio de sa hauteur d\'origine), edge-lost (bords alignés dans la source, écartés ici), hierarchy-inverted (un texte plus grand que l\'autre dans la source, plus petit ici), text-covered (un calque au-dessus couvre plus le texte), element-cut (un calque entier dans la source, coupé par le cadre ici), layer-hidden (visible dans la source, éteint, opacité 0, échelle 0 ou hors de sa durée ici). Avertissement global : layer-missing (calque de la source sans jumeau ici). Informations globales : timing-moved (entrée, sortie ou clés décalées), layer-added (calque ou nul sans jumeau), ratio (hauteur ici / hauteur dans la source, par calque). Chaque ligne donne le code, le calque, une phrase avec les chiffres et px. Réponse : totals, digest, unmeasured (3D, précomposition, sans boîte : non mesurés, jamais en erreur ; avec un jumeau, scale { source, target } : son échelle dans les deux comps, pour juger un dispositif 3D ou une précomposition), approximate (mesurés entiers alors qu\'une part peut être cachée : cache par approche, animation de texte), partial, puis global (toute la comp) et instants, chacun avec errors / warnings / infos ; moving: true sur un instant pris au milieu d\'un moment où les textes bougent : ses erreurs y sortent en avertissements (mesuré en mouvement). infos: false retire les informations. budgetSeconds (40 par défaut, de 5 à 300, sous timeoutSeconds) : au-delà, les instants restants vont dans notChecked. Angles morts : contenu des précompositions, 3D, caches, effets, lettres cachées par une animation de texte. Lecture seule, indépendante de la tête de lecture.',
            inputSchema: {
                type: 'object',
                properties: {
                    compId: COMP_ID,
                    sourceCompId: { type: 'integer', description: 'id de la composition d\'origine, pour comparer (sans elle : seuls les contrôles de texte)' },
                    from: { type: 'number', minimum: 0, description: 'début des instants de repos en secondes (0 par défaut)' },
                    to: { type: 'number', minimum: 0, description: 'fin des instants de repos en secondes (la durée de la comp par défaut)' },
                    times: { type: 'array', items: { type: 'number', minimum: 0 }, minItems: 1, maxItems: 400, description: 'instants à contrôler en secondes (au lieu des instants de repos)' },
                    margin: { type: 'number', minimum: 0, maximum: 0.5, description: 'marge de sécurité, une part de la largeur et de la hauteur : 0.05 pour 5 % (par défaut)' },
                    tolerance: { type: 'number', minimum: 0, description: 'pixels tolérés au-delà de la marge (4 par défaut)' },
                    textMinRatio: { type: 'number', minimum: 0, maximum: 1, description: 'text-small : part minimale de la hauteur du texte dans la source que le texte doit garder (0.6 par défaut)' },
                    resetSource: { type: 'boolean', description: 'reprend la source actuelle comme référence de source-changed' },
                    infos: { type: 'boolean', description: 'informations (timing-moved, layer-added, ratio) ; vrai par défaut, faux pour une réponse plus courte' },
                    budgetSeconds: { type: 'integer', minimum: 5, maximum: 300, description: 'temps réel accordé au contrôle en secondes (40 par défaut), sous timeoutSeconds ; au-delà : réponse partielle' },
                    timeoutSeconds: { type: 'integer', minimum: 5, maximum: 600, description: 'attente maximale de la réponse (60 par défaut)' },
                },
            },
            annotations: READ_ONLY,
            host: 'layout',
            tooLong: 'réduis from / to, passe times, ou infos: false',
        },
        {
            name: 'check_method',
            title: 'Contrôle de méthode',
            description: 'Vérifie qu\'une composition suit la méthode de Simon, ce qui se lit dans le projet sans regarder l\'image : à lancer avant chaque relecture et avant de présenter une version. Erreurs : solid (un solide : calque de forme à la bonne taille, calque d\'effets pour assombrir), stretch (vidéo étirée : un rush court se boucle par remappage puis loopOut("pingpong")), frame-blending (mélange d\'images : fond fantôme), client-asset-speed (un asset du client, clientAssets, étiré ou remappé à une autre vitesse que ×1 ou image tenue), forbidden-layer (calque qui ne s\'importe jamais, forbidden), not-animated (calque qui doit s\'animer, animated, sans clé ni expression, ni sur lui, ni sur un parent, ni dans sa précomposition), rush-audio (son d\'un rush allumé alors qu\'une voix ou une musique est posée), expression-error, missing-footage, duration (zone de travail différente de duration, à une demi-image près). Avertissements : voice-cut (une voix, voice, dépasse la fin du film : dernière phrase coupée ?), text-empty, hidden-layer (calque éteint oublié), split-element (le même métrage posé bout à bout en plusieurs calques : un seul calque qui dure). Informations : outside-work-area, animated-absent. Les motifs (forbidden, clientAssets, animated, voice) se cherchent dans le nom du calque et de sa source, sans accents ni casse ; prends-les dans la fiche du client (section « Contrôles »). Réponse : totals, errors, warnings, infos (code, layer { id, name }, text), comp, rules. Chaque erreur se corrige avant de montrer ; un avertissement se regarde. Lecture seule.',
            inputSchema: {
                type: 'object',
                properties: {
                    compId: COMP_ID,
                    duration: { type: 'number', minimum: 0, description: 'durée du film demandée par le brief, en secondes (comparée à la zone de travail)' },
                    forbidden: { type: 'array', items: { type: 'string' }, description: 'motifs de calques qui ne s\'importent jamais (ex. « kiabi overlay », « mock up reels »)' },
                    clientAssets: { type: 'array', items: { type: 'string' }, description: 'motifs des assets du client, jamais ralentis (ex. « outro kiabi », « intro kiabi »)' },
                    animated: { type: 'array', items: { type: 'string' }, description: 'motifs des calques qui doivent s\'animer (ex. « bloc prix »)' },
                    voice: { type: 'array', items: { type: 'string' }, description: 'motifs des calques de voix (« voix », « voice » par défaut)' },
                    timeoutSeconds: { type: 'integer', minimum: 5, maximum: 600, description: 'attente maximale de la réponse (60 par défaut)' },
                },
            },
            annotations: READ_ONLY,
            host: 'method',
        },
        {
            name: 'render_comp',
            title: 'Rendre une composition',
            description: 'Rend une composition par la file de rendu d\'After Effects : à lancer seulement après l\'accord de l\'utilisateur. file : chemin complet, extension comprise ; le nom de la composition, sans numéro de version. Un fichier qui existe est refusé, sauf overwrite: true (il est remplacé, et mis de côté dans 00_DOCUMENTS/IA/avant du projet) ou redo: true (il est remplacé sans être gardé : à prendre quand ce fichier est un rendu raté, pour ne pas perdre l\'export d\'avant). Le fichier en place n\'est touché qu\'une fois le nouveau rendu fini et non vide. draft: true rend une copie de relecture, plus vite (sans flou de mouvement, en demi-résolution), dans 00_DOCUMENTS/IA/tmp/relecture. Rend la zone de travail (workArea: false pour toute la comp), avec le modèle de sortie donné (template, nom exact ; un nom inconnu renvoie la liste) ou celui d\'After par défaut. Les autres éléments prêts de la file sont mis de côté le temps du rendu, puis remis. Répond tout de suite (job, file, frames) : After Effects est ensuite occupé jusqu\'à la fin, et les autres outils d\'After répondent « rendu en cours ». Suis le rendu avec render_status { wait }. Jamais de rendu par run_extendscript (renderQueue.render, aerender) : il dépasse le délai et bloque tout.',
            inputSchema: {
                type: 'object',
                properties: {
                    compId: COMP_ID,
                    file: { type: 'string', description: 'chemin complet du fichier à écrire, ex. E:\\SIMON_PRO\\KIABI\\KIABI_84\\05_EXPORTS\\KIABI_84_9-16.mp4' },
                    overwrite: { type: 'boolean', description: 'remplacer le fichier du même nom, en gardant de côté l\'export d\'avant (un seul) ; faux par défaut' },
                    redo: { type: 'boolean', description: 'remplacer un rendu raté sans le garder ; l\'export d\'avant déjà mis de côté ne bouge pas' },
                    draft: { type: 'boolean', description: 'copie de relecture, plus rapide : sans flou de mouvement, en demi-résolution (sauf si un côté deviendrait impair) ; seulement dans 00_DOCUMENTS, et elle remplace la copie précédente' },
                    template: { type: 'string', description: 'modèle de module de sortie (nom exact) ; par défaut celui d\'After' },
                    workArea: { type: 'boolean', description: 'rendre la zone de travail (vrai par défaut) ; faux : toute la comp' },
                    timeoutSeconds: { type: 'integer', minimum: 5, maximum: 600, description: 'attente maximale de la préparation (60 par défaut) ; le rendu lui-même n\'a pas de limite' },
                },
                required: ['file'],
            },
            annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
        },
        {
            name: 'render_status',
            title: 'Suivre un rendu',
            description: 'État du dernier rendu lancé par render_comp : state (running, done, failed), file, secondes écoulées, octets écrits (bytesSoFar) et, pour un .mp4, images faites (framesDone sur frames), percent et remainingSeconds (estimation) ; le fichier demandé n\'apparaît qu\'à la fin, c\'est normal ; à la fin : statut de la file, octets, durée du rendu, erreur. wait : attendre jusqu\'à ce nombre de secondes que le rendu finisse (240 au plus) plutôt que d\'interroger en boucle. Un rendu fini se contrôle avant d\'être montré : ffprobe (durée, débit), quelques images extraites et regardées (aucune image noire).',
            inputSchema: {
                type: 'object',
                properties: {
                    wait: { type: 'integer', minimum: 0, maximum: 240, description: 'secondes d\'attente au plus si le rendu tourne encore (0 par défaut : réponse immédiate)' },
                },
            },
            annotations: READ_ONLY,
            unqueued: true,
        },
        {
            name: 'simini_tool',
            title: 'Geste Simi-ni',
            description: 'Joue un geste des outils Simi-ni sur la comp active et sa sélection, comme un clic dans le panneau (un groupe d\'annulation) ; scaleKeep, moveKeep et nullFor acceptent compId et layerIds, duplicateFormats accepte compId. Prépare d\'abord la sélection avec run_extendscript : comp.openInViewer(), layer.selected = true, prop.selected = true, prop.setSelectedAtKey(k, true). Gestes (outil / action arguments) :\n' + gestureCatalog(),
            inputSchema: {
                type: 'object',
                properties: {
                    tool: { type: 'string', enum: Object.keys(mcp.GESTURES) },
                    action: { type: 'string', description: 'nom du geste, ex. ease' },
                    args: { type: 'object', description: 'arguments du geste' },
                    timeoutSeconds: { type: 'integer', minimum: 5, maximum: 600, description: 'attente maximale de la réponse (60 par défaut ; l\'import des PSD attend au moins 600)' },
                },
                required: ['tool', 'action'],
            },
            annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
        },
        {
            name: 'ask_user',
            title: 'Poser une question',
            description: 'Pose une question à l\'utilisateur dans l\'onglet Claude de Simi-ni et attend sa réponse (texte). Utilise-le pour toute question (choix ambigu, accord avant une action lourde) au lieu d\'écrire la question puis d\'agir. options : choix cliquables (label court, description facultative) ; multiple : plusieurs choix permis ; allowText : réponse libre permise (vrai par défaut). Sans onglet ouvert, la réponse dit que personne ne peut répondre.',
            inputSchema: {
                type: 'object',
                properties: {
                    question: { type: 'string', description: 'la question, courte et claire' },
                    options: {
                        type: 'array', description: 'choix proposés',
                        items: { type: 'object', properties: { label: { type: 'string' }, description: { type: 'string' } }, required: ['label'] },
                    },
                    multiple: { type: 'boolean', description: 'plusieurs choix permis' },
                    allowText: { type: 'boolean', description: 'réponse libre permise (vrai par défaut)' },
                },
                required: ['question'],
            },
            annotations: { readOnlyHint: true, openWorldHint: false },
            unqueued: true,
        },
    ];

    // --- Réponses ----------------------------------------------------------------

    function rpcError(code, message) {
        return Object.assign(new Error(message), { rpcCode: code });
    }

    /** Résultat texte : données en JSON, tronquées au-delà de MAX_TEXT. */
    function textResult(data, isError, tooLong) {
        let text = typeof data === 'string' ? data : JSON.stringify(data === undefined ? null : data);
        if (text.length > mcp.MAX_TEXT) {
            text = text.slice(0, mcp.MAX_TEXT) + '\n… (réponse tronquée : ' + (text.length - mcp.MAX_TEXT) +
                ' caractères de plus ; ' + (tooLong || 'affine la demande : limit, depth, path, compId') + ')';
        }
        const r = { content: [{ type: 'text', text }] };
        if (isError) r.isError = true;
        return r;
    }

    function errorResult(message) { return textResult('Erreur : ' + message, true); }

    function isObject(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }

    function clampInt(v, min, max, fallback) {
        const n = Math.round(Number(v));
        return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
    }

    /** Texte d'un échec de run_extendscript : message, ligne, rappel ES3, changements restés, journal. */
    function runFailure(r, code) {
        const parts = ['Erreur : ' + r.error + (r.line ? ' (ligne ' + r.line + ')' : '')];
        if (r.syntax) parts.push(mcp.SYNTAX_HINT);
        for (const h of mcp.ERROR_HINTS) if (h.test.test(String(r.error))) parts.push(h.hint);
        if (/diviser par z[ée]ro|divide by zero|bad numeric result/i.test(String(r.error))) {
            const lines = mcp.suspectConcats(code);
            if (lines.length) parts.push('Lignes suspectes (texte + valeur qui peut être un tableau) :\n' + lines.map((l) => '  ' + l.line + ' : ' + l.text).join('\n') + '\nRemplace par log(\'texte\', valeur) (une virgule) ou valeur.toString().');
        }
        if (r.undo) parts.push('Ce qui a été fait avant l\'erreur reste en place, dans le groupe « ' + r.undo + ' » : l\'utilisateur peut l\'annuler par Ctrl+Z (Cmd+Z), ou corrige-le par un autre appel.');
        if (r.logs && r.logs.length) parts.push('Journal :\n' + r.logs.join('\n'));
        return textResult(parts.join('\n'), true);
    }

    function activityLabel(name, args) {
        switch (name) {
            case 'get_project': return 'lit le projet';
            case 'get_comp': return 'lit une composition';
            case 'get_properties': return 'lit les propriétés d\'un calque';
            case 'capture_frame': return 'regarde une frame';
            case 'capture_sheet': return 'regarde une planche d\'images';
            case 'get_scenes': return 'liste les scènes';
            case 'check_layout': return 'contrôle une composition';
            case 'check_method': return 'contrôle la méthode';
            case 'render_comp': return 'lance un rendu';
            case 'render_status': return 'suit le rendu';
            case 'simini_tool': return 'geste ' + String(args.tool) + ' / ' + String(args.action);
            case 'run_extendscript': return String(args.undoName || '').trim() || 'exécute un script';
            case 'ask_user': return 'pose une question';
            default: return name;
        }
    }

    // --- Gestionnaire ----------------------------------------------------------------

    mcp.createHandler = function ({ call, capture, version, onActivity, ask, gestures, env }) {
        // Gestes du panneau : tool -> action -> async (args, ctx) ; ctx = env (fs, settings…) + { call, timeoutMs }
        const panel = gestures || mcp.PANEL_GESTURES || {};
        // Un appel d'outil à la fois : After Effects n'exécute qu'un script à la fois,
        // et le délai d'attente d'un appel ne court qu'à partir de son tour.
        let chain = Promise.resolve();
        function queued(fn) {
            const run = chain.then(fn, fn);
            chain = run.catch(() => {});
            return run;
        }

        const timeoutOf = (args) => clampInt(args.timeoutSeconds, 5, 600, mcp.DEFAULT_TIMEOUT) * 1000;

        // Rendu (render_comp) : After Effects est occupé jusqu'à la fin ; le service, lui, reste libre
        // pour render_status et ask_user. Les autres outils d'After répondent « rendu en cours » tout de suite
        // au lieu d'attendre leur délai (KIABI_84 : run_extendscript coupé à 300 s pendant un rendu).
        let job = null;   // { id, file, prepared, startedAt, state: 'running' | 'done' | 'failed', result, error, progress, promise }
        let jobSeq = 0;
        const renderBusy = () => !!job && job.state === 'running';
        const elapsed = () => Math.round((Date.now() - job.startedAt) / 1000);
        const busyText = () => 'After Effects rend ' + job.file + ' (depuis ' + elapsed() + ' s) : rien d\'autre ne passe avant la fin. Attends avec render_status { wait: 120 }.';
        /** Où en est le rendu en cours (js/mcp/progress.js) : octets écrits ; images faites, part et temps restant
         *  quand le format se compte. Le temps restant suppose que la suite avance au rythme du début. */
        function progressView() {
            if (!job.progress) return {};
            const { bytes, frames } = job.progress.read();
            const out = { bytesSoFar: bytes };
            const total = (job.prepared || {}).frames;
            if (frames === null || !(total > 0)) return out;
            out.framesDone = Math.min(frames, total);
            out.percent = Math.floor(100 * out.framesDone / total);
            const seconds = elapsed();
            if (out.framesDone >= 5 && seconds >= 10) out.remainingSeconds = Math.round(seconds * (total - out.framesDone) / out.framesDone);
            return out;
        }
        function jobView() {
            const p = job.prepared || {};
            const out = { job: job.id, state: job.state, file: job.file, comp: p.comp || null, frames: p.frames, duration: p.duration, elapsedSeconds: elapsed() };
            if (p.draft) out.draft = p.draft;
            if (job.state === 'running') Object.assign(out, progressView());
            if (job.result) {
                out.status = job.result.status;
                out.bytes = job.result.bytes;
                out.renderSeconds = job.result.seconds;
                if (job.result.file) out.file = job.result.file;   // nom provisoire si le fichier n'a pas pu être remplacé
                if (job.result.previous) out.previous = job.result.previous;
                if (job.result.warning) out.warning = job.result.warning;
            }
            if (job.error) out.error = job.error;
            if (job.state === 'done' && p.draft) out.next = 'Copie de relecture, sans flou de mouvement et en plus petit : elle sert à juger le rythme, les textes et la mise en place, pas le flou ni la netteté. Ne la montre pas comme une version.';
            else if (job.state === 'done') out.next = 'Contrôle le fichier avant de le montrer : ffprobe (durée = brief, débit), quelques images extraites et regardées (aucune image noire). S\'il est raté, refais-le avec redo: true.';
            if (job.state === 'failed') out.next = 'Dis-le tout de suite à l\'utilisateur, avec l\'erreur. Le fichier en place n\'a pas été touché.';
            return out;
        }

        // get_scenes et check_layout : l'hôte s'arrête de lui-même avant la fin de l'attente (5 s de marge, au moins 5 s de budget).
        // Un budget demandé au-dessus est ramené là ; sans budget demandé, on n'ajoute rien sauf si le défaut de l'hôte (40) dépasse.
        const HOST_BUDGET_DEFAULT = 40;
        function hostArgs(def, args) {
            if (def.name !== 'get_scenes' && def.name !== 'check_layout') return args;
            const limit = Math.max(5, timeoutOf(args) / 1000 - 5);
            const asked = args.budgetSeconds;
            const given = asked !== undefined && asked !== null && Number.isFinite(Number(asked));
            if (given ? Number(asked) <= limit : HOST_BUDGET_DEFAULT <= limit) return args;
            return Object.assign({}, args, { budgetSeconds: limit });
        }

        const runners = {
            /** Hors file d'attente : une question en attente ne bloque pas After Effects. */
            async ask_user(args, meta) {
                const question = typeof args.question === 'string' ? args.question.trim() : '';
                if (!question) return errorResult('question manquante');
                if (typeof ask !== 'function') return textResult(mcp.NOBODY);
                const options = (Array.isArray(args.options) ? args.options : [])
                    .filter((o) => isObject(o) && typeof o.label === 'string' && o.label.trim())
                    .map((o) => (typeof o.description === 'string' && o.description ? { label: o.label, description: o.description } : { label: o.label }));
                const text = await ask({ question, options, multiple: args.multiple === true, allowText: args.allowText !== false }, meta || { client: '' });
                return textResult(String(text === undefined || text === null ? mcp.NO_ANSWER : text));
            },
            async render_comp(args) {
                if (renderBusy()) return errorResult(busyText());
                const file = typeof args.file === 'string' ? args.file.trim() : '';
                if (!file) return errorResult('file manquant : le chemin complet du fichier à écrire, extension comprise');
                const prepared = await call('mcp', 'renderPrepare', { compId: args.compId, file, template: args.template, workArea: args.workArea, overwrite: args.overwrite === true, redo: args.redo === true, draft: args.draft === true }, { timeoutMs: timeoutOf(args) });
                const current = job = { id: 'r' + (++jobSeq), file: prepared.file, prepared, startedAt: Date.now(), state: 'running' };
                current.progress = env && env.fs && env.path && mcp.renderProgress ? mcp.renderProgress(env, prepared.partial || current.file, current.startedAt) : null;
                current.promise = Promise.resolve()
                    .then(() => call('mcp', 'renderRun', { index: prepared.index }, { timeoutMs: mcp.RENDER_TIMEOUT }))
                    .then((r) => {
                        current.result = r || null;
                        current.state = r && r.ok ? 'done' : 'failed';
                        if (current.state === 'failed') {
                            current.error = (r && r.error) || ('rendu fini sans fichier valable (statut ' + (r ? r.status : '?') + ', ' + (r ? r.bytes : 0) + ' octets)');
                        }
                    }, (e) => {
                        current.state = 'failed';
                        current.error = (e && e.message) || String(e);
                    });
                return textResult(Object.assign(jobView(), {
                    othersPaused: prepared.othersPaused,
                    message: 'Rendu lancé. After Effects est occupé jusqu\'à la fin : suis-le avec render_status { wait: 120 }, sans autre appel à After.',
                }));
            },
            async render_status(args) {
                if (!job) return textResult({ state: 'none', message: 'Aucun rendu lancé depuis le démarrage de Simi-ni.' });
                const wait = clampInt(args.wait, 0, 240, 0);
                if (renderBusy() && wait > 0) {
                    let timer = null;
                    await Promise.race([job.promise, new Promise((resolve) => { timer = global.setTimeout(resolve, wait * 1000); })]);
                    global.clearTimeout(timer);
                }
                return textResult(jobView(), job.state === 'failed');
            },
            async run_extendscript(args) {
                const code = typeof args.code === 'string' ? args.code : '';
                if (!code.trim()) return errorResult('code manquant : le corps de fonction ExtendScript à exécuter');
                const r = await call('mcp', 'run', { code, undoName: args.undoName || '' }, { timeoutMs: timeoutOf(args) });
                if (!r || !r.ok) return runFailure(r || { error: 'réponse vide du cœur hôte' }, code);
                const out = { value: r.value, undo: r.undo };
                if (r.logs && r.logs.length) out.logs = r.logs;
                return textResult(out);
            },
            async capture_frame(args) {
                if (typeof capture !== 'function') return errorResult('capture indisponible dans ce service');
                const wanted = {
                    compId: args.compId, time: args.time,
                    maxSize: clampInt(args.maxSize, 256, 2048, mcp.CAPTURE_SIZE),
                };
                if (args.margins === true) wanted.margins = true;   // absent ou faux : la demande reste celle d'avant
                const r = await capture(wanted);
                return { content: [{ type: 'text', text: JSON.stringify(r.info) }, { type: 'image', data: r.data, mimeType: r.mimeType }] };
            },
            /** Planche d'images : plusieurs instants (et la comp source à côté). Valide saveTo et trouve le dossier AVANT
             *  de rendre quoi que ce soit ; une frame à la fois (le cœur hôte efface la précédente) ; rien n'est écrit
             *  ni renvoyé si une frame échoue. Le panneau prête fs, path et le document (env). */
            async capture_sheet(args) {
                const E = env || {};
                if (!E.fs || !E.path || !E.doc) return errorResult('planche indisponible dans ce service (fs, path ou document non prêtés)');
                const timeoutMs = timeoutOf(args);

                let save = null;
                if (args.saveTo !== undefined && args.saveTo !== null) {
                    const name = mcp.saveName(args.saveTo);
                    if (!name) {
                        return errorResult('saveTo refusé : « ' + String(args.saveTo) + ' » n\'est pas un nom de fichier simple. Donne un nom comme scene-08.png : lettres, chiffres, point, tiret ou tiret bas, fini par .png ou .jpg, sans dossier.');
                    }
                    const ctx = await call('mcp', 'context', {}, { timeoutMs });
                    const projectPath = ctx && ctx.project && ctx.project.path;
                    if (!projectPath) return errorResult('saveTo : le projet n\'est pas enregistré, donc le dossier des captures est inconnu. Enregistre le projet, ou retire saveTo.');
                    const dir = mcp.capturesDir(E.path, E.fs, projectPath);
                    if (!dir) return errorResult('saveTo : dossier 00_DOCUMENTS/IA/captures introuvable (cherché depuis ' + E.path.dirname(projectPath) + ', trois niveaux au-dessus au plus). Retire saveTo, ou crée 00_DOCUMENTS/IA.');
                    save = { dir, base: name.slice(0, -4), jpeg: name.endsWith('.jpg') };
                }

                const compInfo = async (compId) => {
                    const c = await call('mcp', 'comp', { compId, limit: 1 }, { timeoutMs });
                    if (!c || !Number.isFinite(c.width) || !Number.isFinite(c.height)) throw new Error('composition illisible : ' + String(compId));
                    return c;
                };
                const target = await compInfo(args.compId);
                const source = args.sourceCompId === undefined || args.sourceCompId === null ? null : await compInfo(args.sourceCompId);
                const times = mcp.sheetTimes(args, target);
                const views = [];
                for (const time of times) {
                    if (source) views.push({ role: 'source', time, w: source.width, h: source.height });
                    views.push({ role: 'target', time, w: target.width, h: target.height });
                }
                const plan = mcp.sheetPlan(views, { maxSize: clampInt(args.maxSize, 256, 2048, mcp.CAPTURE_SIZE) });
                const cells = [];
                for (const page of plan) for (const cell of page.cells) cells[cell.index] = cell;

                const images = [];
                for (let i = 0; i < views.length; i++) {
                    const view = views[i];
                    try {
                        const r = await call('mcp', 'frame', { compId: (view.role === 'source' ? source : target).id, time: view.time }, { timeoutMs });
                        const buf = await mcp.waitForPng(E.fs, r.path, { timeoutMs: 30000 });
                        try { E.fs.unlinkSync(r.path); } catch (e) { /* le cœur hôte la retirera au prochain rendu */ }
                        // Réduite tout de suite à la taille de sa case : 48 frames pleine taille ne tiennent pas en mémoire
                        images[i] = await mcp.shrinkPng(E.doc, buf, Math.max(cells[i].w, cells[i].h));
                        view.frame = r.frame;
                    } catch (e) {
                        throw new Error('l\'image à ' + mcp.secondsText(view.time) + (source ? ' (comp ' + (view.role === 'source' ? 'source' : 'cible') + ')' : '') +
                            ' n\'a pas pu être rendue : ' + ((e && e.message) || String(e)) + '. Aucune planche n\'est renvoyée ni enregistrée.');
                    }
                }

                const sheets = await mcp.drawSheet(E.doc, plan, images, { margins: args.margins !== false, jpeg: !!(save && save.jpeg) });
                const saved = [];
                if (save) {
                    sheets.forEach((s, i) => {
                        saved.push(mcp.writeUnique(E.fs, E.path, save.dir, plan.length > 1 ? save.base + '-' + (i + 1) : save.base,
                            s.mimeType === 'image/jpeg' ? 'jpg' : 'png', s.data, 'base64'));
                    });
                }
                const brief = (c) => ({ id: c.id, name: c.name, width: c.width, height: c.height });
                const info = {
                    comp: brief(target),
                    source: source ? brief(source) : null,
                    images: plan.map((page, i) => ({ index: i + 1, views: page.cells.map((c) => ({ role: c.view.role, time: c.view.time, frame: c.view.frame })) })),
                    saved,
                };
                return { content: [{ type: 'text', text: JSON.stringify(info) }].concat(sheets.map((s) => ({ type: 'image', data: s.data, mimeType: s.mimeType }))) };
            },
            async simini_tool(args) {
                const gestures = mcp.GESTURES[args.tool];
                if (!gestures || !Object.prototype.hasOwnProperty.call(gestures, args.action)) {
                    return errorResult('geste inconnu : ' + args.tool + ' / ' + args.action + '. Gestes :\n' + gestureCatalog());
                }
                let gestureArgs = isObject(args.args) ? args.args : {};
                if (args.tool === 'toolbox' && args.action === 'duplicateFormats') {
                    // allowExisting lève la garde « existe déjà » : réservé aux boutons du panneau, jamais à l'agent.
                    gestureArgs = Object.assign({}, gestureArgs);
                    delete gestureArgs.allowExisting;
                }
                if (args.tool === 'toolbox' && args.action === 'moveKeep' && gestureArgs.edges && gestureArgs.compId !== undefined && gestureArgs.compId !== null &&
                    (gestureArgs.time === undefined || gestureArgs.time === null)) {
                    // Sans time, la boîte serait mesurée à la tête de lecture d'une comp qu'on ne regarde peut-être pas.
                    return textResult({ status: { level: 'warn', text: 'moveKeep : edges avec compId demande time (un instant de repos, en secondes). Rien n\'a bougé.' }, report: null });
                }
                if (mcp.PANEL_TOOLS[args.tool]) {
                    // Étape côté panneau (lecture des PSD, réglages) : la fonction du geste appelle l'hôte elle-même
                    // et rend sa réponse entière (liste de fichiers, compos créées, calques changés…).
                    const fn = panel[args.tool] && panel[args.tool][args.action];
                    if (typeof fn !== 'function') return errorResult('geste ' + args.tool + ' / ' + args.action + ' indisponible : il passe par le panneau Simi-ni (js/mcp/gestures.js non chargé)');
                    const timeoutMs = timeoutOf(args);
                    const ctx = Object.assign({}, env || {}, {
                        timeoutMs,
                        call: (tool, fnName, a, o) => call(tool, fnName, a, { timeoutMs: (o && o.timeoutMs) || timeoutMs }),
                    });
                    const out = await fn(gestureArgs, ctx);
                    return textResult(out, !!(out && out.status && out.status.level === 'error'));
                }
                const r = await call(args.tool, args.action, gestureArgs, { timeoutMs: timeoutOf(args) });
                const st = r && r.status;
                return textResult(st ? { status: st, report: r.report || null } : r, !!(st && st.level === 'error'));
            },
        };

        async function callTool(name, rawArgs, meta) {
            const def = mcp.TOOLS.find((t) => t.name === name);
            if (!def) throw rpcError(-32602, 'Outil inconnu : ' + name);
            const args = isObject(rawArgs) ? rawArgs : {};
            let result;
            try {
                if (renderBusy() && !def.unqueued) result = errorResult(busyText());
                else if (def.unqueued) result = await runners[name](args, meta);
                else {
                    result = await queued(() => (def.host
                        ? call('mcp', def.host, hostArgs(def, args), { timeoutMs: timeoutOf(args) }).then((data) => textResult(data, false, def.tooLong))
                        : runners[name](args)));
                }
            } catch (e) {
                result = errorResult((e && e.message) || String(e));
            }
            // quiet : SIMI regarde l'avancement toutes les quelques secondes, le panneau n'a pas à le raconter
            if (onActivity && !(name === 'render_status' && args.quiet === true)) {
                try {
                    onActivity({ tool: name, text: 'Claude : ' + activityLabel(name, args), level: result.isError ? 'warn' : 'ok' });
                } catch (e) { /* le statut n'empêche pas de répondre */ }
            }
            return result;
        }

        async function dispatch(method, params, meta) {
            switch (method) {
                case 'initialize': {
                    const asked = params && params.protocolVersion;
                    return {
                        protocolVersion: mcp.PROTOCOL_VERSIONS.includes(asked) ? asked : mcp.PROTOCOL_VERSIONS[0],
                        capabilities: { tools: { listChanged: false } },
                        serverInfo: { name: mcp.SERVER_NAME || 'simini', title: 'Simi-ni (After Effects)', version: String(version || '0.0.0') },
                        instructions: mcp.INSTRUCTIONS,
                    };
                }
                case 'ping':
                    return {};
                case 'tools/list':
                    return { tools: mcp.TOOLS.map(({ host, unqueued, tooLong, ...pub }) => pub) };
                case 'tools/call':
                    return callTool(params && params.name, params && params.arguments, meta);
                default:
                    throw rpcError(-32601, 'Méthode inconnue : ' + method);
            }
        }

        return async function handle(msg, meta) {
            if (!isObject(msg)) return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Requête invalide' } };
            const hasId = Object.prototype.hasOwnProperty.call(msg, 'id') && msg.id !== null && msg.id !== undefined;
            if (typeof msg.method !== 'string') {
                // Réponse du client à une requête du serveur (il n'en envoie pas) : ignorée
                if ('result' in msg || 'error' in msg) return null;
                return { jsonrpc: '2.0', id: hasId ? msg.id : null, error: { code: -32600, message: 'Requête invalide : method manquant' } };
            }
            if (!hasId) return null;   // notification (initialized, cancelled…) : pas de réponse
            try {
                return { jsonrpc: '2.0', id: msg.id, result: await dispatch(msg.method, isObject(msg.params) ? msg.params : {}, isObject(meta) ? meta : { client: '' }) };
            } catch (e) {
                return { jsonrpc: '2.0', id: msg.id, error: { code: e.rpcCode || -32603, message: e.message || String(e) } };
            }
        };
    };
})(window);
