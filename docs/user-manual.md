# Manuel utilisateur — Indoor Wayfinder

**Version :** 5.1.1 (vue du PC en première personne ; trajet choisi sur le téléphone relié, personnage qui marche avec vous sur le PC, sortie de secours, visite de plusieurs lieux, annuler / rétablir, cartes QR, dernière position, installation et usage hors ligne)
**Public :** visiteurs, étudiants, candidats, personnel de SUP'COM

## Ce dont vous avez besoin

- Un smartphone **Android** avec **Chrome** à jour.
- Pour la réalité augmentée : **Google Play Services for AR** et, tant que
  Chrome ne l'active pas par défaut, le réglage
  `chrome://flags/#webxr-webgpu-binding` sur **Enabled** (puis redémarrer Chrome).
- Le lien HTTPS de l'application. Rien à installer ; vous pouvez l'ajouter à
  l'écran d'accueil par le menu ☰ → **Installer l'application** (voir
  [Installer l'application](#installer-lapplication)).

**Vérifier son téléphone :** menu ☰ → **Diagnostic AR** en haut de
l'application. La page *Diagnostic AR WebGPU* liste ce qui manque et comment
le corriger, puis propose un test AR de 60 s (l'écran se teinte en vert quand
le sol est détecté). Procédure complète pour l'équipe :
[demo-phone-setup.md](demo-phone-setup.md).

## Utilisation pas à pas

1. **Ouvrez le lien** dans Chrome. La maquette 3D de SUP'COM s'affiche.
2. **Départ réel** — touchez **Scanner** et scannez le QR code placé près de
   l'endroit où vous vous trouvez. L'application utilise ce repère pour placer
   votre position sur le plan ; elle ne peut pas la détecter automatiquement
   à l'intérieur sans un repère ou une infrastructure de localisation. Pour
   une démonstration, vous pouvez aussi choisir un départ ou toucher le plan.
3. **Où allez-vous ?** — touchez le champ en haut de l'écran et tapez un
   amphi, un service ou une salle (`amphi`, `B2-05`, `accueil`…). Les filtres
   (Amphis, Salles, Labos, Bureaux, Services, Accès) réduisent la liste, les
   lettres trouvées sont surlignées, vos destinations récentes viennent en
   premier ; au clavier, ↑ ↓ puis Entrée. La recherche pardonne les fautes :
   les accents sont facultatifs, une faute de frappe ou une orthographe au
   son passe (« amfi », « acceuil », « khaldon »), un code s'écrit comme vous
   voulez (« b205 », « B2 05 » ou « B2-05 ») et plusieurs mots se combinent
   (« amphi khal »). La pastille en bas indique le départ ;
   **Scanner** permet de le recalibrer sur un autre QR.
4. La **carte d'itinéraire** en bas donne la destination, la distance, la
   durée et les changements d'étage ; **Étapes et options** déplie les
   consignes (« Marchez 22 m vers le Sud-Ouest », « Prenez l'escalier jusqu'à
   l'étage 2 ») et la case **Sans escaliers**. Elle raconte aussi le trajet
   par ses **cartes QR** (« Accueil → Escalier Bloc B (2) → Local B2-05 ») et
   indique la prochaine à scanner (« Prochain QR : …, dans 14 m »).
5. **Visite 3D** — parcourez vous-même le trajet, à la première personne,
   dans le bâtiment en 3D :
   - **Z Q S D** (ou W A S D / flèches) pour marcher, **Maj** pour courir ;
   - **la souris** pour regarder : cliquez dans la vue pour la capturer,
     **Échap** pour la libérer (ou glissez avec le bouton enfoncé) ;
   - sur un téléphone : le **joystick** en bas à gauche fait marcher, glisser
     sur la moitié droite fait tourner la tête ;
   - les **chevrons lumineux** au sol, la **flèche** en haut et la
     **mini-carte** (en haut à droite, tournée dans votre sens) montrent le
     chemin ; le bandeau donne la consigne et les mètres restants ;
   - chaque salle a sa **porte**, fermée, avec son **code** dessus (et son
     nom au-dessus, côté couloir) ; elle s'ouvre quand vous approchez et se
     referme derrière vous ; les salles de cours ont leurs tables, leur
     tableau et le bureau de l'enseignant ;
   - devant un **escalier** ou un **ascenseur**, choisissez l'étage (celui de
     l'itinéraire est mis en avant) ou appuyez sur **E** : dans l'escalier,
     vous montez (ou descendez) les marches volée par volée jusqu'à l'autre
     étage ;
   - si vous vous éloignez du trajet, un nouvel itinéraire part de là où vous
     êtes ; l'itinéraire s'arrête à la **porte** de la salle : en la
     franchissant, une fenêtre « Vous êtes arrivé » s'ouvre (**Visiter la
     salle** pour continuer, **Revenir au plan**) ;
   - **✕** ou **Échap** revient au plan.
6. **Guidage temps réel** — le bouton **Guidage** reste visible en bas de
   l'écran et s'active dès qu'un départ et une destination forment un itinéraire.
   Touchez-le pour ouvrir manuellement la caméra et démarrer le suivi ; sa
   pastille indique **AR** ou **CAMÉRA** selon le mode disponible. En mode AR,
   WebXR/ARCore suit vos mouvements depuis le QR de départ et affiche le trajet
   superposé à la caméra. La carte en haut de l'écran
   montre l'icône du prochain virage, la distance en grand, l'action
   (« Tournez à gauche »), une barre de progression et les mètres restants.
   Une **voix** annonce les virages et le téléphone vibre au moment de
   tourner ; le bouton 🔊/🔇 coupe la voix.

   **Mode AR** : tenez-vous à l'endroit du QR scanné et tenez le téléphone
   devant vous, caméra vers le couloir. Marchez normalement :
   - une **grande flèche bleue** flotte devant vous, à hauteur de poitrine :
     elle vous suit et pointe toujours vers le chemin à prendre. Elle est
     **grise** tant que la position se calibre (marchez quelques mètres),
     **orange** si vous sortez du trajet, **verte** à l'arrivée ;
   - des **chevrons cyan** sur le sol montrent les 25 m suivants et avancent
     avec vous ; de **grandes flèches** marquent les virages ;
   - le **bandeau** en haut donne la consigne (« Dans 6 m, tournez à gauche »)
     et une flèche qui tourne quand vous tournez ; dessous : distance restante,
     étage et pièce où vous êtes ;
   - la **mini-carte** en bas montre les vrais murs autour de vous ;
   - la position s'affine d'elle-même après quelques mètres (« calée sur les
     murs »). Si les chevrons semblent décalés : **Aligner sur le trajet**
     (face au trajet de la mini-carte) ou **Je suis à…** (choisir le lieu où
     vous êtes) ;
   - dans l'escalier, l'étage change tout seul ; après un ascenseur, touchez
     **Je suis sorti de l'ascenseur** ;
   - si vous vous trompez de chemin, l'itinéraire est **recalculé** ;
   - touchez le sol pour poser une flèche ancrée (optionnel). Si le sol n'est
     pas détecté après 3 s (sol brillant, uni ou sombre), le bandeau indique
     « sol estimé » : le guidage reste affiché et un toucher pose la flèche à
     1,5 m devant vous.
   **Mode Caméra (sans AR)** : si l'AR n'est pas disponible, le même bouton
   **Guidage** démarre le guidage caméra. Si l'AR est disponible, **Caméra**
   dans le panneau Itinéraire permet de choisir ce mode à la place. La caméra
   s'ouvre comme pour une photo et une grande flèche bleue s'affiche sur l'image :
   - tenez le téléphone droit devant vous ; la flèche pointe vers le chemin
     (la boussole la fait tourner quand vous tournez) ;
   - marchez normalement : chaque pas vous fait avancer sur l'itinéraire ;
   - au pied de l'escalier ou de l'ascenseur, touchez **Je suis à l'étage N**
     une fois arrivé ;
   - passez devant une **carte QR** du trajet : le mode caméra la lit sur
     sa propre image et repart de là, sans rien toucher ;
   - **Rescanner** au QR suivant pour corriger la position (la caméra se
     rouvre toute seule), **Quitter** pour revenir au plan ;
   - **🚨 Sortie** guide vers la sortie de secours la plus proche.
7. Au QR suivant, **Scanner** pour recaler la position ; l'itinéraire est
   recalculé. Le téléphone vibre à l'arrivée.
8. **Quitter AR** termine le guidage.

## Comprendre l'écran

| Élément | Signification |
|---|---|
| Champ **Où allez-vous ?** (en haut) | Recherche d'une destination |
| **↶ / ↷** (en haut, après un choix) | **Annuler** / **Rétablir** le dernier choix |
| Bouton **rouge** (en haut) | **Sortie de secours** : itinéraire vers la sortie la plus proche, par les escaliers |
| Menu **☰** | **Visite de plusieurs lieux**, **État du bâtiment**, **GPS**, **Mode relevé**, **Cartes QR à imprimer**, **Installer l'application** (quand le navigateur le propose), **Laboratoire WebXR**, **Diagnostic AR** |
| Pastille sous le champ | Bâtiment, étage affiché, état du réseau (étiquette **Hors ligne** sans réseau) |
| **Tous / 3 / 2 / 1 / RDC** (à droite) | Étage affiché |
| Icônes maison / cube / carte | **Campus** : maquette extérieure de SUP'COM en plein jour ; **3D** : vue en coupe de l'étage (salles meublées, murs coupés, escaliers, ascenseurs vitrés, amphithéâtres) ; **Plan** : vue de dessus, nord en haut |
| **+ / −** et ⌖ | Zoom et recentrage sur l'itinéraire ou le bâtiment |
| Rose N / E / S / O | Boussole ; touchez-la pour l'activer |
| Ligne cyan + chevrons | Itinéraire |
| Balise | Destination |
| Pastille **Départ** + **Scanner** (en bas) | Point de départ ; scanner un QR code |

**Bouger la vue 3D :** glisser pour tourner, clic droit ou Maj + glisser pour
déplacer, molette ou pincement pour zoomer vers le doigt / le curseur,
double-clic pour zoomer, rotation à deux doigts ; au clavier : flèches
(déplacer), A / E (tourner), + / − (zoom).

**État du bâtiment** (menu ☰) : ouvrir ou fermer l'entrée principale et les
autres entrées (ou les laisser suivre les horaires, avec une heure simulée),
mettre un ascenseur ou un escalier hors service, fermer une salle ;
l'itinéraire change aussitôt et les portes vitrées s'ouvrent ou se ferment
en 3D (voyant vert / rouge).

## Se placer avec la plaque de la porte (sans QR code)

1. Touchez **Scanner**.
2. Visez la **plaque de la porte** la plus proche (« A2-05 »…), à 1 m
   environ, bien dans le cadre. La première fois, le lecteur de plaques se
   charge (quelques secondes, une connexion est nécessaire).
3. « Plaque lue : A2-05… » puis « 📍 Vous êtes ici : Local A2-05 » : le
   départ est posé, étage compris. Choisissez la destination.

Une photo de la plaque marche aussi : **Importer une photo (QR ou plaque)**.

## Le QR code de votre départ

Pas de QR code collé là où vous êtes ? Créez-le :

1. Choisissez votre départ dans la liste (*Départ : scannez un QR ou
   choisissez…*), par exemple **Local A2-05**, et si vous voulez la
   destination.
2. Dans la pastille **Départ** en bas, touchez **QR** : le QR code de ce lieu
   s'affiche (avec la destination si vous l'avez choisie).
