# Animations : mesures des presets d'origine

Mesures faites le 2026-11-24 (nuit), sur des copies de projets de Simon, pour préparer le réglage des constantes marquées `PROVISOIRE` dans `extension/host/tools/animations.jsx`. **Rien n'est appliqué** : ce document propose, Simon décide.

Les courbes sont gardées en nombres dans `tests/fixtures/animations/<recette>.json` (aucun nom de client, de projet, de calque, aucun texte de projet).

## Ce qui est mesuré, ce qui ne l'est pas

| Recette | Preset d'origine | Mesuré | Écart max avec la formule provisoire |
|---|---|---|---|
| `popSoft` | NWX, 2 rebonds | oui | 25,4 % de la taille (image 2) |
| `popSoft-1` | YRH, 1 rebond | oui | 10,4 % (image 3) |
| `popSoft-out` | NWX en sortie (réglé à 0 rebond) | oui | 30,8 % (dernière image) |
| `bounceUp` | CIP | oui | 10,2 % de l'échelle (image 5) ; 110 % sur un mot de 5 lettres |
| `bounceDown` | PZB | oui | 10,2 % de l'échelle (image 6) ; 110 % sur un mot de 5 lettres |
| `popElastic` | WZI / BCO | **non** | After Effects bloqué avant (voir plus bas) |
| `bounce` | W4O | **non** | idem |
| `bounceTight` | 8PR | **non** | idem |
| `bounceSpin` | 4WS | **non** | idem |
| `grow` | PYJ | **non** | idem |

**Pourquoi pas tout** : à l'ouverture de la deuxième copie de projet, After Effects s'est figé sur sa fenêtre « Enregistrement automatique du projet » (l'enregistrement automatique de la première copie, dans le dossier d'essais) et n'a plus répondu, processeur à l'arrêt, pendant plus de vingt minutes. Consigne : ne pas insister. La méthode est prête pour finir (voir « Pour finir les mesures »).

## Méthode

**Vérification d'abord** sur le fondu NBO, dont on connaît la réponse : le décalage du sélecteur, relevé par `valueAtTime`, va de −100 à 100 en ligne droite, 10 par image, entre le point d'entrée et le marqueur (20 images). Juste.

**Pops** : la propriété Échelle du calque porte l'expression. À chaque image, `valueAtTime(t, false)` divisé par `valueAtTime(t, true)` donne le facteur (0 → 1, avec dépassement). Lecture directe, exacte.

