# Documentation technique — Indoor Wayfinder

**Version :** 5.1.1 — première personne par défaut sur le PC ; 5.1.0 — téléphone relié : QR d'abord, trajet choisi sur le téléphone, personnage qui marche dans la vue 3D, deux relais à la fois (§ 14) ; 5.0.0 — patrons du cahier des charges dans le code (Observer, Façade `NavigationService`, Commande), sortie de secours, cartes QR du trajet et à imprimer, visite de plusieurs lieux, dernière position, PWA installable et hors ligne, recherche tolérante, en-têtes et version vérifiés (§ 13) ; 4.3.0 — escaliers praticables, portes ajustées aux murs ; portes fermées qui s'ouvrent à l'approche, arrivée à la porte, navigation fiabilisée ; arborescence du superviseur, boucle d'animation, bâtiments génériques, états des portes, visite 3D à la première personne, intérieurs meublés, interface reconstruite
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
| Hors ligne | Service Worker `src/sw.mjs` (module), cache `indoor-wayfinder-v5.1.1-<empreinte>` (empreinte des fichiers, `npm run precache`), page `src/offline.html` |
| Installation | Manifeste (raccourcis « Sortie de secours » et « Scanner »), `beforeinstallprompt` gardé pour le menu |
| Stockage local | `localStorage` : dernière position (12 h au plus), voix, états du bâtiment, relevés |
| Patrons | Observer (`core/observable.mjs`), Strategy (`core/strategies.mjs`), Façade (`app/navigation-service.mjs`), Commande (`core/commands.mjs`) |
| Hébergement | HTTPS : Vercel (actif) ; GitHub Pages par le workflow `.github/workflows/pages.yml` (prêt ; le propriétaire du dépôt doit choisir « GitHub Actions » dans Settings → Pages) |

Aucune ligne du code de l'application ne crée d'autre contexte que WebGPU : `src/scripts/render/webgpu.mjs`
ne construit un `WebGPURenderer` que si `navigator.gpu.requestAdapter()`
renvoie un adaptateur, et rejette le renderer si Three.js n'est pas sur le
backend WebGPU.

## 3. Arborescence (structure demandée par le superviseur)

