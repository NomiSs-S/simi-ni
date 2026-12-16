# Outil VFX : le roto d'un objet dans un rush (1.7.0)

Décidé avec Simon le 04/12/2026 : le geste de roto de SIMI se lance **par un bouton dans Simi-ni**,
pas seulement par Claude. Les calculs (SAM 2.1, relecture automatique, ViTMatte, couleur du bord)
vivent dans le dépôt SIMING_MAX, dossier `vfx/` (design : `SIMING_MAX/docs/2026-12-04-outils-vfx-design.md`,
mesures : `SIMING_MAX/vfx/MESURES.md`). Simi-ni ne fait que le lien.

## Qui le voit

L'outil a `"requires": "vfx"` dans `tools.json`. Le hub ne le montre que si la machine a les outils
VFX : un fichier `simi-vfx.json` (écrit par `vfx/installer.sh`) dans le dossier de l'environnement
Python (`~/Library/Application Support/SIMI/outils/vision/` sur Mac, `%APPDATA%\SIMI\outils\vision\`
sur Windows), qui donne le Python et le dossier des scripts, et les deux existent. Chez les collègues,
l'outil n'apparaît pas dans le hub ; son panneau isolé (Fenêtre › Extensions) dit qu'il n'est pas installé.

`SIMINI.requirements` / `SIMINI.availableTools` sont génériques : un autre outil lourd pourra s'en servir.

## Le geste

1. Simon trace un **masque** autour de l'objet sur le calque du rush (vidéo ou séquence d'images),
   à l'image où l'objet se voit le mieux, et y laisse la tête de lecture. Le nom du masque nomme
   l'objet (« ballon ») ; un nom par défaut (« Masque 1 ») donne « objet ».
2. **Détourer le calque** : l'hôte (`inspect`) lit le calque, le cadre du masque (en pixels du rush),
   l'image du rush sous la tête de lecture, le morceau du rush utilisé dans la comp (point d'entrée
   à point de sortie, plus 6 images de chaque côté), le dossier du projet (en remontant depuis le
   `.aep` jusqu'à `02_RESSOURCES`). Rien n'est modifié.
3. Le panneau écrit `02_RESSOURCES/04_VFX/<RUSH>/travail.json` et lance `python -I lancer_roto.py`
   **détaché** (After reste libre ; le panneau peut être fermé). Il lit `etat.json` chaque seconde :
   barre, étape, pourcentage, minutes. Le travail en cours est gardé dans le réglage `vfx.job` :
   rouvert, le panneau le retrouve. Annuler tue le processus.
4. Fini : l'hôte (`importer`) charge `importer_vfx.jsx` de SIMING_MAX et construit, en un seul
   Ctrl+Z, la précomp `RUSH_<rush>` (durée du rush : plaque, « objet (détouré) », cache), qui
   **remplace le rush dans la comp** (même temps, même place) ; le masque du cadre passe en mode
   Aucun (gardé pour une relance). Les images restées en doute portent un marqueur
   « SIMI · roto à relire ». Bouton « Voir la planche » : les vignettes de la relecture.

Relancer sur le même calque (devenu `RUSH_…`) retrouve le rush derrière la plaque et met à jour sur
place.

## Choix

- **Pourquoi un processus détaché et un fichier d'état** plutôt que la sortie standard : un roto
  dure ~10 minutes pour 2 s sur le Mac ; le panneau peut être rechargé, fermé, ou After relancé.
- **Le cœur de l'objet découpe le rush tel qu'After le lit** ; seule la bande du bord (à moitié
  couverte) vient de Python avec sa couleur corrigée. Ainsi un décodage vidéo différent entre
  OpenCV et After ne peut pas changer la couleur de l'objet.
- **Rien ne part en ligne** : les modèles sont déjà sur la machine (`HF_HUB_OFFLINE=1`).
- Hors du dépôt Simi-ni : l'environnement Python et les modèles (4,5 Go), jamais dans l'extension.

## Pas encore

- Windows (chemins prévus, jamais essayé ; le PC de Simon a sans doute une carte NVIDIA).
- Suivi de surface (Corner Pin) et suivi 3D par ce bouton : la chaîne existe côté SIMING_MAX, pas le geste.
- Un vrai rush tourné (grain, compression) : seulement des plans d'essai rendus par Blender.

## SAM 3 sur le PC (16/12/2026, Simi-ni 2.2.0)

Simon a l'accès à `facebook/sam3` (Hugging Face, modèle à accès accordé par Meta). Le PC (RTX 3080, 10 Go)
le fait tourner ; le Mac garde SAM 2.1.

- **Où** : `transformers` 5.26 de l'environnement `vision` (déjà là sur le PC) contient SAM 3 : un seul Python,
  le même cache Hugging Face hors ligne. L'essai fait à la main le 07/12 (`SIMI/outils/sam3`, dépôt officiel)
  reste de côté.
- **Licence** : « SAM License » de Meta (pas Apache) : usage commercial permis ; interdits : usages militaires,
  ITAR, armes ; le texte de la licence accompagne toute redistribution des poids (on ne les redistribue pas).
- **Deux gestes** dans l'outil, sans nouveau bouton principal :
  - *par son nom* : aucun masque, des mots dans le champ « Que détourer ? ». SAM 3 cherche tous les objets de
    ce genre ; *Un seul* garde le plus net (meilleur score), *Tous* les détoure chacun (`objet`, `objet_2`…),
    chacun avec sa relecture, son bord et sa couleur, dans la même précomp `RUSH_` ;
  - *par un cadre* : comme avant, mais suivi par SAM 3 quand il est prêt (`moteur: "auto"`). Le cadre l'emporte
    sur les mots : c'est le geste pour un objet précis parmi des semblables.
- **Les mots** : SAM 3 lit de courts groupes nominaux en anglais. Le panneau traduit les mots courants du motion
  design et de la mode (lexique dans `vfx.js`, adjectif placé devant : « t-shirt rouge » -> « red t-shirt ») et
  montre ce que SAM 3 cherchera ; un mot inconnu part tel quel.
- **travail.json** reçoit `moteur` (`auto` | `sam2` | `sam3`), `texte` (anglais ou `null`), `tous` ; `boite` est
  `null` en mode texte ; `remplacer.masque` est `null` sans masque. En mode texte, SAM 3 absent = erreur claire,
  jamais de repli silencieux ; en mode cadre, `auto` retombe sur SAM 2.1 (noté au journal).
- **Préparer SAM 3** : `simi-vfx.json` › `sam3.pret` dit si SAM 3 est prêt. Sinon, sur le PC, le bouton
  « Préparer SAM 3 » lance `vfx/PREPARER_SAM3.bat` dans sa console (jeton Hugging Face demandé là, jamais par le
  panneau) ; le panneau relit la configuration toutes les 3 s et passe à SAM 3 seul.

