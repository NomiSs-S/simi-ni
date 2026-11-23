# Animations (les bases) : plan de construction

> **Pour l'exécutant :** suivre superpowers:executing-plans, tâche par tâche. Les étapes sont des cases à cocher (`- [ ]`).

**But :** poser dans SIMING la structure complète de l'outil Animations (neuf recettes, trois moteurs, marqueur, effet de réglages, boutons, gestes MCP), avec des rebonds approchés ; l'ajustement fin est laissé à la session de peaufinage.

**Architecture :** un cœur hôte `animations.jsx` dont la logique (recettes, textes d'expression, courbes, temps du marqueur) est en fonctions pures testées sous Node ; une couche fine qui touche After Effects, vérifiée par un essai réel ; une vue `animations.js` sur le modèle de Quick Tools ; trois pseudo-effets `.ffx` fabriqués par `tools/make-ffx.js` à partir de la structure de `ElasticController.ffx`.

**Technique :** ExtendScript ES3 (hôte), JS natif (client), Node pour les tests et l'outillage, After Effects 26.2.1 pour l'essai réel (`AfterFX.exe -r`).

**Spec :** `docs/superpowers/specs/2026-11-23-animations-design.md`

## Contraintes globales

- Hôte : ES3 strict, UTF-8 **avec BOM**, une action = un groupe d'annulation (`SIMING.ae.undo`), API en JSON, jamais `===` entre deux calques.
- `node tests/run.js` doit afficher `0 échoué(s)`.
- Aucun code d'Animation Composer copié ou adapté ; constantes de rebond provisoires, les nôtres.
- Les expressions ne lèvent jamais d'erreur et marchent avec les deux moteurs d'expressions.
- Noms internes des pseudo-effets et de leurs curseurs en ASCII (l'encodage des noms dans un `.ffx` n'est pas vérifié).
- Branche locale `animations`. Rien n'est poussé. Pas de changement de version ni de README dans les bases.
- Aucun `.aep` de Simon ouvert : l'essai réel crée son propre projet, jamais enregistré.

## Points à surveiller à la relecture

1. Marqueur SIMING supprimé, ou placé hors du calque : l'expression doit rendre l'état normal sans erreur.
2. Effet de réglages retiré ou renommé à la main : l'expression doit garder les valeurs d'origine.
3. Calque portant une entrée **et** une sortie : les deux animateurs, effets et marqueurs ne doivent pas se confondre ; « Retirer » enlève tout.
4. Échelle 3D, ou échelle portant déjà des keyframes : le Pop multiplie, il n'écrase pas.
5. Texte d'une seule lettre, ou vide : pas de division par zéro dans le moteur Rebond.

---

### Tâche 1 : fabriquer les pseudo-effets (`.ffx`)

**Fichiers :** créer `tools/make-ffx.js`, `tests/make-ffx.test.js`, `extension/host/presets/SimingReveal.ffx`, `SimingBounce.ffx`, `SimingPop.ffx` ; modifier `tests/run.js`.

**Interfaces — produit :**
- `buildFfx(template: Buffer, def: { matchName, name, params: [{ name, value, sliderMax, validMax }] }) -> Buffer`
- `DEFS` : `reveal` (`Pseudo/SIMING Reveal`, « SIMING Reveal », `Ordre inverse` 0 / max 1), `bounce` (`Pseudo/SIMING Bounce`, « SIMING Bounce », `Delai` 50 / max 100, `Ordre inverse` 0 / max 1), `pop` (`Pseudo/SIMING Pop`, « SIMING Pop », `Echelle de depart` 0 / max 100, `Rebonds` 2 / max 4).

- [ ] Test : `buildFfx(elastic, { matchName: 'Pseudo/MDS Elastic Controller', name: 'Elastic Controller', params: Amplitude 20, Frequency 40, Decay 60, tous max 100 / 10000 })` rend exactement les 2 612 premiers octets de `ElasticController.ffx`.
- [ ] Test : `buildFfx(elastic, DEFS.bounce)` : taille RIFX cohérente (`4 + 4 + taille = longueur`), contient `Pseudo/SIMING Bounce-0002`, deux blocs `pard` de curseur, valeur par défaut 50 en double dans le premier `cdat` de curseur.
- [ ] Voir les tests échouer, écrire `buildFfx` (lecture de l'arbre RIFX, clonage d'un curseur, écriture), les voir passer.
- [ ] Générer les trois fichiers (`node tools/make-ffx.js`), test : chaque fichier présent est identique à ce que rend `buildFfx`.
- [ ] Commit.

### Tâche 2 : le cœur pur (recettes, temps, expressions)

**Fichiers :** créer `extension/host/tools/animations.jsx`, `tests/animations-core.test.js` ; modifier `tests/run.js`.

**Interfaces — produit (`api._core`) :**
- `RECIPES` : objet par identifiant `fade, grow, bounce, bounceUp, bounceDown, bounceTight, bounceSpin, popElastic, popSoft`, chacun `{ name, engine: 'reveal' | 'bounce' | 'pop', frames, start: { opacity?, scale?, position?, rotation?, tracking?, easeHigh? }, curve?: 'elastic' | 'soft' }` (valeurs du tableau de la spec).
- `defaultSeconds(recipeId, frames|null) -> Number` (durée habituelle à 25 i/s, en secondes).
- `markerTime(direction, inPoint, outPoint, seconds) -> Number`.
- `effectName(direction, recipeId) -> String` : `SIMING In · <nom>` / `SIMING Out · <nom>`.
- `progressSource(direction) -> String`, `revealOffsetSource(...)`, `bounceAmountSource(...)`, `popScaleSource(...)` : textes d'expression.
- `isOurs(expression) -> Boolean` (marque `// SIMING Animations`).

- [ ] Tests des recettes (neuf, moteurs et durées de la spec), de `defaultSeconds`, de `markerTime` (entrée, sortie, bornes), de `effectName`.
- [ ] Tests des expressions **en les exécutant** dans un bac à sable `vm` avec un faux `thisLayer` / `time` / `effect` / `textIndex` / `textTotal` / `value` :
  - Révélé entrée : −100 au point d'entrée, 100 au marqueur, 0 au milieu ; sans marqueur : 100 ; sortie : mode Soustraire et 100 − 200·p ; « Ordre inverse » échange les deux familles.
  - Rebond : lettre 1 à 100 % au départ, toutes à 0 à la fin, passage par une valeur négative (dépassement) ; une seule lettre : pas de `NaN` ; sans marqueur : 0.
  - Pop : facteur égal à l'échelle de départ au début, 1 à la fin, dépassement au-dessus de 1 ; échelle 3D gardée à trois valeurs ; effet absent : valeurs d'origine.
- [ ] Voir échouer, écrire, voir passer. Commit.

### Tâche 3 : poser et retirer dans After Effects

**Fichiers :** modifier `extension/host/tools/animations.jsx` ; créer `tests/animations-api.test.js` ; modifier `tests/run.js`, au besoin `tests/fake-ae.js`.

**Interfaces — produit (API de l'outil `animations`) :**
- `init() -> { report: null, status }`
- `apply({ recipe, direction: 'in' | 'out', frames? }) -> { report: { done, skipped[] }, status }`
- `remove({}) -> idem`

- [ ] Tests d'API sur le faux After Effects : sans composition → erreur ; sans sélection → avertissement ; recette inconnue → avertissement ; recette de texte sur un calque non texte → ignoré avec sa raison ; calque verrouillé → ignoré.
- [ ] Écrire `apply` / `remove` : animateur de texte (sélecteur de plage ou par expression), expression d'échelle, effet (préréglage puis renommage), marqueur avec paramètres (`simingAnim`, `simingRecipe`), remplacement d'une animation du même sens en gardant le marqueur, refus d'une échelle portant une expression étrangère.
- [ ] `node tests/run.js` vert. Commit.

### Tâche 4 : la vue et les gestes pour Claude Code

**Fichiers :** créer `extension/client/tools/animations.js`, `tests/animations-view.test.js` ; modifier `extension/client/tools.json` (outil `animations`, avant `claude`), `extension/client/js/mcp/protocol.js` (`GESTURES.animations`), `tests/run.js`, et les tests existants qui comptent les outils.

- [ ] Tests de vue (jsdom, sur le modèle de `quicktools-view.test.js`) : neuf boutons de recette, sélecteur Entrée / Sortie, champ Durée, bouton Retirer ; un clic appelle `apply` avec la recette, le sens et la durée ; le dernier geste porte `is-last`.
- [ ] Test de protocole : le catalogue des gestes contient `animations / apply` et `animations / remove`.
- [ ] Écrire la vue, brancher, tout au vert. Commit.

### Tâche 5 : l'essai réel et la trace

**Fichiers :** modifier `docs/SUIVI.md`, `docs/NOTES-EXTENDSCRIPT.md`.

- [ ] Script d'essai lancé par `AfterFX.exe -r` : charge `host/siming.jsx`, crée un projet d'essai (un texte, une forme), pose chaque recette en entrée puis en sortie, vérifie pour chaque propriété pilotée `expressionError === ''`, relève les valeurs au début, au milieu et à la fin, vérifie les curseurs de l'effet, retire, vérifie que le calque est revenu à son état ; ferme sans enregistrer.
- [ ] Corriger ce que l'essai révèle (avec un test qui échoue d'abord quand c'est possible sous Node).
- [ ] Noter dans `SUIVI.md` ce qui est fait, ce qui est approché, ce qui reste au peaufinage ; dans `NOTES-EXTENDSCRIPT.md` les pièges rencontrés. Commit.