```
project-root/
├── .github/workflows/pages.yml   npm test, puis publication de src/ sur GitHub Pages
├── docs/                         documentation, QR codes, captures
├── src/
│   ├── assets/
│   │   ├── buildings/index.json  liste des bâtiments
│   │   ├── buildings/supcom/     building.json (profil, 15 cartes QR), map.json (plan généré), corrections.json
│   │   ├── icons/                icônes PWA
│   │   ├── models/arrow.gltf     flèche de guidage (produite par tools/make-arrow-model.mjs)
│   │   └── screenshots/          captures du manifeste
│   ├── scripts/
│   │   ├── main.mjs              point d'entrée court : vérifie WebGPU, lance l'application
│   │   ├── app/                  app.mjs (contrôleur), navigation-service.mjs (façade),
│   │   │                         pwa.mjs (mises à jour, installation, réseau), offline-page.mjs,
│   │   │                         boot-guard.mjs, fresh-page.mjs (page du téléphone à jour)
│   │   ├── core/                 building.mjs (BuildingMap), building-loader.mjs, router.mjs,
│   │   │                         strategies.mjs, route-steps.mjs, geometry.mjs, access.mjs,
│   │   │                         room-types.mjs, survey-store.mjs, stairwells.mjs, auto-locate.mjs,
│   │   │                         place-link.mjs ; v5 : observable.mjs, commands.mjs,
│   │   │                         evacuation.mjs, checkpoints.mjs, session-store.mjs,
│   │   │                         visit-planner.mjs, qr-cards.mjs, search-rank.mjs
│   │   ├── render/               animation-loop.mjs (boucle d'animation), webgpu.mjs (renderer),
│   │   │   │                     map-view.mjs (vue 3D), labels.mjs
│   │   │   ├── building/         exterior, interior, furniture, doorways, doors, textures,
│   │   │   │                     interior-textures, mesh-soup
│   │   │   └── immersive/        immersive-view (visite 3D), player-controls, route-ribbon
│   │   ├── xr/                   ar-session.mjs (WebXR Device API), camera-guide.mjs,
│   │   │                         feature-lab.mjs, xr-features.mjs, image-target.mjs,
│   │   │                         phone-companion.mjs (téléphone relié), guide-renderer.mjs,
│   │   │                         arrow-model.mjs (flèche glTF)
│   │   ├── link/                 mqtt-socket.mjs, phone-link.mjs (lien téléphone ↔ PC),
│   │   │                         message-filter.mjs (deux relais, un seul message),
│   │   │                         link-quality.mjs, phone-requests.mjs, phone-trip.mjs (trajet
│   │   │                         choisi sur le téléphone)
│   │   ├── guidance/             ar-guidance, ar-guide, route-path, route-follower, nav-format,
│   │   │                         voice, phone-pose (calage du téléphone sur le plan),
│   │   │                         figure-view (personnage suivi), stair-route (vraies marches)
│   │   ├── sensors/              geo.mjs (boussole, GPS), qr-scanner.mjs, plaque-reader.mjs,
│   │   │                         haptics.mjs (vibrations), wake-lock.mjs (écran allumé)
│   │   ├── ui/                   un module par écran : search-results, destination-sheet, menu,
│   │   │                         route-panel, nav-card, minimap, scan-overlay, ar-hud, camera-hud,
│   │   │                         visit-sheet, resume-banner, history-controls, toast, focus-trap,
│   │   │                         survey-panel, immersive-hud, access-panel, phone-pairing,
│   │   │                         phone-trip-panel, place-picker, place-qr, qr-cards-page
│   │   ├── diagnostic/           diagnostic.mjs
│   │   ├── tools/                import-plans.mjs, update-precache.mjs, precache-list.mjs,
│   │   │                         check-headers.mjs, check-release.mjs, make-arrow-model.mjs,
│   │   │                         image-size.mjs (Node, non chargés)
│   │   └── tests/                *.test.mjs (node --test), fake-dom.mjs (faux DOM)
│   ├── styles/                   tokens, base, controls, shell, route-card, search, walk,
│   │                             guidance, camera, scan, access, fallback, accessibility, diagnostic,
│   │                             pair, phone, xr-lab, visit, qr-cards, offline
│   ├── index.html                scripts `type="module"` dans le <head>, import map
│   ├── phone.html · xr-lab.html · diagnostic.html
│   ├── qr-cards.html             cartes QR à imprimer
│   ├── offline.html              page hors ligne
│   ├── sw.mjs                    Service Worker module
│   └── manifest.webmanifest      raccourcis « Sortie de secours » et « Scanner »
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
- **Dijkstra** avec tas binaire, **par défaut** ; l'heuristique euclidienne
  admissible (A*) n'est prise qu'avec `?astar` dans l'adresse. `Router.algorithm`
  et chaque résultat nomment l'algorithme et le nombre de cellules
  explorées ; un test vérifie que les deux donnent le même coût.
- **Stratégies** : `ShortestPathStrategy` (escalier 7 m / niveau, ascenseur
  15 m + 3 m / niveau), `AvoidStairsStrategy` (ascenseurs seulement) et
  `EvacuationStrategy` (escaliers seulement, jamais l'ascenseur, § 13.2).
- `findNearest(from, candidates)` : le plus proche d'une liste de lieux en
  une seule recherche (sortie de secours) ; `distancesTo(from, placeIds)` :
  Dijkstra arrêté au dernier lieu atteint (visite de plusieurs lieux).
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
ombres coupées aussi) coupé à `niveau × 3,6 m + 2,2 m`, et `BuildingInterior`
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
  avec palier ; pied de la première volée tourné vers le sol praticable et,
  depuis la v5.1.0, vers le bout que les murs des deux étages laissent
  ouvert).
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

But : le téléphone suit le trajet en réalité augmentée ; sur le PC, un
personnage marche dans la vue 3D de SUP'COM en même temps que lui (v5.1.0,
§ 14 ; jusqu'à la v5.0.0, seule la vue à la première personne avançait).

**Appairage.** *Relier un téléphone* (menu ☰ depuis la v5.1.0, et carte
d'itinéraire) ouvre `ui/phone-pairing.mjs` : code de salle aléatoire
(8 caractères, ~40 bits) et QR code (`qrcode-generator`) de
`phone.html?room=CODE`. L'appareil photo du téléphone ouvre la page dans
Chrome ; le trajet s'y choisit s'il ne l'est pas sur le PC.

**Lien temps réel** (`link/`). Vercel ne sert que des fichiers statiques et
ses fonctions ne partagent pas d'état : les messages passent donc par des
brokers MQTT publics via WebSocket TLS (`wss://broker.emqx.io:8084/mqtt` et
`wss://broker.hivemq.com:8884/mqtt`, les deux à la fois depuis la v5.1.0,
§ 14.1). `mqtt-socket.mjs` est un client MQTT 3.1.1 minimal écrit pour le
projet (CONNECT, SUBSCRIBE, PUBLISH QoS 0, PING ; découpage du flux en
paquets testé en Node). Deux sujets par salle :
`indoor-wayfinder/v1/<CODE>/phone` (écrit par le téléphone) et `…/pc`.

