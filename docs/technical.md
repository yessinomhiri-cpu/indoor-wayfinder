# Documentation technique — Indoor Wayfinder

**Version :** 4.3.0 — escaliers praticables, portes ajustées aux murs ; portes fermées qui s'ouvrent à l'approche, arrivée à la porte, navigation fiabilisée ; arborescence du superviseur, boucle d'animation, bâtiments génériques, états des portes, visite 3D à la première personne, intérieurs meublés, interface reconstruite
**Équipe :** Yassine Mhiri, Oussema Harrabi, Amin Jarbaoui
**Superviseur :** Mohamed-Becha Kaâniche — INDP3-SIA 26-27

## 1. Objet

PWA de navigation intérieure pour le bâtiment de SUP'COM (Cité Technologique
des Communications, El Ghazala, Ariana) : 3 blocs (A, B, C), hall central,
4 niveaux (RDC, étages 1 à 3). Localisation par QR codes (GPS à l'extérieur),
itinéraire multi-étages par Dijkstra, vue 3D WebGPU et guidage en réalité
augmentée WebXR orienté par la boussole.

## 2. Pile technique

| Élément | Choix |
|---|---|
| Rendu 3D | Three.js **r187**, build `three.webgpu.js`, `WebGPURenderer` sur le backend **WebGPU** uniquement |
| AR | WebXR `immersive-ar` + `hit-test` + `anchors` + `dom-overlay`, fonctionnalité de session **`webgpu`** (`XRGPUBinding`) |
| Localisation | QR (`getUserMedia` + `BarcodeDetector` / jsQR 1.4.0), GPS extérieur (Geolocation) |
| Orientation | DeviceOrientation absolu (`deviceorientationabsolute`) |
| Données | `src/assets/buildings/<id>/` : profil `building.json` + plan `map.json` généré par `src/scripts/tools/import-plans.mjs` (`npm run import-plans`) |
| Hors ligne | Service Worker `src/sw.mjs` (module), cache `indoor-wayfinder-v4.3.1` |
| Hébergement | HTTPS : Vercel (actif) ; GitHub Pages (à activer par le propriétaire du dépôt, accès admin requis) |

Aucune ligne du code de l'application ne crée d'autre contexte que WebGPU : `src/scripts/render/webgpu.mjs`
ne construit un `WebGPURenderer` que si `navigator.gpu.requestAdapter()`
renvoie un adaptateur, et rejette le renderer si Three.js n'est pas sur le
backend WebGPU.

## 3. Arborescence (structure demandée par le superviseur)

```
project-root/
├── docs/                         documentation, QR codes, captures
├── src/
│   ├── assets/
│   │   ├── buildings/index.json  liste des bâtiments
│   │   ├── buildings/supcom/     building.json (profil), map.json (plan généré), corrections.json
│   │   └── icons/                icônes PWA
│   ├── scripts/
│   │   ├── main.mjs              point d'entrée court : vérifie WebGPU, lance l'application
│   │   ├── app/                  app.mjs (contrôleur / façade), boot-guard.mjs
│   │   ├── core/                 building.mjs (BuildingMap), building-loader.mjs, router.mjs,
│   │   │                         strategies.mjs, route-steps.mjs, geometry.mjs, access.mjs,
│   │   │                         room-types.mjs, survey-store.mjs
│   │   ├── render/               animation-loop.mjs (boucle d'animation), webgpu.mjs (renderer),
│   │   │   │                     map-view.mjs (vue 3D), labels.mjs
│   │   │   ├── building/         exterior, interior, furniture, doorways, doors, textures,
│   │   │   │                     interior-textures, mesh-soup
│   │   │   └── immersive/        immersive-view (visite 3D), player-controls, route-ribbon
│   │   ├── xr/                   ar-session.mjs (WebXR Device API), camera-guide.mjs,
│   │   │                         feature-lab.mjs, xr-features.mjs, image-target.mjs,
│   │   │                         phone-companion.mjs (téléphone relié)
│   │   ├── link/                 mqtt-socket.mjs, phone-link.mjs (lien téléphone ↔ PC)
│   │   ├── guidance/             ar-guidance, route-path, route-follower, nav-format, voice,
│   │   │                         phone-pose (calage du téléphone sur le plan)
│   │   ├── sensors/              geo.mjs (boussole, GPS), qr-scanner.mjs
│   │   ├── ui/                   search-results, immersive-hud, access-panel, phone-pairing
│   │   ├── diagnostic/           diagnostic.mjs
│   │   ├── tools/                import-plans.mjs, update-precache.mjs (Node, non chargés)
│   │   └── tests/                *.test.mjs (node --test)
│   ├── styles/                   tokens, base, controls, shell, route-card, search, walk,
│   │                             guidance, camera, scan, access, fallback, accessibility, diagnostic
│   ├── index.html                scripts `type="module"` dans le <head>, import map
│   ├── diagnostic.html
│   ├── sw.mjs                    Service Worker module
│   └── manifest.webmanifest
├── ATTRIBUTION.md · CHANGELOG.md · README.md · package.json
```

### 3.1 Où se font le rendu et la WebXR Device API

| Rôle | Fichier |
|---|---|
| **Boucle d'animation** : une seule par page ; à chaque image, `update(time)` de chaque système (portes, ruban d'itinéraire, visite), puis `render()` de la vue active ; statistiques i/s, ms, appels | `src/scripts/render/animation-loop.mjs` |
| **Renderer WebGPU** (jamais d'autre backend) | `src/scripts/render/webgpu.mjs` |
| Vue 3D de la carte (vue de la boucle hors visite) | `src/scripts/render/map-view.mjs` |
| Visite 3D (vue de la boucle pendant la marche) | `src/scripts/render/immersive/immersive-view.mjs` |
| **WebXR Device API** : `immersive-ar`, hit test, ancres, `XRGPUBinding` ; la session XR fournit `xrFrame` à la boucle | `src/scripts/xr/ar-session.mjs` |

### 3.2 Bâtiments génériques

`core/building-loader.mjs` lit `assets/buildings/index.json`, puis le profil
`<id>/building.json` (nom, niveaux, entrée, horaires, réglages d'import,
apparence) et le plan `<id>/map.json`. Le code ne contient aucun nom de salle
ni coordonnée propre à SUP'COM : un autre bâtiment s'ajoute par un nouveau
dossier et `npm run import-plans`.

## 4. Données du campus

### 4.1 Sources

- **Plans SUP'COM** : couche publique ArcGIS Online « SUPCOM Basemap »
  (propriétaire `SUPCOM_TUN`) — c'est la source cartographique de l'ancien site
  https://supnav.supcom.tn. Ce site affiche aujourd'hui « Error importing
  Data » car son service de salles/personnes
  (`supws/SupcomServices.svc/getPlacesPersons`) répond HTTP 400 ; les plans,
  eux, restent publiés.
  Couches : `plan_etage0…3` (polylignes) et `point_labels` (18 étiquettes).
  Types de traits : 1 murs, 2 portes, 3 escaliers, 4 ascenseurs, 5 façade,
  6 poteaux.
- **OpenStreetMap** (ODbL) : bâtiments, parkings et voies voisins.

### 4.2 Import

```bash
npm run import-plans          # node src/scripts/tools/import-plans.mjs
```

1. Conversion WGS84 → mètres locaux (origine : « Entrée principale »,
   x = est, y = nord).
2. Grille 25 cm commune aux 4 niveaux. Murs, façade et poteaux rasterisés ;
   chaque symbole de porte (regroupement des traits voisins) ouvre la baie ;
   aux étages, l'emprise du bâtiment est la fermeture des murs extérieurs.
3. Cellules classées par distance au mur (1 à 4) pour tenir les trajets au
   milieu des couloirs ; cellules extérieures du RDC marquées.
4. Salles = régions fermées par murs **et** portes, 4–900 m², 1 à 4 portes ;
   code stable `<bloc><niveau>-<n°>` (ex. `A1-07`), numérotation dans le sens
   horaire autour du centre du bloc.
5. Étiquettes SUP'COM : amphithéâtres, accueil, bureau d'ordre, buvette,
   entrée → nom officiel ; escaliers / ascenseurs → connecteurs avec leurs
   niveaux.
6. `corrections.json` : passages relevés (carvés dans la grille) et noms de
   salles.

Résultat actuel : 233 salles (99 / 46 / 42 / 46 par niveau), 8 lieux
officiels, 7 connecteurs, 34 bâtiments voisins.

**Limite connue :** les anneaux extérieurs des blocs A et B au RDC (25 locaux
dont la buvette) n'ont aucune porte vers le reste du plan CAD. L'itinéraire
s'arrête au point relié le plus proche avec « Accès à confirmer ». À corriger
par un passage relevé.

## 5. Routage

`Router.findRoute(from, to)` (`src/scripts/core/router.mjs`) — `from` / `to` : id de lieu, code de salle,
alias QR ou point `{ level, x, y }` (toucher sur le plan, GPS).

- Graphe : nœuds = cellules praticables des 4 niveaux, 8 voisins, coût =
  longueur × pénalité de proximité au mur ; arêtes verticales aux connecteurs.
- **Dijkstra** avec tas binaire ; heuristique euclidienne admissible (A*)
  activable (`useHeuristic`).
- **Stratégies** : `ShortestPathStrategy` (escalier 7 m / niveau, ascenseur
  15 m + 3 m / niveau) et `AvoidStairsStrategy` (ascenseurs seulement).
- Lissage par visibilité, découpage par niveau, consignes : « Marchez 22 m
  vers le Sud-Ouest », « Prenez l'escalier (Bloc A) jusqu'à l'étage 3 ».
- `distancesFrom(from)` : une seule passe vers tous les lieux (≈ 0,3 s) pour la
  liste des destinations.
- **Passage par les portes** : `grid.rooms` donne la région de chaque salle
  (fermée par les murs et les symboles de porte). Sortir d'une salle autre que
  la salle de départ coûte 80 m (non compté dans les distances affichées) ; le
  lissage refuse les raccourcis qui entrent dans une troisième salle. Les
  itinéraires restent dans les couloirs et entrent / sortent par les portes.

## 6. Vue 3D (WebGPU)

`MapView` (`src/scripts/render/map-view.mjs`) : murs extrudés (2,9 m), dalles depuis les cellules
intérieures, portes / escaliers / ascenseurs en traits, niveaux espacés de
3,6 m, bâtiments OSM extrudés. Sélecteur RDC / 1 / 2 / 3 / Tous ; étages
inférieurs atténués ; vue orbite (glisser, pincer, deux doigts = déplacer)
ou vue « Plan » nord en haut.
Itinéraire : tube par niveau, liaison verticale,
chevrons animés, balise de destination, marqueur de position et cap.

### 6.1 Maquette extérieure (vue Campus)

Le site s'ouvre sur cette vue. Le bouton **Campus** affiche `Exterior` (`src/scripts/render/building/exterior.mjs`), construit
une fois au démarrage, et passe la scène en palette de jour
(`#applyEnvironment` : ciel, brouillard, lumières, sol, zones OSM par type) ;
les étages intérieurs sont masqués. Choisir un étage, un lieu ou un itinéraire
revient à la vue 3D (`onViewModeChange` met à jour la barre d'outils).

- **Données** : `src/scripts/tools/import-plans.mjs` écrit `floors[].outline` (marching
  squares sur l'emprise de chaque étage à 0,5 m, Douglas–Peucker 0,3 m ;
  anneaux extérieurs anti-horaires, cours intérieures horaires) et
  `exterior.apron` (emprise du RDC dilatée de 6 m).
- **Façades** : un prisme par étage (3,6 m). Les arêtes proches de l'axe des
  deux tours qui encadrent l'entrée sont l'**aile vitrée** (texture
  mur-rideau, coordonnée u projetée sur l'axe) ; les autres sont des **tours**
  (texture enduit blanc + vitrage haut, u = angle autour du centre du bloc,
  nombre entier de baies, donc vitrages alignés d'un étage à l'autre).
- **Toits** : une arête est un bord de toit si l'étage supérieur ne la couvre
  pas (test à 2 m vers l'intérieur) : corniche grise inclinée (tours) ou
  bandeau (aile), décalages en onglet pour rester continus ; poteaux d'acier
  instanciés tous les 6,5 m sous la corniche des tours.
- **Entrée** : repère calé sur la façade du RDC devant « Entrée principale »
  (normale moyenne des arêtes proches) : arche parabolique extrudée posée
  contre le mur (face arrière sur le point le plus saillant de la façade
  sous sa portée), terrasse
  et marches, trois mâts avec le drapeau tunisien, enseigne « SUP'COM » sur le
  bandeau du dernier étage, parvis dallé, pelouses.
- **Paysage** : palmiers et arbres instanciés autour du parvis (hors bâtiments
  OSM et hors parvis d'entrée), lampadaires, voies OSM en rubans, ciel en
  dégradé qui suit la caméra, soleil d'après-midi avec ombres (PCF, 2048²),
  actif seulement dans cette vue.
- **Textures** : `src/scripts/render/building/textures.mjs`, dessinées sur canvas (aucune
  image externe). Référence : vidéo officielle SUP'COM (voir `ATTRIBUTION.md`).

### 6.2 Vue en coupe des étages (bouton 3D)

Le bouton **3D** et les onglets d'étage montrent la même maquette de jour,
coupée : le bâtiment extérieur est un `ClippingGroup` (plan de coupe WebGPU,
ombres coupées aussi) coupé à `niveau × 3,6 m + 2,2 m`, et `CampusInterior`
(`src/scripts/render/building/interior.mjs`) affiche l'intérieur de l'étage choisi. « Tous » empile les
quatre intérieurs sans l'enveloppe ; « Plan » garde le plan de nuit vu de
dessus. Chaque étage est construit à son premier affichage.

- **Sol** : une bande par suite de cellules d'une même salle (ou du couloir)
  sur chaque ligne de la grille ; salles trouvées par remplissage de la grille
  de circulation depuis le point intérieur de chaque salle, limité à sa boîte.
- **Murs** : traits des plans en faces verticales coupées à 2,2 m, ligne de
  coupe sombre au sommet ; portes (arcs d'ouverture), marches d'escalier,
  cages d'ascenseur vitrées.
- **Amphithéâtres** (4, au RDC des blocs A et B) : scène du côté du centre de
  la tour, gradins en arcs de 0,9 m autour de ce centre (montée ≤ 1,7 m),
  sièges instanciés tous les 0,56 m là où la salle les contient, tableau et
  pupitre. Les plans ne donnent pas le mobilier : disposition plausible.
- **Interaction** : toucher le sol d'une salle place la position (sol de
  l'étage affiché) ; itinéraire, balise et étiquettes dessinés dans la coupe.

### 6.3 États d'accès du bâtiment

`AccessControl` (`src/scripts/core/access.mjs`) tient l'état de chaque entrée
extérieure (`auto` = selon les horaires du profil, `open`, `closed`), des
ascenseurs et escaliers (en service ou non) et des salles fermées, avec une
heure simulée. `blockedCells(niveau)` donne les cellules des portes fermées ;
le routeur les évite, enlève les connecteurs hors service et explique un
échec (« bâtiment fermé », « aucun ascenseur en service »). Le panneau
**État du bâtiment** (`ui/access-panel.mjs`) modifie l'état ; il est sauvegardé
(`toJSON` / `restore`). `render/building/doors.mjs` fait coulisser les portes
vitrées (système de la boucle d'animation) avec un voyant vert / rouge.

### 6.4 Visite 3D à la première personne

`ImmersiveView` (`src/scripts/render/immersive/immersive-view.mjs`) devient la
vue de la boucle d'animation : même scène que la carte, murs pleine hauteur
(3,2 m), plafonds, sans coupe ni étiquettes.

- **Contrôles** (`player-controls.mjs`) : Z/W ↑ avancer, S ↓ reculer, Q/A ←
  et D → de côté, Maj courir (1,5 → 3,2 m/s, accélération lissée), souris
  avec verrouillage du pointeur (ou glisser), E escalier / ascenseur ; au
  toucher : joystick à gauche, regard à droite.
- **Collisions** : corps de 0,24 m de rayon (9 points ; 0,17 m sur la ligne
  de l'itinéraire, pour les portes étroites) testé contre les cellules
  bloquées de la grille, les portes fermées et l'emprise du mobilier, par
  sous-pas de 8 cm, et à distance des lignes de mur du plan (0,16 m ;
  0,09 m sur l'itinéraire), là où elles longent des cellules bloquées (une
  ligne tracée en travers d'une ouverture de porte n'est pas un mur ; les
  extrémités libres sont raccourcies de 15 cm). Bloqué près de l'itinéraire (< 2 m) : pas vers la ligne
  de l'itinéraire (en avant, sinon en travers), puis glissement le long de
  la ligne même (centre seul, extrémités de murs fins ; toujours à 4 cm au
  moins des lignes de mur), puis glissement selon
  la tangente du mur (normale estimée sur 16 directions), puis pas tourné de
  20 à 80°. Loin de l'itinéraire : glissement le long des murs. Si l'on
  pousse sans avancer pendant 0,6 s, une recherche en largeur sur la grille
  (≈ 4 m) trouve le chemin autour de l'obstacle jusqu'à l'itinéraire.
- **Progression** : la projection sur l'itinéraire part de la dernière
  position (fenêtre −4 m / +8 m), pour ne pas sauter d'un bras à l'autre
  d'un demi-tour autour d'un mur fin.
- **Itinéraire** : ruban de chevrons animés au sol (`route-ribbon.mjs`),
  colonnes de lumière aux changements d'étage, balise à l'arrivée ; consigne,
  distance restante, flèche de direction et mini-carte tournante
  (`ui/immersive-hud.mjs`). Hors de l'itinéraire > 3,5 m pendant 1,2 s :
  nouvel itinéraire depuis la position.
- **Arrivée à la porte** : la dernière étape est coupée là où l'itinéraire
  entre dans la salle de destination, par sa porte du plan (un pas à
  l'intérieur) ; dépasser de 30 cm le plan de la porte ouvre la fenêtre
  « Vous êtes arrivé » (salle, étage, distance parcourue, temps de marche).
  Salle non reliée sur le plan : « Fin de l'itinéraire · accès non relié ».
- **Escaliers praticables** (`core/stairwells.mjs`, `render/building/stairs.mjs`) :
  la cage de chaque escalier est déduite des traits de marches du plan
  autour du connecteur (boîte orientée ; en U si un mur court au milieu,
  avec palier ; pied de la première volée tourné vers le sol praticable).
  Les volées sont modélisées (marches de 17 cm, nez, palier, mur d'échiffre,
  mains courantes) ; plafond et dalle ouverts au-dessus. Prendre l'escalier
  fait marcher jusqu'à la première marche (chemin sur la grille), monter ou
  descendre chaque volée à 1,1 m/s en regardant les marches, puis sortir sur
  l'autre étage (ou là où l'itinéraire continue si le plan laisse la cage
  pleine). Cages d'escalier et d'ascenseur retirées des salles (pas de
  mobilier).
- **Étages** : à moins de 1,8 m d'un escalier / ascenseur (mesuré aussi
  jusqu'à son point praticable le plus proche et jusqu'à la fin de l'étape
  de l'itinéraire), choix de l'étage parmi tous ceux qu'il dessert (celui de
  l'itinéraire est mis en avant), arrivée là où l'itinéraire continue ; montée de la caméra en 1,1 s
  avec un fondu, arrivée face à la suite du trajet. À l'arrivée dans la
  salle, la vue se tourne vers son centre.
- **Mobilier sur l'itinéraire** : certains plans font passer l'itinéraire par
  une salle meublée ; les meubles à moins de 0,5 m du trajet sont masqués
  pendant la visite et ne bloquent pas.

- **Façade et plafonds (v4.3.1)** : les murs de la maquette extérieure
  s'ouvrent là où le plan est praticable des deux côtés du contour ; le
  plafond couvre toute l'emprise de l'étage (halls vitrés marqués
  « extérieur » dans le plan compris), avec une fermeture morphologique qui
  bouche les fissures ; les extrémités de murs laissées ouvertes par l'import
  sont fermées dans la grille.

### 6.5 Intérieurs meublés

- **Type de salle** (`core/room-types.mjs`) : d'après le nom (amphi, labo,
  bureau, bibliothèque, buvette, sanitaires…) ou, sinon, la surface.
- **Mobilier** (`render/building/furniture.mjs`) : repère de la salle par
  l'axe principal de ses cellules ; le « devant » est le côté opposé aux
  portes. Salle de cours : tableau blanc, bureau de l'enseignant, rangées de
  tables à deux chaises face au tableau ; labo : paillasses avec écrans et
  tabourets ; bureau : bureau, écran, chaise, armoire, plante ; réunion,
  bibliothèque, buvette, réserve. Une pièce n'est posée que si son emprise
  tient dans la salle, loin des murs, sans chevaucher une autre. Une
  `InstancedMesh` par modèle.
- **Portes** (`render/building/doorways.mjs`) : depuis `floors[].doorways`
  du plan (axe, largeur, salles de part et d'autre), recalées sur l'écart
  entre les extrémités de murs de part et d'autre (centre et largeur), cadre métallique,
  battant **fermé** par défaut (deux battants au-delà de 1,6 m) qui s'ouvre
  quand le marcheur est devant la porte (dans sa largeur, à moins de 1,8 m),
  du côté opposé au marcheur, et se referme derrière lui (`DoorSet.update`,
  système de la boucle d'animation), code de la salle sur le battant (deux
  faces, 1,55 m), plaque avec le nom de la salle lisible côté couloir
  (atlas de texture, 3 appels de dessin par étage).
- **Matières** (`render/building/interior-textures.mjs`) : carrelage teinté
  par type de salle, murs avec plinthe, faux plafond à dalles 60 cm et
  panneaux LED émissifs ; éclairage intérieur chaud et lampe qui suit le
  marcheur.

## 7. Réalité augmentée

`ARGuide.prepare()` (au démarrage) : `immersive-ar` supporté ?
`XRGPUBinding` présent ? puis création d'un `WebGPURenderer` compatible XR.

`ARGuide.start(route, position)` (dans le toucher, première étape asynchrone) :
`requestSession('immersive-ar', { requiredFeatures: ['webgpu', 'hit-test'],
optionalFeatures: ['local-floor', 'anchors', 'dom-overlay'] })`. Une seule
requête par toucher ; si la configuration complète est refusée, la cause est
affichée et le toucher suivant utilise `['webgpu', 'hit-test']`.

Avec Three.js r187, la boucle `setAnimationLoop` est posée **avant**
`renderer.xr.setSession()`.

**Localisation en continu (`src/scripts/guidance/ar-guidance.mjs`).** Le QR scanné fixe le point
de départ ; ARCore suit chaque pas et chaque rotation (pose de la caméra
WebXR). La transformation monde AR → plan (angle φ, translation δ) part de la
boussole puis est corrigée par **correspondance cartographique** toutes les
0,6 s : recherche globale de φ (±30°, pas de 1°) et de δ (±1 m) qui place la
trajectoire parcourue dans les cellules praticables du plan (murs = contrainte
forte, −3 par point dans un mur) et près de l'itinéraire (contrainte faible,
seulement pour les tronçons parcourus sur l'itinéraire). La boussole ne sert
plus qu'à départager. Étages : hauteur de la caméra (escaliers), recalage sur
le palier d'arrivée connu du plan ; ascenseur : bouton de confirmation.

**Guidage.** Projection sur l'itinéraire, prochaine manœuvre (« Dans 6 m,
tournez à gauche », « Prenez l'escalier… », « Faites demi-tour »), distance
restante, sortie d'itinéraire > 3,2 m pendant 2,5 s → recalcul depuis la
position suivie, arrivée à moins de 2 m. Rendu dans un repère aligné sur le
plan : chevrons sur les 25 m suivants, flèches de virage, panneaux escalier /
ascenseur, épingle de destination, **murs réels en occulteurs invisibles**
(`colorWrite: false`). Le HUD (DOM overlay) affiche la consigne, une flèche
qui tourne avec l'utilisateur, la pièce traversée, la confiance, une
mini-carte orientée et les boutons Aligner / Je suis à… / Quitter.

**Précision mesurée (simulation, `src/scripts/tests/guidance.test.mjs`) :** erreur
moyenne < 0,6 m et alignement à moins de 3° malgré une boussole faussée de
±15° ; dans un grand espace ouvert avec dérive forte et utilisateur hors
itinéraire, l'erreur peut atteindre quelques mètres → « Je suis à… » ou
nouveau scan QR.

**Prérequis téléphone :** Chrome Android à jour, Google Play Services for AR,
et `chrome://flags/#webxr-webgpu-binding` → *Enabled*, puis redémarrer Chrome.
La liaison WebXR/WebGPU n'est pas encore activée par défaut dans Chrome
(Chrome Platform Status, fonctionnalité 5077077997649920).

**Sol non détecté (risque « Hit Testing instable »).** `FloorEstimator`
(`guidance/ar-guidance.mjs`) donne la hauteur du sol : médiane des derniers impacts
ARCore situés 0,7 à 2,4 m sous le téléphone (*détecté*) ; sinon 1,45 m sous
le téléphone, lissé sur 1,2 s pour ne pas suivre les mouvements de la main
mais suivre les escaliers (*estimé*, annoncé après 3 s). Les impacts d'un
ancien étage sont oubliés dès qu'ils ne correspondent plus à la hauteur du
téléphone. Un toucher sans impact pose la flèche à 1,5 m devant le téléphone
(`fixedArrowPoint`), ancrée par `XRFrame.createAnchor` si disponible.

**Flèche de guidage flottante.** `ARGuide.#updateGuideArrow` place une
grande flèche 2 m devant le téléphone, 45 cm plus bas (`fixedArrowPoint`),
orientée vers le point de l'itinéraire situé 4 m plus loin
(`state.targetBearing` → `directionOfBearing`). Position et cap sont lissés
(constantes de temps 120 / 180 ms, `smoothAngle` par le plus court chemin).
`guideArrowMode` choisit la couleur : grise si confiance < 50 % (hors
alignement manuel), orange hors trajet, verte à l'arrivée, bleue sinon. Elle
est dessinée sans test de profondeur pour ne jamais être masquée par les murs.

### 7.0 Jumeau numérique : le téléphone en AR pilote la vue 3D du PC (v4.4.0)

But : le téléphone suit le trajet en réalité augmentée ; sur le PC, la visite
3D à la première personne de SUP'COM avance et tourne en même temps que lui.

**Appairage.** *Relier un téléphone (AR)* (carte d'itinéraire) ouvre
`ui/phone-pairing.mjs` : code de salle aléatoire (8 caractères, ~40 bits) et QR
code (`qrcode-generator`) de `phone.html?room=CODE`. L'appareil photo du
téléphone ouvre la page dans Chrome.

**Lien temps réel** (`link/`). Vercel ne sert que des fichiers statiques et
ses fonctions ne partagent pas d'état : les messages passent donc par un
broker MQTT public via WebSocket TLS (`wss://broker.emqx.io:8084/mqtt`, repli
`wss://broker.hivemq.com:8884/mqtt`). `mqtt-socket.mjs` est un client MQTT
3.1.1 minimal écrit pour le projet (CONNECT, SUBSCRIBE, PUBLISH QoS 0, PING ;
découpage du flux en paquets testé en Node). Deux sujets par salle :
`indoor-wayfinder/v1/<CODE>/phone` (écrit par le téléphone) et `…/pc`.

| Message | Sens | Contenu |
|---|---|---|
| `hello` | téléphone → PC | navigateur |
| `ready` | PC → téléphone | départ (nom, étage), destination |
| `pose` | téléphone → PC, 15/s | position `p` (m) et orientation `q` du `XRViewerPose` |
| `calibrate` | téléphone → PC | pose au départ + cap boussole (ou `null`) |
| `calibrated` | PC → téléphone | source du calage |
| `status` | PC → téléphone, 2/s | consigne, salle, étage, distance restante, arrivée |
| `align` | téléphone → PC | « Recaler » : pose actuelle |
| `ar-ended`, `bye` | téléphone → PC | fin de l'AR, déconnexion |

**Session AR du téléphone** (`xr/phone-companion.mjs`). Le bouton *Démarrer
la réalité augmentée* appelle `requestSession('immersive-ar')` en première
étape du toucher : `requiredFeatures: ['webgpu']`, optionnelles `unbounded`,
`local-floor`, `hit-test`, `anchors`, `plane-detection`, `depth-sensing`,
`light-estimation`, `dom-overlay`. Rendu : couche de projection
`XRGPUBinding` effacée en transparent (image caméra seule). Espace de
référence `unbounded`, sinon `local-floor`, sinon `local`. Sur la caméra :
sol trouvé (hit test), murs (plans verticaux), distance devant (profondeur),
lumière, boussole.

**Personnage de départ (v4.4.1)** (`render/immersive/start-avatar.mjs`,
`ImmersiveView.setPreview`). Dès que le téléphone rejoint la salle, la visite
s'ouvre en troisième personne (au-dessus de l'épaule) sur un personnage qui
tient un téléphone, à l'endroit exact où la visite commence (premier point
du trajet), tourné dans le sens du trajet sur 3 m ; anneau sous ses pieds et
flèche au sol. **Départ dans un local (v4.4.2)** : le personnage se place
0,5 m devant la porte du plan (`floor.doorways` : centre, angle) par
laquelle l'itinéraire sort, dos au local, tourné perpendiculairement à la
porte — une position et une direction que le corps trouve seul, au lieu du
point où la ligne du trajet coupe le bord du local (1,2 m du centre de la
porte d'A2-05) et de sa première diagonale (28° d'écart). Le PC envoie au téléphone `anchor` (nom du lieu, cap) ; le
téléphone l'affiche avec une indication de boussole (approximative). Au
calage, la caméra glisse dans les yeux du personnage (1,3 s) qui disparaît.
Si l'AR s'arrête, le personnage revient à la position du marcheur, tourné
dans le sens du trajet à cet endroit (« Reprenez ici »).

**Calage** (`guidance/phone-pose.mjs`). Plan : x est, y nord ; espace AR :
x droite, y haut, −z devant au départ. Au toucher *Je suis au départ* :
`δ = cap − capAR(q)`, où le cap est celui du personnage (l'utilisateur se
place comme lui) ; la boussole, faussée de plusieurs dizaines de degrés à
l'intérieur, ne sert que d'indication. La position de départ est celle du
personnage : le calage et la visite partent du même point et du même cap
(en v4.4.0 le calage partait du centre du lieu et du cap du premier mètre,
la visite du premier point du trajet et du cap sur 3 m : décalage et
rotation dès le premier pas). Ensuite, pour chaque pose :
déplacement au sol `(X, Y) = (dx, −dz)` tourné de δ :
`x = x₀ + X cos δ + Y sin δ`, `y = y₀ − X sin δ + Y cos δ` ; étage
`= étage₀ + round(dy / hauteur d'étage)` ; cap du marcheur `capAR + δ`
(lacet `−cap`), tangage tiré du quaternion. *Recaler* fixe δ pour que le cap
actuel soit celui du trajet à cet endroit, sans déplacer le marcheur.

**Prédiction et échelle (v4.4.1).** Mesuré dans la page : le marcheur
avançait exactement de la distance marchée (3,000 m → 3,000 m) mais restait
0,28 m derrière un téléphone qui marche à 1 m/s (≈ 0,3 s : réseau, 15 poses/s,
lissage) — impression de lenteur. Chaque pose porte l'heure du téléphone
(`ts`) ; `MotionPredictor` estime la vitesse et la vitesse de rotation à
partir de ces heures et place le marcheur à « dernière pose + vitesse ×
(âge de la pose + 80 ms) », jamais plus de 0,3 s en avant : pendant un
trou dans les poses la prédiction attend à cette limite (v4.4.2 ; revenir à
la dernière pose puis sauter à la suivante faisait trembler le marcheur) ;
le ralentissement est pris immédiatement (pas de dépassement). Résultat :
6–9 cm de retard à 1 m/s, 3 m + virage de 90° + 2 m à moins de 2 cm et
0,4° près. Champ de vision : en mode suivi la caméra du PC prend l'angle
vertical de la caméra du téléphone (`2·atan(1/P₁₁)` de la projection
WebXR, ex. 64°), pour qu'un mètre paraisse de la même taille sur les deux
écrans. Échelle du plan vérifiée : marches des escaliers à 0,309 m
(médiane de 614, normes 0,28–0,32 m), volées de 1,49 m ; la scène est à
l'échelle 1 (1 m du plan = 1 unité, yeux à 1,62 m).

**Débit et relais (v4.4.2).** Mesuré sur le broker public EMQX : à
15 messages/s, 22 % sont perdus (trous de 0,4 s chaque seconde) ; à
10 messages/s, aucun. Le téléphone envoie donc 10 poses/s. Sur le trajet
réel A2-05 → A2-20 (téléphone simulé, broker réel) : 21,7 m marchés
dessinés en 33,4 m d'allers-retours en v4.4.1, 22,16 m → 22,12 m en v4.4.2.
Le QR contient l'indice du broker du PC (`&b=0`) : le téléphone s'y connecte
d'abord. Si la connexion tombe, `LinkChannel` émet `link-lost`, réessaie le
même broker toutes les 2 s et émet `link-back` (2,5 s mesurées) ; le
téléphone l'affiche dans la couche AR. *Je suis au départ* n'est actif
qu'après 1 s de suivi réel (`!emulatedPosition`) et le sol trouvé — v4.7.1 :
le sol attendu 2,5 s au plus (hauteur estimée sous le téléphone), 6 s au
plus en tout ; puis départ automatique après 3 s de compte à rebours
(`startPanel`). Le calage est renvoyé toutes les 2,5 s (4 essais) tant que
le PC n'a pas répondu `calibrated` (`sendCalibrate`) ; le PC reconnaît un
calage renvoyé (même `ts`) et répond sans recaler. Sans guidage 3 s après
le calage, le téléphone dit attendre le PC (page du PC visible : sa vue 3D
calcule le guidage à chaque image). Vérifié avec une session WebXR simulée
reliée à un vrai onglet PC : sol jamais vu → départ seul à 8,5 s ; réponse
du PC perdue → renvoi, flèche dessinée ; PC muet → message après 4 essais. Les
poses `tracking: false` ne déplacent plus le marcheur ; `ar-started`
prévient le PC. Le tangage suivi est amorti (×0,6) et limité à ±20°.

**Visite suivie** (`render/immersive/immersive-view.mjs`, `#followRemote`).
`start(route, { remote, preview })` : clavier et souris désactivés ; à chaque image,
position, cap et tangage tendent vers la pose prédite du téléphone (lissage ~50 ms) ;
une position dans un mur est ramenée sur la case praticable la plus proche
(≤ 2 m) ; changement d'étage affiché. Le suivi de l'itinéraire, le recalcul
hors trajet, les portes et la fenêtre d'arrivée restent ceux de la visite.
Si le téléphone quitte l'AR ou se déconnecte, le clavier reprend
(`setRemote(null)`) ; un nouveau calage reprend à la position de la vue 3D.

**Vérifié** : 6 tests Node (paquets MQTT, flux découpé, codes de salle,
messages, calage avec et sans boussole, recalage) ; client contre les deux
brokers réels (aller-retour 40–50 ms) ; téléphone simulé en Node contre la
page PC : appairage, calage, marche suivie, consignes reçues en < 0,5 s,
sortie d'AR, reprise sur place, déconnexion ; page téléphone ouverte dans
Chrome (appairage réel avec le PC, message clair quand l'AR est indisponible).

### 7.0 quater Départ par la plaque de la porte (v4.7.0)

`core/auto-locate.mjs` (logique pure, 2 tests) : `plaqueIndex(places)`
indexe les codes de salle « lettre, étage, numéro » (`A2-05` → `A205`) et
les noms distinctifs (« IBNKHALDOUN ») ; `matchPlaque(texte)` cherche un
code dans le texte lu (séparateurs quelconques, confusions O/0, I/1, S/5,
Z/2, B/8 sur les chiffres), sinon un nom. `sensors/plaque-reader.mjs` :
TextDetector de Chrome s'il existe, sinon Tesseract.js 5.1.1 (WebAssembly,
sur le téléphone ; liste de caractères restreinte ; mode de page 6, un
bloc de texte, choisi par mesure ; mode 3 en second essai pour une photo).
Le Scanner lit le centre de l'image caméra toutes les 1,2 s pendant qu'il
cherche un QR code ; deux lectures identiques de suite posent le départ
(`setCurrentPlace(id, 'plaque')`). Tesseract ne lit rien au-delà d'environ
3° d'inclinaison (mesuré) : chaque essai porte sur une variante (redressée
de ±3°, ±5°, ±10°, redimensionnée) ; la caméra les parcourt, une photo les
essaie toutes. **Vérifié** dans Chrome sur 7 photos de plaques dessinées
sur un mur : 6 bons locaux (de −10° à +8°, bruit, deuxième ligne, plaque
« Amphi Ibn Rochd »), 1 manquée (petit texte incliné de 4°) ; « Sortie »
refusée.

### 7.0 ter Flèche de guidage en AR, synchronisée (v4.6.0)

`guidance/ar-guide.mjs` (logique pure, 6 tests) : `guideSteps(path)` (virages
de plus de 35°, escaliers / ascenseur, arrivée), `stepProgress` (étape
atteinte 0,8 m avant), `routeAhead` (12 m de trajet, un point par mètre, sur
l'étage), `lookAhead` (le point 2,5 m plus loin sur le trajet), `arrowPose`
(flèche 1,4 m devant les yeux, 0,45 m plus bas, tournée vers ce point ;
orange au-delà de 100°), `phoneGuide` et `guideInstances`.
`PhoneCalibration.toArGround` est l'inverse du calage : un point du plan →
le sol AR du téléphone. Le PC envoie avec chaque `status` (2 par seconde,
tout de suite à chaque étape atteinte) `guide = { path, goal, step }` en
coordonnées AR ; le téléphone dessine lui-même, à chaque image de la
session WebXR, la flèche, les chevrons (hauteur du sol par le hit test) et
l'épingle (`xr/guide-renderer.mjs` : WebGPU brut, un pipeline WGSL, deux
maillages instanciés, tampon de profondeur, matrices de `XRView`), donc la
flèche tourne avec le téléphone sans attendre le réseau. Le PC dessine la
même flèche dans la marche 3D (`render/immersive/guide-arrow.mjs`) et
affiche les mêmes étapes. **Vérifié** : téléphone simulé relié par le relais
public, guidé uniquement par le trajet reçu, arrivé à A2-20 ; étapes
annoncées en même temps des deux côtés ; rendu WebGPU du téléphone exécuté
hors écran dans Chrome sans erreur de validation.

### 7.0 bis QR du départ (v4.5.0)

`core/place-link.mjs` : `placeLink(id, base, destination)` donne
`…/?depart=ID[&destination=ID]` (requête de la page courante retirée) ;
`readPlaceQr(texte)` lit un QR scanné : un lien avec `depart`, sinon un
identifiant de lieu brut (QR imprimés). `ui/place-qr.mjs` (`PlaceQrSheet`)
dessine le QR localement (qrcode-generator, SVG) pour le départ choisi,
bouton **QR** de la pastille *Départ*, et imprime la carte seule
(`@media print`, classe `is-printing-place-qr`). Le scanner de
l'application (`handleQrDetection`) passe par `readPlaceQr` : le départ est
posé, la destination du lien appliquée si aucune n'est choisie. Le lien
ouvert par l'appareil photo passe par le lien profond existant
(`?depart=…&destination=…`). Tout lieu des données du bâtiment a son QR :
rien n'est propre à SUP'COM. **Vérifié** : 2 tests Node (107 au total) ;
dans la page, départ A2-05 choisi → QR affiché ; ce QR, rendu en image et
lu par le scanner de l'application depuis un autre départ (Entrée
principale), place à « Local A2-05 (E2) » avec la destination A2-20.

### 7.1 Mode Caméra (sans ARCore)

`CameraGuide` (`xr/camera-guide.mjs`) : flux `getUserMedia` (caméra arrière) en
plein écran, canvas WebGPU transparent par-dessus (`createWebGPURenderer({
alpha: true })`) avec la même flèche (`createGuideArrow`). Lacet de la flèche
= `targetBearing − cap boussole` ; tangage de la caméra virtuelle = `beta −
90°` (inclinaison du téléphone). `RouteFollower` (`guidance/route-follower.mjs`) fait
du *pedestrian dead reckoning* contraint à l'itinéraire : `StepDetector`
détecte les pas sur la norme de `accelerationIncludingGravity` (moyenne lente
1 s, rapide 50 ms, seuil 1,2 m/s², ≥ 320 ms entre deux pas) ; chaque pas
avance de 0,7 m si le téléphone fait face au trajet (< 70°), recule au-delà de
110°, sinon ne bouge pas. Changement d'étage confirmé par l'utilisateur.
Sans boussole (ordinateur + webcam), le clavier simule la marche.

### 7.2 Interface de guidage et voix

`guidance/nav-format.mjs` découpe l'instruction (« Dans 6 m, tournez à gauche » →
« 6 m » + « Tournez à gauche » + icône). `guidance/voice.mjs` : `VoiceAnnouncer`
(pur, testé) décide quoi dire et quand (12 m puis 3 m avant chaque virage,
escalier une fois, demi-tour au plus toutes les 8 s, arrivée une fois) ;
`Voice` parle via `speechSynthesis` (fr-FR), préférence en `localStorage`.

### 7.3 Budget d'images de la vue 3D

`CampusView3D.#frameInterval` : pleine vitesse si l'utilisateur touche la
carte ou si la caméra bouge (> 1 cm), 30 images/s pour les animations de
l'itinéraire, 4 images/s sinon. Mesuré : 720 → 144 images en 5 s (carte
immobile avec itinéraire), 720 → 20 (sans itinéraire).

### 7.4 Service Worker

`activate` ne recharge plus les onglets (`client.navigate` supprimé) : la
page se recharge une seule fois après une mise à jour, et attend la fin
d'un guidage en cours (`registerServiceWorker` dans `app/app.mjs`, `type: 'module'`).

## 8. Boussole et GPS

- `Compass` : `deviceorientationabsolute` (Android) ou `webkitCompassHeading`
  (iOS). Cap de la caméra arrière à partir de la matrice Z-X'-Y'' ; téléphone à
  plat → cap du haut de l'écran. Déclinaison +3,5° (El Ghazala). Filtre
  circulaire et estimation de la gigue (fiable si < 12°).
- `GpsTracker` : `watchPosition` haute précision → coordonnées du campus.
  Pris comme départ seulement à l'extérieur et si la précision ≤ 30 m.

## 9. Mode relevé

Bouton **Relevé** : toucher une salle → saisir le nom de la plaque ;
**Passage manquant** : deux touchers de part et d'autre d'une porte absente du
plan. Stockage local, annulation, **Exporter** → `corrections.json` à fusionner
dans `assets/campus/`, puis relancer l'import.

## 10. QR codes

Chaque QR encode l'id d'un lieu (`ENTREE_PRINCIPALE`, `AMPHI_KHAWAREZMI`,
`ESCALIER_A`, …) ou le code d'une salle (`B1-07`). Alias : `ENTREE`, `HALL`.
Cartes prêtes : `docs/qr-codes/` ; planche par niveau : `docs/qr-codes.html`.
Lien direct : `?depart=ID&destination=ID`.

**Génération.** Les cartes sont produites hors ligne avec Python `qrcode` +
Pillow à partir de `src/assets/buildings/supcom/map.json` : le payload est l'identifiant
du lieu, les modules sont entiers pour un décodage fiable. La planche
`docs/qr-codes.html` interroge QuickChart pour imprimer toutes les salles d'un
étage. Détail des fichiers : `docs/qr-codes/README.md`.

## 11. Installation et vérifications

```bash
git clone https://github.com/yessinomhiri-cpu/indoor-wayfinder.git
cd indoor-wayfinder
# aucune dépendance npm : Three.js et jsQR sont chargés depuis le CDN épinglé
npm test                                    # 90 tests : routage, états d'accès, guidage AR, mode caméra, voix, diagnostic, extérieur
npm run serve                               # sert src/ sur http://localhost:8000
```

**Sur le téléphone de démo :** `src/diagnostic.html` (menu → **Diagnostic AR**) vérifie HTTPS, Chrome Android, adaptateur WebGPU
`xrCompatible`, device GPU (rendu de test), WebXR, `immersive-ar` (ARCore),
`XRGPUBinding` (flag), caméra, BarcodeDetector, boussole, Wake Lock,
vibration, Service Worker et cache hors ligne. Son **test AR réel** ouvre une
session `immersive-ar` + `webgpu` + `hit-test` comme Three.js r187
(`XRGPUBinding.createProjectionLayer`, `getViewSubImage` à chaque image, rendu
WebGPU brut) pendant 20 s et mesure démarrage, img/s, saccades, suivi, délai
de détection du sol et ancre. Procédure complète :
[demo-phone-setup.md](demo-phone-setup.md).

## 12. Déploiement

HTTPS obligatoire (caméra, WebXR, WebGPU, Service Worker). Après une
modification d'un fichier mis en cache, augmenter `CACHE_NAME` dans `src/sw.mjs` puis lancer `npm run precache`.

Déploiement actif (Vercel) :

```bash
vercel --prod --yes
```

Adresse : <https://indoor-wayfinder-lyart.vercel.app>.

GitHub Pages est demandé par le cahier des charges, mais le site
`github.io/indoor-wayfinder` est encore en 404 : seul le propriétaire du
dépôt (accès admin) peut l'activer dans **Settings → Pages → Deploy from a
branch** ou, le site étant le dossier `src/`, par une action GitHub Pages qui
publie `src/`. Une fois activé, le même site statique est servi en HTTPS ;
aucun serveur applicatif n'est nécessaire. Sur Vercel, le dossier de sortie
est `src/`.