3. Sur le téléphone, scannez-le avec l'**appareil photo** (l'application
   s'ouvre déjà placée à ce départ) ou dans l'application avec **Scanner**.
   « Vous êtes ici : … » confirme la position.
4. **Imprimer pour la porte** imprime la carte seule, à coller au mur.

## Relier un téléphone au PC (jumeau numérique)

Sur la vue 3D du PC, un personnage marche en même temps que vous, avec votre
téléphone.

1. Sur le PC, ouvrez le site en **HTTPS** (pas `localhost`), puis menu ☰ →
   **Relier un téléphone** : un QR code s'affiche. Rien à choisir avant (le
   bouton **Relier un téléphone (AR)** de la carte d'itinéraire fait la même
   chose avec le trajet déjà choisi).
2. Scannez-le avec l'**appareil photo** du téléphone : la page s'ouvre et
   dit « PC relié ».
3. Sur le téléphone, choisissez **Où êtes-vous ?** puis **Où allez-vous ?**
   (tapez un nom ou un code, comme `accueil` ou `b105`). Le PC affiche le
   trajet et un **personnage** : il montre où vous placer, et une **flèche
   au sol** le sens à regarder (départ dans un local : dans l'encadrement de
   sa porte, dos à la salle).
4. Sur le téléphone : **Démarrer la réalité augmentée**, placez-vous comme le
   personnage, bougez doucement le téléphone jusqu'à ce que le bouton
   **Je suis au départ** s'active : touchez-le, ou attendez 3 s, le départ
   se fait seul. Gardez la page du PC ouverte et visible.