| Message | Sens | Contenu |
|---|---|---|
| `hello` | téléphone → PC | famille d'appareil, sait choisir un trajet |
| `ready` | PC → téléphone | départ (nom, étage), destination, itinéraire ou raison |
| `trip` | téléphone → PC | départ et destination choisis sur le téléphone (v5.1.0) |
| `trip-ok` | PC → téléphone | le trajet retenu par le PC, sa longueur (v5.1.0) |
| `pose` | téléphone → PC, 10/s | position `p` (m) et orientation `q` du `XRViewerPose` |
| `calibrate` | téléphone → PC | pose au départ + cap boussole (ou `null`) |
| `calibrated` | PC → téléphone | source du calage |
| `status` | PC → téléphone, 2/s | consigne, salle, étage, distance restante, arrivée ; `closed` : la visite est fermée sur le PC, la liaison reste |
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
calage, jusqu'à la v5.0.0, la caméra glissait dans les yeux du personnage,
qui disparaissait ; depuis la v5.1.0 il reste visible et marche (§ 14.3).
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
Si un relais tombe, l'autre continue ; si les deux tombent, `LinkChannel`
émet `link-lost`, réessaie toutes les 2 s et émet `link-back` (2,5 s
mesurées) ; le téléphone l'affiche dans la couche AR. (Jusqu'à la v5.0.0, le
QR portait l'indice d'un seul broker, `&b=0`.) *Je suis au départ* n'est actif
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
(≤ 2 m), sauf dans un escalier (§ 14.3) ; changement d'étage affiché. Le suivi
de l'itinéraire, le recalcul hors trajet, les portes et la fenêtre d'arrivée
restent ceux de la visite.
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

`MapView.frameInterval()` : pleine vitesse si l'utilisateur touche la
carte ou si la caméra bouge (> 1 cm), 30 images/s pour les animations de
l'itinéraire, 4 images/s sinon. Mesuré : 720 → 144 images en 5 s (carte
immobile avec itinéraire), 720 → 20 (sans itinéraire).

### 7.4 Service Worker

- **Nom du cache** : `indoor-wayfinder-v<version>-<empreinte>`. `npm run
  precache` (`tools/update-precache.mjs`, liste de `tools/precache-list.mjs`)
  écrit la liste `APP_SHELL` et l'empreinte des fichiers dans `src/sw.mjs` :
  tout fichier modifié nomme un nouveau cache, une mise à jour ne mélange
  jamais deux déploiements ; un test échoue tant que la liste est périmée.
  Les fins de ligne ne comptent pas : Git peut les changer sous Windows.
- **Installation** : chaque fichier est relu sur le réseau
  (`cache: 'reload'`), puis l'ancien cache est supprimé à l'activation.
- **Requêtes** : navigation network-first ; sans réseau, la page gardée
  (chaque page sous son propre chemin), sinon une redirection vers
  `offline.html?page=<chemin>` (jamais pour `offline.html` elle-même, jamais
  hors du site) ; ressources cache-first.
