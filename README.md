# Simi-ni

Outils pour Adobe After Effects, réunis dans un panneau : un rail d'outils, une
vue par outil, une ligne de statut commune. Chaque outil peut aussi s'ouvrir seul
dans son propre panneau.

> Version 2.3.1 : extension CEP pour After Effects 2024 et plus (Windows, macOS).
> Simi-ni s'appelait **SIMING** jusqu'à la 1.7.0 : l'installeur retire l'ancienne extension et Simi-ni reprend
> ses réglages au premier lancement (`docs/INSTALLATION.md`).

| Outil | Version | Rôle |
|---|---|---|
| Quick Tools | 1.1.0 | Lisser les keyframes, expression Elastic, point d'ancrage, aligner et répartir (sur la partie visible, masques compris) |
| Boîte à outils | 1.2.0 | Frame (copier, exporter), séquencer, null relié, fond, formats et déclinaisons, zone de travail, source, textes PSD, importer les PSD, expressions en keyframes |
| Unparent | 2.0.0 | Détacher temporairement les enfants d'un calque, puis les rattacher |
| Libellés | 1.1.0 | Poser les couleurs d'étiquette d'après la nature et le nom des calques |
| Claude | 1.0.0 | Discuter avec Claude dans le hub : il voit la comp et la sélection, agit dans After Effects, pose ses questions, refait un geste observé |

Et, en option, **Claude Code** dans un terminal : Claude lit le projet et agit dans After Effects (voir plus bas).

Quick Tools est le premier outil du rail (touche 1) et celui qui s'ouvre la première fois.
Le panneau se range même très étroit : ce qui ne tient plus côte à côte passe à la ligne.

## Installation

Télécharger l'installeur (Windows `Simi-ni-Installer-Windows.bat`, macOS
`Simi-ni-Installer-macOS.zip` qui contient `Simi-ni-Installer.command`), fermer After
Effects, double-cliquer. L'installeur propose la dernière version (ou une autre)
et l'installe. Pour mettre à jour : même geste. Détail : `docs/INSTALLATION.md`.

Ensuite : After Effects › Fenêtre › Extensions › **Simi-ni**.

## Unparent : principe

1. Sélectionner le parent dans la timeline, puis cliquer sur la **carte Parent**.
2. Le **gros bouton** détache tous les enfants, puis devient « Rattacher ».
3. **Clic sur une ligne** : détache ou rattache cet enfant seul.
4. **Filtre** Tous / Liés / Détachés ; **bandeau orange** tant qu'un enfant est détaché.
5. **En attente dans le projet** : les autres parents dont des enfants sont encore détachés.

Les enfants gardent leur position apparente ; chaque action s'annule d'un seul
Ctrl+Z. Un enfant détaché garde une balise `[UP|<id>|<nom du parent>]` en fin de
commentaire de calque : c'est sa mémoire, elle survit au redémarrage d'After
Effects et disparaît au rattachement. Ne pas la modifier à la main.

Limites : la compensation se fait à l'instant courant (un enfant animé peut sauter
sur d'autres images, comme dans AE) ; calques verrouillés ignorés et signalés ;
seuls les enfants directs sont traités.

## Quick Tools : principe

Quatre gestes sur la sélection de la timeline, un clic chacun, un Ctrl+Z chacun :

1. **Lissage de vitesse** : règle l'influence (Entrée, Sortie, Les deux), puis clique le
   picto de keyframe de la ligne ou relâche la barre : les keyframes sélectionnées passent en Bézier,
   vitesse 0, influence voulue sur ce côté. Entrée = le départ du mouvement (côté sortant
   de la keyframe), Sortie = son arrivée. La barre va de 5 en 5 (glisser, molette, flèches),
   à l'unité avec Maj ; double-clic : saisir une valeur exacte.
2. **Elastic** : « Appliquer Elastic » pose l'expression de rebond et l'effet « Elastic
   Controller » (Amplitude 20, Frequency 40, Decay 60, à régler dans le panneau Effets)
   sur les propriétés animées sélectionnées ; la croix les enlève.
3. **Point d'ancrage** : une case du carré 3 × 3 (ou 1 à 9 au pavé numérique) place
   l'ancrage des calques sélectionnés sur leur boîte visible, position compensée : rien
   ne bouge, à aucune image. Les keyframes d'ancrage et de position existantes sont
   décalées, aucune n'est créée.
