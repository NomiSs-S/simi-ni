# Simi-ni : conventions du projet

Bibliothèque d'outils pour After Effects, sous forme d'**extension CEP** : interface
HTML/CSS/JS dans un panneau (`extension/client/`), cœur ExtendScript qui agit sur le
projet (`extension/host/`). Spec de référence :
`docs/superpowers/specs/2026-10-05-siming-cep-design.md`. Visuel :
`docs/CHARTE-GRAPHIQUE.md` (maquettes : https://claude.ai/artifact/XiZ4HWrNKuWiaYUXKGZhgQ).

**État : 2.2.0** (VFX : SAM 3 sur le PC, objet trouvé par son nom ; spec `docs/superpowers/specs/2026-12-04-vfx-design.md`) (SIMING renommé Simi-ni, identifiant `com.simini` ; specs et plans d'avant gardent l'ancien nom) : Quick Tools (outil par défaut), Boîte à outils (dont Importer les PSD), Unparent, Libellés, onglet **Claude**
(hub seulement : discuter avec Claude Code dans AE ; spec `docs/superpowers/specs/2026-11-23-claude-tab-design.md`), et
Claude Code (serveur MCP local, Réglages › Claude ; spec
`docs/superpowers/specs/2026-11-06-claude-code-mcp-design.md`)
(plan d'origine : `docs/superpowers/plans/2026-10-05-siming-cep-1-0-0.md`).

## Structure

- `extension/client/tools.json` : version de l'ensemble, dépôt GitHub et liste des outils (seule source).
- `extension/client/js/migrate.js` : reprise des réglages de SIMING (ancien `localStorage` relu sur le disque, dossier
  de données `SIMING` recopié en `Simi-ni`), au premier lancement de chaque page.
- `extension/client/` : `index.html` (hub), `tool.html` (outil seul, déduit de l'identifiant d'extension),
  `css/charte.css`, `js/bridge.js` (seul contact avec AE), `js/keys.js` (raccourcis :
  registre d'actions, un outil y enregistre ses gestes via `ctx.keys`), `js/ui/` (composants),
  `tools/<id>.js` (vues), `js/psd/` (Importer les PSD : `reader.js` lit le PSD, `shapes.js` en tire les formes
  en JSON, dégradés compris), `js/mcp/` (Claude Code : protocole MCP, serveur HTTP et réglages,
  service, onglet Claude des Réglages ; `sheet.js` : planche d'images de `capture_sheet`, marges de `capture_frame`), `js/claude/` (onglet Claude : `cli.js` lance Claude Code, `stream.js` lit
  son flux JSON, `observe.js` différence d'observation, `markdown.js`), `claude.html` (page de l'extension invisible `com.simini.mcp`).
- `extension/host/` : `simini.jsx` (JSON, helpers AE, géométrie partagée `SIMINI.geom`, sélection
  de propriétés et keyframes, annulation, routeur),
  `tools/<id>.jsx` (cœur et API de chaque outil ; `mcp.jsx` : ce que Claude Code lit et exécute, et contexte / photo pour l'onglet Claude ; `layout.jsx` : mesures de mise en page (scènes, contrôle d'une comp, `get_scenes` et `check_layout`), relayées par `mcp.jsx`, en lecture seule et bornées par un budget de temps réel (`budgetSeconds`) ; `method.jsx` : contrôle de méthode (`check_method` : règles de Simon lisibles dans le projet, motifs de la fiche du client), relayé par `mcp.jsx`, lecture seule ; `render.jsx` : rendu par la file d'After sans jamais écraser un fichier (`render_comp`, suivi par `render_status` côté service), relayé par `mcp.jsx` ; `psdimport.jsx` : import des PSD,
  formes recréées, styles de calque recopiés du calque PSD par Copier / Coller).
- `tests/` : `node tests/run.js`. `tools/` : dev-install, make-cert, release.js, installeurs.
- `docs/SUIVI.md` : journal, pistes, erreurs. À mettre à jour à chaque session.
- `docs/NOTES-EXTENDSCRIPT.md` : pièges techniques ExtendScript et CEP. Y ajouter chaque piège découvert.

## Règles de code

**Hôte (`.jsx`)**
- ES3 strict : pas de `forEach`, `map`, `filter`, `indexOf`, `trim`, `JSON`, `Object.keys`, `let`, `const`, fonctions fléchées,
  ni de mot réservé d'ES3 comme nom (`short`, `int`, `long`, `char`, `final`…).
- UTF-8 **avec BOM** ; après toute réécriture complète d'un `.jsx`, vérifier que le BOM est là.
- Jamais `===` entre deux objets calque : comparer `index` ou `id` (`SIMINI.ae.sameLayer`).
- Chaque action utilisateur = un seul groupe d'annulation via `SIMINI.ae.undo(nom, fn)`.
- Les fonctions d'API reçoivent et renvoient des données JSON (identifiants, noms), jamais d'objets AE ; elles renvoient l'état complet dont la vue a besoin.
- Logique métier en fonctions pures exposées pour les tests.

**Client (`.js`, `.css`, `.html`)**
- JS natif moderne, sans framework ni build. Pas d'appel direct à `CSInterface.evalScript` hors de `bridge.js`.
- Composants de `js/ui/` réutilisés plutôt que recodés ; un composant nouveau s'écrit quand un outil en a besoin, pas avant.
- Charte : jetons CSS de `charte.css`, au plus un bouton principal par outil (verbe + quantité ; aucun dans un outil de gestes rapides, où Entrée rejoue le dernier geste), cibles cliquables d'au moins 32 × 30, statut sur une ligne (info / ok / warn / error), pas d'`alert` (dialogue de la charte).

**Partout** : identifiants en anglais ; commentaires et textes d'interface en français, tutoiement dans les aides.

## Vérification

```
node tests/run.js
```

Doit afficher `0 échoué(s)`. Le rendu se vérifie aussi dans After Effects avec
`docs/TESTS-MANUELS.md`. `node --check` refuse `.jsx` : le test de syntaxe passe par `vm.Script`.

## Versions

`2.x.y` (2.0.0 : changement d'identifiant `com.siming` → `com.simini`) : nouvel outil → mineure ; correction → correctif. Modifier `version` et la
version de l'outil dans `tools.json`, jamais le manifeste (généré).

## Pièges d'outillage de cette machine

- Les commandes Bash longues (au-delà d'environ 8 Ko) échouent : écrire les gros fichiers avec l'outil Write, les petits avec des heredocs, un fichier par commande.
- Dépôt GitHub public `NomiSs-S/simi-ni` (ex-`NomiSs-S/siming`, renommé par Simon), branche `main` (`origin`). ZXPSignCmd, certificat de signature et son mot de passe sont dans `~/.simini/` (`simini-cert.p12` ; `release.js` se replie sur l'ancien `~/.siming/siming-cert.p12` tant qu'il n'est pas renommé), hors dépôt.
- Les seuls « siming » restants servent à retirer ou reprendre l'ancienne version (installeurs, `dev-install`, `js/migrate.js`, certificat) : voir `docs/SUIVI.md`, entrée du 2026-12-04.
- Ne jamais committer le certificat de signature ni son mot de passe.
- Le dépôt est sur un disque externe exFAT (`/Volumes/KINGSTON`, autrefois « EXT 11 ») : sur le Mac,
  Simi-ni s'installe par **copie** (`tools/dev-install.command`, à relancer après chaque modification),
  jamais par un lien vers ce disque (Simi-ni disparaissait d'After Effects). macOS y crée des fichiers
  `._*` : ignorés par le code et git, retirés par `release.js`.

## Ajouter un outil

1. Ajouter l'entrée dans `extension/client/tools.json` (id, nom, icône, version, script).
2. Vue : `extension/client/tools/<id>.js` avec `SIMINI.registerTool(id, { help, mount })`.
3. Cœur : `extension/host/tools/<id>.jsx` avec `SIMINI.registerTool(id, api)`.
4. Tests hôte et vue dans `tests/`, branchés dans `tests/run.js`.
5. Monter la version mineure dans `tools.json`, documenter dans le README, noter les décisions dans `docs/SUIVI.md`.
   Un geste utile à Claude Code : l'ajouter à `SIMINI.mcp.GESTURES` (`js/mcp/protocol.js`).
6. `node tools/release.js --dry-run`, puis `node tools/release.js` et la Release GitHub (notice des collègues : `docs/INSTALLATION.md`).