- **Côté page** (`AppUpdates`, `app/pwa.mjs`, Service Worker `type: 'module'`) :
  `activate` ne recharge pas les onglets ; la page se recharge une seule
  fois quand un nouveau Service Worker prend la main, et attend la fin d'un
  guidage en cours. À la première visite, « Application gardée sur
  l'appareil » s'affiche quand tout est en cache.
- Testé sur le vrai `sw.mjs`, exécuté dans un contexte `vm` avec un faux
  cache et un faux réseau (`tests/service-worker.test.mjs`).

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
dans `src/assets/buildings/supcom/`, puis relancer l'import.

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

**Dans l'application (v5.0.0).** `building.json` liste les 15 cartes du
bâtiment (`qrCodes`). `core/checkpoints.mjs` raconte le trajet par ses
cartes et donne la prochaine à scanner, en mètres de marche ; le mode
caméra lit les cartes sur sa propre image. `src/qr-cards.html`
(`core/qr-cards.mjs`, `ui/qr-cards-page.mjs`) les imprime, 6 par page A4,
chacune avec le lien `…/?depart=ID` ; `?lieux=ID,ID` pour des lieux
choisis. Le QR est dessiné par qrcode-generator 1.4.4 (déjà épinglé), sans
service externe, et la page est gardée hors ligne.

## 11. Installation et vérifications