4. **Aligner et répartir** : comme la fenêtre Aligner d'After Effects, par rapport à la
   sélection ou à la composition, sur les bords visibles (rotation, échelle et parents
   pris en compte). Un seul calque sélectionné : toujours sur la composition.

Les boutons portent le verbe seul : la sélection n'est connue qu'au clic, la ligne de
statut dit ensuite combien d'éléments ont été traités. Le dernier geste est cerclé de bleu :
**Entrée** le rejoue sur la nouvelle sélection.

## Boîte à outils : principe

Des gestes moins fréquents, un clic et un Ctrl+Z chacun ; comme Quick Tools, le dernier geste
est cerclé de bleu et **Entrée** le rejoue.

1. **Frame** : l'image de la tête de lecture est rendue et **copiée** dans le presse-papier, prête à
   coller (Slack, mail, Photoshop), ou **exportée en PNG** à côté du projet, dans le dossier
   `Frames` (`Pub_00125.png` ; Alt + clic : et la montrer dans l'Explorateur / le Finder). After
   Effects doit autoriser les scripts à écrire des fichiers (Préférences › Scripts et expressions) ;
   le panneau le rappelle si besoin.
2. **Séquencer** : un picto par mode (Cascade, Inverse, Aléatoire), **Écart** (images entre deux
   départs), **Paquets** (combien partent ensemble), puis un seul bouton : les keyframes
   sélectionnées s'il y en a, sinon les calques. Le plus tôt reste en place. Les keyframes gardent
   leur ease, leurs tangentes et restent sélectionnées (on peut relancer).
3. **Null relié** : au centre des calques sélectionnés, juste au-dessus d'eux, relié à eux (la
   hiérarchie existante est gardée). **Fond** : calque de forme tout en bas, toujours à la taille de
   la compo ; sa couleur se choisit dans la pastille (Alt + clic : couleur de fond de la compo).
4. **Format de la compo** : 16:9, 4:5, 1:1, 9:16. Le plus petit côté est gardé (1920 × 1080 →
   1080 × 1920), le contenu reste centré, keyframes comprises. Le format en cours est allumé.
   **Décliner** crée une copie de la compo dans chacun des autres formats (`Pub 9x16`…), l'original
   ne change pas ; Alt + clic sur un format : une seule copie, dans ce format.
