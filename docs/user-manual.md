# Manuel utilisateur — Indoor Wayfinder

**Version :** 4.3.0
**Public :** visiteurs, étudiants, candidats, personnel de SUP'COM

## Ce dont vous avez besoin

- Un smartphone **Android** avec **Chrome** à jour.
- Pour la réalité augmentée : **Google Play Services for AR** et, tant que
  Chrome ne l'active pas par défaut, le réglage
  `chrome://flags/#webxr-webgpu-binding` sur **Enabled** (puis redémarrer Chrome).
- Le lien HTTPS de l'application. Rien à installer ; vous pouvez l'ajouter à
  l'écran d'accueil depuis le menu Chrome.

**Vérifier son téléphone :** menu ☰ → **Diagnostic AR** en haut de
l'application. La page *Diagnostic AR WebGPU* liste ce qui manque et comment
le corriger, puis propose un test AR de 20 s (l'écran se teinte en vert quand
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
   premier ; au clavier, ↑ ↓ puis Entrée. La pastille en bas indique le départ ;
   **Scanner** permet de le recalibrer sur un autre QR.
4. La **carte d'itinéraire** en bas donne la destination, la distance, la
   durée et les changements d'étage ; **Étapes et options** déplie les
   consignes (« Marchez 22 m vers le Sud-Ouest », « Prenez l'escalier jusqu'à
   l'étage 2 ») et la case **Sans escaliers**.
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
   - **Rescanner** au QR suivant pour corriger la position (la caméra se
     rouvre toute seule), **Quitter** pour revenir au plan.
7. Au QR suivant, **Scanner** pour recaler la position ; l'itinéraire est
   recalculé. Le téléphone vibre à l'arrivée.
8. **Quitter AR** termine le guidage.

## Comprendre l'écran

| Élément | Signification |
|---|---|
| Champ **Où allez-vous ?** (en haut) | Recherche d'une destination |
| Menu **☰** | **État du bâtiment**, **GPS**, **Relevé**, **Diagnostic AR** |
| Pastille sous le champ | Bâtiment, étage affiché, état du réseau |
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

La vue 3D du PC peut suivre un téléphone qui marche dans le bâtiment.

1. Sur le PC, choisissez le départ et la destination, puis **Relier un
   téléphone (AR)** : un QR code s'affiche.
2. Scannez-le avec le téléphone. Sur le PC, un **personnage** montre où vous
   placer et une **flèche au sol** le sens à regarder (départ dans un local :
   dans l'encadrement de sa porte, dos à la salle).
3. Sur le téléphone : **Démarrer la réalité augmentée**, placez-vous comme le
   personnage, bougez doucement le téléphone jusqu'à ce que le bouton
   **Je suis au départ** s'active : touchez-le, ou attendez 3 s, le départ
   se fait seul. Gardez la page du PC ouverte et visible.
4. Marchez : la vue du PC avance et tourne avec vous ; le téléphone affiche
   la consigne, le local et les mètres restants. **Recaler** (face au
   couloir) corrige une direction qui dérive.
5. Sur l'image de la caméra : une **flèche 3D** devant vous montre où
   aller (orange : faites demi-tour), des **chevrons au sol** tracent le
   chemin et une **épingle verte** tourne au-dessus de la destination. Le
   PC montre la même flèche. Chaque **étape atteinte** (virage, escaliers)
   s'affiche sur le téléphone, qui vibre, et sur le PC, puis « Vous êtes
   arrivé ».

Il faut Internet sur les deux appareils. Un essai complet prêt à l'emploi :
[demo-session.md](demo-session.md).

## Bon à savoir

- À l'intérieur, la position vient des **QR codes** (le GPS n'est pas assez précis).
- La boussole peut être perturbée près de structures métalliques : faites un
  mouvement en **8** avec le téléphone pour la recalibrer.
- Les salles sans nom affichent leur code (`B2-05`) : le mode relevé permet de
  saisir le nom écrit sur la porte.
- « **Accès à confirmer** » : le plan ne montre pas de porte vers ce local ;
  l'itinéraire vous amène au point le plus proche.
- L'application fonctionne **hors ligne** après un premier chargement complet.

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
| Ancienne version affichée | Fermez l'onglet, rouvrez le lien (mise à jour automatique) |

## Confidentialité

Aucune donnée personnelle n'est collectée ni envoyée : position, cap et
relevés restent sur le téléphone. Il n'y a ni compte ni serveur applicatif.