5. Marchez : sur le PC, la vue 3D avance, tourne et **monte les escaliers
   avec vous**, à la première personne. **🧍 Voir le personnage** le montre
   de dos ; **👁 Voir par ses yeux** revient à la première personne. Le téléphone affiche la
   consigne, le local et les mètres restants. **Recaler** (face au couloir)
   corrige une direction qui dérive.
6. Sur l'image de la caméra : une **flèche 3D** devant vous montre où
   aller (orange : faites demi-tour), des **chevrons au sol** tracent le
   chemin et une **épingle verte** tourne au-dessus de la destination. Le
   PC montre la même flèche. Chaque **étape atteinte** (virage, escaliers)
   s'affiche sur le téléphone, qui vibre, et sur le PC, puis « Vous êtes
   arrivé ».
7. Pour un autre trajet, choisissez la destination suivante sur le
   téléphone : le départ est l'endroit où vous êtes arrivé. Fermer la visite
   sur le PC ne coupe pas la liaison.

Il faut Internet sur les deux appareils (deux connexions différentes
conviennent). Si le personnage avance par à-coups, la connexion est lente :
rapprochez-vous du Wi-Fi ou changez de réseau. Après une mise à jour du site, rechargez
une fois la page du PC (Ctrl+F5). Un essai complet prêt à l'emploi :
[demo-session.md](demo-session.md).