**Rebonds de texte** : la méthode prévue (une lettre, `sourceRectAtTime`) **ne marche pas** : `sourceRectAtTime` rend la même boîte à tous les instants, il ne voit pas les animateurs de texte (essayé sur un calque d'origine de 22 lettres : boîte identique du début à la fin). À la place :

1. le calque d'origine est copié dans une composition d'essai de 400 × 400 (fond transparent), texte remplacé par « H » en 150 px, transformations du calque remises à zéro, effets autres que celui du preset retirés ;
2. trois copies : l'une où l'effet ne fait que l'échelle (Position du preset mise à 0), l'une où il ne fait que la position (Scale du preset mise à 100), et un mot de cinq lettres « HHHHH » (échelle seule) ;
3. chaque image est rendue en PNG (`saveFrameToPng`), puis lue par un petit script : l'aire des pixels de la lettre donne l'échelle (racine de l'aire / aire finale), le centre de gravité donne le décalage vertical. Pour les cinq lettres, chaque lettre est lue dans sa colonne.

Toutes les propriétés de la lettre suivent **une seule et même courbe** (la « quantité » : 1 au départ, 0 à la place normale, négative pendant le dépassement) : échelle = 1 − quantité, position = quantité × décalage de départ. Les deux mesures séparées le confirment : à chaque image, position et échelle donnent la même quantité à 0,1 % près.

**Limites**

- Rendu en pixels : précision d'environ 0,2 % sur l'échelle (bords adoucis, lettre de 112 px de haut).
- Pour les cinq lettres, une lettre qui dépasse de 11 % mord un peu sur la colonne de sa voisine : erreur de l'ordre de 0,5 %.
- Le décalage de position est relevé en proportion (1 = départ). En valeur absolue, After rend −37 px dans la composition d'essai pour un réglage de −100 : le point de l'effet semble lu relativement à la taille de la composition (400 / 1080). C'est sans effet sur la courbe ; le départ de ±100 px vient du réglage de l'effet.
- Les marqueurs d'origine ne tombent pas toujours pile sur une image (17,52 images pour NWX, 31,70 pour CIP) : `duree_images` garde la valeur exacte, la comparaison utilise `p = i / duree_images`.
- Un seul exemplaire mesuré par preset, aux réglages trouvés dans le projet (Delay 40, Frequency 100, Decay 50 pour CIP et PZB). L'effet d'un autre réglage (Frequency, Decay) n'est pas mesuré.
- La loi du chevauchement des lettres n'est vue que pour 5 lettres (voir Rebonds) : il faudrait un mot de 3 lettres pour trancher entre deux lois.

## Pop doux (NWX, YRH)

**La courbe** (durée 17,5 images à 25 i/s, du point d'entrée au marqueur) :

- 2 rebonds (NWX) : premier dépassement **1,195 à l'image 4**, creux 0,965 à l'image 8, petit dépassement 1,006 à l'image 12, posé (à 0,5 % près) dès l'image 14, exactement 1 au marqueur.
- 1 rebond (YRH) : dépassement **1,050 à l'image 6**, minuscule creux 0,999 aux images 14-15, posé à l'image 12.
- Sortie NWX : le preset est réglé à **0 rebond** dans les projets. Le calque reste à 1, puis rétrécit de plus en plus vite : 0,98 à 8 images après le marqueur, 0,87 à 12, 0,56 à 15, 0,34 à 16, **0 à l'image 17**, une image avant le point de sortie. Pas de rebond.

**Écart avec la formule provisoire** `1 − exp(−6p)·cos(π(nb + 0,5)p)` : 25,4 % (2 rebonds, image 2 : 0,69 au lieu de 0,94), 10,4 % (1 rebond, image 3), 30,8 % en sortie (la formule provisoire impose au moins 1 rebond, et finit à 0,31 au lieu de 0).

**Proposition** (ajustée sur les trois courbes, non appliquée) :

    f = 1 − exp(−7·p) · cos(2π · nb · p)

- `nb` = « Rebonds » de l'effet, **0 permis** (aujourd'hui la formule force `nb ≥ 1`) : avec 0, `f = 1 − exp(−7p)`, sans rebond.
- Écart restant : **0,09 %** (2 rebonds), **0,09 %** (1 rebond), **0,10 %** (sortie). Critère de la spec : 1 %.
- En sortie, l'original atteint 0 une image avant le point de sortie : la courbe colle si la durée de sortie compte une image de moins (`p = (point de sortie − 1 image − t) / (durée − 1 image)`). Sans ce décalage d'une image, l'écart en sortie atteint 32 % sur la toute dernière image. À juger : c'est un détail de la dernière image.
- La valeur d'origine du réglage « Rebonds » en sortie mériterait d'être 0 (c'est ce que Simon utilise en sortie), 2 en entrée.

## Rebonds de texte (CIP, PZB)

CIP (du bas) et PZB (du haut) donnent **la même courbe** une fois le temps ramené à la durée (CIP 31,7 images, PZB 38 images) ; seul le sens du décalage change.

**La courbe d'une lettre seule** (temps en part de la durée) :

- l'échelle passe 1 vers 0,27 de la durée ; **dépassement maximal 1,109** à 0,39 de la durée (image 15 sur 38, image 12 sur 32) ;
- creux 0,993 vers 0,83 de la durée ;
- posée exactement au marqueur ; un seul vrai rebond visible (dépassement puis léger creux).
- En position, pour un départ de 100 px : dépassement de 11 px, creux de 0,7 px.

**Plusieurs lettres** (mot de 5 lettres, réglage Delay 40) : chaque lettre part **0,08 × durée** après la précédente (3,06 images sur 38 ; 2,55 sur 31,7), et chaque lettre dure 0,68 × durée ; la dernière se pose au marqueur. Le dépassement de chaque lettre est le même (1,108 à 1,110).

**Écart avec la formule provisoire** `quantité = exp(−6q)·cos(7,5q)` :

- une lettre seule : **10,2 %** de l'échelle (image 5 ou 6 : la provisoire monte trop lentement), soit 10 px de position pour un départ de 100 px ; critère de la spec : 2 px ;
- cinq lettres, avec le « Délai » de Simi-ni à 50 : **110 %** (une lettre déjà entière dans l'original n'est pas encore apparue dans Simi-ni). Le sens du réglage diffère : dans l'original, Delay 40 donne des lettres **très rapprochées** (beaucoup de chevauchement) ; la provisoire, à 50, les espace d'un sixième de la durée chacune.

**Proposition** (non appliquée) :

    quantité = exp(−5,1·q) · cos(6,25·q)       (6,25 ≈ 2π : un cycle sur la durée de la lettre)

- Écart restant, une lettre : **0,53 %** (PZB) et **0,55 %** (CIP), soit environ 0,5 px pour 100 px : dans le critère. Avec les valeurs rondes `exp(−5q)·cos(2πq)` : 0,61 % et 0,63 %.
- Le petit reste vient de la fin : l'original se pose en douceur au marqueur, la formule laisse un saut de 0,6 % à `q = 1`. Une atténuation de fin à nous (par exemple multiplier par `1 − q⁶`) le ramène à 0,23 %, si Simon le juge utile.
- **Chevauchement** : avec la mécanique actuelle (`each = 1 / (1 + (n − 1)(1 − ov))`), la valeur qui colle pour 5 lettres est **ov = 0,882** (écart 0,6 à 0,7 % sur les cinq lettres). Mais deux lois donnent ce même résultat à 5 lettres et divergent ailleurs :
  - décalage d'une lettre = `Delay / 100 × durée / n` (40 → 0,08 pour 5 lettres) : le mot entier garde un chevauchement semblable quel que soit le nombre de lettres ;
  - décalage d'une lettre = `0,08 × durée`, fixe : un long mot n'aurait plus de temps pour chaque lettre.

  La première est la plus probable (seule possible pour un long texte : un des presets mesurés anime 22 lettres en 38 images). **À vérifier avec un mot de 3 lettres** avant de choisir. Si elle se confirme : décalage = `D × d / n`, durée d'une lettre = `D × (1 − d × (n − 1) / n)`, avec `d` = Délai / 100 ; valeur d'origine 40 (pas 50) pour coller aux presets de Simon.

## Pour finir les mesures

Hors dépôt, dans le dossier d'essais des presets de `SIMING_MAX` : les images rendues (`frames\`) et leurs fiches `*_info.txt`. Les projets à copier pour les presets manquants se retrouvent par le relevé (le plus récent qui porte le code). Pour chacun :

- 4WS, 8PR, W4O (rebonds de texte) : même méthode que CIP et PZB ; pour 4WS, une quatrième copie en « I » avec seulement la rotation : l'angle se lit par l'axe long de la lettre.
- PYJ (`grow`, moteur Révélé) : relever le décalage du sélecteur par `valueAtTime`, comme NBO ; lecture directe.
- WZI / BCO (`popElastic`) : lecture directe de l'échelle, comme NWX.
- Un mot de 3 lettres sur CIP ou PZB, pour la loi du chevauchement.
