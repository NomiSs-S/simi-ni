# Suivi du projet Simi-ni (SIMING jusqu'à la 1.7.0)

Fichier vivant : le **journal** retrace les décisions, les **pistes** gardent les
idées sans les implémenter trop tôt, les **erreurs** évitent de retomber deux fois
dans le même piège. Ajouter une entrée datée à chaque session.

## Journal

### 2026-10-05 : période ScriptUI (résumé)

- Outil n°1 **Unparent** : détacher temporairement les enfants d'un calque puis
  les rattacher, position conservée (`layer.parent = …` compense comme AE).
  Mémoire double : objet en session + balise `[UP|idParent|NomParent]` en fin de
  commentaire de l'enfant, qui survit au redémarrage. Résolution du parent : id et
  nom, nom unique, id seul, premier homonyme.
- Direction artistique sur canevas (https://claude.ai/artifact/XiZ4HWrNKuWiaYUXKGZhgQ) :
  style natif AE sombre, un seul bleu, **rail d'icônes horizontal**, règle
  « tout tombe sous la souris » (cibles ≥ 32 × 30), charte de tous les composants.
- **Unparent v2** (UX validée sur maquette) : carte Parent cliquable au lieu
  d'« Actualiser », clic sur une ligne = action immédiate, un bouton principal qui
  suit l'état + secondaire en cas mixte, bandeau ambre, filtre Tous / Liés /
  Détachés, section « En attente dans le projet ».
- Test dans AE : ScriptUI ne permet pas d'approcher la maquette (éléments masqués
  qui gardent leur place, bouton du rail étiré, lignes de liste natives). Code
  ScriptUI retiré du projet (55 tests, 0 échec à ce moment-là).

### 2026-10-05 : passage à une extension CEP

Spec : `docs/superpowers/specs/2026-10-05-siming-cep-design.md`.

Décisions :

- Extension **CEP** (HTML/CSS/JS + ExtendScript hôte), nom **SIMING**, identifiant `com.siming`.
- Un panneau hub avec rail + un panneau isolé par outil (« Ouvrir dans un panneau »).
- JS natif sans framework ni build ; pont unique `bridge.js` (seul point à refaire pour UXP).
- Public : l'auteur et quelques collègues, Windows et macOS, AE récent ; tout gratuit.
- Distribution : `.zxp` signé (certificat auto-signé) en Release sur un dépôt GitHub
  public `siming` ; installeur double-clic Windows / macOS qui liste les versions et
  installe via UPIA ; pas de vérification automatique dans le panneau.
- Versions `1.x.y` : 1.0.0 = Unparent ; nouvel outil → mineure ; correction → correctif.

État : spec validée ; plan d'implémentation écrit en 3 parties
(`docs/superpowers/plans/2026-10-05-siming-cep-1-0-0*.md`, 14 tâches, 118 tests visés).
L'ancien dossier d'archive a été supprimé : le plan réécrit intégralement le cœur Unparent et le faux AE.

### 2026-10-05 : SIMING 1.0.0 (CEP) implémenté

Plan : `docs/superpowers/plans/2026-10-05-siming-cep-1-0-0.md`.
Fait : cœur hôte (JSON, routeur), Unparent hôte + API, pont, charte CSS et composants,
vue Unparent v2, hub à rail, panneau isolé, manifeste généré, dev-install, signature,
installeurs Windows / macOS, documentation. `node tests/run.js` : 121 tests, 0 échec.
Précisions par rapport à la spec : version dans `tools.json` (pas de fichier VERSION),
outil du panneau isolé tiré de l'identifiant d'extension, API `unparent.init` et `siming.init`.
Corrections de revue : `analyze`/`resolveTarget` ignorent un enfant re-parenté à la main ; `detach` écrit la balise avant de retirer le parent (avec retour arrière).
Revue finale : corrections (mot de passe masqué, installeurs robustes, Entrée, balise qui fait foi, en attente calculé moins souvent, noms de fichiers sans espaces). Aussi : erreur de démarrage affichée dans le panneau, pas de « Ctrl+Z » quand rien n'a été fait, parent en attente introuvable affiché désactivé. `node tests/run.js` : 132 tests, 0 échec.
État : à valider dans After Effects avec `docs/TESTS-MANUELS.md` (Windows et macOS) ; Release v1.0.0 après validation.

### 2026-10-05 : validation dans After Effects, couleur d'étiquette sur la carte Parent

- Validation par Simon sous Windows : tout fonctionne (hub, panneau isolé, Unparent). macOS : pas encore testé.
- Anomalie : la carte Parent n'affichait pas la couleur d'étiquette du calque, présente sur la maquette mais oubliée dans la spec § 7.3 et dans le plan.
  Corrigé : l'hôte renvoie `target.label` et `target.color` (`SIMING.ae.labelColor` lit les Préférences › Étiquettes en encodage BINARY et se replie sur les 16 couleurs par défaut d'AE, voir `docs/NOTES-EXTENDSCRIPT.md`) ; le composant carte accepte `color` (carré 12 px, absent si « Aucune »).
- `node tests/run.js` : 137 tests, 0 échec. Version inchangée : 1.0.0 n'est pas encore publiée.
- État : prêt pour la Release v1.0.0 (dépôt GitHub public, certificat, signature) dès l'accord de l'auteur. À vérifier dans AE : une couleur d'étiquette personnalisée s'affiche bien (sinon repli silencieux sur la couleur par défaut).

### 2026-10-06 : SIMING 1.0.0 publiée

