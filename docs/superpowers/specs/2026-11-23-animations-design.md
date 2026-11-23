# Animations : les entrées et sorties de Simon, dans SIMING

Design du 23/11/2026. Statut : **principe validé par Simon ; première livraison = les bases** (« met les bases et je peaufinerais dans une session à part »).

## Pourquoi

Simon anime ses textes et ses calques avec les presets d'Animation Composer (Mister Horse) : dans ses 197 projets relevés, 74 presets différents, posés 7 394 fois. Dix d'entre eux font 84 % des poses.

Deux raisons de les avoir dans SIMING :

1. **Claude doit animer comme Simon.** Le premier test de la bibliothèque SIMING MAX est : Simon donne un projet avec ses assets, Claude importe dans After Effects et anime d'après le storyboard. Claude ne peut pas piloter le panneau d'Animation Composer. Il lui faut les mêmes mouvements, posables par script.
2. **Simon veut le contrôle complet** (« pour avoir full contrôle »), avec ses boutons à lui dans le panneau, sans dépendre d'un plugin tiers. Il reprend la main après Claude : ce que Claude pose doit être ce que Simon aurait posé.

## Ce que Simon a décidé

- Refaire ses presets Animation Composer à l'identique dans SIMING.
- Des boutons pour lui dans le panneau, pas seulement une commande pour Claude.
- Garder le système de marqueur : un marqueur sur le calque donne la fin de l'entrée ou le début de la sortie ; on le déplace pour changer la durée.
- **Un effet de réglages sur le calque**, comme « AC IN Controls » (« Je veux l'effet ») : les options se règlent dans la fenêtre Effets.
- La liste et les noms des animations (tableau plus bas), à une correction près signalée dans « Décisions prises par Claude ».
- **Claude pose les bases ; Simon peaufine dans une session à part.** Ce que « les bases » couvrent est dit plus bas.

## Buts

1. Un nouvel outil **Animations** dans SIMING : un clic pose une animation d'entrée ou de sortie sur les calques sélectionnés.
2. Neuf animations au départ, celles que Simon utilise le plus, réparties sur trois mécanismes.
3. Chaque animation bouge **comme l'original d'Animation Composer** (critère plus bas).
4. La durée se règle en déplaçant un marqueur de calque ; les options, dans un effet posé sur le calque.
5. Claude Code pose les mêmes animations par un geste MCP : même code, même résultat.
6. Le résultat sur le calque est court et lisible : Simon comprend ce qui est posé et peut le retirer d'un clic.

## Ce que l'outil ne fait pas

- Pas de catalogue avec aperçus animés ni de recherche : neuf boutons.
- Pas de conversion des presets Animation Composer déjà posés dans d'anciens projets. Les deux cohabitent sur un même calque sans se gêner.
- Pas d'animations personnalisées enregistrées par l'utilisateur.
- Pas de décalage entre calques : l'outil Séquencer de la Boîte à outils le fait déjà.
- Rien sur le son, les transitions entre planches ou la caméra.

## Ce qui serait un échec, même si « ça marche »

- **Du code de Mister Horse dans le dépôt.** SIMING est public sur GitHub et installé par des collègues. Les expressions d'Animation Composer ne sont ni copiées ni adaptées : le mouvement est réécrit, puis comparé à l'original.
- Un calque laissé avec une expression en erreur (marqueur supprimé, effet retiré ou renommé, calque renommé).
- Un calque non sélectionné modifié, ou des keyframes de l'utilisateur écrasées.
- Une animation qui exige qu'Animation Composer soit installé.
- Une publication sur GitHub (Release) sans l'accord explicite de Simon.

## Le terrain

Mesuré dans les 197 relevés de `E:\PERSO\SIMING_MAX\donnees\projets\` (un `.aep.json` par projet) :

- Un preset Animation Composer posé sur un calque, c'est : un animateur de texte ou une expression sur l'échelle ; une longue expression autonome (environ 2 000 caractères, elle n'appelle pas le plugin) ; un effet de réglages « AC IN [code] Controls » ; un marqueur de calque « TR In » (fin de l'entrée) ou « TR Out » (début de la sortie).
- L'entrée va du point d'entrée du calque au marqueur. La sortie va du marqueur au point de sortie du calque.
- 6 635 calques ont une entrée seule, 316 une entrée et une sortie, 107 une sortie seule.
- Les réglages sont rarement touchés : « Délai » et « Ordre inversé », jamais ; « Nombre de rebonds », 188 fois sur 715 poses du pop doux (mis à 1). Les valeurs de départ des lettres (position, approche) varient d'un projet à l'autre.
- **La durée est souvent changée** au marqueur. La valeur la plus fréquente de chaque preset figure dans le tableau.
- Les codes d'Animation Composer ont changé avec ses versions : LAW est l'ancien NBO, XAT l'ancien CIP, W4O l'ancien « rebond » simple, BCO l'ancien WZI, YRH l'ancien NWX. Mêmes valeurs, même mouvement.
- Essai du 23/11/2026 dans After Effects 26.2.1, sur une copie de projet : NBO refait avec deux images clés linéaires donne un **écart nul** sur 52 images. Les rebonds et les pops n'ont pas encore été mesurés.
- Les projets de Simon utilisent le moteur d'expressions JavaScript.

Dans SIMING (1.6.0) :

- Un outil = une entrée dans `extension/client/tools.json`, une vue `extension/client/tools/<id>.js`, un cœur `extension/host/tools/<id>.jsx` (voir `CLAUDE.md`, « Ajouter un outil »).
- Quick Tools pose déjà une expression pilotée par un pseudo-effet (« Elastic Controller »), livré en préréglage `extension/host/presets/ElasticController.ffx` et posé par `layer.applyPreset` : c'est le précédent direct.
- Un pseudo-effet ne se crée pas par script dans After Effects (`docs/NOTES-EXTENDSCRIPT.md`), mais un `.ffx` qui le contient s'applique partout. Le fichier `ElasticController.ffx` (3 146 octets) a une structure régulière et lisible : un bloc par curseur (nom, valeur par défaut, bornes).
- Les gestes offerts à Claude Code sont déclarés dans `SIMING.mcp.GESTURES` (`extension/client/js/mcp/protocol.js`).

## Les approches envisagées

1. **Recopier ce que pose Animation Composer** (ses expressions, son marqueur, son effet). Identique par construction. Écartée : ce code appartient à Mister Horse et SIMING est public ; il est illisible.
2. **Un préréglage `.ffx` complet par animation**, fabriqué à la main dans After Effects. Écartée : chaque animation demande une fabrication manuelle, le fichier est binaire, donc ni relisible ni testable, et ajouter une animation oblige à repasser par After.
3. **Des recettes et trois moteurs, écrits par nous** (retenue). Une animation est une recette : quel moteur, quelles valeurs de départ, quelle durée habituelle. Le script construit l'animateur, pose une expression courte, un marqueur et l'effet de réglages du moteur. Seul l'effet de réglages passe par un `.ffx`, un par moteur.

Simon a laissé le choix de la construction à Claude ; il a validé le principe (réécrire, trois moteurs, des recettes, le marqueur) le 23/11/2026.

## Comment ça marche

### Les neuf animations

| Bouton | Presets d'origine | Moteur | Départ | Durée habituelle (images à 25 i/s) |
|---|---|---|---|---|
| Fondu lettre à lettre | NBO, LAW ; V84 en sortie | Révélé | lettres à opacité 0 | 20 |
| Lettres qui grossissent | PYJ | Révélé | lettres à échelle 0, lissage haut −100 | 35 |
| Rebond | W4O | Rebond | lettres à échelle 0 | 32 |
| Rebond du bas | CIP, XAT | Rebond | lettres 100 px plus bas, échelle 0 | 32 |
| Rebond du haut | PZB | Rebond | lettres 100 px plus haut, échelle 0 | 32 |
| Rebond resserré | 8PR, U2T | Rebond | lettres à échelle 0, approche −26 | 70 |
| Rebond tournant | 4WS | Rebond | lettres 100 px plus bas, rotation 120°, échelle 0 | 32 |
| Pop élastique | BCO, WZI | Pop | calque à échelle 0, rebond élastique | 13 |
| Pop doux | NWX, YRH | Pop | calque à échelle 0, 2 rebonds (1 possible) | 18 |

Les valeurs de départ viennent des relevés (valeur la plus fréquente de chaque preset). Elles sont à confirmer par la mesure, animation par animation.

À une autre cadence que 25 i/s, la durée habituelle garde sa valeur en secondes.

### Les trois moteurs

- **Révélé** (texte) : un animateur de texte avec un sélecteur de plage, basé sur les caractères hors espaces, forme en rampe. Le décalage du sélecteur va de −100 à 100, linéairement, sur la durée de l'animation. Les lettres passent une à une de l'état de départ à leur état normal.
- **Rebond** (texte) : un animateur de texte avec un sélecteur par expression. Chaque lettre part de l'état de départ, dépasse son état normal et s'y stabilise ; les lettres partent l'une après l'autre, avec un chevauchement réglable (« Délai », 50 à l'origine).
- **Pop** (tout calque qui a une échelle) : une expression sur l'échelle qui multiplie la valeur existante. Le calque passe de l'échelle de départ à sa taille, avec un rebond élastique ou un dépassement doux à 1 ou 2 rebonds. Les keyframes d'échelle de l'utilisateur restent actives dessous.

Les formules de rebond sont les nôtres (oscillation amortie classique), ajustées pour coller aux courbes mesurées sur les originaux.

### Entrée et sortie

Un sélecteur **Entrée | Sortie** en haut de l'outil. Toute animation se pose dans les deux sens. Un calque porte au plus une entrée et une sortie SIMING. Poser une nouvelle entrée remplace l'ancienne ; idem pour la sortie.

La règle de la sortie, tirée de ce que fait Animation Composer dans les projets de Simon :

- **Chaque lettre, ou le calque, rejoue son entrée à l'envers**, du marqueur au point de sortie : de l'état normal vers l'état de départ. Pour le Pop, c'est exactement ce que fait l'original (NWX en sortie : même formule, temps inversé, rebonds compris).
- **Les lettres partent dans l'ordre de lecture**, la première d'abord, comme dans les sorties d'origine (V84, R4O : sélecteur de plage en mode Soustraire). Ce n'est donc pas le film de l'entrée passé à l'envers, où la dernière lettre partirait la première. « Ordre inversé » fait partir la dernière d'abord.

### Le marqueur

- À la pose, SIMING ajoute un marqueur de calque : pour une entrée, à `point d'entrée + durée` ; pour une sortie, à `point de sortie − durée`.
- Le marqueur porte un commentaire visible (`SIMING In`, `SIMING Out`) et, dans ses paramètres, ce qui le relie à l'animation : le sens et la recette. L'expression retrouve son marqueur par ces paramètres, pas par le commentaire : Simon peut renommer le marqueur sans rien casser.
- **Déplacer le marqueur change la durée.** Déplacer le calque ou ses points d'entrée et de sortie suit tout seul.
- Marqueur supprimé : le calque reste dans son état normal (texte visible, échelle de l'utilisateur), sans erreur d'expression. C'est le comportement d'Animation Composer.
- Marqueur placé avant le point d'entrée (entrée) ou après le point de sortie (sortie) : durée nulle, état normal.
- Si on repose une animation sur un calque qui a déjà un marqueur SIMING du même sens, **le marqueur garde sa place** : Simon ne perd pas la durée qu'il avait réglée.

### L'effet de réglages

Chaque animation posée ajoute au calque un effet, nommé `SIMING In · <nom de l'animation>` (ou `SIMING Out · …`), dont les curseurs se règlent et s'animent dans la fenêtre Effets :

| Moteur | Réglages de l'effet |
|---|---|
| Révélé | Ordre inversé |
| Rebond | Délai (50), Ordre inversé |
| Pop | Échelle de départ (0), Rebonds (2 ; ne sert qu'au Pop doux) |

- Les valeurs de départ des lettres (position, échelle, rotation, approche) ne sont pas dans l'effet : ce sont les propriétés de l'animateur de texte, déjà réglables dans la timeline.
- Il y a un pseudo-effet par moteur, livré en `.ffx` dans `extension/host/presets/` et posé comme Elastic Controller. SIMING le renomme après la pose.
- Les `.ffx` sont **fabriqués par un script du dépôt** (`tools/`), à partir d'une description lisible des curseurs, sur le modèle de `ElasticController.ffx`. Ils ne sont pas faits à la main.
- L'expression lit l'effet par son nom. Effet retiré ou renommé : l'expression reprend les valeurs d'origine, sans erreur.

### Ce que l'outil pose sur un calque

- Texte : un animateur nommé comme l'effet, avec son sélecteur et une expression courte.
- Pop : une expression sur l'échelle.
- L'effet de réglages et le marqueur.

Les expressions fonctionnent avec les deux moteurs d'expressions d'After Effects (JavaScript et ExtendScript hérité), ne citent aucun calque par son nom et ne lèvent jamais d'erreur : en cas de doute, elles rendent la valeur normale.

### Les calques refusés

Chaque calque refusé est compté et sa raison donnée dans la ligne de statut, comme dans Quick Tools :

- animation de texte sur un calque qui n'est pas du texte ;
- Pop sur un calque sans échelle (audio, caméra, lumière) ;
- Pop sur une échelle qui porte déjà une expression qui n'est pas de SIMING (Elastic, Animation Composer…) : on ne l'écrase pas ;
- calque verrouillé.

### Retirer

Le bouton **Retirer** enlève, sur les calques sélectionnés, tout ce que l'outil a posé : animateurs, expressions, effets de réglages et marqueurs SIMING, entrée et sortie. Rien d'autre.

### Dans le panneau

```
ANIMATIONS                      [ Entrée | Sortie ]

Texte
  [ Fondu lettre à lettre ]  [ Lettres qui grossissent ]
  [ Rebond ]  [ Rebond du bas ]  [ Rebond du haut ]
  [ Rebond resserré ]  [ Rebond tournant ]

Calque
  [ Pop élastique ]  [ Pop doux ]

Durée [ auto ]                                 [ × Retirer ]
```

**Durée** : vide = la durée habituelle de l'animation ; sinon un nombre d'images. Elle ne sert qu'à la création du marqueur.

C'est un outil de gestes rapides, au sens de la charte : pas de bouton principal, le dernier geste est cerclé de bleu et **Entrée** le rejoue sur la nouvelle sélection ; un clic = un seul Ctrl+Z ; la ligne de statut dit combien de calques ont été animés et combien ignorés. Les composants de `js/ui/` et les jetons de `charte.css` sont réutilisés.

### Pour Claude Code

Deux gestes ajoutés à `SIMING.mcp.GESTURES`, qui appellent les mêmes fonctions que les boutons :

- `animations / apply` : `{ recipe, direction: "in" | "out", frames? }`, sur les calques sélectionnés.
- `animations / remove` : `{}`.

## Le critère « comme l'original »

Pour chaque animation, on mesure l'original d'Animation Composer sur une copie d'un vrai projet (copie hors des dossiers de projet, jamais enregistrée), image par image, puis la version SIMING réglée à la même durée :

- **Révélé** : valeurs identiques (écart nul, comme à l'essai).
- **Pop** : écart d'échelle d'au plus 1 % de la taille du calque, à chaque image.
- **Rebond** : les deux calques superposés ne se distinguent pas ; écart de position d'au plus 2 px pour un texte de 100 px de haut, à chaque image.
- Et le jugement de Simon : les deux versions côte à côte dans une composition d'essai, il ne voit pas la différence.

Les originaux de référence : en entrée, le preset le plus récent de chaque ligne du tableau (NBO, PYJ, W4O, CIP, PZB, 8PR, 4WS, WZI, NWX). En sortie, seuls deux originaux existent dans les projets de Simon et servent de référence : V84 pour le fondu, NWX en sortie pour le Pop doux. Les autres sorties n'ont pas d'original : elles suivent la règle de la sortie et sont vérifiées par les tests et par l'œil de Simon.

Les courbes mesurées sont gardées dans les tests comme références. Elles ne contiennent que des nombres : aucun nom de client, aucun texte de projet, le dépôt étant public.

**Comment on s'y prend avec le code d'Animation Composer.** Le constructeur peut lire les expressions présentes dans les projets de Simon pour comprendre le comportement : quelles propriétés bougent, dans quel ordre, avec quelles options. Il n'en reprend ni le texte, ni la structure, ni les noms. Les constantes de nos formules (fréquence, amortissement, chevauchement des lettres) sont obtenues par ajustement sur les courbes mesurées, pas recopiées.

## Première livraison : les bases

Décision de Simon : Claude pose les bases, Simon peaufine dans une session à part.

**Dans les bases :**

- l'outil complet dans sa structure : les neuf boutons, Entrée / Sortie, Durée, Retirer, les deux gestes MCP ;
- les trois moteurs qui fonctionnent, le marqueur, l'effet de réglages par moteur et le script qui fabrique les `.ffx` ;
- le moteur Révélé au critère (il est déjà vérifié) ;
- les moteurs Rebond et Pop avec des formules **approchées** : le mouvement est le bon, les constantes ne sont pas encore ajustées sur les originaux ;
- les tests automatiques au vert, et un essai dans After Effects : chaque animation se pose, bouge, se retire, sans erreur d'expression.

**Laissé au peaufinage :**

- l'ajustement des rebonds et des pops sur les originaux mesurés, jusqu'au critère ;
- le rendu fin du panneau (icône, disposition en panneau étroit) ;
- les sorties qui n'ont pas d'original, à juger à l'œil ;
- le README, `docs/TESTS-MANUELS.md`, le numéro de version et la publication.

Tant que le peaufinage n'est pas fait, l'outil n'est pas publié.

## Contraintes

- Les règles de `CLAUDE.md` de SIMING : hôte en ES3, UTF-8 avec BOM, une action = un groupe d'annulation, API en JSON, logique en fonctions pures testées ; client sans framework ; textes en français, identifiants en anglais.
- `node tests/run.js` à `0 échoué(s)`.
- Jamais de boîte de dialogue dans un script.
- Aucun `.aep` de Simon modifié : les mesures et les essais se font sur des copies ou sur un projet d'essai créé pour l'occasion.
- Version visée à la publication : SIMING 1.7.0, outil Animations 1.0.0. `docs/SUIVI.md` et `docs/NOTES-EXTENDSCRIPT.md` sont tenus à jour dès les bases.
- Le travail est enregistré dans le dépôt local, sur la branche `animations`. Rien n'est poussé ni publié sans l'accord de Simon.

## Décisions prises par Claude (à corriger si besoin)

1. **Neuf boutons, pas dix.** « Rebond incliné », montré à Simon, n'existe pas : XAT est l'ancienne version de « Rebond du bas » (mêmes valeurs), et l'inclinaison vue sur un exemple venait d'un effet Transformation posé par Simon (14 calques sur 217).
2. **Les réglages de l'effet sont ceux du tableau**, pas la copie de ceux d'Animation Composer. « Position » et « Approche » restent des propriétés de l'animateur de texte.
3. **Les `.ffx` sont fabriqués par un script**, pas à la main. Le format des curseurs est connu par `ElasticController.ffx` ; celui des cases à cocher ne l'est pas encore. Si une case à cocher ne peut pas être fabriquée, « Ordre inversé » sera un curseur 0 / 1 dans les bases. Coût : un réglage moins propre, à refaire au peaufinage.
4. **Toute animation existe en entrée et en sortie**, alors que Simon n'utilise presque que le fondu en sortie. La règle de la sortie est tirée des sorties d'Animation Composer trouvées dans ses projets. Coût si c'est faux : une sortie de rebond qui oscille avant de disparaître peut déplaire ; elle se corrige recette par recette.
5. **Reposer une animation garde le marqueur en place** et remet l'effet à ses valeurs d'origine.
6. **« Retirer » enlève l'entrée et la sortie d'un coup.**
7. **L'outil est placé en cinquième position dans le rail, avant Claude**, pour ne pas décaler les raccourcis 1 à 4 de Simon. À remonter s'il le préfère.
8. **La durée habituelle est la valeur la plus fréquente de chaque preset dans les projets de Simon**, pas le défaut d'Animation Composer.
9. **Les constantes des formules sont ajustées sur des mesures, pas recopiées des expressions d'Animation Composer**, même si les lire est permis pour comprendre. Raison : le dépôt est public.

## Laissé au constructeur

- La forme exacte des formules de rebond et leurs constantes, tant que le critère est tenu au peaufinage.
- Le dessin de l'icône de l'outil et la disposition fine des boutons dans un panneau étroit, dans le respect de la charte.
- Le nom exact des paramètres rangés dans le marqueur et des pseudo-effets.
- La façon de mesurer l'écart du moteur Rebond (les valeurs par lettre ne se lisent pas directement par script) : comparaison d'images rendues ou calcul.
- Ce qu'il faut ajouter au faux After Effects des tests (`tests/fake-ae.js`) pour les animateurs de texte, les marqueurs de calque et les préréglages.