5. **Zone de travail** : la caler **sur la sélection**, **rogner la durée** de la compo à la zone de
   travail (comme la commande d'AE : le timecode de départ suit), ou **recadrer l'image** de la
   compo sur les calques sélectionnés (largeur et hauteur, rien ne bouge à l'image).
6. **Afficher la source dans le Projet** (Alt + clic : son fichier dans l'Explorateur / le Finder),
   **Convertir les textes PSD** en texte modifiable (sélection, sinon toute la compo) et
   **Convertir les expressions en keyframes** (une par image, expression désactivée, son texte gardé).
7. **Importer les PSD** : ouvre la liste des `.psd` de `02_RESSOURCES/02_ASSET` (cherché depuis le dossier du
   projet en remontant, à chaque ouverture de la liste ; un clic sur la carte du dossier pour en choisir un autre, qui est alors gardé) **et de ses sous-dossiers** (jusqu'à 4 niveaux ;
   plusieurs vidéos, plusieurs versions) : sans sous-dossier la liste est plate, sinon chaque dossier a son intitulé
   (le chemin relatif, non cochable) au-dessus de ses PSD. Ceux déjà importés
   sont décochés. Un clic sur « Importer N PSD » : chaque PSD devient une composition (calques
   rognés) rangée dans `02_ASSET` du panneau Projet, **dans le sous-dossier qui reproduit celui du PSD**
   (`02_ASSET/VIDEO_A/VERSION_2`, créé au besoin, réutilisé s'il existe), ses **textes** sont convertis en texte
   modifiable, ses **formes** recréées en calques de forme, ses calques reçoivent leur **libellé** (règles de
   l'outil Libellés), chaque **précompo** (groupe Photoshop) est recadrée sur son contenu (styles compris, sans
   que rien ne bouge dans la planche), et pour finir le **point d'ancrage** de chaque calque est centré sur son contenu (rien ne
   bouge à l'écran ; calques verrouillés laissés). La carte du dossier, en haut de la liste, montre le dossier lu (ou, sans dossier, pourquoi) :
   un clic ouvre l'Explorateur (le Finder sur Mac) sur ce dossier pour en choisir un autre. La case « Tous les PSD » coche ou décoche tout et donne le compte. Un seul Ctrl+Z défait le lot ; la ligne de statut dit combien de PSD, de
   textes et de formes (« 3 PSD importés · 12 textes · 8 formes », un compte à zéro n'y figure pas) et, s'il y a lieu, ce qui a échoué
   (« 1 PSD illisible », « 2 formes en erreur », « 1 avertissement »). La fenêtre « Éléments ignorés » s'ouvre alors et donne la raison, PSD par PSD,
   calque par calque. Seul un PSD qu'After Effects refuse d'importer est « illisible » (et retiré du projet) ; un PSD que Simi-ni ne sait pas
   lire (PSB renommé, fichier abîmé) est importé quand même, sans ses formes, avec un avertissement ; une étape qui échoue sur une compo
   (visualiseur verrouillé…) est sautée pour elle, les autres se font.
   L'icône Réglages en haut de la liste ouvre **Réglages › Import PSD** (voir plus bas) : le dossier des PSD, le
   chutier de dépose et chaque étape (textes, formes, libellés, recadrage des précompos, ancres) s'y règlent.
   Une étape décochée n'est pas faite ; sans l'étape des formes, les PSD ne sont même pas lus (ni leurs calques texte : toutes les couches PSD sont alors essayées pour la conversion des textes).

Formes recréées : rectangles (tournés ou arrondis à rayons égaux ; à coins inégaux, en tracé à
l'identique), ellipses et autres formes vectorielles (en tracés), avec remplissage uni ou **dégradé
linéaire à deux couleurs** (posé avec l'effet Dégradé d'After Effects : le lissage de Photoshop aux
extrémités est la seule différence, de l'ordre d'une dizaine de niveaux sur 255) et contour centré. Les **styles de
calque** (ombre, lueur, biseautage, satin, incrustations, contour…) ne sont pas recréés : After Effects
les a déjà importés avec le PSD, modifiables, et Simi-ni les **copie tels quels** du calque PSD sur la forme
(Copier puis Coller : le presse-papiers est écrasé). Remplissage et contour de la forme sont alors à 100 %,
l'opacité du fond de Photoshop étant dans les options de fusion copiées ; sans style, c'est l'opacité du
fond qui s'applique au remplissage et au contour. Un calque de pixels d'une seule couleur, opaque sur toute sa
boîte (le fond d'une planche), devient lui aussi un rectangle plein. Tout ce qui ne peut pas être recréé fidèlement **reste un calque
PSD**, tel qu'After Effects l'a importé, sans message : dégradés radial, angulaire…, à trois couleurs ou plus,
transparents, décalés, mis à l'échelle ou non alignés sur le calque, ou avec un contour, motifs, contours intérieurs
ou extérieurs, contours en pointillés ou aux extrémités et jonctions non standard, plusieurs tracés avec un
contour ou une rotation, soustraction ou intersection de formes, calques détourés ou masqués (ou servant de
base à un détourage), masque vectoriel inversé ou désactivé.
Un rectangle ou une ellipse retouchés point par point dans Photoshop sont recréés en tracé, à
l'identique. After Effects importe un calque de forme à la taille du document (son tracé en masque) :
c'est prévu. S'il l'importe à une autre taille encore (styles fusionnés dans les pixels), la forme n'est pas posée et le statut compte une « forme en erreur ». Les PSD 16 et
32 bits sont importés, mais leurs formes ne sont pas lues (aucune forme dans le statut).

Alt + clic donne la variante d'un geste ; Entrée rejoue la variante choisie.

Pour Claude Code, la Boîte à outils a deux gestes de plus, sans bouton dans le panneau (`simini_tool`) :
`scaleKeep` multiplie l'échelle d'un calque et chacune de ses keyframes (l'animation garde sa forme),
`moveKeep` déplace des calques, keyframes comprises, de `dx` / `dy` ou jusqu'à un bord donné (`edges`, boîte mesurée à `time` :
la tête de lecture par défaut ; avec `compId`, `time` est obligatoire).
Ils acceptent `compId` et `layerIds` (sans eux : la comp active et la sélection), comme `nullFor`
(`compId`, `layerIds`) ; `duplicateFormats` accepte `compId`. Sur une comp qui existe déjà sous le nom
voulu, `duplicateFormats` refuse : seuls les boutons Décliner du panneau passent outre.

## Libellés : principe

Rien n'est automatique : l'outil propose, tu corriges, il pose.

1. **Sélection** ou **Composition**, puis clic sur la **carte** : chaque calque reçoit une
   couleur proposée.
2. Le **récapitulatif** groupe les calques par règle (À changer / Tous). **Appuie** sur une
   ligne : les couleurs s'ouvrent, glisse sur l'une d'elles et **relâche** (un seul geste) ; ou
   clique, puis clique la couleur. « Ne pas changer » écarte le calque. Clic sur la pastille d'un
   groupe : change la règle elle-même (gardée pour la suite) et relance l'analyse.
   **Plusieurs calques à la fois** : Ctrl + clic (ajouter / retirer), Maj + clic (plage), clic
   sur le nom d'un groupe (tout le groupe) ; appuyer sur une ligne sélectionnée colore toute la
   sélection. Échap désélectionne.
3. Le **bouton bleu** (« Appliquer 12 libellés », ou Entrée) pose les étiquettes : un seul Ctrl+Z.

Onglet **Règles** :
- **Mots-clés**, prioritaires, le premier de la liste gagne : mots entiers séparés par des
  virgules, cherchés dans le nom du calque, de sa source, de son fichier et des dossiers du
  projet qui la contiennent (majuscules, accents et pluriel ignorés). « logo » trouve
  `LOGO_client.png`, `logoClient` ou le dossier `Logos`, pas `logotype`. Une astérisque
  finale demande le mot seul : « fond* » trouve `Fond`, pas `fond_txt`. « .ai » vise
  l'extension du fichier. Un calque texte ne compte que par un nom donné à la main. La
  poignée de chaque ligne (glisser, ou ↑ ↓ au clavier) change l'ordre, donc la priorité.
- **Par nature** : Texte, Forme, Vidéo, Image, Son, Solide, Nul, Réglage, Précompo, Caméra,
  Lumière, Autre ; chacune une étiquette ou « Ne pas changer ».

Par défaut : logo vert, fond / bg / background / arrière-plan rouge ; texte jaune, forme bleue,
vidéo fuchsia, image orange, solide et nul rouges. Couleurs et noms sont ceux des
Préférences › Étiquettes d'After Effects : les 16 étiquettes d'AE, pas de couleur libre.
Raccourcis réglables : Appliquer (Entrée), Analyser, Analyser et appliquer.

## Claude Code : principe

Simi-ni peut laisser [Claude Code](https://claude.com/claude-code) agir dans After Effects :
« anime le titre de la comp active », « range les calques par nature », « crée les déclinaisons
9:16 et ajuste les textes qui sortent du cadre »…

1. Réglages › **Claude** › **Activé** (éteint par défaut).
2. **Copier la commande**, la coller une fois dans un terminal (Claude Code doit être installé),
   puis relancer Claude Code.
3. Demander à Claude ce qu'on veut faire dans After Effects.

Ce que Claude peut faire (outils MCP du serveur `simini`) :

| Outil | Rôle |
|---|---|
| `get_project` | éléments du projet, comp active, sélection du panneau Projet |
| `get_comp` | calques d'une comp (nature, parent, temps, transformation, effets, animations, expressions) et sélection |
| `get_properties` | arbre des propriétés d'un calque : matchNames, valeurs, keyframes, expressions |
| `run_extendscript` | exécuter du code ExtendScript : tout ce qu'un script peut faire |
| `capture_frame` | voir une frame rendue, pour vérifier le résultat ; `margins: true` y trace les marges de sécurité |
| `capture_sheet` | voir une planche : plusieurs instants d'une comp en une image, marges dessinées, la comp source en face (`sourceCompId`) ; `saveTo` l'enregistre dans `00_DOCUMENTS/IA/captures` |
| `get_scenes` | découper une comp en scènes et donner les instants où regarder (entrée, repos, sortie) ; `budgetSeconds` (40 s par défaut) borne le temps passé ; lecture seule |
| `check_layout` | contrôler une comp par des mesures (texte hors cadre ou hors marge) et, avec `sourceCompId`, une déclinaison face à sa source (calque perdu, disparu ou éteint : `layer-missing`, `layer-hidden` ; fond détaché, keyframes aplaties…) ; la réponse commence par `totals` puis `digest` (une ligne par code et calque, à lire d'abord) ; à un instant où les textes bougent (`moving`), les erreurs sortent en avertissements ; `budgetSeconds` borne le temps passé, `infos: false` allège la réponse ; lecture seule |
| `check_method` | contrôler qu'une comp suit la méthode de Simon, sans regarder l'image : solide, vidéo étirée ou en mélange d'images, asset du client ralenti (`clientAssets`), calque qui ne s'importe jamais (`forbidden`), calque qui doit s'animer et reste figé (`animated`), son d'un rush allumé sous la voix, voix coupée par la fin, durée différente du brief (`duration`), expression en erreur, métrage manquant, texte vide, calque éteint oublié, même élément posé bout à bout ; les motifs viennent de la section « Contrôles » de la fiche du client ; lecture seule |
| `render_comp` | rendre une comp par la file de rendu d'After, sous le nom de la comp, sans numéro : un fichier qui existe est refusé, sauf `overwrite` (remplacé, l'export d'avant mis de côté dans `00_DOCUMENTS/IA/avant` du projet, un seul) ou `redo` (rendu raté : remplacé sans être gardé) ; le fichier en place n'est touché qu'une fois le nouveau rendu fini ; zone de travail par défaut, modèle de sortie au choix, autres éléments de la file mis de côté puis remis ; `draft` rend une copie de relecture plus vite (sans flou de mouvement, en demi-résolution), seulement dans `00_DOCUMENTS` ; répond tout de suite, After rend derrière |
| `render_status` | suivre ce rendu (`wait` jusqu'à 240 s) : en cours (images faites, temps restant estimé), fini (octets, durée) ou raté (erreur) ; pendant le rendu, les autres outils d'After répondent « rendu en cours » au lieu d'attendre |
| `simini_tool` | jouer un geste de Quick Tools, de la Boîte à outils ou des Animations ; lister et importer les PSD, poser les libellés |
| `ask_user` | poser une question dans l'onglet Claude (sans onglet ouvert : « personne pour répondre ») |

Chaque action de Claude forme **un seul groupe d'annulation** « Claude : … » : Ctrl+Z (Cmd+Z) la
défait d'un coup. Claude peut tout modifier dans le projet ouvert, comme un script : garde un œil
sur ce qu'il fait.

Comment ça marche : une extension invisible de Simi-ni (`com.simini.mcp`, lancée avec After
Effects ou par le hub) fait tourner un petit serveur MCP sur `http://127.0.0.1:47821/mcp`. Il
n'écoute que l'ordinateur, refuse les requêtes de navigateur et exige un jeton (rangé dans les
réglages de l'utilisateur, renouvelable). Si After Effects n'était pas ouvert au lancement de
Claude Code : `/mcp` dans Claude Code, puis reconnecter `simini`. Détail : `docs/INSTALLATION.md`.

## Onglet Claude : principe

Un onglet du hub (pas de panneau isolé) pour parler à Claude sans quitter After Effects. Il passe par
**Claude Code**, installé sur l'ordinateur et connecté au compte Claude de l'équipe : rien à payer en plus,
aucun identifiant ne passe par Simi-ni.

- Écris ta demande (Entrée envoie, Maj + Entrée va à la ligne) : le projet, la comp active, les calques
  et propriétés sélectionnés partent avec chaque message (résumé sous le message, dépliable).
- Claude répond au fil de l'eau ; chacune de ses actions s'affiche sur une ligne (dépliable : code et
  résultat, images en vignette) et s'annule d'un Ctrl+Z (Cmd+Z). **Arrêter** l'interrompt ; ce qui est fait reste.
- Ses questions (outil MCP `ask_user`) s'affichent en carte : clique un choix ou écris ta réponse.
- **Observer** : clique, fais un geste à la main (dans une ou plusieurs comps), reclique. La différence
  (propriétés, keyframes, expressions, effets, calques ajoutés…) part avec le message suivant : « fais pareil
  sur les 10 autres comps ».
- ⟲ **Nouvelle conversation** range le fil dans l'historique et repart de zéro. Sinon le fil est gardé et repris à la réouverture du hub.
- ☰ **Historique** : les 50 dernières conversations (titre, date, nombre de messages). Clique pour en rouvrir une : Claude s'en souvient et continue ; la croix la supprime.
- Claude Code absent : l'onglet propose la page d'installation et un champ pour son chemin. Pas connecté :
  bouton **Se connecter** (un terminal s'ouvre : `/login`, compte de l'équipe).

Claude Code est lancé sans terminal (`claude -p`, flux JSON), avec le serveur MCP Simi-ni pour seuls outils :
ni fichiers ni commandes de l'ordinateur. L'onglet active le serveur s'il est éteint. Réglages › Claude :
chemin de Claude Code, modèle, **Tester**.

## VFX : principe

Détoure un objet dans un rush avec les outils de SIMI (SAM 3 sur le PC à carte NVIDIA, sinon SAM 2.1 ;
relecture automatique, bord affiné au sous-pixel). Deux gestes :

- **Par son nom** (SAM 3) : écris ce qu'il faut détourer (« t-shirt rouge », « femme »), sélectionne
  le rush, **Détourer**. Pas de masque. *Un seul* garde l'objet le plus net, *Tous* détoure chaque
  objet de ce genre (un cache chacun). Les mots courants sont traduits en anglais pour SAM 3.
- **Par un cadre** : trace un masque autour de l'objet, laisse la tête de lecture sur cette image,
  puis **Détourer le calque**. Le cadre l'emporte sur le nom.

Le calcul tourne à part ; à la fin, le rush est remplacé par une précomp `RUSH_<rush>` (plaque,
objet détouré, cache). L'outil n'apparaît que sur une machine où les outils VFX de SIMI sont
installés. Sur le PC, **Préparer SAM 3** (une fois) ouvre une fenêtre qui demande le jeton Hugging
Face (compte qui a l'accès à `facebook/sam3`) et télécharge le modèle ; ensuite tout tourne hors ligne.

## Réglages

Le bouton Réglages du rail ouvre cinq onglets, pensés pour beaucoup d'outils :

- **Outils** : la liste des outils du rail. Glisse la poignée d'une ligne pour changer
  l'ordre (ou ↑ ↓ au clavier sur la poignée) ; l'œil masque un outil du rail (il reste
  disponible en panneau isolé, et on ne peut pas tout masquer). Chaque ligne montre la
  touche de l'outil : les 9 premiers outils visibles ont 1 à 9. Un champ de recherche
  apparaît à partir de 7 outils.
- **Raccourcis** : recherche (action, outil ou touche), puis une touche par action
  (afficher un outil, rejouer le dernier geste, chaque geste de Quick Tools et de la Boîte à outils) ; clic sur
  la touche, puis frappe du nouveau raccourci : une touche seule ou une combinaison avec
  Ctrl, Alt, Maj (Cmd sur Mac), par exemple Ctrl + Alt + 5 ; Retour arrière = aucun,
  « Rétablir » pour revenir aux défauts. Le panneau réclame ses raccourcis à After Effects,
  qui sinon garderait les combinaisons pour lui.
- **Général** : outil au lancement (menu déroulant : dernier utilisé ou un outil
  précis) et « À propos ».
- **Import PSD** : réglages de Boîte à outils › Importer les PSD, enregistrés par utilisateur.
  *Dossier des PSD* : chemin relatif cherché depuis le dossier du projet en remontant (défaut
  `02_RESSOURCES/02_ASSET`). *Chutier de dépose* : dossier du panneau Projet où tout est rangé (défaut `02_ASSET` ;
  `A/B` crée des dossiers imbriqués). *Étapes de l'import* : convertir les textes, recréer les formes, poser les
  libellés, recadrer les précompos, centrer les points d'ancrage (toutes cochées par défaut). Un chemin vide, absolu,
  avec `..` ou un caractère interdit dans un nom de dossier n'est pas enregistré (message dans la ligne de statut,
  valeur gardée). « Rétablir » remet les défauts.
- **Claude** : laisser Claude Code agir dans After Effects (éteint par défaut), état du service,
  commande à coller dans un terminal, nouveau jeton, autre port si le sien est pris ; pour l'onglet
  Claude : chemin de Claude Code (vide = automatique), modèle (vide = celui du compte), Tester.

Le dernier onglet ouvert est retrouvé. Les raccourcis agissent quand le panneau a le focus ; ils sont repérés
par la touche physique, donc valables en AZERTY comme en QWERTY.

## Développement

```
node tests/run.js        # tests sans After Effects (faux AE, pont, vues)
```

Installation de développement : `tools/dev-install.bat` (Windows : jonction vers le dépôt,
recharger le panneau après chaque modification) ou `tools/dev-install.command` (macOS : **copie**
de `extension/` sur le disque interne, à relancer après chaque modification, puis After Effects ;
`--link` pour un lien vers le dépôt, qui disparaît d'After Effects si le disque externe est
éjecté, renommé ou mis en veille). Publication : `node tools/release.js` (voir le plan, Tâche 13).

Documentation : `CLAUDE.md` (conventions), `docs/SUIVI.md` (journal, pistes,
erreurs), `docs/NOTES-EXTENDSCRIPT.md` (pièges), `docs/CHARTE-GRAPHIQUE.md`,
`docs/design/icons.json` (tracés des icônes), `docs/superpowers/specs/` (specs).