- Dépôt GitHub public créé : https://github.com/NomiSs-S/siming (branche `main`, fusion fast-forward de `feat/siming-cep-1.0.0`).
- ZXPSignCmd 4.1.3 (x64, dépôt Adobe-CEP/CEP-Resources) installé dans `~/.siming/`, avec le certificat auto-signé `siming-cert.p12` (valable jusqu'au 2036-10-03) et son mot de passe `cert-password.txt`. Tout est hors dépôt : à sauvegarder, chaque mise à jour doit être signée avec ce certificat.
- Release : `ZXPSIGNCMD` = chemin Windows de `~/.siming/ZXPSignCmd.exe`, `SIMING_CERT_PASSWORD` = contenu de `cert-password.txt`, puis `node tools/release.js` ; `SIMING-1.0.0.zxp` signé et horodaté (`-verify` : signature valide), installeurs Windows et macOS.
- Release v1.0.0 : https://github.com/NomiSs-S/siming/releases/tag/v1.0.0 (zxp, deux installeurs, `INSTALLATION.md`). L'API `releases` répond 200 et expose le `.zxp` avec la note « Ajout : Unparent » : l'installeur verra la version.
- Reste à faire : tester l'installeur téléchargé sur une machine sans lien de développement (ou après suppression de `%APPDATA%\Adobe\CEP\extensions\com.siming`), valider sous macOS, noter les chemins UPIA ; `MIN_AE` laissé à 24.0.

### 2026-10-06 : Quick Tools implémenté (1.1.0, à valider dans AE)

Spec : `docs/superpowers/specs/2026-10-06-quicktools-design.md` ; plan : `docs/superpowers/plans/2026-10-06-quicktools.md`.
Décisions de Simon : un seul outil à quatre sections empilées (Lissage, Elastic, Point d'ancrage, Aligner + Répartir), livré complet ; lissage = Bézier, vitesse 0 et influence, appliqué au relâchement de la barre comme au picto ; Elastic = pseudo-effet « Elastic Controller » (20 / 40 / 60) de son préréglage (`host/presets/ElasticController.ffx`), expression reprise telle quelle, réglages dans le panneau Effets seulement, bouton « Retirer » ; point d'ancrage par le carré 3 × 3 et le pavé numérique, position compensée ; aligner et répartir comme la fenêtre d'AE, sur les bords visibles, Sélection ou Composition. Ni maquette ni validation intermédiaire : retours sur l'outil réel.
Fait : faux AE étendu (`tests/fake-ae-props.js` : propriétés, keyframes, ease, expressions, effets, `applyPreset`, transformations), cœur hôte ES3 avec matrices 2D (parents, rotation, échelle, dimensions séparées, 3D en X/Y), composants `valueBar` et `point9`, vue, hub limité à la rangée de chiffres (le pavé numérique revient aux outils), 14 icônes, docs. `node tests/run.js` : 165 tests, 0 échec. `tools.json` 1.1.0, outil 1.0.0.
État : à tester dans AE (section « Quick Tools » de `docs/TESTS-MANUELS.md`, lien de développement en place, redémarrer AE), puis corrections et Release 1.1.0 « Ajout : Quick Tools ».

### 2026-10-06 : refonte de l'interface Quick Tools (avant Release 1.1.0)

Maquette « Quick Tools v2 » sur le canvas de design (prototype cliquable + largeurs 260 / 400 px), puis implémentation directe à la demande de Simon. Spec : § 10 de `2026-10-06-quicktools-design.md`.
Décisions de Simon : garder les trois curseurs de lissage distincts (pas d'influence commune) ; pas de courbe dessinée devant les curseurs mais trois pictos de keyframe sobres, moitié gauche / droite / entier remplie. Repris de la maquette sans objection : Ancrage et Aligner côte à côte, cases pleines de 36 px, plus de bouton bleu, dernier geste cerclé et rejoué par Entrée, Elastic avec icône ressort et croix.
Fait : `ui.easeKey`, icône `ressort` (36 icônes), styles `s-ease-row`, `s-tool-grid`, `s-tool`, `s-gesture-row`, `s-place-row`, `is-last` (anciens `s-bar-row`, `s-icon-row`, `s-row-inline`, `s-btn-ghost`, `s-point9-row` retirés), vue réécrite, tests de vue mis à jour (165, 0 échec), charte, README, CLAUDE.md (« au plus un » bouton principal), tests manuels.
État : à tester dans AE avec le reste de Quick Tools (redémarrer AE ou recharger le panneau), puis Release 1.1.0.

### 2026-10-06 : retours de Simon dans AE : ancrage animé, sens Entrée / Sortie, Réglages (ordre, raccourcis)

Trois retours après test de Quick Tools dans After Effects, corrigés et complétés sans validation intermédiaire (spec Quick Tools § 11, spec CEP « Raccourcis clavier »).
- **Point d'ancrage sur un calque animé** : cause = `setValueAtTime` posait une keyframe de position à l'instant courant et laissait les autres, le calque bougeait partout ailleurs. Désormais `offsetProperty` décale chaque keyframe existante d'ancrage et de position (chaque keyframe de position compensée avec l'échelle et la rotation **de son instant**, dimensions séparées gérées), n'en crée aucune, et relit puis repose les tangentes spatiales manuelles. Aligner / répartir gardent la keyframe à l'instant courant, comme la fenêtre Aligner d'AE.
- **Entrée / Sortie** : cause = l'hôte suivait le vocabulaire d'AE (Easy Ease In = côté entrant de la keyframe) alors que Simon parle du mouvement (« entrée » = son départ = côté sortant de la première keyframe). `applyEase` inversé (mode `in` → `keyOut…`), pictos échangés (Entrée = moitié droite, l'icône de la keyframe obtenue), commentaire explicite dans l'hôte et `docs/NOTES-EXTENDSCRIPT.md` pour ne pas « recorriger ».
- **Réglages** : nouveau module `js/keys.js` (registre d'actions, liaisons par défaut ou choisies dans `siming.keys`, un seul écouteur `keydown` par page sur `e.code`, Maj ignorée sur la rangée de chiffres pour l'AZERTY, capture d'une frappe, conflits : une touche par groupe, le hub toujours actif, deux outils peuvent partager). Le hub enregistre « Afficher <outil> » (chiffre de la place dans le rail), Quick Tools ses 27 gestes (Entrée = rejouer, pavé 1–9 = ancrage, le reste sans touche) et n'écoute plus le clavier lui-même. Vue Réglages : Outil au lancement, **Ordre des outils** (Monter / Descendre, `siming.toolOrder`, le rail et les touches suivent), **Raccourcis clavier** (par groupe, clic = capture, Retour arrière = aucun, Échap = annuler, Rétablir), À propos. Icônes `monter` / `descendre` (38). Unparent garde son Entrée propre (bouton principal), pas encore dans le registre.
- Faux AE : `setValueAtKey`, tangentes spatiales, Bézier automatique. `node tests/run.js` : 176 tests, 0 échec. Version inchangée (1.1.0 non publiée).
État : à retester dans AE (sections Hub et Quick Tools de `docs/TESTS-MANUELS.md`, recharger le panneau), puis Release 1.1.0.

### 2026-10-06 : Réglages repensés pour beaucoup d'outils

Demande de Simon : retravailler la fenêtre Réglages en prévoyant beaucoup de futurs outils, en restant ergonomique.
Fait : trois onglets (Outils, Raccourcis, Général ; dernier onglet mémorisé dans `siming.settingsTab`). Outils : liste unique qui remplace la liste radio de démarrage et les boutons Monter / Descendre ; poignée à glisser (ou ↑ ↓ au clavier), œil pour masquer un outil du rail (`siming.hiddenTools` ; jamais tous ; un outil masqué n'a pas de chiffre et reste ouvrable en panneau isolé), pastille de la touche de chaque outil, recherche à partir de 7 outils. Raccourcis : champ de recherche (action, outil ou touche, accents ignorés), compteur par groupe. Général : outil au lancement en menu déroulant, « À propos », rappel de l'installeur pour les mises à jour. Composants `ui.searchField` et `ui.select` ; icônes `masque` et `poignee` ajoutées, `monter` / `descendre` retirées (38 icônes). Tests : 179, 0 échec.
Choix faits sans demander (à corriger si besoin) : masquer plutôt que désinstaller (un outil masqué reste installé et disponible en panneau isolé) ; recherche des outils seulement à partir de 7 outils ; « Outil au lancement » déplacé dans Général.
État : à vérifier dans AE (section Hub de `docs/TESTS-MANUELS.md`), surtout le glisser de la poignée dans CEP et le menu déroulant en thème sombre.

### 2026-10-06 : Libellés implémenté (1.2.0, à valider dans AE)

Demande de Simon : poser automatiquement l'étiquette de couleur des calques sélectionnés selon leur nature (jaune texte, bleu forme, fuchsia vidéo, orange image, vert logo, rouge fond et nul), avec reconnaissance par le nom (« LOGO_xxxx »). Précisions : couleurs d'AE seulement, analyse uniquement sur demande, un récapitulatif de tous les changements modifiable vite, réglage facile.
Fait : outil `labels` (hôte `host/tools/labels.jsx`, vue `tools/labels.js`), icône `etiquette`, composants `ui.swatch`, `ui.labelSwatch`, `ui.labelPicker`, nom des étiquettes lu dans les préférences (`SIMING.ae.labelName`). Onglet Calques : Sélection / Composition, carte = analyser, bouton « Appliquer N libellés » (Entrée), récapitulatif groupé par règle (À changer / Tous) ; clic sur une ligne = couleur à la main pour ce calque, pastille d'un groupe = change la règle. Onglet Règles : mots-clés (prioritaires, dans l'ordre) et une étiquette par nature (12 natures), « Ne pas changer » possible partout, rétablir les défauts. Règles dans `siming.labels.rules`. Faux AE complété (calques texte et forme, sources, dossiers, noms d'étiquettes). Tests : 195, 0 échec. Rendu vérifié dans Chrome à 280 px (page de démonstration avec réponses du vrai cœur).
Choix faits sans demander (à corriger si besoin) : pas d'OCR, des mots-clés en mots entiers (pluriel en s/x accepté, « fondu » ne déclenche pas « fond ») cherchés dans le nom du calque, de la source, du fichier et des dossiers du projet ; « .ai » = extension ; un calque texte au nom automatique n'est pas comparé par son contenu ; changer la pastille d'un groupe modifie la règle enregistrée (le choix d'une ligne ne vaut que pour l'analyse en cours) ; défauts pour les natures non citées : son vert d'eau, réglage violet, précompo grès, caméra rose, lumière pêche, autre inchangé ; solide rouge comme les fonds ; le panneau Projet n'est pas touché.

### 2026-10-06 : Libellés en sélection multiple, geste en un clic, pictos du canevas, raccourcis combinés

Demande de Simon (4 points).
- **Sélection multiple dans le récapitulatif** : Ctrl + clic (ajouter / retirer), Maj + clic (plage dans l'ordre affiché), clic sur le nom d'un groupe (bouton : tout le groupe, Ctrl = ajouter) ; lignes sélectionnées en `--accent-soft` ; appuyer sur une ligne sélectionnée ouvre le sélecteur pour toute la sélection (aucune couleur cochée et « Plusieurs couleurs » si elles diffèrent) ; une ligne hors sélection repart seule ; Échap désélectionne ; sélection oubliée à une nouvelle analyse et après « Appliquer », gardée après un choix de couleur.
- **Geste en un clic** : `ui.pressToOpen` ouvre le sélecteur au bouton enfoncé (pointerdown) ; relâcher sur une couleur la choisit, relâcher sur le bouton laisse ouvert (simple clic), relâcher ailleurs ferme. Clavier (Entrée / Espace) : ouverture classique, focus sur la couleur. Lignes du récapitulatif, pastilles de règle et des natures.
- **Pictos du canevas** (maquette Quick Tools) : `reglages` = deux curseurs, nouvelle icône `panneau` (fenêtre à barre de titre) pour « Ouvrir dans un panneau », placé après l'aide comme sur le canevas (40 icônes).
- **Raccourcis combinés** : le registre gérait déjà Ctrl / Alt / Maj / Cmd, mais un panneau CEP ne reçoit pas ces combinaisons tant qu'il ne les réclame pas à After Effects. `SIMING.keys.interest(os)` liste les frappes à réclamer (codes VK Windows, kVK macOS ; chiffres aussi avec Maj ; toutes les touches pendant la capture d'un raccourci), `SIMING.claimKeys(cs)` appelle `registerKeyEventsInterest` au démarrage et à chaque changement (`keys.onChange`). Capture : le bouton affiche « Ctrl + Alt + … » pendant qu'on tient les modificateurs ; libellé correct avec AltGr (« Ctrl + Alt + E », pas « € ») ; Ctrl + Retour arrière devient une touche, Retour arrière seul = aucun.
Tests : 200, 0 échec. Rendu et geste vérifiés dans Chrome (page de démonstration).

### 2026-10-06 : SIMING 1.2.0 publiée, partage avec les collègues

Demande de Simon : commencer à partager SIMING avec des collègues, mises à jour par l'installeur. Publiée sans test complet dans AE, à sa demande (corrections éventuelles en 1.2.1). Release https://github.com/NomiSs-S/siming/releases/tag/v1.2.0 : `SIMING-1.2.0.zxp` (signature vérifiée), installeurs Windows et macOS, `INSTALLATION.md` ; notes « Ajout : Quick Tools et Libellés, raccourcis combinés ». La 1.1.0 n'a jamais été publiée : la 1.2.0 apporte Quick Tools et Libellés d'un coup. Commit 3654966 sur `main`.

### 2026-10-07 : trois retours d'interface et Boîte à outils (1.3.0, à valider dans AE)

Spec : `docs/superpowers/specs/2026-10-07-boite-a-outils-design.md`.
- **Quick Tools par défaut** : premier de `tools.json` (rail, touche 1, outil de la première ouverture). Ordre : Quick Tools, Boîte à outils, Unparent, Libellés.
- **Interface étroite** : cause = `min-width: 260px` sur `.s-app`, le panneau était rogné à droite (vu dans Chrome à 220 px). Retirée ; rangées qui passent à la ligne (`flex-wrap`, grilles `auto-fit`, `@media (max-width: 259px)`) ; segmentés à « … » ; « … » du rail allumé quand l'outil affiché y est rangé. CEP 11 = Chromium 88 : pas de `@container`.
- **Barre de défilement** aux couleurs de la charte (`::-webkit-scrollbar`).
- **Boîte à outils** (outil `toolbox` 1.0.0) : Copier la frame (PNG rendu par `saveFrameToPng`, copié par Node du panneau, repli `system.callSystem`), Séquencer calques / keyframes (Cascade, Inverse, Aléatoire ; « offset » = **Écart**, « step » = **Par paquets de**, choix de Simon), Null relié, Fond (forme à expressions, pastille de couleur `$.colorPicker`), Format 16:9 / 4:5 / 1:1 / 9:16 (plus petit côté gardé, contenu recentré), Afficher la source dans le Projet, Convertir les textes PSD. Deux questions posées à Simon : sens d'offset / step, et aléatoire = ordre mélangé (écart régulier).
- Géométrie de Quick Tools déplacée dans `siming.jsx` (`SIMING.geom`, `SIMING.ae.*`) pour être partagée. Manifeste : `--enable-nodejs`. `ui.valueBar({ integer })`, `SIMING.runProgram`. 5 icônes (45).
- Relecture du code (agent) : corrigé `short` (mot réservé ES3, ajouté au test de syntaxe), keyframes perdues si l'une ne se repose pas (refus d'emblée des marqueurs et valeurs particulières, retour arrière), déplacement libre reposé en seconde passe, identifiant 3799 retiré (aucune commande lancée sans nom reconnu), début des calques créés posé à 0, Z en dimensions séparées, chemin de frame limité au dossier de l'outil.
- Tests : 227, 0 échec. Rendu vérifié dans Chrome à 340 et 220 px (page de démonstration branchée sur le vrai cœur et le faux AE).
Choix faits sans demander (à corriger si besoin) : null nommé « Contrôle » (« Contrôle <calque> » pour un seul), placé juste au-dessus du plus haut calque sélectionné ; fond = couleur de fond de la comp tant qu'aucune couleur n'est choisie ; format qui modifie la comp (pas de duplication) ; textes PSD : comp active seulement (pas les précompos) ; écart 0–30 images et paquets 1–10 au curseur.
État : à tester dans AE (sections Hub et Boîte à outils de `docs/TESTS-MANUELS.md`, recharger le panneau ou relancer `tools/dev-install` pour le nouveau manifeste), puis Release 1.3.0.

### 2026-10-07 : Boîte à outils, cinq gestes de plus (toujours 1.3.0, non publiée)

Demande de Simon : « implémente les idées 1, 2, 3, 4 et 6 » de la liste proposée.
- **Exporter la frame** en PNG à côté du projet (`Frames/<comp>_<image>.png`) ; Alt + clic : et la montrer dans l'Explorateur / le Finder.
- **Alt + clic sur Afficher la source** : fichier source dans l'Explorateur / le Finder (dossier s'il manque).
- **Décliner dans les autres formats** (une copie par format, `Pub 9x16`, original intact) ; Alt + clic sur une case de format : une copie dans ce format.
- **Zone de travail** : sur la sélection ; rogner la compo (timecode de départ qui suit, comme la commande d'AE).
- **Convertir les expressions en keyframes** (une par image du calque, constantes allégées sauf position et texte, expression désactivée).
Convention retenue : Alt + clic = variante d'un geste, Entrée rejoue la variante, chaque variante dans le registre (23 actions). `SIMING.runProgram(…, { anyExit })` (explorer.exe sort en 1). Programmes construits par l'hôte seulement (jamais d'après un chemin du panneau). Recentrage partagé (`resizeComp`). 5 icônes (50). Faux AE : `comp.duplicate`, zone de travail, timecode de départ, marqueurs de comp, `File.copy`, fichier du projet, expressions simulées (`exprFn`, `expressionError`, `setValuesAtTimes`). Tests : 237, 0 échec ; rendu vérifié dans Chrome à 340 et 180 px.
Choix faits sans demander : dossier `Frames` (pas le dossier du projet lui-même) ; numéro d'image sur 5 chiffres ; fichier remplacé s'il existe ; rogner = comportement d'AE (timecode qui suit) plutôt qu'un retour à 0 ; position et texte jamais allégés.

### 2026-10-07 : séquences en pictos, recadrer l'image, aide en fiches (toujours 1.3.0, non publiée)

Demande de Simon (3 points) ; une question posée : « recadrer » = l'image (largeur et hauteur), pas la durée.
- **Séquencer** : moins de texte ; modes en pictos (calques en escalier : `seqCascade`, `seqReverse`, `seqRandom`, `ui.segmented` accepte `{ icon }`), « Écart » et « Paquets » côte à côte, **un seul bouton** qui montre le picto du mode. L'hôte choisit : keyframes sélectionnées sur au moins 2 calques (ou 2 propriétés) = keyframes, sinon au moins 2 calques = calques, sinon message.
- **Recadrer l'image** (Zone de travail) : `cropToLayers`, comp à la taille de la boîte visible des calques sélectionnés (pixels entiers vers l'extérieur), calques sans parent décalés, rien ne bouge à l'image. « Rogner la compo » devient « Rogner la durée » (picto `rognerDuree`), le picto `rogner` va au recadrage.
- **Aide** des quatre outils refaite en fiches (`ui.helpDialog`) : en-tête (picto, nom, version), phrase d'intro, groupes de fiches (picto ou numéro d'étape, nom, une phrase, touches en pastilles), pied et « Compris ». Un texte simple garde l'ancien dialogue. Test de garde : aide en fiches pour chaque outil, pictos existants, phrases courtes.
- Tests : 240, 0 échec ; rendu vérifié dans Chrome (Boîte à outils à 340 px, aides à 340 et 220 px).
Choix faits sans demander : la boîte de recadrage peut agrandir la comp si les calques dépassent ; « Paquets » au lieu de « Par paquets de » ; « Recadrer l'image » seul sur sa ligne dans la grille.

### 2026-10-07 : point d'ancrage sur la partie visible (masques)

Retour de Simon : avec un masque, l'ancrage doit se baser sur ce qui est visible. Cause : la boîte venait de `sourceRectAtTime`, qui ignore les masques.
- `SIMING.ae.visibleRect` : boîte de la source réduite par les masques actifs, dans leur ordre (Ajouter / Éclaircir / Différence = union, Intersection / Obscurcir = partie commune, le premier masque part de rien s'il ajoute, de tout le calque sinon ; Soustraire ne réduit pas la boîte ; masque inversé = tout le calque ; étendue du masque comprise, contour progressif non ; coupée au calque). `SIMING.geom.pathBounds` (boîte exacte d'un tracé de Bézier, extrema des courbes) et `geom.intersect`.
- Utilisée partout où une boîte de calque compte : ancrage, aligner, répartir (Quick Tools), null relié et recadrer l'image (Boîte à outils, via `ae.layerBox`). Masques tous hors du calque : calque listé « rien de visible ».
- Quick Tools 1.0.1 (correction ; SIMING reste 1.3.0, pas encore publiée). Faux AE : masques (`state.masks`, `MaskMode`). Tests : 243, 0 échec.
Limites : la matte de piste et les effets qui rognent (Recadrer, Masque d'écrêtage) ne sont pas pris en compte ; un Soustraire qui couvre tout un côté ne réduit pas la boîte.

### 2026-10-07 : SIMING 1.3.0 publiée

Demande de Simon : « publie-la pour mes collègues ». Publiée sans test dans After Effects, à sa demande (corrections éventuelles en 1.3.1). Release https://github.com/NomiSs-S/siming/releases/tag/v1.3.0 (« Latest ») : `SIMING-1.3.0.zxp` (signature vérifiée ; manifeste avec `--enable-nodejs` sur les 5 panneaux, panneau isolé de la Boîte à outils, 4 cœurs d'outils), installeurs Windows et macOS, `INSTALLATION.md` (nouvelle section : préférence d'écriture de fichiers pour Copier / Exporter la frame). Note affichée par l'installeur : « Ajout : Boîte à outils, Quick Tools par défaut, panneau étroit, aide en fiches ». Outils : Quick Tools 1.0.1, Boîte à outils 1.0.0, Unparent 2.0.0, Libellés 1.0.0.

### 2026-10-12 : installeur macOS qui boucle sur « ferme After Effects »

Retour de Simon (Mac) : l'installeur répétait « After Effects est ouvert : ferme-le » sans fin, After Effects a planté plusieurs fois et une fenêtre disparaissait.
- **Cause de la boucle** : `pgrep -f "Adobe After Effects"` cherchait dans la ligne de commande de tous les processus ; les processus d'appoint rangés dans le dossier d'AE (CEPHtmlEngine, rapporteur de plantage) y figurent et survivent parfois à la fermeture ou à un plantage. Autre piège : fermer la fenêtre d'AE ne le quitte pas sous macOS.
- **Correction** (installeur seul, extension inchangée) : `pgrep -x "After Effects"` ; message « quitte-le avec Cmd + Q », Forcer à quitter s'il ne répond plus ; `i` = installer quand même ; sans clavier, sortie au lieu de boucler. `INSTALLATION.md` mis à jour.
- **Lien de développement** : `tools/._dev-install.command` (métadonnées macOS, 2026-10-08) montre que `dev-install.command` a été lancé sur un Mac depuis ce dépôt : ce Mac a un lien `com.siming` vers le dépôt, en plus de la version installée. L'installeur retire maintenant ce lien avant d'installer (le lien seul, jamais son contenu).
- **Plantages d'AE** : cause non établie sans rapport de plantage (Console › Rapports de plantage › « After Effects… »). Pistes : quitter et relancer AE en boucle pour satisfaire l'installeur, deux SIMING chargés (lien de dev + version installée), lien vers un volume réseau ou partagé. Aucun sondage du panneau vers AE (pas de `setInterval`), rien d'exécuté par le panneau au démarrage qui touche au système.
Tests : 245, 0 échec ; boucle vérifiée dans bash avec un faux `pgrep` (fermé, ouvert puis fermé, `i`, sans clavier), retrait du lien vérifié sur une jonction (dépôt intact).
Publié le jour même à la demande de Simon : commit 3285df0, `SIMING-Installer-macOS.zip` et `INSTALLATION.md` remplacés dans la Release v1.3.0 (extension inchangée).

### 2026-10-12 : lissage de 5 en 5, aligner un calque seul, « mot* » et priorité des règles (1.3.1)

Demande de Simon (3 points).
- **Barres de lissage** : `ui.valueBar` gagne `snap` (ici 5, valeurs entières) : glisser, molette et flèches par multiples de 5 (33 → 35), Maj = à l'unité (glissé fin cumulé : sans cumul, l'arrondi à l'unité mangeait chaque petit déplacement ; le défaut valait aussi pour les barres entières de la Boîte à outils). Un clic sans glisser n'est validé qu'après `ui.DOUBLE_CLICK_MS` (350 ms) : un double-clic ouvre la saisie sur la valeur d'avant sans rien appliquer (avant, le premier clic sautait et lissait les keyframes). Saisie libre (37).
- **Aligner** : un seul calque sélectionné = sur la composition, même en mode Sélection (avant : « au moins 2 calques »).
- **Libellés, mot seul** : « fond* » ne retient un texte que si ses mots sont exactement ceux du mot-clé (`Fond`, `fonds` oui ; `fond_txt`, `fond 2` non). Vaut pour chaque texte regardé (nom, source, fichier, dossiers).
- **Libellés, priorité** : poignée sur chaque mot-clé (glisser, ↑ ↓) ; la poignée du hub (ordre des outils) devient le composant `ui.orderGrip`, partagé ; `SIMING.moveItem` passe dans `js/siming.js`.
Versions : SIMING 1.3.1, Quick Tools 1.1.0, Libellés 1.1.0. Tests : 250, 0 échec ; rendu et gestes vérifiés dans Chrome à 260 px (page de démonstration).
Publiée le jour même à la demande de Simon (« publie »), sans test dans After Effects : Release https://github.com/NomiSs-S/siming/releases/tag/v1.3.1 (« Latest ») : `SIMING-1.3.1.zxp` (signature vérifiée), installeurs Windows et macOS (ce dernier corrigé), `INSTALLATION.md`. Note affichée par l'installeur : « Ajout : lissage de 5 en 5, aligner un calque seul, mot seul et priorité des règles (Libellés) ».

### 2026-11-06 : Claude Code dans After Effects (MCP), 1.4.0 non publiée

Demande de Simon : « ajouter un MCP à SIMING pour que Claude Code puisse agir directement dans After Effects », ExtendScript libre compris (« pouvoir TOUT faire »), et si possible pour les collègues.
Spec : `docs/superpowers/specs/2026-11-06-claude-code-mcp-design.md`.

Décisions :
- **Serveur dans l'extension**, pas de programme à installer : une extension invisible `com.siming.mcp` (`client/claude.html`) fait tourner un serveur MCP (HTTP « streamable », réponses JSON sans SSE) écrit à la main, sans dépendance, dans le Node de CEP. Claude Code s'y relie par `claude mcp add --scope user --transport http siming http://127.0.0.1:47821/mcp --header "Authorization: Bearer <jeton>"`. Écarté : un serveur stdio externe (Node à installer chez les collègues), AppleScript `DoScript` (macOS seul, pas de valeur de retour).
- **Six outils** : `get_project`, `get_comp`, `get_properties` (lecture), `run_extendscript` (corps de fonction : `return`, `log()`), `capture_frame` (frame rendue, réduite à 1568 px), `siming_tool` (16 gestes de Quick Tools et de la Boîte à outils ; Unparent et Libellés, à état, restent à la portée de `run_extendscript`). Chaque appel = un groupe d'annulation « Claude : <undoName> » ; appels l'un après l'autre ; délai d'attente 60 s par défaut (message clair : After Effects occupé).
- **Sécurité** : éteint par défaut (Réglages › Claude) ; écoute 127.0.0.1 seulement ; refuse un autre nom d'hôte (rebinding DNS), toute requête portant `Origin` (navigateur) et tout jeton absent ou faux (403, pas 401 : Claude Code tenterait OAuth). Jeton de 48 caractères hexadécimaux dans `<données de l'utilisateur>/SIMING/claude.json`, renouvelable.
- **Démarrage** : `StartOn` au lancement d'AE ; comme After Effects ne démarre pas toujours les extensions invisibles, le hub (onglet Claude) relance le service par `requestOpenExtension` quand il ne répond pas en 1,5 s. Hub et service se parlent par événements CEP (`com.siming.mcp.reload`, `ping`, `state`, `activity`) ; la ligne de statut du hub montre chaque action de Claude.
- Interface : 4ᵉ onglet **Claude** des Réglages (interrupteur segmenté, état à pastille, commande à copier, Nouveau jeton, Changer de port si le port est pris). Nouveaux styles `.s-state`, `.s-command` (charte).
- Fichiers « ._ » de macOS sur le disque exFAT : `loadTools`, le test de syntaxe et `add-bom.js` les ignorent, `release.js` les retire avant de signer (`._mcp.jsx` aurait été évalué par After Effects).
Fait : `host/tools/mcp.jsx`, `client/js/mcp/{protocol,server,service,settings}.js`, `claude.html`, manifeste, `SIMING.nodeRequire`. Tests : 4 fichiers (hôte, protocole, serveur et service HTTP de bout en bout sur le faux AE, onglet Claude) ; `node tests/run.js` : 287 tests, 0 échec. Version SIMING 1.4.0.
État : à essayer dans After Effects (`docs/TESTS-MANUELS.md` § Claude Code) avant la Release.

### 2026-11-06 : SIMING disparaissait sur Mac (installation par lien vers le disque externe)

Demande de Simon : « jusqu'à maintenant, le plugin ne marche que sur Windows ; sur Mac il disparaît au bout d'un moment. Trouve, corrige, et installe-le proprement sur cet ordinateur ».
- **Cause** : SIMING n'était pas installé sur le Mac, seulement relié : `~/Library/Application Support/Adobe/CEP/extensions/com.siming` était un lien (fait par `tools/dev-install.command` le 8 octobre) vers `/Volumes/EXT 11/PERSO/SIMING/extension`. Le disque externe exFAT s'appelle maintenant KINGSTON : lien mort, After Effects ne voyait plus rien. Même avant le changement de nom, SIMING disparaissait dès que le disque était éjecté ou démonté par la veille (dernier journal du hub, 8 octobre 17:52 : « mach port died », « Heartbeat call failed »). Aucune installation par l'installeur (UPIA ne connaît pas SIMING sur ce Mac). Sous Windows, la jonction vers une lettre de lecteur fixe tenait.
- **Correction** : `tools/dev-install.command` **copie** désormais `extension/` sur le disque interne (sans `._*` ni `.DS_Store`, attributs étendus retirés, marque `.siming-dev`) ; `--link` garde l'ancien lien sur demande. Il refuse de toucher un `com.siming` qui ne vient pas de lui et prévient si un SIMING de l'installeur est aussi dans `/Library`. L'installeur macOS retire aussi une copie de développement marquée (pas seulement un lien). Tests : script lancé pour de vrai dans un dossier temporaire (lien cassé remplacé, `._` exclu, dossier étranger respecté, `--link`).
- **Installé** : SIMING 1.4.0 copié dans `~/Library/Application Support/Adobe/CEP/extensions/com.siming` (PlayerDebugMode 1 pour CSXS 11 et 12 ; After Effects 2026 = 26.2.1 = CEP 12). After Effects 2026 lancé : l'extension invisible `com.siming.mcp` a démarré seule au lancement (journal `CEPHtmlEngine12-AEFT-26.2.1-com.siming.mcp.log`, processus actif) : le `StartOn` marche dans AE 26.2.1.
- Après chaque modification du code sur le Mac : relancer `tools/dev-install.command`, puis After Effects. `node tests/run.js` : 288 tests, 0 échec.

### 2026-11-06 : After Effects planté pendant le premier essai de Claude Code

Signalé par Simon : « After Effects a crashé quand j'ai donné l'extension à Claude ». Enquête : transcription de la session Claude Code (projet LORNA), journaux CEP, vidage Sentry d'After Effects.
- **Ce qui a marché, dans le vrai After Effects (macOS, 26.2.1)** : `claude mcp add` avec la commande de l'onglet Claude, `initialize`, `tools/list`, `get_project`, `run_extendscript` (scripts exécutés, valeurs rendues). Le service redémarre seul avec After Effects et réécoute sur 47821.
- **Le plantage** : Claude a importé par script 5 SVG de la planche (texte en DM Sans, police variable, et Permanent Marker), activé la rastérisation continue et ouvert la comp. 0,2 s plus tard (01:07:09.515), After Effects s'est arrêté (`abort`) dans son fil de rendu, pile `AdobeSVGRE` → `AdobeAGM` → `AdobeCoolType` : le moteur SVG d'AE 2026 en dessinant le texte des SVG. La `capture_frame` demandée 3 s plus tard est arrivée dans un After Effects déjà mort (connexion coupée à 01:07:33, au « Heartbeat call failed » des extensions). SIMING n'est pas en cause : il a transmis le script.
- **Fait** : instructions MCP (vues par Claude à la connexion) : n'importer que des SVG sans texte et recréer les textes en calques texte, essayer d'abord un seul fichier ; proposer d'enregistrer avant un import ou une construction longue ; connexion coupée d'un coup = After Effects planté, le dire au lieu de réessayer. Piège noté dans `NOTES-EXTENDSCRIPT.md`, avec où trouver le vidage d'After Effects. Copie de développement réinstallée (prise en compte au prochain lancement d'AE).

### 2026-11-09 : installeurs réparés, sans UPIA

Demande de Simon : « les installeurs ne marchent plus, mets-les à jour et répare-les ».
- **Cause** (reproduite sous Windows avec le `.zxp` 1.3.1 publié) : UPIA passe désormais par l'application Creative Cloud ; sans session ouverte, `/install` échoue (`status = -631`, « user not signed in » dans `Upia.log`) **mais sort avec le code 0** : l'installeur affichait « SIMING installé » sans rien installer. La liste des versions (API GitHub) marchait.
- **Correction** : les deux installeurs extraient le `.zxp` signé tel quel dans le dossier CEP de l'utilisateur (`%APPDATA%\Adobe\CEP\extensions\com.siming`, `~/Library/Application Support/Adobe/CEP/extensions/com.siming`) : ni UPIA, ni Creative Cloud, ni droits administrateur. Extraction dans un dossier temporaire, contrôle de `CSXS/manifest.xml` et `META-INF/signatures.xml`, puis remplacement. Lien ou jonction de développement : le lien seul est retiré. Ancienne copie UPIA du dossier système : `UPIA --remove SIMING`, puis suppression avec autorisation (UAC, mot de passe macOS). Windows : « q » pour abandonner l'attente d'After Effects.
- `dev-install.command` et `dev-install.bat` remplacent une copie signée posée par l'installeur (même dossier désormais).
- Vérifié : installeur Windows rempli lancé pour de vrai avec `APPDATA` temporaire (jonction factice retirée sans toucher sa cible, 1.3.1 installée puis 1.3.0 par-dessus) ; installeur macOS lancé sous bash avec remplaçants (`ditto` → `unzip`, `osascript` → node, `pgrep`) : 1.3.1 puis 1.2.0, dossier temporaire nettoyé. `node tests/run.js` : 289 tests, 0 échec.
- **Reste à vérifier** : chargement sans PlayerDebugMode d'une copie extraite (signature auto-signée acceptée par CEP, comme le fait ZXP Installer), sur un vrai Mac ; voir `TESTS-MANUELS.md`. Les installeurs corrigés n'atteignent les collègues qu'une fois joints à une Release.
- Le modèle `tools/installer/…` lancé depuis le dépôt (dépôt `__REPO__` non rempli) donnait un 404 de GitHub : il lit maintenant `repository` dans `tools.json`.

### 2026-11-09 : SIMING 1.4.0 publiée

Demande de Simon : « mets tout à jour pour la 1.4 ». Publiée sans test complet dans After Effects (Claude Code vérifié sur Mac le 2026-11-06). Commit 3d3be88 sur `main`. Release https://github.com/NomiSs-S/siming/releases/tag/v1.4.0 (Latest) : `SIMING-1.4.0.zxp` (signature vérifiée, `com.siming.mcp` et `mcp.jsx` inclus, aucun `._`), installeurs sans UPIA, `INSTALLATION.md`. Note affichée : « Ajout : Claude Code dans After Effects (Réglages › Claude), installeur qui ne dépend plus de Creative Cloud » ; les notes demandent de re-télécharger l'installeur une fois. Installeur Windows téléchargé de la Release : liste v1.4.0 en tête.

### 2026-11-09 : Import PSD, import du lot côté hôte (non publié, à valider dans AE)

Tâche 7 du plan Import PSD (spec `docs/superpowers/specs/2026-11-09-import-psd-design.md`) : `psdimport.importBatch`.
- Par PSD : `importFile` en compo (calques rognés), compo et dossier « N Calques » rangés dans `02_ASSET` (racine d'abord, puis ailleurs, sinon créé), puis formes, textes, libellés. Tout dans un groupe d'annulation « Boîte à outils : importer les PSD ».
- Rang des formes : parcours en profondeur de la compo (précompos créées par l'import à leur place), calques repérés par le nom du métrage `<calque>/<fichier>.psd` coupé au dernier « / », rang `nth` parmi les homonymes ; les groupes ne comptent pas.
- `convertTextsIn` (Boîte à outils) et `labelLayers` (Libellés) extraits pour être réutilisés ; `convertPsdText` inchangé.
- Statut : `n PSD importé(s) · t texte(s) · f forme(s)` + ` · k PSD illisible(s)` + ` · k forme(s) en erreur` + ` · textes non convertis (commande introuvable…)` + ` · Ctrl+Z pour annuler`. Les refus voulus (dégradé, calque mis à l'échelle…) ne sont jamais cités.
- Un PSD dont le traitement échoue après l'import est compté illisible et ce qu'il a créé est retiré du projet (dans le même groupe d'annulation).
- Faux After Effects : `importFile` (recettes par chemin), `ImportOptions`, `items.addFolder`, `item.remove()`, `openInViewer`.
- **Reste à vérifier dans After** (voir `NOTES-EXTENDSCRIPT.md`) : onglets de Timeline laissés ouverts, dossier où `importFile` range ses éléments, noms de menu des styles de calque et de la conversion en texte.

### 2026-11-09 : Import PSD, documentation et version 1.5.0 (non publiée, à valider dans AE)

Tâche 9 du plan Import PSD : SIMING 1.5.0, Boîte à outils 1.1.0. Fiche d'aide « Importer les PSD », README (section Boîte à outils, formes et styles recréés, limites), scénario `TESTS-MANUELS.md` § Importer les PSD (sur une copie du projet client de référence, `PROJET_CLIENT`), pièges rassemblés dans `NOTES-EXTENDSCRIPT.md`.
- Recréé : rectangles (tournés, arrondis à rayons égaux ; à coins inégaux, en tracé à l'identique), ellipses, autres formes en tracés, remplissage uni, contour centré ; styles ombre portée, ombre interne, lueur externe, lueur interne, biseautage et estampage, satin, incrustation couleur, contour.
- Laissé en calque PSD, sans jamais le citer dans le statut : dégradés (remplissage, incrustation ; After refuserait les couleurs de dégradé écrites par script, à vérifier), motifs, contour intérieur / extérieur, pointillés ou extrémités et jonctions non standard, plusieurs sous-tracés avec contour ou rotation, soustraction / intersection, calques détourés ou masqués, remplissage à moins de 100 % avec styles, réglage de style sans équivalent. Contours de style, anticrénelage et texture du biseautage : pas recréés, sans message (limite dite dans le README).
- **Pas de geste MCP** : `SIMING.mcp.GESTURES` n'accueille que des gestes de l'hôte, un appel chacun (`bridge.call(outil, geste, args)`). L'import a besoin du panneau, qui lit les PSD (Node, `SIMING.psd.read` puis `shapes`) avant de les envoyer à l'hôte : il ne tient pas dans cette forme. Claude Code peut déjà importer un fichier avec `run_extendscript` ; la recréation des formes reste un geste du panneau.
- **Reste à constater dans After** (tout est dans le scénario) : noms de menu des styles et de la conversion en texte (anglais, français), matchNames et énumérations, dossier où `importFile` range ses éléments, écriture des couleurs de dégradé, `executeCommand` qui agit sur la compo du viewer, styles de calque modifiables ou non à l'import, un seul Ctrl+Z ou deux, taille de la lueur externe (échelle des effets 416,67 %), « Rectangle » de `7.psd` qui recouvre l'original, carré tourné à 45° et deux rectangles de « Rectangle 3 » de la planche test, ellipse en dégradé laissée en PSD, onglets de Timeline laissés ouverts.
- Réimport d'un PSD = seconde copie ; un PSD en échec n'arrête pas le lot ; libellés posés avec les règles enregistrées de l'outil Libellés. Release non faite : `node tools/release.js` et la Release GitHub après les essais dans After.

### 2026-11-09 : Import PSD, corrections de la revue finale (non publié, à valider dans AE)

Revue de toute la branche `feat/import-psd` : la règle « mieux vaut un calque PSD intact qu'une forme approximative » appliquée partout où l'on devinait.
- **Modes de fusion des styles** : Photoshop écrit les énumérations tantôt en code de 4 lettres (`Scrn`, `Mltp`), tantôt en nom long (`screen`, `blendSubtraction`) ; `7.psd` a les noms longs. `styles.js` traduit les deux vers le vocabulaire de l'hôte ; une valeur inconnue (mode, technique, source, style, direction, position) refuse le style au lieu de prendre la valeur par défaut.
- **Contours de style** : une courbe autre que linéaire (lue point par point, jamais par son nom traduit), un satin sans contour linéaire (celui de Photoshop par défaut ne l'est pas, et l'on ne sait pas encore lequel After reproduit), un biseau à texture ou à contour : calque laissé en PSD. Le README ne promet plus d'approximation.
- **Forme d'origine** (rectangle, rectangle arrondi, ellipse) crue seulement si **chaque nœud et ses poignées** sont là où elle les met, dans l'ordre du contour (0,5 px) ; avant, seule la boîte des nœuds était comparée (un coin rentré gardait la même boîte). Appariement origine / sous-tracé par `keyOriginIndex` ; `keyShapeInvalidated` jamais cru. Le tracé à l'identique reste le repli, toujours exact.
- **Taille du métrage** comparée à la boîte du PSD avant de poser une forme (1 px de tolérance) : un écart (styles fusionnés par After, JSON d'un autre calque) devient une « forme en erreur » visible, plus un décalage muet.
- **Compo active vérifiée** après `openInViewer` (et avant chaque commande de style) : jamais de `executeCommand` sur la compo de l'utilisateur ; sinon le PSD est compté illisible.
- **Effets multiples** (`lmfx`, `lfxs`, ex. deux ombres portées) : non décodés (pas de fichier d'exemple pour s'assurer de leur sens à côté de `lfx2`), leur présence laisse le calque en PSD.
- Aussi : base d'un détourage, tracé inversé ou désactivé (drapeaux `vsms`), remplissage initial « tous les pixels » (enregistrement de type 8 du tracé, présent à 0 dans les vrais fichiers) et mode de calque inconnu : laissés en PSD ; limite des angles du contour reprise du PSD ; « 1 PSD illisible » accordé ; progression de lecture peinte avant chaque PSD (lecture asynchrone) ; liste sans dossier : « Aucun dossier : choisis-le avec « Changer de dossier » ».
- Restent pour plus tard (revue, mineurs) : éléments importés dans le dossier sélectionné du Projet, commentaire et branches mortes de `styleValue`, focus à l'ouverture / fermeture de la liste, `render(importBatch)`, `.s-link` / `.s-check-row` hors du bloc des composants, structure de CLAUDE.md, exceptions de la conversion en texte avalées dans le lot, PSD 16 / 32 bits.

### 2026-11-09 : Import PSD, premier essai dans After (1.5.1, non publiée)

Essai sur la planche test (`E:/PERSO/TEST`, vu par le serveur MCP) : ni les formes ni le fond n'étaient convertis.
- **Formes** : After importe un calque de forme (remplissage + tracé vectoriel) en **métrage à la taille du document**,
  ancre au centre, le tracé devenu masque, même en « calques rognés ». La vérification « métrage = boîte du PSD »
  refusait donc chaque forme (« forme en erreur »). Le JSON porte maintenant `canvas` (taille du document) et l'hôte
  accepte les deux tailles : boîte (coin = box) ou document (coin = 0, 0).
- **Fond** : `Calque 0` est un calque de pixels rouge uni, que l'outil ignorait. Le lecteur décode maintenant les
  canaux (8 bits RVB, brut ou PackBits ; zip refusé) des seuls calques de pixels « simples » (liste blanche de blocs)
  et note `uniform` si tout est d'une couleur et opaque ; `shapes.js` en fait un rectangle plein de sa boîte.
- Vérifié dans After via MCP (cœur rechargé par `$.evalFile`) : 1 texte, 5 formes, rendu identique à l'original ;
  l'ellipse en dégradé reste en PSD (voulu). Compo d'essai « planche-test 2 » laissée dans le projet test.
- Retour : « les formes sont toujours des aplats masqués » : la compo regardée était l'import d'avant la correction ;
  le panneau doit être fermé et rouvert pour charger le nouveau code (l'extension pointe sur le dépôt).
- **Points d'ancrage centrés** en fin d'import, dans chaque compo de l'import : `placeAnchor` (Quick Tools, case 5,
  sortie de `anchor` et exposée dans `_core`) ; calque verrouillé ou sans rien de visible laissé.
- **Choix du dossier** : la petite ligne en police à chasse fixe et le lien « Changer de dossier » deviennent une
  carte (`ui.card`, icône `dossier` ajoutée à la charte) : nom du dossier en titre, deux dossiers parents en
  sous-titre, chemin complet en infobulle, clic = changer ; sans dossier, carte en pointillés « Choisir le dossier
  des PSD ». « Cocher : Tout / Rien » remplacé par une ligne « Tous les PSD » à trois états avec le compte
  (`ui.checkList({ allLabel })`).
- Retour : c'est la **fenêtre** de choix qui gênait (arbre de dossiers de Windows de `folder.selectDlg`). La vue
  passe d'abord par `window.cep.fs.showOpenDialogEx(false, true, …, dossier courant)` de CEP (Explorateur,
  Finder) ; erreur ou CEP sans cette fonction : la fenêtre d'After en secours. `list` renvoie `start` (dossier du
  projet) quand 02_ASSET est introuvable, pour y ouvrir la fenêtre. À vérifier dans After : style de la fenêtre.
- **Précompos recadrées** sur leur contenu (`cropPrecomp`, des plus profondes à la planche) : union des boîtes des
  calques, élargie du débordement des styles (ombre portée : distance + taille ; lueur externe, biseau, contour :
  taille), coupée aux bords de la compo (ce qui dépassait restait caché) ; calques sans parent reculés, ancre du
  calque de précompo reposée. Constaté dans After : il **remet à l'échelle** l'ancre des calques d'une compo qui
  change de taille ; l'ancre est donc relevée avant et reposée après. Vérifié via MCP : « Groupe 1 » en 1173 × 278,
  rendu identique. Le faux After des tests imite ce comportement et donne à un calque de précompo la boîte de sa compo.

### 2026-11-10 : SIMING 1.5.1 publiée

Release GitHub v1.5.1 (https://github.com/NomiSs-S/siming/releases/tag/v1.5.1) : `.zxp` signé, installeurs
Windows et macOS, `INSTALLATION.md`. Première version publiée avec Importer les PSD (la 1.5.0 ne l'a pas été).

### 2026-11-10 : Import PSD, styles copiés et dégradés (1.5.2, non publiée, à valider dans AE)

Constaté par script dans After 26.2 (détails dans `NOTES-EXTENDSCRIPT.md`, « Styles de calque » et « Dégradés ») :
After importe un PSD avec ses styles de calque **modifiables** ; Copier (19) puis Coller (20) les recopie
d'un calque PSD sur un calque de forme, réglages compris ; les noms de menu des styles sont faux
(`findMenuCommandId('Ombre portée')` = l'effet) et les groupes s'appellent `<sorte>/enabled` ; les couleurs d'un
dégradé de forme sont inaccessibles, mais l'effet Dégradé (`ADBE Ramp`) convient.

Décisions :

- **Styles de calque : copiés, plus reconstruits.** Supprimés : `js/psd/styles.js` (la conversion de couleur est
  passée dans `shapes.js`), `tests/psd-styles.test.js`, et côté hôte `STYLE_TABLE`, les tables d'énumérations,
  `applyStyles` & co, tout usage des noms de menu. `Shape` n'a plus de champ `styles` ; `shapes.js` ne refuse plus
  un calque à cause de ses styles (`lfx2` illisible, `lmfx` / `lfxs`, style non reproductible, fond < 100 % avec
  styles). `replaceWithShape` copie les styles du calque PSD (`copyLayerStyles`, test « le groupe est-il masqué ? »)
  avant de retirer l'original ; un collage sans effet est une panne visible. Avec styles : remplissage et contour à
  100 % (l'opacité du fond est dans les options de fusion copiées) ; sans : `fillOpacity`.
  Le presse-papiers de l'utilisateur est écrasé (accepté). La sélection de calques est rétablie par identifiant
  (et non plus par index : les index bougent quand la forme prend la place de l'original).
- **Dégradés : effet Dégradé** pour les linéaires à deux couleurs RVB opaques, alignés sur le calque, sans échelle ni
  décalage ni milieu déplacé, en « Classique » : `fill = { type: 'ramp', start, end, startColor, endColor }`
  (géométrie mesurée dans After sur « Ellipse 1 ») ; la forme prend la couleur de départ en remplissage uni et
  l'effet colore le tout. Le reste (radial, 3 arrêts, transparence…) reste un calque PSD. Écarts assumés : le
  lissage de Photoshop aux extrémités (une dizaine de niveaux sur 255), et, ajouts à la consigne, **un dégradé avec
  contour reste en PSD** (l'effet colorerait le contour aussi) et des arrêts qui ne sont pas à 0 et 100 % sont
  reproduits en rapprochant les points (la couleur reste au-delà, comme dans Photoshop).
- `cropPrecomp` / `styleOverflow` : noms de groupes corrigés (`dropShadow/enabled`…), qui ne trouvaient jamais rien.
- Faux After : Copier / Coller des styles, groupe `ADBE Layer Styles` masqué sans style (`selected` lève), calques
  déclarés avec `styles: [...]`, effet `ADBE Ramp` à sept paramètres ; ancien faux des menus de styles retiré.
- La planche test donne 6 formes (Ellipse 1 comprise). `tools.json` : 1.5.2, Boîte à outils 1.1.2.

À valider dans After : scénario « Importer les PSD » de `TESTS-MANUELS.md` (styles copiés, dégradé, sélection
rétablie, un seul Ctrl+Z).

### 2026-11-10 : Import PSD, sous-dossiers de 02_ASSET et réglages (1.5.2, non publiée, à valider dans AE)

Demande : « détecter les sous-dossiers dans 02_ASSET au cas où on a plusieurs vidéos, et recréer l'arborescence dans
le chutier ASSET », puis des réglages (onglet « Import PSD » de Réglages ; dossiers et étapes).

Décisions :

- **Liste récursive** (`psdimport.list`) : `MAX_SUBFOLDER_DEPTH = 4` niveaux sous le dossier lu ; fichiers et dossiers
  cachés (nom commençant par « . », dont les `._*`) ignorés. Chaque fichier reçoit `dir` (`''`, `'A'`, `'A/B'`).
  Ordre = parcours en profondeur : les PSD du dossier (ordre naturel), puis chaque sous-dossier (ordre naturel) avec
  ses propres sous-dossiers ; pas un tri à plat des chemins, qui mettrait `A2` avant `A/B`. Noms lus par
  `displayName` (`Folder.name` est encodé : « %20 »), pour les dossiers (recréés dans le Projet) comme pour les PSD.
- **Vue** : `ui.checkList` accepte des lignes `{ heading }` (intitulé non cochable, hors compte). Intitulés seulement
  s'il y a des sous-dossiers ; les PSD de la racine ont alors pour intitulé le nom du dossier lu (ajout à la
  consigne, qui ne dit rien de la racine).
- **Rangement** : `importOne` résout `bin + dir` (`projectFolderAt`) après avoir relevé ce que l'import a créé à la
  racine (sinon les dossiers neufs seraient déplacés dans eux-mêmes). Dossier existant = même nom, même parent ;
  seul le premier segment du chutier est cherché aussi ailleurs dans le projet (comportement de 02_ASSET gardé).
  Plus de cache du dossier entre deux PSD : relu à chaque PSD, donc plus de dossier périmé après l'échec d'un PSD
  (qui retire aussi les dossiers créés pour lui).
- **Réglages** (`js/psd/settings.js`, chargé par `index.html` et `tool.html` ; clés `psd.sourcePath`, `psd.bin`,
  `psd.step.<texts|shapes|labels|crop|anchors>`) : valeurs par défaut, `checkPath` (mêmes règles que `cleanRelPath` côté
  hôte, qui retombe sur le défaut), onglet dans `buildSettings` quand le module est chargé. Valeur invalide : non
  enregistrée, le champ retrouve **la valeur déjà enregistrée** (le défaut si rien n'a été réglé), statut orange.
  Nouveau composant `ui.textField`. `hub.openSettings(onglet)` et `ctx.openSettings` (absent du panneau isolé :
  pas d'icône Réglages dans la liste).
- **Étapes** : `importBatch({ steps })`, champ absent ou autre que `false` = étape faite. Une étape coupée sort du
  statut (« textes », « formes »). Sans l'étape des formes, la vue ne lit pas les PSD (`shapes: null`), donc n'exige
  plus Node.
- **Liste ouverte et réglage changé** : au retour dans la vue (pointeur, focus), la liste est relue si le « Dossier
  des PSD » a changé depuis ; un dossier choisi à la main n'est jamais remplacé. Chutier et étapes sont lus à
  l'import.
- Faux After : `FakeFolder.displayName`. Tests : liste récursive, rangement, chutiers, étapes (hôte) ; groupes,
  transmission, icône, relecture (vue) ; onglet Réglages (`tests/psd-settings.test.js`, hub) ; `textField`, intitulés.

À valider dans After : « Sous-dossiers et réglages de l'import » de `TESTS-MANUELS.md`.

### 2026-11-10 : Import PSD, relecture et corrections (1.5.2, non publiée, à valider dans AE)

Une relecture indépendante de la branche `fix/import-psd-1.5.2` (0 bloquant, 6 importants, 19 mineurs, 3 simplifications) a été
reprise point par point. Version inchangée (1.5.2 n'est pas publiée).

Corrections de comportement (chacune a un test qui échoue sans elle, vérifié par mutation) :

- **I1** : un PSD que le lecteur du panneau ne sait pas lire (PSB renommé, bloc inattendu, EACCES) n'est plus refusé : le
  panneau l'envoie avec `shapes: null` et `shapesError`, l'hôte l'importe sans formes (avertissement). Même chose sans Node
  (le panneau n'est plus bloqué ; le message dit comment ne plus le voir : décocher « Recréer les formes »). Seul un échec
  d'`importFile` ou du rangement rend un PSD « illisible » et le retire.
- **I2** : chaque étape (formes, textes, libellés, recadrage, ancres) est exécutée par compo du parcours dans un `attempt` :
  une exception saute l'étape pour cette compo, compte un avertissement et note la raison ; la compo importée reste. Fini
  le « PSD illisible » pour un visualiseur verrouillé.
- **I3** : le dossier trouvé automatiquement n'est plus gardé (`psdPicked` ne retient que le dossier choisi à la main) : la
  liste est cherchée depuis le projet à chaque ouverture.
- **I4 / S2** : rangement de tout élément neuf dont le parent n'est pas neuf (racine ou dossier sélectionné du Projet), juste
  quelle que soit la réponse d'After.
- **M1** : `importBatch` renvoie `report: { skipped: [raisons] }` (PSD illisible et sa raison, panne d'une forme avec le calque
  et les deux tailles, étape sautée, calque texte verrouillé, formes non lues) ; la vue l'affiche dans la fenêtre « Éléments
  ignorés » déjà utilisée par `render`. Le statut ne gagne qu'un « N avertissement(s) ».
- **M2** : `list` renvoie `hint` (« Projet non enregistré », « <réglage> introuvable depuis le projet », « Dossier introuvable »)
  pour la carte, au lieu du texte figé « 02_ASSET introuvable ».
- **Mineurs** : m1 (étiquette reprise par la forme), m2 (calque texte verrouillé signalé), m6 (liste bornée à 3000 entrées,
  statut orange), m7 (« Ctrl+Z » seulement si quelque chose est importé), m8 (comptes nuls omis ; compteurs `cropped` et
  `anchors` supprimés), m9 (formes avant textes dans Réglages), m10 (plus de « annulé »), m11 (voir I1), m4 (voir plus bas).
- **S1** : `layerHasStyles` fusionné dans `copyLayerStyles` (un seul aller-retour de sélection, plus de second `isActiveComp`) ;
  remplissage et contour sont posés à l'opacité du fond puis repassés à 100 % si des styles ont été copiés.
- **S3 / m5** : le lecteur sait quels calques sont des textes (`SIMING.psd.texts`, même rang `nth` que les formes) ; le panneau
  envoie `texts: [{ name, nth }]`, l'hôte ne convertit que ceux-là et n'ouvre que les compos qui en ont. Sans `texts`
  (lecteur en échec, étape « formes » coupée), repli : tous les calques PSD sont essayés comme avant.
- **Nettoyage** : lecteur (lumière globale, `lfx2`, `lmfx`, `lfxs`, `artb`), export `SIMING.psd.color`, tests de ces restes,
  CSS redondant, documentation (« Changer de dossier », « Tout / Rien »).
- **Faux After** : un calque de forme Photoshop est importé comme dans After 26.2 (`vector: [g, h, d, b]` : métrage à la
  taille du document, ancre et position au centre, tracé en masque) ; « Rectangle 1 » de la recette par défaut l'est,
  « Calque 0 » reste un calque de pixels à la taille de sa boîte. `app.importFolder` simule un import déposé dans le dossier
  sélectionné du Projet (défaut : la racine). Les tests croisent aussi `checkPath` (panneau) et `cleanRelPath` (hôte).

Laissé tel quel, à trancher dans After :

- **m4** (fond plus grand que le document) : le code accepte un métrage égal à la boîte entière **ou** à sa part dans le
  document ; à constater lequel des deux After produit.
- **m3** : le rang `nth` du panneau compte tous les calques hors groupes, celui de l'hôte seulement les calques dont le
  métrage s'appelle `<nom>/<fichier>` ; un calque vide ou de réglage que After n'importerait pas en métrage décalerait le rang
  des homonymes suivants (forme non posée, ou « forme en erreur »). Non corrigé : on ne sait pas ce qu'After importe.
- Le maintien de l'opacité du fond sous l'effet Dégradé (supposé par le test « dégradé : opacité du fond »).
- **I4** : où `importFile` dépose l'import (le code est juste dans les deux cas).

À valider dans After : « Importer les PSD » de `TESTS-MANUELS.md` (nouvelles lignes : fond qui déborde, texte verrouillé,
étiquette de la forme, dossier très haut, autre projet ouvert, fenêtre « Éléments ignorés »).

### 2026-11-10 : SIMING 1.5.2 publiée

Release GitHub v1.5.2 (https://github.com/NomiSs-S/siming/releases/tag/v1.5.2). Vérifiée dans After 26.2 (projet test) :
planche test (6 formes dont l'ellipse en dégradé, 576 points comparés au PSD brut, écart max 26/255 dans le texte,
15/255 sur le dégradé : lissage de Photoshop) et `7.psd` (forme à lueur externe copiée, écart max 12/255), rangement
dans 02_ASSET même avec un dossier sélectionné. Restent à essayer à la main : interface (sous-dossiers, Réglages ›
Import PSD), un seul Ctrl+Z, opacité du fond sous l'effet Dégradé.

### 2026-11-23 : curseurs de lissage inertes à la souris sur Mac (1.5.3, à valider sur Mac)

Retour de Simon : sur Mac, un clic sur les barres de lissage de Quick Tools ne fait rien ; la molette marche.

- Le geste ne démarrait pas : `pointerdown` n'arrive pas (ou mal) à la barre dans le CEF de macOS, alors que les événements souris passent (boutons, `click`). `ui.valueBar` suit maintenant le glissé en `mousedown` + `mousemove` / `mouseup` sur le document, sans `setPointerCapture`. Tests passés aux `MouseEvent`. Toutes les barres de valeur en profitent (Boîte à outils, réglages).
- À vérifier sur Mac : clic, glissé, Maj + glissé, Alt + clic, double-clic ; et les autres gestes encore en pointer events (pastilles de Libellés).

### 2026-11-23 : onglet Claude (1.6.0, non publiée, à valider dans AE)

Spec : `docs/superpowers/specs/2026-11-23-claude-tab-design.md` ; plan : `docs/superpowers/plans/2026-11-23-claude-tab.md`.

- Outil `claude` 1.0.0, `"hubOnly": true` : onglet du hub seulement (`tools/manifest.js` ne crée pas de panneau
  `com.siming.tool.claude`, pas de bouton « panneau », `startStandalone` refuse). `ctx.claude` (accès Node et service)
  passé à toutes les vues.
- L'onglet lance `claude -p` en flux JSON (`js/claude/cli.js`), lit le flux (`stream.js`), rend le Markdown sans HTML
  (`markdown.js`). Dossier de travail `<USER_DATA>/SIMING/claude-work/`, fil gardé dans `claude-thread.json` (sans images)
  et repris par `--resume`. Il active le serveur MCP s'il est éteint.
- Outil MCP `ask_user` (hors file d'attente d'AE) : le service ne relaie la question (`com.siming.mcp.ask`) qu'à l'onglet
  actif, reconnu par l'en-tête `X-Siming-Client` ; terminal ou autre onglet : `mcp.NOBODY` aussitôt ; onglet fermé ou
  Arrêter : `mcp.NO_ANSWER` ; sans réponse au bout de 14 min aussi (Claude Code attend 15 min).
- Hôte (`mcp.jsx`, comme demandé, au lieu d'un `claude.jsx` que citait la spec § 7) : `context`, `activeComp`,
  `snapshot` (paquets de 20 calques, clés `matchName/…` avec `#n` sous effets et masques ; au-delà de 300 calques,
  sélection et ids demandés seulement). Les valeurs des propriétés animées ne sont pas relevées (les keyframes suffisent) :
  déplacer la tête de lecture pendant l'observation ne crée pas de faux changements.
- Différence (`observe.js`, pur) : effets appariés par matchName et nom, pour qu'un effet inséré avant un autre ne décale
  pas les réglages ; masques ajoutés / retirés en plus des natures du plan.
- `ui.dialog` gagne `cancelLabel` (confirmation de « Nouvelle conversation ») et rend vrai / faux. Icône `bulle`.
- Choix laissés au constructeur : un `.cmd` (npm) passe par `shell: true` avec arguments entre guillemets ;
  réglages « Chemin de Claude Code » et « Modèle » dans le `localStorage` du hub (`claudeCode.path`, `claudeCode.model`).
- À vérifier dans AE : tout `docs/TESTS-MANUELS.md` › Onglet Claude ; texte exact d'une erreur de connexion (motif
  `SIMING.claude.AUTH_ERROR`) ; `beforeunload` du hub prévient-il bien le service à la fermeture ; `require('process')` ;
  `cs.openURLInDefaultBrowser`.

### 2026-11-23 : historique des conversations de l'onglet Claude (1.6.0)

Demande de Simon : un historique de conversation, puis publier pour les collègues.

- « Nouvelle conversation » ne demande plus de confirmation : le fil est rangé dans `<USER_DATA>/SIMING/claude-history/<id>.json` (`{ version, id, sessionId, title, updated, items }`, 50 au plus, les plus anciennes retirées). Le bouton ☰ Historique les liste (titre = début de la première demande, date, nombre de messages), en rouvre une (reprise par `--resume` de son `session_id`, la conversation en cours prend sa place dans l'historique) ou en supprime une (dialogue de la charte).
- Les sessions restent chez Claude Code (`~/.claude/projects/…`) : si Claude Code les a purgées, la reprise échoue et l'onglet repart d'une session neuve (cas déjà géré par « no conversation found »).

### 2026-11-23 : SIMING 1.6.0 publiée

Release GitHub v1.6.0 (zxp signé, installeurs Windows et macOS) : onglet Claude (discussion, questions, Observer, historique) et curseurs au clic sur Mac. Pas encore essayée dans After Effects : retours des collègues attendus, liste dans `TESTS-MANUELS.md` › Onglet Claude.

### 2026-11-23 : outil Animations, les bases (branche `animations`, non publié)

Spec : `docs/superpowers/specs/2026-11-23-animations-design.md` ; plan : `docs/superpowers/plans/2026-11-23-animations-bases.md`. Décision de Simon : Claude pose les bases, il peaufine dans une session à part. Rien n'est poussé, la version reste 1.6.0 (l'outil porte 0.1.0).

**Ce qui est fait**

- Outil hôte `animations.jsx` : neuf recettes (`fade`, `grow`, `bounce`, `bounceUp`, `bounceDown`, `bounceTight`, `bounceSpin`, `popElastic`, `popSoft`) sur trois moteurs (Révélé, Rebond, Pop), en entrée et en sortie. Sur le calque : un animateur de texte ou l'expression d'échelle, un effet de réglages, un marqueur de calque reconnu par ses paramètres (`simingAnim`, `simingRecipe`). API `init`, `apply`, `remove`.
- Trois pseudo-effets (`SimingReveal.ffx`, `SimingBounce.ffx`, `SimingPop.ffx`) fabriqués par `tools/make-ffx.js` à partir de la structure de `ElasticController.ffx`. Le script refait le fichier Elastic à l'octet près (test).
- Vue `animations.js` : sens Entrée / Sortie, neuf boutons, champ Durée, Retirer, Entrée rejoue. Cinquième outil du rail, avant Claude. Deux gestes pour Claude Code : `animations / apply` et `animations / remove`.
- `node tests/run.js` : 552 réussis. Les expressions sont exécutées par les tests, dans un bac à sable qui imite After.

**Essai dans After Effects 26.2.1** (projet d'essai créé par script, jamais enregistré)

- After accepte les trois `.ffx` fabriqués : bons noms, valeurs et bornes ; l'effet se renomme ; une expression lit un curseur par son rang.
- Les neuf recettes se posent en entrée et en sortie, bougent, se retirent proprement ; aucune expression en erreur, y compris après avoir retiré l'effet ou supprimé le marqueur à la main.
- Reposer une animation garde le marqueur à sa place. Le Pop multiplie une échelle déjà animée sans toucher à ses keyframes, et tient en 3D.
- Le preset d'origine du fondu (NBO), mesuré sur une copie d'un vrai projet : écart nul avec un décalage de −100 à 100, linéaire, du point d'entrée au marqueur.

**Ce qui est approché, à reprendre au peaufinage**

- **Constantes des rebonds provisoires** (marquées `PROVISOIRE` dans `animations.jsx`) : forme, fréquence, amortissement des moteurs Rebond et Pop, chevauchement des lettres (« Delai »). À ajuster sur des courbes mesurées des originaux (CIP, W4O, PZB, 8PR, 4WS, WZI, NWX), critère de la spec.
- Lissage du sélecteur pour « Lettres qui grossissent » en sortie et en ordre inversé : repris de ce qu'on voit dans les projets (bas −100 en sortie, signe inversé avec la case), pas mesuré.
- « Ordre inverse » est un curseur 0 / 1 : le format d'une case à cocher dans un `.ffx` n'est pas connu. Les noms des curseurs sont en ASCII (« Delai », « Echelle de depart ») : l'encodage des noms accentués dans un `.ffx` n'a pas été essayé.
- La vue n'a été vue ni dans le panneau ni dans un navigateur : seuls ses tests jsdom passent. Icône provisoire (`ressort`), disposition à juger en panneau étroit.
- Le faux After Effects des tests ne connaît ni les animateurs de texte ni les marqueurs de calque : la pose n'est couverte que par l'essai réel, à refaire à la main ou à automatiser.
- Pas encore fait : README, `TESTS-MANUELS.md`, manifeste régénéré (panneau isolé de l'outil), version, publication.

**Relecture d'ensemble de la branche** (relecteur neuf, 2026-11-23) : rien de critique ni d'important ; les cinq points à surveiller du plan sont tenus ; rien qui ressemble à du code tiers recopié. Points mineurs, laissés au peaufinage :

1. Pop en entrée sur un calque de texte, puis une animation de texte en entrée : l'expression d'échelle SIMING reste sur le calque (inerte, facteur 1) ; « Retirer » la nettoie.
2. Reposer une animation recrée le marqueur : sa place est gardée, mais pas un commentaire renommé, une couleur ou une durée de marqueur.
3. Sur un calque qui a déjà son marqueur, `frames` est ignoré sans le dire : à écrire dans le texte du geste MCP, ou dans le statut.
4. Un effet ou un animateur renommé à la main n'est plus reconnu par « Retirer » ; pour l'effet, le `matchName` `Pseudo/SIMING…` suffirait.
5. L'ancienne animation est retirée avant la pose de l'effet : si le préréglage manque, elle est perdue et le calque est compté « ignoré ».
6. Reposer un Pop ne réactive pas une expression d'échelle désactivée.
7. Si la définition d'un pseudo-effet change (case à cocher, nouveau curseur), changer aussi son `matchName` : un projet qui porte l'ancienne définition entrerait en conflit.
8. Aucun test automatique ne couvre : marqueur gardé à la repose, refus d'une expression d'échelle étrangère, « Retirer » ne touche que nos éléments, entrée et sortie ensemble.

Non jugé sans After Effects, à essayer : le moteur d'expressions hérité (ExtendScript) ; `.selected` sur un calque verrouillé pendant la pose de l'effet ; « caractères hors espaces » sur le sélecteur par expression (l'erreur est avalée) ; « Retirer » sur une caméra ou une lumière ; calques étirés dans le temps ; le petit saut de fin des rebonds (environ 0,1 %).

### 2026-11-24 : gestes MCP pour importer les PSD et poser les libellés (branche animations, non publié)

But : que Claude Code fasse seul ce que font « Importer les PSD » (Boîte à outils) et l'outil Libellés, pour « animer comme Simon ». Travail de nuit, sans After Effects (occupé par un autre travail) : tout est vérifié sur le faux After des tests. Version inchangée (1.6.0), rien de poussé.

**Ce qui est fait**

- Trois gestes de `siming_tool`, décrits dans `SIMING.mcp.GESTURES` :
  - `psdimport / list { folder? }` : le dossier lu (réglage « Dossier des PSD », cherché depuis le projet ; `folder` en impose un autre) et ses PSD `{ name, path, dir, imported }`, statut « N PSD trouvés · M à importer ». Sans dossier (projet non enregistré, dossier introuvable) : erreur qui dit de passer `folder`.
  - `psdimport / import { files?, folder? }` : sans `files`, tous les PSD pas encore importés ; sinon ceux-là (chemin absolu, chemin relatif « SOUS/3.psd » ou nom seul ; déjà importé compris ; nom inconnu ou ambigu signalé). Rend `imported` (nom, id, compos et calques de chaque PSD), `totals { psds, comps, layers }`, le statut du panneau et `report.skipped` (éléments ignorés et pourquoi). Rien à importer : After n'est pas appelé.
  - `labels / apply { scope: "selection" | "comp" }` : « Analyser et appliquer » de Libellés, avec ses règles ; rend les calques changés (ancienne et nouvelle couleur, règle). Rien à changer : rien posé, pas de groupe d'annulation.
- Aucune logique dupliquée : la lecture des PSD de la Boîte à outils est sortie dans `js/psd/batch.js` (`SIMING.psd.readItems`), les règles de Libellés lues par `SIMING.labelRules` (`siming.js`) ; la vue les appelle comme avant (mêmes messages, mêmes tests). L'hôte n'a changé que d'un détail : `importBatch` compte, par PSD importé, ses compos (`comps`) et leurs calques (`layers`).
- `node tests/run.js` : 569 réussis (552 avant), nouveau fichier `tests/mcp-gestures.test.js` (bout en bout : pont réel, faux After, vrais fichiers, planche test lue).

**Comment un geste traverse maintenant le panneau**

`siming_tool` regarde l'outil : s'il est dans `mcp.PANEL_TOOLS` (`psdimport`, `labels`), le geste est joué par sa fonction du panneau, `SIMING.mcp.PANEL_GESTURES[outil][action](args, ctx)` (`js/mcp/gestures.js`), avec `ctx = { call, timeoutMs, fs, settings }` ; elle appelle l'hôte autant de fois qu'il faut (`psdimport.list` puis `importBatch` ; `labels.analyze` puis `apply`) et rend sa réponse entière (erreur si `status.level` vaut `error`). Les autres gestes vont toujours droit à la fonction de l'hôte du même nom. Le service (`claude.html`, extension `com.siming.mcp`) charge maintenant `js/psd/reader.js`, `shapes.js`, `settings.js`, `batch.js` et `js/mcp/gestures.js`, et prête à ces gestes le `fs` de son Node et ses réglages (`createHandler({ …, env })`). L'appel à `importBatch` attend au moins 10 min ; `siming_tool` accepte `timeoutSeconds`.

**À essayer dans After Effects**

1. Projet enregistré avec `02_RESSOURCES/02_ASSET` : `psdimport / list`, puis `psdimport / import` sans `files` ; comparer avec le bouton (compos, chutier, sous-dossiers, formes, textes, libellés, recadrage, ancres) et un seul Ctrl+Z.
2. Le Node du service lit-il les PSD (`cep_node` dans l'extension invisible) ? Sinon chaque PSD revient avec « Node n'est pas activé… » et sans formes.
3. **Réglages** : le service voit-il les réglages du hub (Réglages › Import PSD, règles de Libellés) ? Changer le chutier dans le hub, importer par Claude : si les défauts s'appliquent, le `localStorage` n'est pas partagé (voir `NOTES-EXTENDSCRIPT.md`) et il faudra un fichier de réglages commun.
4. Un gros lot (plus d'une minute) : la réponse arrive-t-elle, After reste-t-il disponible pour Claude ensuite ?
5. `labels / apply` sur une sélection, puis `scope: "comp"` ; les couleurs suivent-elles les Préférences › Étiquettes ?

### 2026-11-24 : import PSD, icône d'application déformée (branche animations)

**Constat** (répétition de nuit, six planches importées par SIMING) : dans les planches 1 et 6, l'icône de l'application sort fausse. Carré blanc de 261 px au lieu de 342 (planche 1), 351 au lieu de 401 (planche 6) ; dans la planche 1, logo coupé (« aleries Lafayett »). L'agent l'avait refaite à la main.

**Structure dans le PSD** : groupe `app` = `LOGO-GL` (objet dynamique, **détouré**, masque de calque, styles) posé sur `Rectangle 9` (calque de forme, rectangle arrondi « live » de rayon 70 / 77, mis à l'échelle dans Photoshop : `Trnf` 0,658 / 0,771, lueur en style). Le tracé du PSD (`vsms`) est juste : 363 → 704,6 px (planche 1), 328,4 → 728,6 (planche 6).

**Cause : l'import PSD d'After Effects lui-même, pas SIMING.** Vérifié dans un projet neuf, import brut par `importFile` (`COMP_CROPPED_LAYERS`) sans aucune étape SIMING : `Rectangle 9` arrive en métrage de pixels rogné (342 × 342, 401 × 401) avec un **masque trop petit**, réduit autour du centre (260 × 260 px, rayon 53 : facteur 0,76 en planche 1 ; 350 × 350, facteur 0,88 et décentré de quelques px en planche 6). Le logo, détouré (préserver la transparence sous-jacente dans la précompo du détourage `1 (1)` / `6 (1)`), est coupé par ce masque. Ce que fait SIMING ensuite ne change rien au rendu : `shapes.js` laisse volontairement la base d'un détourage en calque PSD (pas de forme recréée), le recadrage de la précompo (`cropPrecomp`, boîte des calques masques compris) donne 363 × 261 parce que le masque fait 261, et le centrage des ancres ne déplace rien. Témoins : les `Rectangle 5` des planches 4 et 5 (aussi mis à l'échelle dans Photoshop, non détourés) et `Rectangle 11` (planche 6) reçoivent un masque juste ; seule la base d'un détourage est touchée ici. Le mécanisme exact dans After (pourquoi 0,76 et 0,88) n'est pas trouvé.

**Code non modifié** : la cause n'est pas dans SIMING, et la réparer serait une étape nouvelle de l'import (qu'on utilise tous les jours), pas une correction locale. `node tests/run.js` : 569 réussis, 0 échoué, avant comme après. Piste (à décider avec Simon) : pour la base d'un détourage qui est une forme lisible, envoyer son tracé à l'hôte et **remplacer le masque importé par le tracé du PSD** (en coordonnées du métrage rogné, voir l'écart de 1 px ci-dessous), ou recréer la base en calque de forme (les calques détourés au-dessus la détoureraient de même) ; test sur une structure synthétique (base de détourage à masque faux dans le faux After). En attendant : vérifier l'icône de chaque planche contre l'image du PSD, et refaire le masque à la main (carré sans masque ou masque redessiné).

**« forme non recréée, boîte du calque After différente de celle du PSD (191 × 69 pour 193 × 71) »** : explication simple, vérifiée sur les pixels. La boîte d'un calque de forme dans le PSD a **une rangée et une colonne de pixels entièrement transparents de chaque côté** (alpha 0 sur les bords, 153 / 255 juste à l'intérieur pour `Rectangle 9`), et After, quand il importe ce calque en pixels rognés, rogne ce bord vide : 2 px de moins en largeur et en hauteur, coin décalé de [1, 1]. `footageOrigin` (tolérance 1 px) refuse donc la forme (`Rectangle 5 copie 3` de `maje`, planches 4 et 5). Les calques de forme qu'After importe à la taille du document (masque = tracé, ex. `Rectangle 11`) ne sont pas touchés. Piste : accepter aussi « boîte moins 2 px, coin + [1, 1] » quand le métrage est rogné (à confirmer sur d'autres PSD) ; non fait ici.

**Essai à faire dans After** : importer `1.psd` (ou `6.psd`) de la répétition dans un projet neuf, ouvrir la précompo du détourage (`1 (1)`) : le masque de `Rectangle 9` doit apparaître plus petit que le carré blanc (260 px pour 342), sans SIMING (Fichier › Importer, en composition, calques rognés) comme avec. Si une piste ci-dessus est codée : le carré doit faire 342 px, le logo entier détouré par ses coins arrondis, comme l'image aplatie du PSD. Sorties de lecture : `E:\PERSO\SIMING_MAX\donnees\essais\import_icone\` (hors dépôt).

### 2026-11-24 : Animations, mesures des presets d'origine (branche animations)

Travail de nuit, pour préparer le réglage des constantes `PROVISOIRE` : mesurer les originaux, **sans rien changer au code**. Détail, méthode et propositions : `docs/animations-mesures.md`. Courbes en nombres seulement : `tests/fixtures/animations/` (`popSoft`, `popSoft-1`, `popSoft-out`, `bounceUp`, `bounceDown`).

- Méthode vérifiée d'abord sur NBO : décalage −100 → 100 linéaire, juste.
- `sourceRectAtTime` ne voit pas les animateurs de texte (boîte fixe) : les rebonds de texte sont mesurés en rendant chaque image d'une lettre (et d'un mot de 5 lettres) dans une composition d'essai, puis en lisant les pixels.
- **Pop doux** : la provisoire s'écarte de 25 % (2 rebonds), 10 % (1 rebond), 31 % (sortie). `1 − exp(−7p)·cos(2π·nb·p)` colle à 0,1 % près pour 2, 1 et 0 rebond ; la sortie d'origine est à **0 rebond** (la provisoire force au moins 1) et atteint 0 une image avant le point de sortie.
- **Rebond (CIP, PZB)** : même courbe pour les deux. La provisoire s'écarte de 10 % (lettre seule) ; `exp(−5,1q)·cos(6,25q)` colle à 0,55 %. Chevauchement : Delay 40 d'origine = lettres très rapprochées (décalage 0,08 × durée pour 5 lettres) ; la provisoire à 50 les espace trop (écart 110 %). Loi exacte selon le nombre de lettres à trancher avec un mot de 3 lettres.
- **Non mesurés** : `popElastic`, `bounce` (W4O), `bounceTight`, `bounceSpin`, `grow`. After Effects s'est figé sur « Enregistrement automatique du projet » en ouvrant la deuxième copie et n'a plus répondu ; laissé tel quel (pas quitté).
- `node tests/run.js` : inchangé (aucun test ajouté, seulement des données et un document).

### 2026-12-04 : outil VFX, le roto de SIMI par un bouton (branche feat/vfx, 1.7.0)

Choix de Simon : le geste de roto se lance depuis SIMING, pas seulement par Claude. Spec :
`docs/superpowers/specs/2026-12-04-vfx-design.md`. Les calculs restent dans SIMING_MAX (`vfx/`) ;
SIMING lit le calque et le masque, lance Python détaché, suit `etat.json`, importe à la fin.

- Outil masqué dans le hub sans les outils VFX installés (`"requires": "vfx"`, `SIMING.availableTools`) :
  les collègues ne le voient pas.
- Branche `feat/vfx` partie d'`animations` (non publiée) pour garder le panneau de Simon tel quel.
- Tests : `vfx-core` (cadre, noms, dossier du projet, morceau du rush, refus de l'API) et `vfx-view`
  (faux Node : lancement détaché, travail retrouvé à la réouverture, annulation, import). 586 réussis.
- Essayé dans After sans relancer (cœur chargé à la main) : lecture du calque et du masque, refus
  propre quand le projet n'est pas enregistré. Le bouton lui-même demande une relance d'After.

### 2026-12-04 : SIMING devient Simi-ni (2.0.0, branche `feat/simi-ni`, non publiée)

Demande de Simon : renommer l'extension « intégralement ». Branche `feat/simi-ni` partie de `feat/vfx`
(`cbbc2a4`), commits séparés : identifiants, nom visible, migration, docs. Rien poussé sur GitHub.

**Nouveaux noms**
- Affiché : « Simi-ni » (panneau, menu Fenêtre › Extensions, `ExtensionBundleName`), « Simi-ni – <Outil> » pour
  les panneaux isolés, titres des pages, statuts, aides, consignes de Claude, installeurs, notices.
- Extension `com.simini` ; hub `com.simini.hub` ; panneaux `com.simini.tool.<id>` ; service `com.simini.mcp` et ses
  événements `com.simini.mcp.*`.
- **Serveur MCP local : `simini`** (outils `mcp__simini__get_project`, `get_comp`, `get_properties`,
  `run_extendscript`, `capture_frame`, `ask_user`, et le geste `simini_tool` (ex-`siming_tool`)) ; `serverInfo.name`
  « simini » ; en-tête `X-Simini-Client` ; l'onglet Claude lance Claude Code avec `--allowedTools mcp__simini__*`.
  À reprendre dans tout ce qui appelle ces outils (compétence de SIMING_MAX, app SIMI, `profil/`).
- Espace de noms `SIMINI` (panneau) et `$.global.SIMINI` (hôte), outil hôte `simini` (`simini.init`) ; fichiers
  `js/simini.js`, `host/simini.jsx`, `tools/installer/Simi-ni-Installer-Windows.bat` et `Simi-ni-Installer.command`
  (Release : `Simi-ni-Installer-macOS.zip`, `Simi-ni-<version>.zxp`) ; paquet `simini` ; variables `SIMINI_*`.
- Réglages : `localStorage` « simini.* » ; données de l'utilisateur `<USER_DATA>/Simi-ni/` (`claude.json`, fil,
  historique) ; dossier temporaire `<temp>/Simi-ni/` (frames copiées, captures de Claude) ; marque de copie de
  développement `.simini-dev`.
- Dépôt cible `NomiSs-S/simi-ni` (`tools.json` › `repository`, liens des notices) : Simon renomme le dépôt lui-même
  (notice ci-dessous). Tant qu'il ne l'a pas fait, les liens `…/simi-ni/releases` ne mènent nulle part.
- Version **2.0.0** (changement d'identifiant : une nouvelle extension pour After Effects).

**Animations aussi renommé (décision de Simon, le même jour : « on a quasi pas utilisé l'outil »)**
- Proposé d'abord : garder « SIMING » dans ce qui est posé dans les projets (effets, marqueurs, expressions) pour
  reconnaître une animation déjà faite. Simon a préféré tout renommer : effets « Simi-ni In · … » / « Simi-ni Out ·
  … », `matchName` `Pseudo/SIMINI Reveal | Bounce | Pop` (même longueur que l'ancien, le test sur 13 caractères
  tient), paramètres de marqueur `siminiAnim` / `siminiRecipe`, marqueurs « Simi-ni In » / « Simi-ni Out », marque
  `// Simi-ni Animations`, préréglages `SiminiReveal.ffx`, `SiminiBounce.ffx`, `SiminiPop.ffx` refaits par
  `node tools/make-ffx.js`.
- Pas de double reconnaissance : une animation posée par SIMING 1.x joue toujours (son expression et son effet sont
  dans le projet) mais « Retirer » ne la voit plus, et une nouvelle animation sur le même calque ne la remplace pas.
  L'expression retrouve son effet **par son nom** : mêler une entrée 1.x et une sortie 2.0 sur un calque donnerait
  deux réglages séparés.
- Balises d'Unparent `[UP|…]` : pas de « SIMING » dedans, inchangées.

**Ce qui dit encore « siming » (le grep final), et pourquoi**
- Retrait de l'ancienne version : `com.siming` (dossier de l'utilisateur, ancien dossier système de UPIA et son nom
  de produit « SIMING »), dans les installeurs et `dev-install`.
- Reprise des réglages (`js/migrate.js`) : `com.siming.hub`, clés `siming.*`, dossier `SIMING`, ancien serveur MCP
  `siming` (commande pour le retirer de Claude Code).
- Certificat : `release.js` cherche `~/.simini/simini-cert.p12`, sinon l'ancien `~/.siming/siming-cert.p12` (sur le
  PC de Simon, pas sur le Mac) ; `SIMING_CERT_PASSWORD` / `SIMING_CERT` encore lues. Renommer le dossier sur le PC :
  `~/.siming` -> `~/.simini`, `siming-cert.p12` -> `simini-cert.p12`.
- Notices (« Tu avais SIMING ? »), historique (journal de ce fichier, `docs/superpowers/` : specs et plans d'avant,
  noms de fichiers `…-siming-cep-…` compris), `SIMING_MAX` (autre dépôt), dossier du dépôt sur le disque
  (`/Volumes/KINGSTON/PERSO/SIMING`, inchangé).

**Migration (`js/migrate.js`)**
- Constat : le `localStorage` de CEP est rangé par identifiant d'extension
  (`~/Library/Caches/CSXS/cep_cache/AEFT_26.2.1_com.siming.hub/Local Storage/leveldb`) : `com.simini.hub` ne voit pas
  celui de `com.siming.hub`. Au premier lancement de chaque page (hub, panneau isolé, service), `migrate.js` relit
  sur le disque la base LevelDB de l'ancienne extension (journal `.log`, tables `.ldb` compressées ou non) et recopie
  chaque `siming.*` en `simini.*` sans écraser ; puis recopie `<USER_DATA>/SIMING/` dans `<USER_DATA>/Simi-ni/`
  (fichiers absents seulement, sans `claude-work`). Rien n'est effacé. Marque `simini.migrated` : une seule fois.
  Statut du hub : « Repris de SIMING : n réglages, n fichiers de Claude ».
- Essayé en lecture sur les vrais réglages de Simon (Mac) : 12 clés relues (lissage 25 / 80 / 90, Cascade…).
- Un ancien fil de l'onglet Claude peut ne pas se reprendre (`--resume` cherche la session dans le dossier de
  travail, qui change) : l'onglet le dit déjà et repart de zéro.
- Windows : dossier `cep_cache` supposé dans `%TEMP%` (aussi essayé : `%LOCALAPPDATA%\Temp`) ; à vérifier
  (`TESTS-MANUELS.md`, Renommage).

**Installations existantes**
- Installeurs : ne proposent que les versions Simi-ni (`Simi-ni-*.zxp`) ; annoncent « SIMING x (l'ancien nom de
  Simi-ni) est installé : il sera retiré », retirent `com.siming` (lien : le lien seul) puis l'ancienne copie UPIA,
  et le disent. Un ancien installeur 1.x verrait la 2.0.0 (il prend tout `.zxp`) et l'installerait dans
  `com.siming` : le nouvel installeur et `dev-install` retirent ce dossier quoi qu'il contienne (copie signée).
- `tools/dev-install.command` / `.bat` : retirent aussi l'ancien `com.siming` (lien, copie `.siming-dev` ou copie
  de l'installeur) ; un autre dossier est laissé, avec un message. **Pas lancé** : After Effects est ouvert chez
  Simon, et il faudra le relancer.
- Réglages › Claude : astuce « Relié du temps de SIMING : `claude mcp remove --scope user siming` ».

**Vérifié** : `node tests/run.js` 595 réussis, 0 échoué (tests de migration : journal, tables, Snappy, UTF-16,
suppression, ordre des dossiers, non-écrasement, une seule fois ; installeurs ; `dev-install` sur l'ancien dossier) ;
`node tools/release.js --dry-run` : « Simi-ni 2.0.0, 7 outil(s) ». **À faire dans After** : `TESTS-MANUELS.md`,
section « Renommage SIMING → Simi-ni ».

**Hors du dépôt, fait le même jour à la demande de Simon (« tu peux tout modifier », puis « fais toi-même tout ce
qu'il me reste à faire, et renomme aussi TOUT siming max en Simi »)**
- Dépôt GitHub renommé : `NomiSs-S/siming` -> **`NomiSs-S/simi-ni`** (`gh repo rename`, GitHub redirige l'ancien nom) ;
  `origin` de ce dossier mis à jour. Rien n'a été poussé.
- Claude Code de Simon : serveur `siming` de `~/.claude.json` remplacé par `simini` (`claude mcp add-json` puis
  `claude mcp remove`), même adresse `http://127.0.0.1:47821/mcp`, même jeton. Les sessions déjà ouvertes gardent
  `mcp__siming__*` jusqu'à leur relance.
- App SIMI (copie du Mac `~/Documents/PRO/SPLASHR/SIMI/app`, commit `06fabce`) : serveur « simini », réglages dans
  `Simi-ni/claude.json` (repli sur `SIMING/`), dossier du projet `SIMI` par défaut, `renamed_copy` retrouve un chemin
  sous l'un ou l'autre nom (`SIMING_MAX` <-> `SIMI`). Tests verts. **Reconstruite et installée** dans
  `/Applications/SIMI.app` (l'ancienne dans la corbeille).
- Projet SIMI, ex-SIMING_MAX (côté KINGSTON, commit `2faf7bd`) : `profil/mcp_simini.py`, `lanceur.py`, `nuit.py`,
  `films.py`, `scripts_ae.py`, tests, `bibliotheque/` (SKILL, socle, mesures qui reconnaissent les deux noms),
  `synchro/` (vise `/Volumes/KINGSTON/PERSO/SIMI`, repli sur l'ancien dossier), chemins de `selection.json` et
  `essai.json`, `ETAT.md`, `consignes.md`, `MAC.md`. Tests profil, entraînement, synchro verts (`releve` : les mêmes
  échecs qu'avant, chemins Windows sur Mac). Gardés : journaux, nuits, brouillons, specs datées, données du relevé
  (`donnees/`, 1 113 fichiers dont le champ `sortie` cite l'ancien chemin : rien ne le relit, le prochain relevé le
  réécrit). `REPRISE.md`, `vfx/` et la spec VFX du jour (travail non commité d'une autre session) : pas commités.
- Ce dépôt : `vfx.js`, `vfx.jsx`, `TESTS-MANUELS.md`, `animations-mesures.md` disent SIMI au lieu de SIMING_MAX.

- After Effects : projet jamais enregistré abandonné à la demande de Simon, After quitté, `tools/dev-install.command`
  (« Ancien SIMING retiré », « Simi-ni 2.0.0 copié »), After relancé. Vérifié dans After 26.2.1 : `$.global.SIMINI`
  chargé (plus de `SIMING`), service MCP « simini » (Simi-ni (After Effects) 2.0.0, geste `simini_tool`), réglages
  Claude repris (activé, port 47821, même jeton) dans `Simi-ni/claude.json`, les 12 réglages du hub de SIMING repris
  par le service ; geste `animations / apply` (Rebond, entrée et sortie) : effets « Simi-ni In · Rebond » /
  « Simi-ni Out · Rebond » (`Pseudo/SIMINI Bounce`), marqueurs `siminiAnim`, aucune erreur d'expression, lettres qui
  grandissent ; `animations / remove` les retire. Comp d'essai fermée sans enregistrer. Reste à voir : le hub
  (statut « Repris de SIMING »), Windows.
- Dossier de la KINGSTON renommé : `/Volumes/KINGSTON/PERSO/SIMING_MAX` -> **`/Volumes/KINGSTON/PERSO/SIMI`**. Mémoire
  de Claude recopiée pour ce nouveau chemin. Les sessions de Claude ouvertes dans l'ancien dossier sont à rouvrir.

**Pas fait, et pourquoi**
- Synchro KINGSTON <-> Mac (`synchro.py --conflits mac`) : refusée par le garde-fou de Claude Code (elle remplace et
  met à la corbeille ~550 fichiers). Les modifications sont faites pour qu'elle passe sans conflit : l'app sur la
  copie du Mac, le reste sur la KINGSTON. À lancer par Simon **depuis la KINGSTON**
  (`/Volumes/KINGSTON/PERSO/SIMI/synchro/SYNCHRONISER.command`, `--conflits mac` pour les 3 fichiers de compilation) :
  la copie du Mac a encore l'ancien `synchro.py`, qui cherche `SIMING_MAX`.
- Certificat sur le PC (`~/.siming`) : pas joignable depuis le Mac.

### 2026-12-07 : mesure et `get_scenes` (outil hôte `layout`, tâche 1 du lot « déclinaisons mesurées »)

Pour qu'un agent vérifie une déclinaison de format en mesurant au lieu de regarder.
- **`host/tools/layout.jsx`** (nouveau, lecture seule). Cœur `api._core` : `isContent` (ni nul, ni repère, ni calque
  d'effets, ni caméra, ni lumière, ni calque sans vidéo, ni éteint), `visibleAt` (dans `[entrée, sortie[`, opacité > 0,
  échelle non nulle), `measurable` (`3D`, `précomposition`, `sans boîte`), `boxAt` (boîte en pixels de la comp, `null` si
  non mesurable, vide ou en erreur), `kindOf` (`text` ou la nature de Libellés). API `scenes({ compId, from, to, step })`.
- **Règles de `scenes`** : moments = intervalles entre les entrées / sorties des calques qui comptent (un intervalle de
  moins de 0,2 s se fond dans le précédent, le premier dans le suivant) ; scène = moments consécutifs aux mêmes textes
  visibles au milieu ; repos = plages de 0,3 s ou plus où la signature (boîte à 0,5 px, opacité à l'unité ; sans boîte :
  position, échelle, rotation avec les parents à 0,01) ne change pas d'un échantillon à l'autre (par défaut 2 images),
  coupées par chaque marqueur des calques visibles, milieu calé sur une image ; aucun repos : `moving: true` et le milieu
  du moment ; au-delà de 2000 échantillons le pas s'élargit (`capped: true`). Tout se lit par `valueAtTime(t, false)` :
  même réponse quelle que soit la tête de lecture ou la comp active.
- **MCP** : `get_scenes` (lecture seule, après `capture_frame`), relayé par `api.scenes` de `mcp.jsx` (un outil à `host:`
  n'atteint que l'outil `mcp`). `activityLabel` : « liste les scènes ».
- **Faux After** : marqueurs de calque (`layer.property('ADBE Marker')`), `guideLayer`, `hasVideo`, `rectThrows`
  (`sourceRectAtTime` qui lève), `valueAtTime` du texte source ; `filmScene()` dans `tests/helpers.js`. Chacun testé dans
  `fake-ae.test.js`.
- **Choix à relire** : un moment statique de 0,2 à 0,3 s n'a aucune plage de 0,3 s : il sort `moving: true` (règle prise
  à la lettre). Un calque mesurable dont la boîte échoue à chaque échantillon n'est pas dans `unmeasured` (il est
  seulement mesuré par ses transformations).
- Rien lancé dans After Effects : tout est prouvé sur le faux After. Suite : 620 réussis, 0 échec.

### 2026-12-07 : `check_layout`, les erreurs (tâche 2 du lot « déclinaisons mesurées »)

Le contrôle mesuré d'une comp, seules les erreurs (avertissements et infos : tâche 3, listes déjà là, vides).
- **`layout.check({ compId, sourceCompId, from, to, times, margin, tolerance, resetSource })`**, relayé par `mcp.layout`
  et l'outil MCP `check_layout` (lecture seule, après `get_scenes`, « contrôle une composition »). Instants : exactement
  `times` s'il est donné, sinon les repos de `scenes` sur `[from, to]` ; au plus 400 (refus clair au-delà, jamais de
  coupe silencieuse). Réponse : `comp`, `source`, `margin` (px), `tolerance`, `global`, `instants`, `totals`,
  `unmeasured` ; une ligne = `{ code, layer: { id, name }, text, px }`.
- **Sans source** : `text-out-of-frame` (boîte hors du cadre de plus de 1 px ; `px` = dépassement par côté) et, sinon,
  `text-out-of-margin` (au-delà de la marge de plus de `tolerance` ; `px` = dépassement de la marge). **Avec source**
  (calques mariés par `_core.twins` : même nom, `inPoint` à une image près, doublons dans l'ordre de la pile ; sans jumeau
  = jamais d'erreur) : `layer-lost`, `background-detached` (`px` = écart des centres cible, bandeau moins texte),
  `cover-lost` (état de la source au même instant), puis `keys-flattened` et `source-changed` dans `global`.
  Le bandeau d'un texte dans la source = le plus petit calque non texte sous lui, couvrant moins de 90 % du cadre, qui
  contient 80 % ou plus de sa boîte.
- **`source-changed`** : `_core.fingerprint(comp)` (par calque : nom, points, `startTime`, parent, et pour chaque
  propriété de transformation les clés ; sans clé la valeur fixe, ou le texte de l'expression si elle est active, jamais
  sa valeur) comparée à celle du premier contrôle, gardée dans `$.global.__siminiSourcePrint[id de la source]` (mémoire
  de session, rien n'est écrit dans le projet) ; `resetSource: true` la reprend. Tant qu'on ne la reprend pas, le
  signalement reste.
- **Choix à relire** : `layer-lost` et `text-out-of-frame` se cumulent sur un texte perdu (les deux informent) ;
  `keys-flattened` : la cible est aplatie sans clé, avec une seule clé, ou avec des clés toutes égales (0,001 près) ;
  la Position est jugée comme un seul canal par calque (animée dans la source = unifiée ou X / Y séparé animé ; plate
  dans la cible = aucune des formes qu'elle utilise n'est animée), une ligne au plus ; une expression sur une propriété
  qui a aussi des clés ne compte pas dans l'empreinte (règle prise à la lettre) ; `unmeasured` = calques qui comptent
  et touchent la plage contrôlée ; `textMinRatio` est accepté depuis la tâche 3.
- Rien lancé dans After Effects : tout est prouvé sur le faux After. Suite : 648 réussis, 0 échec.

### 2026-12-07 : `check_layout`, avertissements et informations (tâche 3 du lot « déclinaisons mesurées »)

Les listes `warnings` et `infos` de la réponse de `layout.check` sont remplies, toujours avec `sourceCompId` (sans source, elles
restent vides). Une ligne = `{ code, layer, text, px }` comme les erreurs ; `totals.warnings` = tous les avertissements
(instants + global) ; jamais d'erreur en plus, et les infos ne comptent dans aucun total.
- **Avertissements par instant** (paires de jumeaux visibles ensemble, chacun avec sa boîte ; un 3D ou une précomposition n'y
  prend pas part) : `text-small` (hauteur cible / source < `textMinRatio`, 0,6 par défaut, nouvel argument de `check` et de
  `check_layout`) ; `edge-lost` (bords gauches puis droits à 4 px près dans la source, groupe de 2 ou plus, écartés de plus de
  8 px dans la cible ; la ligne porte le texte le plus éloigné de la moyenne, à égalité le plus haut de la pile, et nomme tout
  le groupe) ; `hierarchy-inverted` (A plus de 1,1 × B dans la source, plus petit dans la cible ; ligne sur A) ;
  `text-covered` (par calque non texte au-dessus du texte, part cible moins part source > 0,25 ; un calque sans jumeau
  visible dans la source compte pour 0 %, un calque qui n'était pas au-dessus du texte aussi) ; `element-cut` (non texte,
  entier dans le cadre source à 1 px près, plus de 2 % de sa boîte hors du cadre cible ; `px` = dépassement par côté).
- **Informations globales** : `timing-moved` (une ligne par calque : entrée, sortie ou clés d'une propriété de transformation
  décalées de plus d'une demi-image de la cible ; clés comparées dans l'ordre jusqu'à la liste la plus courte), `layer-added`
  (calque qui compte ou nul de la cible sans jumeau), `ratio` (par paire mesurable, au plus tôt des instants contrôlés où les deux
  se voient ; `px` = `{ ratio, source, target, time }`). Ordre : timing-moved, layer-added, ratio.
- Restes de la tâche 2 : compId = sourceCompId refusé (message clair) ; deux tests de `background-detached` ajoutés (un fond
  à 95 % du cadre n'est pas un bandeau ; entre deux bandeaux, le plus petit) ; deux assertions de remplissage retirées.
- **Choix à relire** : `element-cut` se cumule avec `layer-lost` sur un calque entièrement sorti (comme `text-out-of-frame` avec
  `layer-lost`) ; le champ `px` de ces codes porte des nombres de natures diverses (hauteurs en px, pourcentages, secondes
  pour `timing-moved`), voir les tests ; la description de l'outil MCP `check_layout` cite les nouveaux codes. L'assertion
  `global.infos` vide du test « totals » devient les trois `ratio` de la paire de test.
- Rien lancé dans After Effects : tout est prouvé sur le faux After. Suite : 661 réussis, 0 échec.

### 2026-12-07 : `capture_sheet` et les marges (tâche 4 du lot « déclinaisons mesurées »)

Nouvel outil MCP `capture_sheet` (runner côté panneau, `READ_ONLY` : il ne change pas le projet), juste après `capture_frame` :
une planche contact, plusieurs instants d'une comp en une image, avec la comp source à côté si `sourceCompId`. Nouveau
`extension/client/js/mcp/sheet.js` (plan, marges, étiquettes, dessin par le canevas du document, nom et dossier de `saveTo`),
chargé par `claude.html` entre `protocol.js` et `service.js`.
- **Instants** : `times` (triés, sans doublon, 24 au plus, sinon erreur claire sans troncature), sinon `count` (2 à 24, 6 par
  défaut) de `from` à `to`, bornes comprises. Sans `from` / `to` : la zone de travail de la comp (lue par `mcp.comp`, `limit: 1`),
  sinon toute la comp, et le dernier instant est la **dernière image** (fin moins une image : la durée elle-même est après la fin).
  Les mêmes instants sont rendus dans la source et la cible. Écart de 12 px, étiquette de 28 px sous chaque vue (« 16-9 · 7,56 s »,
  virgule française), grand côté <= `maxSize` (1568 par défaut), même échelle pour toutes les images, une vue jamais agrandie.
  Avec source : une ligne `[source, cible]` par instant, 3 lignes par image ; sans : 3 colonnes, 2 lignes par image.
- **Marges** (vraies par défaut) : actions à 5 % en cyan `#00e5ff`, titres à 10 % en jaune `#ffd400`, trait de 2 px, tracées sur chaque
  vue. `capture_frame` a la même option `margins` (fausse par défaut ; fausse ou absente, la demande à `capture` et le PNG renvoyé
  sont ceux d'avant, à l'octet près : `mcp.shrinkPng` n'a qu'un argument de plus, facultatif).
- **Une frame à la fois** : `mcp.frame` efface la précédente, chaque frame est donc lue, retirée, puis réduite à la taille de sa case
  avant d'en demander une autre (48 frames pleine taille ne tiendraient pas en mémoire). Une frame qui échoue ou dépasse le délai :
  erreur qui nomme l'instant (et la comp, avec source), aucune planche renvoyée ni enregistrée.
- **`saveTo`** (la seule écriture) : nom simple `[A-Za-z0-9._-]+.png|jpg`, sans `..`, validé avant tout rendu ; écrit dans
  `00_DOCUMENTS/IA/captures`, trouvé en remontant d'au plus 3 niveaux depuis le dossier du projet enregistré (créé si
  `00_DOCUMENTS/IA` existe). Projet non enregistré, dossier introuvable ou nom refusé : erreur, aucune frame rendue. Écriture exclusive
  (`wx`) : un fichier existant n'est jamais remplacé (`nom-2.png`, `nom-3.png`…) ; plusieurs planches : `nom-1.png`, `nom-2.png`.
  `.jpg` donne du JPEG ; un PNG trop lourd (> 3,5 Mo) bascule en JPEG et prend l'extension `.jpg`.
- **Choix à relire** : `capture_sheet` appelle `mcp.comp` (et non `mcp.context`, qui ne donne ni la zone de travail ni une comp autre
  que l'active) pour la taille et la durée des comps ; `mcp.context` ne sert qu'au chemin du projet. Le dossier `captures` est créé au
  moment de la validation : une planche qui échoue ensuite le laisse vide. L'étiquette « Capture l'image » du fil de l'onglet Claude
  (`claude/stream.js`) n'a pas d'entrée pour `capture_sheet` (comme pour `get_scenes` et `check_layout`).
- Rien lancé dans After Effects : tout est prouvé sur le faux After et un faux canevas (jsdom n'en a pas). Suite : 690 réussis, 0 échec.

### 2026-12-07 : gestes `scaleKeep` et `moveKeep` (tâche 5 du lot « déclinaisons mesurées »)

Deux gestes de l'outil hôte `toolbox`, décrits dans `mcp.GESTURES.toolbox` (donc joignables par `simini_tool`) : adapter un film 16:9 au
1:1 sans écraser l'animation (une entrée d'échelle 0 → 100 était devenue 80 → 80). Ils visent `{ compId?, layerIds? }` (sinon la comp
active et sa sélection ; fonction interne `targetOf`, réutilisée en tâche 6) et ne lisent rien d'autre : valeurs par `valueAtTime(t, false)`.
- **`scaleKeep { factor }`** : `factor` nombre > 0, <= 10, différent de 1 (sinon avertissement). Valeur ou chaque `keyValue` × `factor`
  (les trois composantes sur un calque 3D), autour du point d'ancrage de chaque calque (la position ne bouge pas, un parent ne change
  rien : l'échelle est la propriété du calque). La vitesse des lissages temporels (entrée, sortie, chaque dimension) est multipliée,
  l'influence reste. Échelle pilotée par une expression : sautée (« échelle pilotée par une expression »).
- **`moveKeep { dx, dy }` ou `{ edges, time?, asBlock? }`** : toutes les keyframes de position décalées du même vecteur, aucune créée
  (`ae.offsetProperty`, vecteur converti dans l'espace du parent à chaque keyframe : `dx` de la comp devient `dy` sous un parent tourné
  de 90°), dimensions séparées comprises. `edges` (`left | right | centerX`, `top | bottom | centerY`, une clé par axe) pose un bord de la
  boîte à `time` (défaut `comp.time`) : union des boîtes des calques **et de leurs descendants** ; un null n'a pas de boîte, il compte par
  ses enfants (sans enfant : « aucune boîte à mesurer », rien d'écrit). `asBlock: false` : une boîte et un décalage par calque
  (`report.delta` est alors `null`, chaque entrée de `report.layers` porte son `delta`). Seules les racines bougent (aucun ancêtre dans la
  liste) ; un doublon dans `layerIds` compte une fois. Position pilotée par une expression, ou parent à l'échelle nulle : sauté, avec
  sa raison. Des bords déjà en place : information, rien d'écrit.
- **Garde-fou commun** : `comp.usedIn.length > 0` sans `allowNested: true` : erreur, rien d'écrit. `layerIds` ou `compId` inconnu : erreur
  qui le nomme. Un refus (erreur, avertissement) n'ouvre aucun groupe d'annulation ; un geste réussi en ouvre un seul. Calque verrouillé :
  déverrouillé le temps d'écrire, puis reverrouillé.
- **`report`** : `{ done, skipped, layers: [{ id, name, before, after, keys }] }` (+ `delta` pour `moveKeep`) ; `before` / `after` : échelle (ou
  position) à `comp.time` (à `time` pour `moveKeep`, d'où la boîte est mesurée).
- **Lissages de `scaleKeep`** (corrigé après revue) : même ordre que `writeKey` (éprouvé dans After) : type d'interpolation, puis
  lissage, puis continuité. Le lissage n'est écrit que sur une keyframe qui a un côté Bézier et n'est pas en Bézier automatique ; seules
  les vitesses des côtés Bézier sont multipliées, un côté linéaire ou en maintien est rendu tel quel (en changer la vitesse le ferait
  passer en Bézier). Le type n'est plus reposé après coup : changer l'interpolation remet l'ease par défaut (NOTES-EXTENDSCRIPT).
- **Faux After** : `comp.usedIn` ; mode `strictEase` (opt-in, `prop._state.strictEase = true`) : changer l'interpolation remet les
  lissages par défaut, écrire un lissage qui change un côté le passe en Bézier. Pas activé par défaut : le test « API sequence
  keyframes » (clé LINÉAIRE / BÉZIER à ease entrant non nul) et « vue quicktools : lissage par le picto et par la barre » (réécrit un
  côté sans perdre l'autre) en dépendent tels quels.
- **À prouver dans After Effects** (rien n'y a été lancé) : sur une keyframe mixte (un côté linéaire ou maintien),
  `setTemporalEaseAtKey` avec le côté non Bézier rendu tel quel laisse-t-il bien ce côté inchangé ? Le modèle du faux After est une
  hypothèse, pas une mesure.
- Suite : 718 réussis, 0 échec.

### 2026-12-07 : `nullFor` et `duplicateFormats` étendus (tâche 6 du lot « déclinaisons mesurées »)

Deux gestes de `toolbox` qui ne marchaient que sur la comp active et la sélection, donnaient `…_16-9 1x1` au lieu de `…_1-1`, ne
rendaient pas les id de ce qu'ils créaient et pouvaient doubler une comp existante. Sans les nouveaux arguments : comportement d'avant.
- **`nullFor { compId?, layerIds?, name?, time? }`** : cible par `targetOf` (comp, calques, doublons, id inconnu : mêmes erreurs que
  `scaleKeep`). `name` (texte non vide, sinon avertissement) remplace « Contrôle … » ; `time` (nombre, sinon avertissement ; défaut
  `comp.time`) est seulement l'instant où le centre (et le Z d'un groupe 3D) est mesuré : entrée et sortie du null restent celles du
  groupe. `report.null = { id, name }` (clé `null` écrite entre guillemets : mot réservé d'ES3), aussi sans calque (le rapport n'est plus
  `null` dans ce cas). Avec `compId` / `layerIds`, rien ne dépend de la comp active ni de la sélection.
- **`duplicateFormats { compId?, ratio? }`** : comp par `compId`, sinon l'active (sans comp active, `compId` suffit). Avant de créer
  quoi que ce soit, chaque nom à créer est comparé aux **compositions** du projet (un métrage ou un dossier du même nom ne bloque pas) ;
  un seul nom pris refuse tout l'appel (« <nom> existe déjà : rien n'est créé », erreur, aucun groupe d'annulation), y compris sans
  `ratio`. Pas de garde « comp imbriquée » (la source n'est pas modifiée). `report.created = [{ id, name, ratio, width, height }]`
  (`ratio` : l'identifiant du format, `'1:1'`).
- **`variantName`** : un format à tirets (`16-9`, `4-5`, `1-1`, `9-16`) précédé du début, de `_`, d'un espace ou de `-` et suivi de la fin,
  de `_` ou d'un espace est remplacé sur place (`NIRIO-BZ_01_D2_16-9` -> `NIRIO-BZ_01_D2_1-1`) ; `BZ_01-16` n'en contient pas. Sans
  format à tirets : comportement d'avant (`Pub` / `Pub 16x9` -> `Pub 1x1`).
- **`recenterLayers`** : un calque sans vidéo (`hasVideo === false`, son seul) est passé sans rien écrire et sans être listé dans
  `rep.skipped` (ce n'est pas un échec). Vaut aussi pour `format` et `cropToLayers`, qui s'en servent.
- **Test existant changé** (arbitrage du contrôleur, la spec veut qu'on ne remplace jamais une comp) : dans « API duplicateFormats : une
  copie par autre format… », le second appel `{ ratio: '1:1' }` attendait la création d'un deuxième « Pub 1x1 » ; il attend maintenant le
  refus. Le cas « un ratio seul crée une comp » est tenu par le nouveau test `{ compId, ratio }` (texte `1 composition créée : Rig 1x1 ·
  Ctrl+Z pour annuler` compris).
- **`allowExisting`** (arbitrage du contrôleur) : la garde « existe déjà » ne vaut que si `allowExisting !== true` (strictement : `'true'`, `1`
  ne la lèvent pas). Le panneau (`tools/toolbox.js` : bouton Décliner, Alt + clic sur un format) passe `allowExisting: true` : ses
  clics gardent leur comportement ; la garde vaut pour les appels de l'agent. L'argument n'est pas dans `mcp.GESTURES.toolbox`. `tests/toolbox-view.test.js` n'a pas changé (un test de plus vérifie l'argument passé à l'hôte).
- `recenterLayers` et `format` : un test montre `format` sur une comp avec un calque son seul (calques vidéo recentrés comme avant,
  `skipped` vide, le son intact).
- Rien lancé dans After Effects. `mcp.GESTURES.toolbox` mis à jour (texte exact du plan), vérifié par `tests/mcp-protocol.test.js`.
- Suite : 731 réussis, 0 échec.

### 2026-12-07 : mode d'emploi, version 2.1.0, synthèse du lot « déclinaisons mesurées » (tâche 7)

L'agent sait maintenant que ces outils existent, et la version monte. Version **2.1.0** (`tools.json`, Boîte à outils **1.2.0** ; le
manifeste est régénéré par la suite, README et CLAUDE.md suivent).
- **Ce que le lot a ajouté.** Outils MCP : `get_scenes`, `check_layout` (outil hôte `layout`, relayé par `mcp.jsx`), `capture_sheet`
  (`js/mcp/sheet.js`) et l'option `margins` de `capture_frame`. Gestes de `toolbox` : `scaleKeep`, `moveKeep`. Gestes étendus : `nullFor`
  (`compId`, `layerIds`, `name`, `time`, rend l'id du null) et `duplicateFormats` (`compId`, id des comps créées, nom en `_16-9` -> `_1-1`,
  refus d'une comp qui existe déjà).
- **Cette tâche.** `mcp.INSTRUCTIONS` : deux lignes (mesurer au lieu de juger à l'œil ; ne jamais poser la même valeur sur toutes les
  keyframes, passer par `scaleKeep` / `moveKeep`) et la fin de la ligne des gestes (`scaleKeep`, `moveKeep` et `nullFor` acceptent `compId` et `layerIds`,
  `duplicateFormats` accepte `compId` ; reprise dans la description de `simini_tool`, avant le catalogue ; la phrase du plan disait
  « `duplicateFormats` … `layerIds` », ce qui était inexact : corrigée sur arbitrage du contrôleur). `claude.toolLabel` : un libellé pour chacun des trois nouveaux outils (le fil de l'onglet Claude
  n'en avait pas : la remarque de la tâche 4 est réglée). README : table des outils MCP et gestes pour Claude ; CLAUDE.md : `layout.jsx`, `sheet.js`.
- **`allowExisting` réservé au panneau.** Le runner `simini_tool` (`protocol.js`) retire `allowExisting` des arguments de `toolbox /
  duplicateFormats` avant d'appeler l'hôte : l'agent ne peut pas lever la garde « existe déjà ». Les autres gestes gardent tous leurs
  arguments (une clé `allowExisting` d'un autre geste passe telle quelle). Les boutons du panneau ne passent pas par le runner : inchangés.
- **Limites connues.** Les calques 3D et le contenu des précompositions ne sont pas mesurés (ils sont listés dans `unmeasured`, jamais en
  erreur). Les lettres animées en opacité par un animateur de texte ne sont pas vues : seule l'opacité du calque compte. Tout a été prouvé
  sur le faux After, dont le comportement est une hypothèse sur plusieurs points (ci-dessous).
- **À prouver dans After Effects** (tâche 10 ; rien n'y a été lancé) :
  - `guideLayer` et `hasVideo` sur de vrais calques (calque repère, son seul, nul, texte, forme) : le faux After en suppose les valeurs.
  - `sourceRectAtTime` qui lève (calque sans boîte, texte vide) : le code l'attrape-t-il comme le faux After ?
  - Coût de 2000 échantillons de `get_scenes` sur une vraie comp chargée, face au délai de 60 s du MCP (`timeoutSeconds`).
  - `ADBE Position_0` / `ADBE Position_1` sur des calques dont la position n'est pas séparée : l'accès lève-t-il, comme on le suppose ?
  - Rendu réel de la planche de `capture_sheet` par le canevas du panneau (étiquettes, marges, JPEG au-delà de 3,5 Mo) : jsdom n'en a pas.
  - Écriture du lissage de `scaleKeep` sur une keyframe mixte (un côté linéaire ou en maintien) : le côté non Bézier reste-t-il inchangé ?
  - `comp.duplicate()` dans `duplicateFormats` : nom, dossier du Projet et sélection de la copie.

### 2026-12-07 : vague de corrections après la relecture d'ensemble

La relecture du lot (`.superpowers/sdd/lot1/final-review.md`, arbitrée par `final-fix-brief.md`) a trouvé un manque grave
(un calque disparu de la déclinaison n'était pas signalé) et onze points importants. Tous corrigés sur le faux After, tests d'abord ;
détail point par point et preuves RED → GREEN : `.superpowers/sdd/lot1/final-fix-report.md`.
- **Nouveaux codes de `check_layout`** (des avertissements : Simon peut retirer ou éteindre un élément exprès) :
  `layer-missing` (global : un calque de contenu ou un nul de la source sans jumeau dans la cible) et `layer-hidden` (par instant :
  visible dans la source, et son jumeau éteint, à l'opacité 0, à l'échelle 0 ou hors de sa durée dans la cible).
- **Jumeaux** : seconde passe qui marie, dans l'ordre de la pile, les calques de même nom restés seuls quel que soit leur
  `inPoint` ; `timing-moved` dit le décalage, `layer-added` ne ment plus.
- **Repos prouvés** (`get_scenes`) : deux échantillons égaux et au moins 0,3 s entre eux ; au-delà d'un pas de 0,15 s aucun repos
  n'est prouvé (`unproven: true` sur le moment). La signature d'un calque 3D prend toute sa transformation, et celle de la caméra
  active entre dans le moment quand un calque 3D se voit. Dans `check`, un instant pris au milieu d'un moment qui bouge porte
  `moving: true` ; `capped` / `partial` de `scenes` sont relayés.
- **Coût et budget** : ce qui ne dépend pas du temps est lu une fois par calque et par appel. Argument `budgetSeconds` (40 par
  défaut, de 5 à 300, temps réel) pour `scenes` et `check` : au-delà, `scenes` s'arrête (`capped`, `partial`, `until` = dernier
  instant analysé) et `check` met les instants restants dans `notChecked` (`partial`). L'horloge est `api._core.now` (remplaçable
  dans les tests).
- **Réponse de `check`** : `totals`, `unmeasured`, `approximate`, `partial` avant `global` et `instants` ; `infos: false` retire les
  informations ; ligne `ratio` courte. `unmeasured` liste aussi un calque visible sans boîte à un instant (`why: 'sans boîte'`,
  `time`) ; une entrée qui a un jumeau porte `scale: { source, target }` (son échelle dans les deux comps au premier instant
  contrôlé), pour juger un dispositif 3D ou une précomposition. Nouvelle liste `approximate: [{ id, name, why }]` : calques mesurés par leur boîte entière alors qu'une partie peut être
  cachée (`cache par approche`, `animation de texte : lettres cachées non vues`). `times` hors de la comp et `margin` au-dessus de
  0,5 sont refusés par une erreur claire.
- **Fausses alertes** : `background-detached` ne prend plus pour bandeau un fond de plus de 4 fois l'aire du texte (`BG_MAX_TEXT_AREA`) ;
  `text-out-of-frame` avec une source n'est plus levé quand le jumeau source sort aussi de son cadre, des mêmes côtés.
- **Empreinte** (`source-changed`) : durée et taille de la comp, Orientation et Rotation X / Y.
- **`moveKeep`** : la boîte d'un bloc ne compte que les calques allumés et dans leur durée à `time` ; les calques 3D n'y comptent pas
  (`report.unmeasured`) ; le compte rendu porte `time` et `box`. `edges` avec `compId` sans `time` : avertissement du lanceur MCP,
  rien envoyé à After.
- **`scaleKeep` / `moveKeep`** : une interpolation changée par l'écriture est dite (`layers[].changed: [{ key, was, now }]`, statut
  d'avertissement), pas réparée ; une exception au milieu d'un calque le met dans `partial` (« écriture partielle : annule avec
  Ctrl+Z »). `compId` / `layerIds` donnés en texte valent leurs nombres.
- **Textes pour l'agent** (`protocol.js`) : `check_layout` dit ce qu'est une erreur (à corriger avant de montrer) et un avertissement
  (à dire, peut être voulu), ses angles morts et les nouveaux champs ; `get_scenes` dit `moving` / `unproven` et ce qu'il ne voit
  pas ; `nullFor` / `moveKeep` demandent un instant de repos ; `capture_sheet` dit que `saveTo` écrit un fichier et l'attente de
  30 s du fichier ; une réponse tronquée de ces deux outils dit de réduire `from` / `to`, de passer `times` ou `infos: false`.
  `budgetSeconds` (entier, 5 à 300) est dans le schéma de `get_scenes` et de `check_layout`, `infos` (booléen) dans celui de
  `check_layout`.
- **Planche** : source et cible du même format sont étiquetées « source » / « cible ».
- **Faux After** : Orientation, Rotation X / Y (calques 3D), zoom de caméra, `trackMatteType`, animateurs de texte ; chaque ajout a
  son test dans `tests/fake-ae.test.js`.
- **Deux assertions existantes changées** (seules permises) : `layout scenes : un calque dont sourceRectAtTime lève une erreur est
  sauté, sans exception` (`unmeasured` porte maintenant le calque « sans boîte ») et `layout check : un calque visible dans Src et
  entièrement hors du cadre de Dst (y = 1260) : layer-lost ; un texte a aussi son hors cadre` (le texte garé hors cadre dans les deux
  comps n'est plus en erreur).
- **À prouver dans After Effects** (rien n'y a été lancé) : `trackMatteType`, `ADBE Camera Zoom` et `ADBE Text Animators` lus
  comme le faux After les suppose ; temps réel d'un `check` sur une vraie comp de 60 s face au budget de 40 s et au délai MCP de
  60 s ; une caméra animée et un calque 3D qui tourne empêchent bien le repos ; l'interpolation relue après `setValueAtKey` (le
  cas `changed`) se produit-elle vraiment ; `layer-hidden` sur un calque à l'œil fermé dans une vraie déclinaison.
- Suite : 766 réussis, 0 échec.
- **Petite correction après la re-revue** : `text-out-of-frame` avec une source ne se tait plus qu'à une condition : sur chaque côté où
  le texte sort, la part de sa boîte hors du cadre ne dépasse pas celle du jumeau source de plus de 0,10 (`OUT_SAME_SLACK`). Un texte
  coupé aux trois quarts n'est plus excusé par un jumeau qui dépasse de 3 px. Une propriété de transformation illisible ne rend plus
  tout le calque « figé » (elle vaut `?` pour elle seule). `get_scenes` ne conseille plus `times` ni `infos: false` quand sa réponse
  est tronquée (`réduis from / to, ou élargis step`). Le `budgetSeconds` envoyé à l'hôte tient sous l'attente : limite = attente
  effective − 5 s (au moins 5) ; un budget demandé au-dessus est ramené à la limite, sinon relayé tel quel ; sans budget demandé, rien
  n'est ajouté sauf si le défaut de l'hôte (40) dépasse la limite (attente de 20 s : 15). Suite : 769 réussis, 0 échec.

### 2026-12-07 : calibrage sur la preuve dans After

Premier passage de `check_layout` dans le vrai After Effects, sur un vrai film : une déclinaison 1-1 faite à la main par Simon,
comparée à son 16-9 (zéro erreur attendue). Résultat : 29 « erreurs », toutes fausses sauf peut-être une, et 65 avertissements
répétés. Détail point par point : `.superpowers/sdd/lot1/proof-fix-report.md`. Principe retenu : **une erreur doit être sûre** ; dans
le doute, un avertissement, et la planche d'images et le relecteur font le reste.
- **Ce que la preuve a montré.** Un fond (précomposition) avec une expression de zoom continu et la queue d'une expression élastique
  sur un bandeau faisaient sortir 37 instants sur 52 en `moving`, pris en pleine transition alors que les textes étaient immobiles.
  Un texte garé entièrement hors du cadre après sa sortie était signalé `text-out-of-frame` à chaque repos suivant. Deux bandeaux à
  masque (boîte de 21 × 289 px) sortaient `layer-lost`. Une forme en biais était prise pour un fond plein (`cover-lost`) alors qu'un
  solide 1920 × 1080 couvrait tout le cadre ; ce solide sortait `element-cut`. Des bandeaux parentés à leur mot, et un zoom lent
  retiré (échelle 24,1 → 38,7 posée à 22), sortaient `keys-flattened`. Sur une mauvaise déclinaison, les vrais défauts sortent bien.
- **Repos (`get_scenes`)** : un moment avec texte se repose sur ses textes visibles : 0,3 s prouvées où chacun garde ses quatre bords à
  2 px et son opacité à 2 points de leur valeur au premier échantillon de la plage (`REST_BOX_SLACK`, `REST_OPACITY_SLACK` ; une dérive
  qui s'accumule finit par couper). Fond, 3D, précompositions, caméra peuvent bouger : `instants.ambient` (même longueur que `rest`)
  le dit pour chaque repos. Un moment sans texte visible garde la règle d'avant (tout ce qui se voit). `moving: true` = aucun repos de
  texte ; `moving: false` reste écrit sinon.
- **`check_layout`** : à un instant `moving`, les erreurs de l'instant sortent en avertissements (« (mesuré en mouvement) ») ; un texte
  entièrement hors du cadre n'a plus de ligne de texte (`layer-lost` dit la perte) ; `layer-lost` d'un calque dont le jumeau source a
  un masque, un cache par approche ou sert de cache : avertissement ; `approximate` gagne le motif `masque` ; `cover-lost` ne sort
  que si le cadre cible n'est plus couvert (grille de 16 × 16 points, `COVER_GRID` ; la phrase donne la part non couverte) ;
  `element-cut` se tait sur un calque qui contient encore tout le cadre ; `keys-flattened` en avertissement si le parent a changé, ou
  pour l'échelle et l'opacité si la plus petite clé dépasse la moitié de la plus grande (`FLAT_DRIFT_RATIO = 0.5`). Nouveau `digest`
  juste après `totals` : une ligne par (niveau, code, calque), erreurs d'abord, `count`, `from`, `to`, `text` ; 200 lignes au plus
  (`digestTruncated`).
- **Constantes** : 2 px, 2 points, 16 × 16 et 0,5 viennent d'**un seul film** (textes immobiles au centième, queue élastique de 2 px
  en 0,6 s, zoom 24,1 → 38,7) : à reprendre au prochain film mesuré.
- **Tests existants changés** (nommés dans le rapport) : les deux tests 3D / caméra de `get_scenes` passent sur un moment sans texte
  visible (arbitrage) ; trois assertions de texte entièrement hors cadre (P3) ; le test des deux `FOND_TXT` éteint `FOND` (P5).
- **Arbitrages** : dans le test « un repos demande deux échantillons égaux et 0,3 s prouvées (0,24 s…) », seule l'entrée change
  (le texte file à 100 px/s au lieu de 40 : à 40, la marge de 2 px étirait la pause à 0,32 s) ; `moving: false` reste écrit sur un
  repos. Faux After : `isTrackMatte` et `hasTrackMatte` (faux par défaut), testés ; dans le code, leur lecture est dans un `try`.
- Rien lancé dans After Effects. Suite : 787 réussis, 0 échec.
- **`nullFor { time }` avec un parent commun animé (prouvé dans After le 2026-12-07)** : le null était posé au centre mesuré à `time`,
  puis `nul.parent = common` le gardait en place à l'image de la **tête de lecture**, pas à `time` ; sur « 125 » + « FOND_TXT »
  (parent « CARRE_BLEU » animé), `scaleKeep 0.8` sur le null rétrécissait autour d'un point à ~1 490 px du centre. Corrigé : si `time`
  diffère de `comp.time`, la tête de lecture y passe avant la position du null et les parents (celui du null, puis ceux des calques),
  et revient après, même si une écriture lève (`try / finally` dans le groupe d'annulation) ; sans `time` ou avec `time = comp.time`,
  `comp.time` n'est jamais écrit. `moveKeep` tombe juste à `time` (vérifié dans After). Faux After : espion facultatif
  `comp.onSetParent(calque, parent)` pour lire `comp.time` à chaque pose de parent. À revérifier dans After.
  **Reste trouvé par la preuve** : After arrondit `comp.time` à l'image (`time: 21.5` devient 21.52 à 25 i/s), alors que le centre était
  mesuré à 21.5 : null décalé de 19 et 27 px si le bloc bouge. Corrigé : on amène la tête de lecture à `time`, on **relit**
  `comp.time` (l'instant que montre After), puis on mesure boîtes, centre et z à cet instant ; la tête revient même si la mesure
  lève. `report.time` rend l'instant réellement utilisé (sans `time` : `comp.time`). 5 tests ajoutés en tout (faux After qui arrondit
  la tête à l'image, posé dans le test). Suite : 792 réussis, 0 échec.

### 2026-12-12 : Simi-ni 2.1.0 publiée, signée sur le Mac avec un nouveau certificat

Demande de Simon : l'installeur Windows à jour, puis « rends le dépôt public et publie la release », puis « signe sur le Mac ».
- **Dépôt `NomiSs-S/simi-ni` repassé en public** (il était privé : l'API répondait 404, les installeurs ne pouvaient rien
  télécharger). Historique de toutes les branches fouillé avant : ni certificat, ni mot de passe, ni jeton. Le compte `gh` actif du
  Mac est `simon-dvd`, qui ne voit pas le dépôt : les commandes passent par `GH_TOKEN=$(gh auth token --user NomiSs-S)`, sans
  changer le compte actif.
- **Nouveau certificat, sur le Mac** (décision de Simon : le certificat de SIMING est sur le PC, injoignable). ZXPSignCmd 4.1.3 macOS
  (x86_64, tourne par Rosetta) téléchargé du dépôt officiel `Adobe-CEP/CEP-Resources` dans `~/.simini/` (sha256 `bc773fae…fb095`) ;
  `node tools/make-cert.js` : `~/.simini/simini-cert.p12` (CN Simi-ni, valable jusqu'au 2036-12-09), mot de passe aléatoire dans
  `~/.simini/cert-password.txt` (600). **Toutes les versions suivantes se signent avec celui-ci** ; celui du PC (`~/.siming`) ne sert plus.
  Sans risque pour les collègues : depuis la 2.0.0 c'est une autre extension (`com.simini`) et l'installeur extrait le `.zxp` tel quel.
  À sauvegarder hors du Mac (le dossier entier).
- **Signer depuis le disque exFAT mettait des « ._ » dans le `.zxp`** (`CSXS/._manifest.xml`, `META-INF/._signatures.xml`,
  `._META-INF`, `._mimetype`) : macOS les écrit pour le manifeste régénéré et pour ce que ZXPSignCmd pose dans le dossier signé.
  `release.js` signe maintenant une copie sans « ._ » dans le dossier temporaire du système (`stageClean`, effacée après) ; test ajouté.
  Suite : 793 réussis, 0 échec.
- **Release `v2.1.0`** (https://github.com/NomiSs-S/simi-ni/releases/tag/v2.1.0), tag sur `40d8121` de `feat/simi-ni` (`main` est encore
  à SIMING 1.6.0, rien fusionné) : `Simi-ni-2.1.0.zxp` (69 fichiers, `-verify` : signature et horodatage valides),
  `Simi-ni-Installer-Windows.bat`, `Simi-ni-Installer-macOS.zip`. Notes : renommage, Animations, mesures de Claude, VFX, correction PSD.
  Vérifié sans authentification, comme l'installeur : l'API liste `v2.1.0` en premier, le `.zxp` téléchargé est identique à `dist/`.
  **Pas encore fait** : lancer l'installeur sur un vrai PC Windows.

### 2026-12-16 : SAM 3 sur le PC dans l'outil VFX (2.2.0, branche `claude/project-thread-7nmmc0`)

Demande de Simon : « J'ai accès à SAM 3 (facebook/sam3), pour le PC ». Spec : § « SAM 3 sur le PC » de
`docs/superpowers/specs/2026-12-04-vfx-design.md`.

- **Constat sur le PC** (SPLASHR-12, lu par Remote Control) : RTX 3080 10 Go, pilote 560.94 (CUDA 12.6) ; environnement
  `vision` (Python 3.13, torch 2.14 cu126, **transformers 5.26 qui contient SAM 3**) ; un essai SAM 3 préparé le 07/12 dans
  `SIMI/outils/sam3` (dépôt officiel, SAM 3.1) sans poids ; Simon pas connecté à Hugging Face sur le PC.
- **Choix** : SAM 3 par `transformers` dans `vision` (un seul Python, même cache hors ligne). Licence SAM de Meta lue :
  usage commercial permis (interdits : militaire, ITAR, armes).
- **Panneau** (`tools/vfx.js`) : champ « Que détourer ? » (mots gardés, Entrée lance), *Un seul / Tous*, ce que SAM 3
  cherchera (traduction `SIMINI.vfx.toPrompt` : lexique du motion design et de la mode, adjectif devant), bouton
  principal qui dit ce qu'il fait (« Détourer tous les « personne » »), ligne du moteur, bouton **Préparer SAM 3**
  (console `PREPARER_SAM3.bat`, configuration relue toutes les 3 s), « Voir les N planches » (dossier `ROTO`) ;
  `SIMINI.vfx.engineFields` ajoute `moteur`, `texte`, `tous` à `travail.json`. `config()` rend `sam3` et `preparer`.
- **Hôte** (`vfx.jsx`) : `inspect({ objet, parTexte })` ; `promptMode` (cadre, texte, rien) ; le masque l'emporte sur les
  mots ; sans masque `boite: null`, `remplacer.masque: null` ; `objectName(masque, mots)`.
- **Côté SIMI** (`vfx/`, sur le PC) : `roto_sam3.py`, `chaine_roto.py` (moteur, plusieurs objets), `lancer_roto.py`,
  `importer_vfx.jsx` (gérait déjà plusieurs caches ; ligne « Méthode » par objet, récapitulatif), `preparer_sam3.py` +
  `PREPARER_SAM3.bat`, `installer.ps1`, `essai_sam3.py` (cadre, milieu, texte) : commit local SIMI `852d99c` (25 tests Python
  verts ; suiveur SAM 3 essayé avec des poids aléatoires, mode texte jamais lancé faute de poids). Corrigé au passage :
  `etat.json` écrit en cp1252 sous Windows (accents abîmés dans le panneau), maintenant en UTF-8.
- Limites connues : en mode texte, un objet reconnu seulement au milieu du plan commence à sa première image (masque vide
  avant, signalé par la relecture) ; une relance qui trouve moins d'objets laisse les calques en trop dans `RUSH_`.
- Tests : `vfx-core` (mode, noms), `vfx-view` (mots, champs du moteur, configuration du PC, vue avec et sans SAM 3,
  préparation, plusieurs planches). `node tests/run.js` : 799 réussis, 0 échec.
- **Installé le jour même** : jeton refusé (collage dans la console), puis jeton publié par erreur dans la conversation
  (supprimé d'office par Hugging Face). Les 8 fichiers (`model.safetensors` 3,44 Go + config et tokenizer) téléchargés par
  Simon dans son Chrome, empreintes vérifiées, rangés dans `<vision>/modeles/sam3` (`ranger_sam3.py`, lu en premier par
  `roto_sam3`) ; `sam3.pret` écrit. SIMI : commits locaux `12cd261`, `ea40ed4` (39 tests Python).
- **Mesures** (ballon d'essai, 50 images, RTX 3080 ; SAM 2.1 base+ : 0,17 s/image, recouvrement 97,8 %, bord 2,58 / 4,99 px) :
  SAM 3 cadre 1re image 0,28 s, 98,6 %, 1,71 / 4,64 px ; cadre au milieu 0,28 s, 98,6 %, 1,67 / 2,21 px ; mot « ball »
  0,35 s, 98,4 %, 1,83 / 2,42 px. Le mot seul avalait une tache du fond à partir de l'image 33 : nettoyage `garder_suivi`
  (ne garde que les morceaux qui touchent le masque de l'image voisine).
- **Chaîne complète** (`lancer_roto.py`, 50 images ; SAM 2.1 remesuré au même calcul : 458 s, bord 1,16 / 1,89 px, 4 fautes
  corrigées puis 2e passage) : SAM 3 cadre 400 s, 1,09 / 1,70 px ; mot « ball » 375 s, 1,10 / 1,81 px ; aucune faute à
  corriger (le leurre n'est plus avalé). SAM ne prend que 21 à 25 s : le temps est dans ViTMatte et la relecture. Point
  faible commun : image 27, ViTMatte déborde sur le leurre sombre (~2 000 px). SIMI : commit local `1d09297`.
- **Reste** : un vrai rush en mode texte (plan Kiabi), accélérer ViTMatte, `TESTS-MANUELS.md` ›
  « VFX : SAM 3 ». Rien lancé dans After Effects.

### 2026-12-16 : `check_method`, la méthode contrôlée au lieu d'être relue (2.2.0, branche `claude/project-thread-lhj4zp`)

Demande de Simon : regarder comment s'est passé `KIABI_84_CDC-1`, être critique, et tout corriger pour un niveau pro, sans petite
erreur. Constat (journaux de SIMI et de l'app, 08/12) : après chaque retour, une règle de plus s'écrit en texte (consignes, `SKILL.md`,
fiche client), et la V1 suivante l'oublie encore (« plein de méthode pas appliquée » : bloc prix figé, solides, rush étiré à 150-200 %
avec mélange d'images, baseline ralentie ; le relecteur a trouvé son des rushs allumé, signature coupée, 16 s au lieu de 15). Une règle
qui se lit dans le projet doit être **vérifiée par un outil**, pas confiée à la mémoire de l'agent.
- **`host/tools/method.jsx`** (nouveau, lecture seule) : `readLayer` tire d'After une description simple de chaque calque (nature,
  source, étirement, mélange d'images, son, remappage, clés et expressions, erreurs d'expression, texte vide, parent animé, contenu
  d'une précomposition animé) ; `api._core.checkLayers(comp, calques, règles)` juge, pur. Relais `mcp.method`, outil MCP
  **`check_method`** (`host: 'method'`), ligne dans `INSTRUCTIONS` juste après celle de `scaleKeep` / `moveKeep`.
- Erreurs : `solid`, `stretch` (vidéo seulement : une image fixe peut être étirée), `frame-blending`, `client-asset-speed` (étirement ≠ 100
  ou remappage à une autre vitesse que ×1 ou 0 : l'image tenue est permise), `forbidden-layer`, `not-animated` (ni lui, ni un parent,
  ni sa précomposition sur un niveau), `rush-audio` (seulement si une voix ou une musique est posée), `expression-error`,
  `missing-footage`, `duration` (zone de travail, à une demi-image près). Avertissements : `voice-cut`, `text-empty`, `hidden-layer`
  (ni cache, ni repère, ni nul, ni son), `split-element` (même métrage bout à bout, à une image près). Informations :
  `outside-work-area`, `animated-absent`.
- Les règles propres au client sont des **motifs** passés par l'appel (`forbidden`, `clientAssets`, `animated`, `voice`), comparés au nom
  du calque et de sa source sans accents ni casse : ils vivent dans la section « Contrôles » de chaque fiche client de la bibliothèque
  de SIMI, que l'agent recopie dans l'appel.
- Faux After : `stretch`, `frameBlendingType` (énumération `FrameBlendingType`), `hasAudio`, `audioEnabled`, `timeRemapEnabled` et
  `property('ADBE Time Remapping')` (clés `opts.timeRemap`), `FootageItem.footageMissing`.
- Piège de test : un tableau passé par les tests (autre contexte vm) n'est pas `instanceof Array` dans le bac à sable ; `patterns` lit
  la longueur. Dans After, le JSON du pont donne des tableaux du même contexte : sans effet.
- Bornes : 3 000 propriétés lues par calque, 8 niveaux, 200 calques dans une précomposition. Angles morts : le contenu d'une
  précomposition n'est lu que pour « est-elle animée ? » ; le temps (rythme, trous entre les mouvements) reste à l'œil et au relecteur.
- Suite : 803 réussis, 0 échec. **Rien essayé dans After** (voir `TESTS-MANUELS.md`, « Contrôle de méthode »).
- **Même jour, d'après les journaux des deux projets (lus sur le PC)** : `diviser par zéro` est revenu 17 fois (8 dans
  `KIABI_84_CDC-03`, 9 dans `CDC-1`) malgré le rappel. `mcp.suspectConcats(code)` montre maintenant, avec l'erreur, les lignes où un
  texte est collé par « + » à une valeur qui peut être un tableau (`.value`, `valueAtTime(`, `.position`, `.scale`, `.color`,
  `sourceRectAtTime(`, `keyValue(`, `toComp(`…), sauf celles déjà converties (`toString(`, `String(`, `join(`), au plus 5 ;
  `INSTRUCTIONS` dit d'écrire `log('pos', p)`. Aussi relevé, hors de ce dépôt : liaison perdue à chaque relance d'After (trois
  cartes de reconnexion, 13 min), rendu par `run_extendscript` coupé à 300 s et `aerender` qui plante sur le PC (« connexion fermée
  par l'hôte distant ») : pistes ci-dessous.
- **Même jour, rendu** (Simon : « finalise tout ça en autonomie ») : `host/tools/render.jsx` (nouveau), relayé par `mcp.renderPrepare`
  et `mcp.renderRun`, outils MCP **`render_comp`** et **`render_status`**. `prepare` refuse un chemin relatif, un dossier absent, un
  fichier qui existe déjà (la réponse donne le nom libre suivant : `KIA_V01_9-16` → `KIA_V02_9-16`, `_V02` à la fin sinon) et un modèle de
  sortie inconnu (avec la liste) ; ajoute la comp à la file (zone de travail par défaut), relit le chemin que la file écrira (un modèle
  peut changer l'extension) et décoche le temps du rendu les autres éléments prêts. `run` lance la file, remet ces éléments, rend
  `ok` seulement si le statut est DONE et le fichier non vide. Côté service, `render_comp` rend la main dès la préparation ; le rendu
  tourne derrière (délai de 6 h) ; tant qu'il tourne, tout autre outil d'After répond « rendu en cours » tout de suite (au lieu d'un
  délai de 300 s), et `render_status { wait }` attend la fin jusqu'à 240 s. Faux After : `renderQueue` (éléments, modules de sortie,
  modèles, `RQItemStatus`, échecs simulés). Une seule ligne dans `INSTRUCTIONS` : rendu après accord, contrôle du fichier, jamais par
  `run_extendscript`. Suite : 810 réussis, 0 échec. **Rien essayé dans After** (`TESTS-MANUELS.md`, « Rendu »).

## Pistes

Idées notées, à trier. Ne pas implémenter sans besoin réel.

**Boîte à outils : idées proposées à Simon le 2026-10-07, pas retenues pour l'instant**
- Séquencer depuis la tête de lecture ; répartir la sélection sur une durée donnée.
- Null : un null par calque sélectionné ; nom choisi.
- Textes PSD : aussi dans les précompositions du PSD.
- Décliner : ranger les copies dans un dossier du projet, ou les ouvrir ; dupliquer aussi les précompos imbriquées.
- Copier des infos : timecode courant, nom et taille de la comp, noms des calques sélectionnés.

**Outils à venir**
- **Quick Tools** : curseurs d'influence du lissage de vitesse en entrée, en sortie,
  et les deux, avec un picto de keyframe avant chaque curseur qui applique la valeur
  au clic ; expression Elastic pilotée par un effet « Elastic Controller » (amplitude
  / 200, fréquence / 30, amortissement / 10, basée sur `velocityAtTime` à la dernière
  keyframe) ; alignement façon fenêtre Aligner.
- **Point d'ancrage** : carré 3 × 3, cases de 36 entièrement cliquables, pavé numérique 1–9.
- **Renommer** : rechercher / remplacer avec aperçu, `##` pour la numérotation.
- ~~Échelonner~~ et ~~Null de contrôle~~ : faits dans la Boîte à outils (1.3.0) ; reste un aperçu avant de séquencer, le choix du nom et de la couleur du null.
- **Nettoyer le projet** : métrages inutilisés, compos vides, solides en double, rangement par type.

**Unparent**
- Option « inclure les petits-enfants » pour aplatir toute une descendance.
- Sélectionner dans la timeline les enfants listés (double-clic sur une ligne).
- Nettoyage des balises orphelines (calques re-liés à la main avec une balise restante).
- Enfants animés : poser des keyframes compensées plutôt que la compensation à l'instant courant.
- Entrée (bouton principal) dans le registre de raccourcis `SIMING.keys`, comme les gestes de Quick Tools.
- Rafraîchissement automatique à la sélection (pas d'événement AE : à étudier côté CEP).
- Couleur d'étiquette du parent aussi sur les boutons « En attente dans le projet » (présente sur la maquette, pas encore codée).

**Libellés**
- Étiqueter aussi les éléments du panneau Projet (sources), en option.
- Réordonner les mots-clés (priorité) par glisser, comme la liste des outils.
- Restreindre un mot-clé à certaines natures (ex. « fond » seulement pour images, vidéos, solides).
- Partager les règles avec les collègues (copier / coller un texte, ou fichier).
- Sélectionner dans la timeline les calques d'un groupe du récapitulatif.

**Idées de Simon notées le 2026-10-06 (étude faite, pas encore demandées)**
- ~~Copier la frame courante dans le presse-papier~~ (fait, Boîte à outils 1.3.0). Restent pour la boîte d'outils rares : exporter la frame, copier timecode / infos de comp / noms de calques, médias manquants, polices, convertir expressions en keyframes, zone de travail.
- Retours Frame.io : d'abord vérifier le panneau Frame.io intégré d'AE ; sinon API v4 (OAuth Adobe, serveur local Node pour le retour), recherche de la vidéo par nom normalisé, mémoire compo ↔ vidéo dans le commentaire de comp, saut à la frame, cocher un retour. Limites : décalage de timecode et de cadence, versions, annotations dessinées.

**Rendu (vu dans KIABI_84, 14 et 15/12/2026)**
- Faits le 16/12 : `render_comp` / `render_status` (ci-dessus) et le relais de SIMI qui survit aux relances d'After (dépôt `simi-app`).
- Rendu par Media Encoder (`renderQueue.queueInAME`) : After resterait libre pendant le rendu. À essayer quand AME est installé sur les deux ordis.
- Contrôle du fichier rendu sans ffmpeg (images noires) : aujourd'hui l'agent le fait avec ffprobe.

**Hub et distribution**
- Vérification automatique des mises à jour dans le panneau.
- Réglages communs au hub, aux panneaux isolés et au service (un `localStorage` par extension, constaté le 2026-12-04) : les ranger dans un fichier de `<USER_DATA>/Simi-ni/`, comme `claude.json`.
- Publication automatisée des Releases avec `gh` (faite à la main pour la 2.1.0 : `gh release create`, compte `NomiSs-S`).
- Passage à UXP quand After Effects le permettra pleinement (seul `bridge.js` à refaire).

## Erreurs et pièges rencontrés

- **ScriptUI ne libère pas la place d'un élément masqué** (2026-10-05, AE récent) : `visible = false` + `preferredSize.height = 0` laisse un trou. Raison parmi d'autres du passage à CEP.
- **`ListItem.checked` n'est pas interactif dans AE** (2026-10-05) : la coche se dessine mais un clic ne la bascule pas.
- **Drapeaux d'arc SVG collés** (2026-10-05) : dans `a2.5 2.5 0 003.5 3.5`, les deux drapeaux et la coordonnée suivante sont collés ; un analyseur de tracés doit lire les drapeaux caractère par caractère.
- **Backticks dans un script passé à `node -e` entre guillemets doubles** (2026-10-05) : Bash les interprète ; passer par un fichier de script.
- **Commande Bash trop longue refusée** (2026-10-05) : au-delà d'environ 8 Ko ; gros fichiers avec l'outil Write.
- **`node --check` refuse `.jsx`** (2026-10-05) : vérifier la syntaxe avec `vm.Script` après retrait du BOM.
- **`assert.deepStrictEqual` échoue entre contextes vm** (2026-10-05) : autre `Object.prototype` ; utiliser `deepEqual`.
- **BOM à vérifier après réécriture** (2026-10-05) : l'outil Write n'écrit pas de BOM.
- **Nom de propriété qui écrase une méthode d'un faux** (2026-10-05) : dans les faux objets de test, ne pas nommer une méthode comme une propriété d'état du code testé.
- **Largeur minimale qui rogne** (2026-10-07) : `min-width` sur le conteneur d'un panneau CEP + `overflow: hidden` = contenu coupé à droite dès qu'on ancre le panneau plus étroit (le `MinSize` du manifeste n'est pas respecté à l'ancrage). Ne pas imposer de largeur : faire passer à la ligne.
- **Mot réservé d'ES3 comme nom de variable** (2026-10-07) : `var short` passe sous Node (tests verts) mais peut faire refuser tout le fichier par ExtendScript. Le test de syntaxe les refuse maintenant.
- **Barres obliques inverses dans un script Node écrit par heredoc** (2026-10-07) : dans un gabarit `` `…` ``, `\\d` devient `\d` puis `d` ; pour modifier du code qui contient des expressions régulières, passer par l'outil Edit.
- **Barre de valeur tassée** (2026-10-07) : `.s-bar` a `flex: 1` (pensé pour une rangée) ; seule dans une colonne flex, elle s'écrase à ~18 px. `.s-stack > .s-bar { flex: none; }`.
- **Fichiers « ._ » de macOS sur le disque exFAT** (2026-11-06) : chaque fichier écrit depuis le Mac sur KINGSTON reçoit un `._<nom>` ; `getFiles('*.jsx')` aurait évalué `._mcp.jsx`, et `add-bom.js` lui avait ajouté un BOM. Ignorés partout, retirés par `release.js`.
- **SVG à texte importé dans After Effects 2026** (2026-11-06) : plantage d'AE au rendu (moteur SVG, polices). Consigne ajoutée aux instructions MCP ; voir `NOTES-EXTENDSCRIPT.md`.
- **Extension reliée à un disque externe** (2026-11-06) : le lien de développement vers `/Volumes/EXT 11/…` est mort quand le disque a été renommé KINGSTON (et chaque éjection ou mise en veille le coupait) : SIMING « disparaissait » sur Mac. Sur Mac, installer par copie (`tools/dev-install.command`).
- **UPIA échoue sans session Creative Cloud et sort avec le code 0** (2026-11-09) : `status = -631` ; l'installeur croyait avoir réussi. Remplacé par l'extraction du `.zxp`. Voir `NOTES-EXTENDSCRIPT.md`, Installation.
- **`pgrep -f` pour savoir si une application tourne** (2026-10-12) : attrape tous les processus dont le chemin contient le nom (processus d'appoint dans le dossier de l'application) ; `pgrep -x` sur le nom exact du processus. Voir `NOTES-EXTENDSCRIPT.md`, Installation (macOS).

- **Ancre remise à l'échelle quand une précompo change de taille** (2026-11-10) : `sub.width = 400` (au lieu de
  1000) fait passer l'ancre des calques qui l'affichent de 500 à 200. Relever l'ancre avant, la reposer après.
- **Calque de forme d'un PSD importé à la taille du document** (2026-11-09) : After ne rogne pas un calque de
  remplissage + tracé vectoriel ; il le donne en 1920 × 1080 avec le tracé en masque. Voir `NOTES-EXTENDSCRIPT.md`.

## Questions ouvertes à vérifier dans After Effects

- `Layer.id` est-il stable après enregistrement et réouverture du projet ? (sinon la résolution par nom prend le relais)
- Couleur d'étiquette personnalisée : `getPrefAsString` lu en `BINARY` donne-t-il bien la couleur des Préférences › Étiquettes ? (sinon la carte montre la couleur par défaut d'AE)
- Quick Tools, `applyPreset` : applique-t-il bien au seul calque visé une fois la sélection réduite à lui ? Sinon l'effet se poserait sur d'autres calques.
- Quick Tools, `setTemporalEaseAtKey` : la longueur lue sur `keyInTemporalEase` suffit-elle partout (Position spatiale, Échelle, couleur) ?
- Quick Tools, `sourceRectAtTime` : boîte attendue sur un solide, une précomposition, un calque texte ? Calque 3D : rotation X/Y ignorée, à documenter si gênant.
- Quick Tools, `$.fileName` dans un outil chargé par `$.evalFile` : donne-t-il le chemin de `quicktools.jsx` (d'où celui du préréglage) ?
- Quick Tools, `setValueAtKey` sur une keyframe spatiale : conserve-t-il les tangentes manuelles ? (relues et reposées par précaution)
- ~~Hub et panneau isolé : partagent-ils le même `localStorage` (ordre des outils, raccourcis choisis) ?~~ Non : un `localStorage` par extension (macOS, 2026-12-04, voir `NOTES-EXTENDSCRIPT.md`). Un raccourci choisi dans le hub ne vaut pas dans un panneau isolé : piste ci-dessous.
- Libellés : `getPrefAsString('Label Preference Text Section 7', 'Label Text ID 2 # n')` donne-t-il le nom affiché dans AE (version française : « Rouge » ou « Red » ?), accents corrects ? Sinon les noms français par défaut s'affichent.
- Raccourcis combinés : `registerKeyEventsInterest` remplace-t-il la liste précédente à chaque appel ? Ctrl + Alt + 5 arrive-t-il au panneau (Windows AZERTY = AltGr) ? Les touches seules continuent-elles de marcher ? Une liste de plus de 500 frappes pendant la capture est-elle acceptée ?
- Geste en un clic : dans CEP, le relâchement au-dessus d'une couleur arrive-t-il bien à la case (pas de capture implicite du pointeur) ?
- Libellés : `layer.label` se change-t-il sur un calque verrouillé ? (sinon il est listé dans « Calques ignorés »)
- Libellés : natures des cas limites (séquence d'images, PSD / AI importés en métrage, fichier manquant, calque de modèle 3D, calque de données) ; `File.displayName` disponible sur la source ?
- Boîte à outils, frame : `saveFrameToPng` rend-il en pleine résolution ou à celle de la vue ? Synchrone ? Dépend-il de la préférence d'écriture de fichiers (et la clé `Pref_SCRIPTING_FILE_NETWORK_SECURITY` se lit-elle) ? `cep_node` est-il là avec `--enable-nodejs` (pas de fenêtre noire à la copie) ? Collage dans Slack, Photoshop, mail ; transparence ; chemin avec accents ou apostrophe.
- Boîte à outils, commandes de menu : noms exacts en français de « Reveal Layer Source in Project » et « Convert to Editable Text » (sinon : message « introuvable dans cette langue », et noter le libellé exact pour l'ajouter).
- Boîte à outils, séquencer : `comp.selectedLayers` est-il dans l'ordre des clics ou de la pile ? Keyframes recréées identiques (ease, tangentes, déplacement libre, couleur) ? Keyframes de Source Text ?
- Boîte à outils, null : un enfant à la position animée garde-t-il son animation quand on le relie (compensation d'AE) ? Fond et null commencent-ils bien à 0 ?
- Boîte à outils, ajouts : `comp.duplicate()` range-t-il la copie dans le même dossier ? Rogner : la commande native d'AE fait-elle bien avancer le timecode de départ (sinon s'aligner sur elle) ? Marqueurs de comp hors zone ? `setValuesAtTimes` sur Source Text et sur un tracé de masque ? `explorer.exe /select,` avec un chemin accentué ?
- Voir aussi la spec CEP § 13 (version AEFT minimale, UPIA, `requestOpenExtension`, thème, lecture de `tools.json`).
- Claude Code : ~~After Effects démarre-t-il seul l'extension invisible `com.siming.mcp` (`StartOn`) ?~~ Oui sur macOS, AE 26.2.1 (2026-11-06) ; Windows à vérifier. ~~`cep_node.require('http')` écoute-t-il bien ?~~ Oui (macOS, appels de Claude servis). `requestOpenExtension` la lance-t-il depuis le hub ? `event.data` des événements CEP : texte ou objet ?
- Import de SVG à texte dans AE 2026 : plantage aussi par Fichier › Importer (fenêtre d'options SVG) ? Avec une police non variable ? Sous Windows ?
- Claude Code : `navigator.clipboard.writeText` ou `execCommand('copy')` dans le panneau (Copier la commande) ? `e.line` d'une erreur dans le code de `run_extendscript` (ligne du code envoyé ?) ; une capture 4K passe-t-elle sous la limite d'image (réduction par canevas) ?

### 2026-12-28 : une copie de relecture rapide (`render_comp`, `draft`, 2.4.0, branche `claude/project-thread-u4sar8`)

- Pourquoi : sur `RADISSON_01`, un relecteur qui capture dans After prend 15 à 51 min, contre 3 à 6 min sur une vidéo rendue. Il lui faut donc une vidéo, sans payer un rendu complet.
- `draft: true` coupe le flou de mouvement et passe en demi-résolution, par les réglages de l'élément de la file (`setSetting`) : la comp de Simon ne change pas. Pas de demi-résolution si un côté devenait impair (le H.264 le refuse).
- Refusé hors de `00_DOCUMENTS` : un brouillon ne peut pas prendre la place d'un export. Il remplace la copie précédente sans rien mettre dans `avant`.
- Le guide d'Adobe ne donne ni les valeurs de « Motion Blur » ni celles de « Resolution » : l'outil essaie les formes connues, dit celles qu'After refuse (`draft.refused`) et rend quand même.
- 824 tests. **Pas essayé dans After** (des rendus de Simon tournaient) : le gain de temps n'est pas mesuré, voir `docs/TESTS-MANUELS.md`.

### 2026-12-28 : `render_comp` écrase au lieu de numéroter (2.3.0, branche `claude/project-thread-3dg8yc`)

- Demande de Simon : « je ne fonctionne pas en Vx, j'écrase la version précédente ». Annule le choix du 16/12 (un rendu n'écrase jamais), pris après `KIABI_84_CDC-03` où une V2 ratée avait remplacé la V1.
- La sécurité d'alors est gardée autrement : le rendu s'écrit sous un nom provisoire (`…_RENDU_EN_COURS.mp4`) et ne prend le sien qu'une fois fini et non vide. Un rendu raté est effacé, le fichier en place n'est pas touché.
- `overwrite: true` remplace et met l'export d'avant dans `<projet>/00_DOCUMENTS/IA/avant`, un seul par fichier. `redo: true` sert à refaire un rendu fini mais mauvais (images noires) : il est remplacé sans être gardé, sinon il chasserait de `avant` le dernier bon export. Sans l'un des deux, un fichier qui existe reste refusé : un master ne s'écrase pas par mégarde.
- Hors d'un projet de Simon (aucun `00_DOCUMENTS` au-dessus du fichier), `overwrite` remplace sans rien garder.
- Choix de Simon le 28/12 : garder seulement l'export d'avant. Pas essayé dans le vrai After : `File.rename` et `File.copy` y sont à vérifier (`docs/TESTS-MANUELS.md`).

### 2026-12-28 : l'avancement d'un rendu (2.3.1)

Simon croyait After Effects planté : il était figé par un rendu lancé par le Claude de SIMI, et `render_status` répondait « 0 octet »
du début à la fin.

- **Cause** : le `.mp4` demandé n'existe qu'à la fin. After écrit d'abord `<nom>.<numéro>.<numéro>.m4v` et `.aac` dans le même dossier
  (vu dans `RADISSON_01\05_EXPORTS` pendant un vrai rendu), puis les réunit.
- **`js/mcp/progress.js`** (nouveau) : additionne ces fichiers et compte les images dans le flux H.264 ou HEVC, en ne lisant que ce qui a été
  ajouté. `render_status` donne `bytesSoFar`, `framesDone`, `percent` et `remainingSeconds` (au rythme moyen depuis le début). Un fichier
  resté d'un rendu coupé est écarté par sa date. Autre format (`.mov`) : les octets seulement, sans pourcentage.
- `render_status { quiet: true }` : SIMI regarde toutes les quelques secondes sans remplir l'activité du panneau.
- **Vérifié** : comptage exact sur de vrais flux H.264 (4 tranches par image) et HEVC faits par ffmpeg. **À prouver dans After Effects** :
  le contenu de son `.m4v` (je n'ai lu que les noms et les tailles, pour ne pas toucher au rendu en cours). S'il ne se compte pas, il reste
  la durée et les octets.
- Depuis la 2.3.0, le rendu s'écrit sous `<nom>_RENDU_EN_COURS` : c'est ce nom que `progress.js` suit (`prepared.partial`), pas celui de l'export
  d'avant, resté en place.

### 2026-11-24 : l'import PSD ne bloque plus After sur une police absente

- Constat (répétition sur `CELIO_03_MIX_AND_MATCH`) : trois planches demandent la police `HelveticaNeue`, absente de ce PC. After a ouvert « Résoudre les polices » pendant la conversion des textes et n'a plus répondu à rien : l'import piloté par Claude est resté sans réponse (« The operation timed out »).
- Correction : `convertTextsIn` (Boîte à outils, utilisée par le bouton « Convertir les textes PSD » et par l'import PSD) coupe les boîtes d'After le temps de la conversion (`beginSuppressDialogs` / `endSuppressDialogs`, rétablies dans un `finally`) et rend les polices réellement absentes dans `fonts`. Le bouton l'écrit dans son état (« 1 police absente de cet ordinateur (HelveticaNeue) », avertissement) ; l'import ajoute une ligne par planche au compte rendu (« police absente de cet ordinateur, HelveticaNeue (After la remplace par sa police par défaut) »).
- Vérifié dans After 26.2.1 : `3.psd` puis `3.psd` + `1.psd` importés par `psdimport / import`, aucune boîte, la police signalée une fois, `HelveticaNeue-Bold` (installée) non signalée. 574 tests.
- Reste à décider avec Simon : remplacer d'office une police absente par une graisse installée (ici `HelveticaNeue` -> `HelveticaNeue-Roman`), ou laisser comme aujourd'hui (ses projets finis gardent `HelveticaNeue` remplacée). Non fait.
- Reste aussi : les outils MCP ne savent pas dire qu'After attend derrière une boîte de dialogue (même message qu'un After planté).

### 2026-11-24 : les gestes à l'usage, sur un film entier (répétition CELIO_03)

Un agent a animé un film de 10 s en ne passant que par SIMING. Tous les gestes ont marché (`psdimport`, `labels`, `animations`, `ease`, `elastic`, `sequence`, `background`, `capture_frame`). Ce qui a gêné, à reprendre un jour (rien n'est fait) :

- Chaque geste agit sur la composition active et sa sélection : il faut un appel de sélection avant chaque geste (dix appels pour cinq libellés). Un argument facultatif « composition » et « calques » sur `siming_tool` l'éviterait.
- `psdimport` ne signale pas les styles de calque perdus : un calque à effets (contour, ombre) sort nu, sans une ligne au compte rendu. Les groupes vides du PSD deviennent des compositions vides.
- `toolbox / sequence` déplace le calque entier : sa sortie recule aussi, il faut recouper. L'ordre retenu n'est pas dit dans la réponse.
- `quicktools / elastic` ne rend pas les réglages posés.
- `capture_frame` rend l'image dans la conversation, pas dans un fichier : pour une planche contact il faut passer par `comp.saveFrameToPng`.
- Un appel resté sans réponse (« The operation timed out ») ne dit pas si After a planté ou s'il attend derrière une boîte de dialogue.

### 2026-11-24 : l'Elastic de SIMING n'est pas celui que Simon utilise le plus

Mesuré dans ses projets (`E:\PERSO\SIMING_MAX\bibliotheque\mesures\elastic.py`) : deux expressions Elastic coexistent sous le même effet « Elastic Controller ».
- Celle que pose `quicktools / elastic` (amplitude / 200, fréquence / 30, amortissement / 10) : 682 propriétés dans 35 projets de 2026 ; la plus courante en 2025.
- Une variante (amplitude / 10 / 100, fréquence / 100, amortissement / 100, amortissement multiplié par 2·e) : 1 211 propriétés dans 20 projets de 2026, réglée à 100 / 100 / 100 sur 639 calques sur 713.

À trancher avec Simon dans sa session de peaufinage : laquelle l'outil doit poser. Rien n'est changé.