```bash
git clone https://github.com/yessinomhiri-cpu/indoor-wayfinder.git
cd indoor-wayfinder
# aucune dépendance npm : Three.js et jsQR sont chargés depuis le CDN épinglé
npm test                                    # 344 tests (≈ 3 min) : routage, états d'accès, guidage AR, mode caméra, voix, diagnostic, extérieur, patrons, sortie de secours, visite, écrans, Service Worker, en-têtes, version
npm run serve                               # sert src/ sur http://localhost:8000
npm run precache                            # après toute modification de src/ : liste et nom du cache
npm run check-headers                       # en-tête complet de chaque fichier de src/
npm run check-release                       # une seule version partout, CHANGELOG, liens des documents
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
modification d'un fichier de `src/`, lancer `npm run precache` : le nom du
cache suit la version et l'empreinte des fichiers (§ 7.4), il n'y a plus
de `CACHE_NAME` à changer à la main. Avant une nouvelle version : changer
la version dans `package.json`, `app/app.mjs`, `sw.mjs`,
`diagnostic/diagnostic.mjs`, le README, le CHANGELOG, les documents et
`ATTRIBUTION.md`, puis `npm run check-release`.

Déploiement actif (Vercel) :

```bash
vercel --prod --yes
```

Adresse : <https://indoor-wayfinder-lyart.vercel.app>.

GitHub Pages est demandé par le cahier des charges. Le site étant le
dossier `src/`, le workflow `.github/workflows/pages.yml` le publie : à
chaque push sur `main` (ou à la demande), un premier job lance `npm test`
(Node 26), puis un second publie `src/` tel quel
(`actions/upload-pages-artifact`, `actions/deploy-pages`). Il reste au
propriétaire du dépôt (accès admin) à choisir **GitHub Actions** dans
**Settings → Pages → Source** ; d'ici là, les tests tournent et la
publication est sautée. Une fois activé, le même site statique est servi en HTTPS ; aucun serveur
applicatif n'est nécessaire. Sur Vercel, le dossier de sortie est `src/`.

## 13. Nouveautés 5.0.0 (sprints 8 à 13)

Toutes avec les technologies du cahier des charges (PWA, Service Worker,
`localStorage`, WebXR, Vibration, Screen Wake Lock, BarcodeDetector et
jsQR, modules ES6, Dijkstra, patrons) ; aucune nouvelle bibliothèque : le
chargeur glTF est celui de Three.js r187.

### 13.1 Patrons Observer, Façade et Commande

- **Observer** — `Observable` (`core/observable.mjs`) : `subscribe`,
  `unsubscribe`, `once`, `notify` ; l'erreur d'un abonné (synchrone ou
  asynchrone) est signalée sans empêcher les autres d'être prévenus.
  L'étendent `Compass`, `GpsTracker`, `QrScanner`, `SurveyStore`,
  `AccessControl`, `LinkChannel`, `ScreenWakeLock`, `NavigationService`,
  `CommandHistory` et `InstallPrompt`.
- **Façade** — `NavigationService` (`app/navigation-service.mjs`) : départ,
  destination, stratégie, itinéraire, phrase de la carte, distances en
  cache, instantanés (`snapshot` / `restore`) ; aucun accès au DOM, testée
  sur le vrai bâtiment. Ses changements sont notifiés (`NAV_CHANGE`).
- **Commande** — `CommandHistory` (`core/commands.mjs`) :
  `SelectDestinationCommand`, `SetStartCommand`, `ChangeStrategyCommand`,
  `CancelRouteCommand`, `EvacuateCommand` ; chaque commande garde
  l'instantané d'avant et s'annule en une étape. Boutons ↶ / ↷
  (`ui/history-controls.mjs`), Ctrl+Z / Ctrl+Y jamais dans un champ de
  texte ni pendant un guidage ; une annulation ne touche pas la position
  suivie par l'AR ou le GPS.
- `app.mjs` ne garde plus d'état de navigation : les écrans sont des
  modules de `ui/`, testés sur un faux DOM (`tests/fake-dom.mjs`).

### 13.2 Sortie de secours

`core/evacuation.mjs` : la sortie la plus proche à pied, en une recherche
(`Router.findNearest`), par les escaliers, jamais l'ascenseur
(`EvacuationStrategy`). Les sorties sont les ouvertures des portes du plan
vers l'air libre (`BuildingMap.exits` : 74 ouvertures, 36 portes ; une cour
intérieure fermée par le bâtiment n'en est pas une) ; pendant une
évacuation, les portes sur horaires s'ouvrent de l'intérieur, sur
l'itinéraire comme dans la vue 3D. Points d'entrée : bouton rouge du plan,
mode caméra, AR, téléphone relié (deux appuis en 4 s, `ConfirmTap`),
raccourci de l'écran d'accueil (`?urgence=1`). Sans position, l'écran de
scan s'ouvre et la sortie suit le QR lu ou le départ choisi (2 min) ; une
position exacte de moins de 15 min sert de départ. Un départ corrigé
pendant l'évacuation (carte QR, plaque, liste, plan) relance la recherche.

### 13.3 Cartes QR du trajet

`core/checkpoints.mjs` : les cartes de `building.json` (`qrCodes`) le
long de l'itinéraire, la prochaine à scanner (« Prochain QR : …, dans
14 m », en mètres de marche : `RoutePath.walked()` ne compte pas la volée
de marches), jamais celle où l'on se trouve. Le mode caméra lit les cartes
sur sa propre image (BarcodeDetector, sinon jsQR ; toutes les 400 ms,
images de 960 px au plus) et repart de la carte lue par la même commande
annulable qu'un scan.

### 13.4 Dernière position

`core/session-store.mjs` (`localStorage`) : la position, sa source et son
heure, pour ce bâtiment seulement ; oubliée après 12 h. À l'ouverture
suivante sans départ, `ui/resume-banner.mjs` propose « Continuer » ou
« Rescanner » ; pour une position ancienne ou estimée (podomètre, AR, GPS),
« Scanner le QR » passe en premier.

### 13.5 Visite de plusieurs lieux

`core/visit-planner.mjs` : 2 à 6 lieux ; matrice des coûts de marche
orientés mesurée par Dijkstra (`Router.distancesTo`), puis tous les ordres
essayés (720 au plus) : l'ordre le plus court est exact. « Revenir au
départ » réordonne sans nouveau calcul. `VisitTour` enchaîne les étapes ;
`ui/visit-sheet.mjs` est la feuille du menu.

### 13.6 PWA : installation et hors ligne

`app/pwa.mjs` : `InstallPrompt` garde `beforeinstallprompt` pour l'entrée
du menu (la fenêtre s'ouvre dans le geste), suit `appinstalled` et le
mode autonome ; sur iPhone, la marche à suivre. `watchNetworkStatus` :
étiquette « Hors ligne » et messages. `withoutLaunchParams` retire
`?depart`, `?destination`, `?urgence` et `?scan` de l'adresse une fois
appliqués. `app/offline-page.mjs` : la page hors ligne n'ouvre que la page
demandée du même site, et seulement au retour du réseau.

### 13.7 Recherche

`core/search-rank.mjs` (recherche et visite) : texte sans accents, codes
comparés sans tiret ni espace (« b205 » = « B2-05 »), début de mot,
plusieurs mots, fautes de frappe (distance de Damerau-Levenshtein
restreinte : 1 faute dès 5 lettres, 2 dès 8) et sons du français (« ph »
→ « f », « th » → « t », lettres doublées) ; aucune bibliothèque. Une
recherche de code ne remonte pas de salles au hasard.

### 13.8 Liaison téléphone

`link/link-quality.mjs` : ping / pong toutes les 3 s, aller-retour lissé,
pings perdus, liaison « muette » après 8 s ; une connexion MQTT muette
depuis 50 s est fermée puis rouverte. `link/phone-requests.mjs` : sur le
relais public (QoS 0), une requête est renvoyée toutes les 2,5 s jusqu'à
la réponse (3 essais) et une répétition reçoit la même réponse sans
refaire le travail. Le téléphone n'envoie que sa famille d'appareil.

### 13.9 Capteurs et flèche glTF

`sensors/wake-lock.mjs` (`ScreenWakeLock`) : écran gardé allumé pendant
l'AR, le mode caméra et la liaison, repris après que la page a été
masquée. `sensors/haptics.mjs` : motifs de vibration nommés, aucun avant le
premier toucher. `src/assets/models/arrow.gltf` (240 sommets, produit par
`tools/make-arrow-model.mjs`) est chargé à la demande par le `GLTFLoader`
de Three.js r187 (`xr/arrow-model.mjs`) ; la forme intégrée reste en
secours.

### 13.10 Qualité du code

`tools/check-headers.mjs` (`npm run check-headers`) : l'en-tête de chaque
fichier de `src/` (Module = son chemin, dates réelles, version x.y.z).
`tools/check-release.mjs` (`npm run check-release`) : la même version
dans `package.json`, le code, le README, le CHANGELOG, les documents et
`ATTRIBUTION.md`, et des liens de documents vers des fichiers qui
existent. Les deux sont aussi des tests.

## 14. Nouveautés 5.1.0 (sprint 14)

Le téléphone relié, corrigé après un essai complet de la v5.0.0 avec deux
navigateurs : « je scanne le QR du PC, je choisis mon trajet sur le
téléphone, et quand je marche le personnage marche sur le PC ». Mêmes
technologies, aucune bibliothèque ni service de plus.

### 14.1 Deux relais à la fois

Mesuré le 25 décembre : l'appairage restait bloqué 2 fois sur 3. Le broker
public EMQX est fait de deux serveurs derrière un même nom, qui cessent par
moments de se passer les messages : un PC sur l'un et un téléphone sur
l'autre sont « connectés » sans jamais s'entendre. `LinkChannel`
(`link/phone-link.mjs`) rejoint donc les deux relais du projet et envoie
chaque message par les deux ; `link/message-filter.mjs` n'en garde qu'un
exemplaire (session `s` et numéro `m`) et écarte une pose, un état ou un
repère arrivé après un plus récent. Un seul relais qui répond suffit ; 15 s
pour se connecter, puis le téléphone réessaie seul tant que sa page est
ouverte.

### 14.2 QR d'abord, trajet choisi sur le téléphone

`link/phone-trip.mjs` : `TripChoice` garde sur le téléphone le trajet que
tient le PC et, par-dessus, les choix qu'il n'a pas encore confirmés
(message `trip`, renvoyé par `phone-requests.mjs` jusqu'à `trip-ok`).
`ui/phone-trip-panel.mjs` pose les deux questions, « Où êtes-vous ? » puis
« Où allez-vous ? », avec `ui/place-picker.mjs`, qui reprend la recherche
tolérante du PC (`core/search-rank.mjs`). Le PC reste le seul à calculer
l'itinéraire (façade `NavigationService`) ; un trajet changé sur le PC
s'affiche sur le téléphone, et après une arrivée le trajet suivant part de
là. Le PC avertit à côté du QR quand son adresse ne peut pas marcher sur un
téléphone (`localhost`, ou `http://` : ni caméra ni AR).
`app/fresh-page.mjs` : la page du téléphone, neuve, ne tourne jamais avec les
modules gardés hors ligne de la version d'avant ; elle les efface et se
recharge une fois.