## Sortie de secours

En cas d'alerte, l'application guide vers la **sortie la plus proche à
pied, par les escaliers, jamais par l'ascenseur**.

- Sur le plan : le **bouton rouge** en haut de l'écran.
- Pendant le guidage : **🚨 Sortie** (mode caméra) ou **🚨 Sortie de
  secours** (AR).
- Sur le téléphone relié au PC : touchez **deux fois** **Sortie de
  secours**.
- Depuis l'icône de l'application installée : appui long → **Sortie de
  secours**.

La carte d'itinéraire devient rouge et donne la sortie, la distance et les
étages à descendre. Les portes sur horaires s'ouvrent de l'intérieur
pendant une évacuation. Si l'application ne sait pas où vous êtes, l'écran
de scan s'ouvre : scannez le QR le plus proche ou choisissez votre lieu, la
sortie part de là. **Annuler** revient au trajet d'avant. Suivez toujours
les consignes du personnel et les panneaux « Sortie ».

## Annuler, rétablir

Les boutons **↶** (Annuler) et **↷** (Rétablir) apparaissent en haut après
un choix : départ, destination, option **Sans escaliers**, itinéraire
effacé, sortie de secours. Au clavier : **Ctrl+Z** et **Ctrl+Y** (pas dans
un champ de texte ni pendant le guidage). Annuler ne déplace jamais la
position suivie par l'AR ou le GPS.

## Visiter plusieurs lieux

1. Choisissez d'abord votre départ (QR, plaque ou liste) ; sinon la feuille
   affiche « Départ inconnu : scannez d'abord le QR code le plus proche ».
2. Menu ☰ → **Visite de plusieurs lieux**, puis cochez **2 à 6 lieux** (le
   champ de recherche aide à les trouver). Cochez **Revenir au départ** si
   vous voulez finir où vous avez commencé.
3. **Calculer l'ordre** : l'application essaie tous les ordres et garde le
   plus court à pied, puis **Démarrer la visite**.
4. La carte d'itinéraire affiche « Visite 2/4 » et les lieux à venir.
   Chaque lieu atteint (carte QR scannée, arrivée en AR ou en mode caméra)
   lance le trajet vers le suivant. Choisir une autre destination ou
   **Annuler** arrête la visite.

## Reprendre là où vous étiez

L'application garde votre **dernière position sur l'appareil** pendant
12 h. Si vous la rouvrez sans départ, un bandeau « Dernière position : … »
la propose : **Continuer** repart de là, **Rescanner** ouvre le scan
(conseillé si vous avez bougé), **✕** l'ignore. Si la position est
ancienne ou seulement estimée (pas, AR, GPS), le bandeau conseille de
scanner : **Scanner le QR**, ou **Utiliser quand même**.

## Imprimer les cartes QR

Menu ☰ → **Cartes QR à imprimer** : les cartes QR du bâtiment, 6 par page
A4, chacune avec le nom du lieu et son lien. Collez chaque carte à son
lieu. Scannée avec l'**appareil photo** du téléphone, une carte ouvre
l'application déjà placée là ; le **Scanner** de l'application la lit aussi.

## Installer l'application

- **Android (Chrome)** : menu ☰ → **Installer l'application**, puis
  confirmez. L'entrée n'apparaît que lorsque Chrome propose l'installation
  et disparaît une fois l'application installée.
- **iPhone / iPad (Safari)** : l'entrée devient **Ajouter à l'écran
  d'accueil** et rappelle la marche à suivre : **Partager**, puis **Sur
  l'écran d'accueil**.
- Un **appui long** sur l'icône propose deux raccourcis : **Sortie de
  secours** et **Scanner** (le scan s'ouvre directement).

## Sans réseau

À la première visite, « ✓ Application gardée sur l'appareil » s'affiche une
fois tout chargé : ensuite le plan, les itinéraires, la visite, les cartes
QR et la sortie de secours marchent **sans réseau**.

- Sans réseau, l'étiquette **Hors ligne** apparaît près du point de réseau,
  puis « De nouveau en ligne » au retour.
- La **liaison avec le téléphone** a besoin d'Internet (relais MQTT) :
  l'application le dit au lieu d'attendre.
- Une page non gardée sur l'appareil affiche la page **Hors ligne** : elle
  propose les pages qui marchent sans réseau, et **Réessayer** ouvre la
  page demandée dès le retour du réseau.

## Bon à savoir

- À l'intérieur, la position vient des **QR codes** (le GPS n'est pas assez précis).
- La boussole peut être perturbée près de structures métalliques : faites un
  mouvement en **8** avec le téléphone pour la recalibrer.
- Les salles sans nom affichent leur code (`B2-05`) : le mode relevé permet de
  saisir le nom écrit sur la porte.
- « **Accès à confirmer** » : le plan ne montre pas de porte vers ce local ;
  l'itinéraire vous amène au point le plus proche.
- L'application fonctionne **hors ligne** après un premier chargement complet
  (voir [Sans réseau](#sans-réseau)).

## En cas de problème

| Problème | Solution |
|---|---|
| La caméra ne s'ouvre pas | Le scanner affiche la cause et la solution (caméra bloquée : cadenas 🔒 → Autorisations → Caméra ; caméra occupée : fermer l'autre application), puis **Réessayer**. Sinon **Importer une image QR** ou **Choisir mon départ** |
| « QR code inconnu » | Le QR n'appartient pas au plan de SUP'COM |
| Vue 3D absente | WebGPU requis : Chrome à jour (Android 12+) |
| « AR : flag WebGPU-XR » | Activez `chrome://flags/#webxr-webgpu-binding` et relancez Chrome |
| AR indisponible, cause inconnue | Menu ☰ → **Diagnostic AR** : le diagnostic indique le maillon manquant |
| Message « touchez à nouveau Guidage AR » | Touchez encore une fois : la configuration simplifiée démarre |
| Flèche mal orientée | Recalibrez la boussole (8), rescannez un QR, reposez la flèche |
| « sol estimé » dans le bandeau AR | Visez le sol quelques secondes, bougez lentement, allumez la lumière ; sinon le guidage continue à hauteur estimée |
| Ancienne version affichée | Fermez l'onglet, rouvrez le lien (mise à jour automatique ; pendant un guidage, elle attend la fin du guidage) |
| Page « Hors ligne » | La page demandée n'est pas gardée sur l'appareil : retrouvez le réseau puis **Réessayer**, ou ouvrez une page de la liste « Marche sans réseau » |
| Pas d'entrée **Installer l'application** dans le menu | L'application est déjà installée, ou le navigateur ne propose pas l'installation : menu ⋮ de Chrome → **Installer l'application** (ou **Ajouter à l'écran d'accueil**) |
| « Hors ligne » en reliant un téléphone | La liaison passe par Internet : reconnectez les deux appareils, puis recommencez |

## Confidentialité

Aucune donnée personnelle n'est collectée : position, cap et relevés
restent sur le téléphone ; la dernière position y est gardée 12 h au plus
(pour **Continuer**). Seule exception : quand vous reliez un téléphone au
PC, la pose du téléphone (des nombres), les lieux choisis, le type
d'appareil (Android, iPhone…) et de courts textes de guidage passent par
deux relais publics (MQTT), rien d'autre. Il n'y a ni compte ni
serveur applicatif.