### 14.3 Le personnage marche

`guidance/figure-view.mjs` (sans Three.js, testé en Node) :

- `FigureCamera` : la caméra reste 3,4 m derrière le personnage, au-dessus
  de l'épaule droite. Ce qui passe entre les deux (mur, porte, dalle, volée)
  est coupé par le plan proche de la caméra ; le reste laisse voir sa
  silhouette : il ne quitte jamais l'écran. Depuis la v5.1.1 la
  vue à la première personne est celle par défaut (`ImmersiveView.eyes`) ;
  *Voir le personnage* donne celle-ci ;
- `standOnStairs` : dans un escalier, la hauteur du téléphone dit la marche,
  que le téléphone mesure bien, et sa position dit le côté du palier.

Les jambes avancent avec les mètres marchés
(`render/immersive/start-avatar.mjs`). Les étages que l'itinéraire traverse
sont construits pendant que le personnage attend, un par image.

### 14.4 L'itinéraire par les vraies marches

Les étapes du routeur se rejoignent au point de l'escalier sur le plan, à 1
à 7 m de la première marche : assez pour une visite au clavier, pas pour
quelqu'un qui marche avec un téléphone. `guidance/stair-route.mjs`
(`joinStairs`) mène chaque étape à la première marche des volées dessinées,
fait partir la suivante de la dernière, et ajoute les étages traversés entre
deux volées. Ces chemins évitent les marches et la trémie, que le plan
compte comme du sol (`Router.findRoute(…, { avoid })`) ; là où le plan laisse
la cage pleine, l'étape du routeur est prolongée tout droit. C'est un
générateur : une recherche par image, pendant que le personnage attend.

Sens des escaliers : le nom de l'escalier sur le plan est près d'un bout, et
la première marche était mise de ce côté. Pour *Escalier Bloc A (2)* et
*Escalier Bloc B (2)*, du rez-de-chaussée à l'étage 1, un mur ferme ce bout
sur les deux étages ; `core/stairwells.mjs` prend désormais le bout que les
murs laissent ouvert. Les sept autres volées ne changent pas (les plans n'y
disent rien de plus) : **le sens de chacune est à vérifier sur place**.

### 14.5 Vérifications

- 400 tests Node, dont : deux relais en mémoire (copies, retards, relais
  muet), trajet choisi sur le téléphone, caméra derrière le personnage et
  marches montées sur des trajets entiers, itinéraires par la première et la
  dernière marche, sens des escaliers.
- Scénario complet, deux Chrome (le PC, un téléphone Android à l'AR simulée)
  et les deux vrais relais : QR lu sur l'écran du PC, liaison en 2,5 à 4 s,
  trajet choisi sur le téléphone, personnage affiché moins de 2 s après ; accueil →
  B1-05 par l'escalier, arrivée sur les deux écrans, second trajet depuis là.
  Liaison aussi vérifiée avec le PC et le téléphone sur deux serveurs EMQX
  différents, le cas qui bloquait en v5.0.0.
- Retard, côté téléphone hors du navigateur (deux Chrome sur un même
  ordinateur se ralentissent) : 0,06 s, écart moyen 0,07 m (95 % sous
  0,22 m, 0,56 m au plus), hauteur à 1 cm près, personnage toujours à
  l'écran, 400 positions reçues sur 400, aller-retour 0,17 à 0,33 s.
- Marches simulées en montée, en descente et sur deux étages : jamais « Hors
  itinéraire » dans l'escalier, aucun recalcul, aucun saut de caméra.
- **À faire** : essai avec un vrai téléphone dans le bâtiment (suivi ARCore,
  sens des escaliers).
