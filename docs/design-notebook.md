# Design notebook — Indoor Wayfinder

**Version :** 5.1.1
**Mise à jour :** 25 décembre 2026
**Cahier des charges :** v1.0 — 24 octobre 2026 (périmètre élargi à la demande du superviseur : campus SUP'COM complet, plusieurs étages, boussole, GPS extérieur, rendu WebGPU ; v4 : visite 3D immersive pilotée par l'utilisateur, arborescence imposée, boucle d'animation explicite, code générique pour tout bâtiment, états des portes et des ascenseurs)
**v5 (sprints 8 à 13, améliorations de l'équipe avec les seules technologies du cahier des charges) :** patrons Observer, Façade et Commande dans le code, sortie de secours, cartes QR du trajet et à imprimer, visite de plusieurs lieux, dernière position, PWA installable et hors ligne, recherche tolérante, en-têtes et version vérifiés ; aucune décision du superviseur n'est changée
**v5.1 (sprint 14, correction de la liaison téléphone ↔ PC, sans technologie nouvelle) :** QR d'abord, trajet choisi sur le téléphone, personnage qui marche et monte les escaliers dans la vue 3D du PC, les deux relais MQTT du projet à la fois
**Équipe :** Yassine Mhiri, Oussema Harrabi, Amin Jarbaoui

## 1. Concept et acteurs

**Problème :** dans le bâtiment de SUP'COM (trois blocs circulaires A, B, C, un
hall central et quatre niveaux), un visiteur ne sait pas où il est et perd du
temps à chercher une salle. Les plans muraux sont statiques et le GPS ne
fonctionne pas à l'intérieur.

**Solution :** une PWA qui charge les **vrais plans de SUP'COM**, localise le
visiteur par QR codes (GPS à l'extérieur), calcule un itinéraire multi-étages
avec Dijkstra et le montre en 3D (WebGPU) puis au sol en réalité augmentée
(WebXR), orienté par la boussole.

| Acteur | Besoin |
|---|---|
| Visiteur, étudiant, candidat | Savoir où il est, trouver une salle, un amphi, une sortie |
| Administration | Signalisation complémentaire sans infrastructure |
| Équipe (relevé) | Nommer les salles et corriger les passages absents du plan |
| Jury / enseignant | Démonstration réelle dans le bâtiment |
| Système | Scanner, campus, routage, rendu WebGPU, session AR, capteurs |

## 2. Cas d'utilisation

```mermaid
flowchart LR
    V[Visiteur] --> U1[Scanner un QR / choisir un départ]
    V --> U2[Choisir une destination]
    V --> U3[Voir l'itinéraire en 3D / plan]
    V --> U4[Guidage AR : flèche + chevrons]
    V --> U5[Activer le GPS à l'extérieur]
    V --> U6[Itinéraire sans escaliers]
    V --> U8[Sortie de secours : la plus proche, par les escaliers]
    V --> U9[Visiter plusieurs lieux dans l'ordre le plus court]
    V --> U10[Annuler / rétablir un choix]
    V --> U11[Installer l'application, l'utiliser hors ligne]
    E[Équipe] --> U7[Mode relevé : nommer une salle, signaler un passage]
    E --> U12[Imprimer les cartes QR du bâtiment]
    U1 --> S[Système]
    U2 --> S
    U3 --> S
    U4 --> S
    U5 --> S
    U6 --> S
    U7 --> S
    U8 --> S
    U9 --> S
    U10 --> S
    U11 --> S
    U12 --> S
    S --> D[(src/assets/buildings/supcom/map.json)]
```

## 3. Architecture composants

```mermaid
flowchart TB
    subgraph Browser["Chrome — HTTPS"]
        UI[src/index.html + styles/*.css<br/>UI + accessibilité]
        MAIN[scripts/main.mjs<br/>point d'entrée]
        APP[app/app.mjs<br/>contrôleur]
        NAVS[app/navigation-service.mjs<br/>NavigationService — façade]
        CMD[core/commands.mjs<br/>CommandHistory — commande]
        OBS[core/observable.mjs<br/>Observable — base des sujets observés]
        EVAC[core/evacuation.mjs + checkpoints.mjs<br/>sortie de secours, cartes QR du trajet]
        VISIT[core/visit-planner.mjs<br/>visite de plusieurs lieux]
        STORE[core/session-store.mjs<br/>dernière position — localStorage]
        PWA[app/pwa.mjs<br/>mises à jour, installation, réseau]
        LINK[link/*<br/>liaison téléphone — MQTT]
        OFFLINE[offline.html<br/>page hors ligne]
        LOADER[core/building-loader.mjs<br/>bâtiment générique]
        NAV[core/building.mjs + router.mjs + strategies.mjs<br/>BuildingMap + Router Dijkstra]
        ACCESS[core/access.mjs<br/>portes, ascenseurs, horaires]
        LOOP[render/animation-loop.mjs<br/>boucle d'animation]
        GPU[render/webgpu.mjs<br/>WebGPURenderer]
        VIEW[render/map-view.mjs<br/>vue 3D]
        BLD[render/building/*<br/>extérieur, intérieur, mobilier, portes]
        WALK[render/immersive/immersive-view.mjs<br/>visite 3D première personne]
        HUD[ui/immersive-hud.mjs<br/>consigne, mini-carte, étages]
        SEARCH[ui/search-results.mjs<br/>recherche]
        RANK[core/search-rank.mjs<br/>classement tolérant aux fautes]
        XRS[xr/ar-session.mjs<br/>WebXR Device API]
        CAM[xr/camera-guide.mjs<br/>mode caméra]
        GUIDE[guidance/*<br/>localisation, carte, voix]
        SENS[sensors/*<br/>boussole, GPS, QR]
        DIAG[diagnostic.html<br/>diagnostic AR WebGPU]
        SW[sw.mjs<br/>cache hors ligne]
    end
    CDN[jsDelivr, versions figées<br/>Three.js r187 WebGPU + GLTFLoader, jsQR,<br/>qrcode-generator, Tesseract.js]
    DATA[assets/buildings/&lt;id&gt;/<br/>building.json + map.json]
    BUILD[tools/import-plans.mjs]
    ARCGIS[(ArcGIS Online<br/>plans SUP'COM)]
    OSM[(OpenStreetMap)]
    XR[WebXR + XRGPUBinding / ARCore]

    UI --> MAIN --> APP
    APP --> LOADER --> DATA
    APP --> NAVS --> NAV --> ACCESS
    APP --> CMD --> NAVS
    NAVS --> EVAC --> NAV
    APP --> VISIT --> NAV
    APP --> STORE
    APP --> PWA --> SW
    SW -.-> OFFLINE
    APP --> LINK
    SEARCH --> RANK
    OBS -.-> NAVS
    OBS -.-> CMD
    OBS -.-> SENS
    OBS -.-> LINK
    APP --> VIEW --> LOOP --> GPU
    VIEW --> BLD
    APP --> HUD --> WALK --> LOOP
    APP --> SEARCH
    APP --> XRS --> XR
    XRS --> GPU
    XRS --> GUIDE
    APP --> CAM --> GPU
    APP --> SENS
    GUIDE --> NAV
    DIAG --> GPU
    BUILD --> ARCGIS
    BUILD --> OSM
    BUILD --> DATA
    CDN --> MAIN
    SW -.-> UI
```

## 4. Séquence — du scan à la flèche orientée (AR ou caméra)

```mermaid
sequenceDiagram
    actor Visiteur
    participant UI
    participant Main as app.mjs + NavigationService
    participant Scanner
    participant Router as Router
    participant View as MapView
    participant AR as ARGuide
    participant Camera as CameraGuide
    participant Compass
    participant Voice as VoiceAnnouncer
    participant WebXR

    Visiteur->>UI: SCANNER
    UI->>Scanner: start(video, canvas)
    Scanner-->>Main: onDetect("ENTREE_PRINCIPALE")
    Main-->>UI: « Vous êtes ici : Entrée principale (RDC) »
    Visiteur->>UI: DESTINATION → Local A3-18
    Main->>Router: findRoute(ENTREE_PRINCIPALE, A3-18)
    Router-->>Main: legs RDC + E3, escalier Bloc A, 71 m, étapes
    Main->>View: setState(position, destination, route)
    View-->>Visiteur: tube cyan + chevrons + balise (WebGPU)
    Visiteur->>UI: Démarrer le guidage
    Main->>Voice: première consigne
    alt AR disponible sur le téléphone
        Main->>AR: start(route, position)
        AR->>WebXR: requestSession('immersive-ar', webgpu + hit-test)
        WebXR-->>AR: XRFrame (XRGPUBinding)
        Compass-->>AR: cap vrai de la caméra (a priori)
        loop chaque image
            WebXR-->>AR: pose caméra ARCore (6 DoF)
            AR->>AR: ARGuidance : position sur le plan, recalage sur les murs
            AR-->>Visiteur: chevrons au sol, flèche 3D, HUD, voix
        end
        AR->>Main: hors itinéraire → recalcul / arrivée → vibration
    else AR indisponible ou refusée
        Main->>Camera: start(route, position)
        Camera->>Compass: cap + pas (0,7 m par pas)
        Camera-->>Visiteur: vidéo caméra + flèche WebGPU + carte + voix
        Camera->>Main: changement d'étage confirmé / QR suivant
    end
```

## 5. Modèle de données

```mermaid
classDiagram
    class BuildingMap {
        +origin lat lon
        +floors[4]
        +connectors
        +places
        +cells[] grille 25 cm
        +getPlace(id)
        +toLocal(lat, lon)
        +toLatLon(x, y)
        +snap(level, x, y)
        +renamePlace(id, name)
    }
    class Router {
        -RouteStrategy strategy
        +algorithm
        +findRoute(from, to)
        +distancesFrom(from)
        +distancesTo(from, placeIds)
        +findNearest(from, candidates)
        +setStrategy(strategy)
    }
    class RouteStrategy {
        <<interface>>
        +connectorCost(connector, levels)
    }
    class ShortestPathStrategy
    class AvoidStairsStrategy
    class EvacuationStrategy
    class Observable {
        +subscribe(listener)
        +once(listener)
        +notify(args)
    }
    class NavigationService {
        +position
        +route
        +setPlace(id, source)
        +selectDestination(id)
        +setStrategy(id)
        +snapshot()
        +restore(snapshot)
    }
    class CommandHistory {
        +canUndo
        +canRedo
        +execute(command)
        +undo()
        +redo()
    }
    class Command {
        <<abstract>>
        +execute()
        +undo()
        +redo()
    }
    class MapView {
        +init() WebGPU
        +setFloor(level)
        +setState(current, destination, route)
        +setGps(fix)
        +setHeading(deg)
        +setViewMode(mode)
    }
    class BuildingExterior {
        +group
        +sun
        +viewpoint
        +setCut(height)
    }
    class BuildingInterior {
        +group
        +show(levels)
        +setWallHeight(h, ceilings)
        +clearFurnitureAlong(level, cells)
        +pickTargets
    }
    class AnimationLoop {
        +add(system)
        +setView(view)
        +stats
    }
    class ImmersiveView {
        +start(route, options)
        +update(time)
        +render(renderer)
        +useConnector(level)
        +stop()
    }
    class AccessControl {
        +setDoorMode(id, mode)
        +setConnectorAvailable(id, ok)
        +blockedCells(floor)
    }
    class ARGuide {
        +prepare()
        +start(route, position)
        +stop()
    }
    class ARGuidance {
        +begin(start, route, startXR, yaw, heading)
        +update(xr, yaw, time) state
        +alignToRoute(yaw)
        +snapTo(place, xr)
        +setRoute(route)
    }
    class Compass {
        +heading
        +subscribe(listener)
    }
    class GpsTracker {
        +fix
        +subscribe(listener)
    }
    class SurveyStore {
        +nameRoom(code, name)
        +addPassage(passage)
        +undo()
        +toCorrections()
    }
    Router --> BuildingMap
    Router --> RouteStrategy
    RouteStrategy <|-- ShortestPathStrategy
    RouteStrategy <|-- AvoidStairsStrategy
    RouteStrategy <|-- EvacuationStrategy
    Observable <|-- NavigationService
    Observable <|-- CommandHistory
    Observable <|-- Compass
    Observable <|-- GpsTracker
    Observable <|-- SurveyStore
    Observable <|-- AccessControl
    NavigationService --> Router
    NavigationService --> BuildingMap
    CommandHistory o-- Command
    Command ..> NavigationService
    MapView --> BuildingMap
    MapView *-- BuildingExterior
    MapView *-- BuildingInterior
    BuildingInterior --> BuildingMap
    MapView --> AnimationLoop
    ImmersiveView --> AnimationLoop
    ImmersiveView --> MapView
    Router --> AccessControl
    BuildingExterior --> BuildingMap
    ARGuide --> Compass
    ARGuide --> ARGuidance
    ARGuidance --> BuildingMap
    GpsTracker --> BuildingMap
```

**Place** : `{ id, code, name, kind (amphi|room|place|stairs|lift), level, x, y, area, bbox, block, official }`.
**Connector** : `{ id, kind, name, x, y, levels[] }` — un escalier relie deux
niveaux consécutifs, un ascenseur tous les niveaux qu'il dessert.

## 6. Déploiement (UML simplifié)

```mermaid
flowchart LR
    DEV["«device» Poste équipe"] -->|npm run import-plans| DATA["«artifact» src/assets/buildings/supcom/map.json"]
    DEV -->|git push + PR| GH["«node» GitHub main"]
    GH -->|vercel --prod| VERCEL["«node» HTTPS Vercel — actif"]
    GH -.->|GitHub Actions : npm test puis src/| PAGES["«node» GitHub Pages — workflow prêt, à activer"]
    VERCEL --> PHONE["«device» Chrome Android"]
    PAGES -.-> PHONE
    PHONE --> ARCore["«device» ARCore + WebXR/WebGPU"]
    CDN["«artifact» jsDelivr r187 + jsQR"] --> PHONE
```

Vercel est le déploiement actif. GitHub Pages est demandé par le cahier des
charges : le workflow `.github/workflows/pages.yml` lance `npm test` puis
publie `src/` tel quel à chaque push sur `main`. Il reste au propriétaire
du dépôt (accès admin) à choisir **GitHub Actions** dans Settings → Pages ;
le workflow fait tourner les tests, la publication attend ce choix
(le site est en ligne sur Vercel). Le cache hors ligne porte la version et
une empreinte des fichiers (`npm run precache`) : un déploiement ne mélange
jamais deux versions.

## 7. Patrons de conception

| Patron | Usage |
|---|---|
| **Observer** | `Observable` (`core/observable.mjs`) : `subscribe`, `once`, `notify` ; une erreur d'un abonné, synchrone ou asynchrone, n'empêche pas les autres d'être prévenus. L'étendent `Compass`, `GpsTracker`, `QrScanner`, `SurveyStore`, `AccessControl`, `LinkChannel`, `ScreenWakeLock`, `NavigationService`, `CommandHistory` et `InstallPrompt` ; chaque changement de position rafraîchit l'itinéraire, la vue 3D et les distances |
| **Strategy** | `RouteStrategy` : `ShortestPathStrategy`, `AvoidStairsStrategy` (ascenseurs seulement) et `EvacuationStrategy` (escaliers seulement, jamais l'ascenseur) fixent le coût des escaliers et des ascenseurs (`core/strategies.mjs`) |
| **Facade** | `NavigationService` (`app/navigation-service.mjs`) masque le bâtiment, le routeur et sa stratégie : départ, destination, itinéraire, phrase de la carte, distances en cache, instantanés ; sans DOM, testée sur le vrai bâtiment. `ARGuide` masque WebXR ; `render/webgpu.mjs` masque la création WebGPU |
| **Command** | `CommandHistory` (`core/commands.mjs`) : choix annulables — destination, départ, stratégie, itinéraire effacé, sortie de secours (`EvacuateCommand`) — par les boutons ↶ / ↷ et Ctrl+Z / Ctrl+Y ; actions du mode relevé annulables (`SurveyStore.undo`) |

## 8. Choix techniques

- **Plans réels** : la couche publique ArcGIS de SUP'COM (celle de l'ancien
  SupNav) fournit murs, portes, escaliers et ascenseurs des 4 niveaux ;
  OpenStreetMap fournit les bâtiments voisins. Le script d'import produit un
  seul JSON hors ligne.
- **Grille plutôt que graphe dessiné à la main** : 25 cm, portes ouvertes à
  partir des symboles de porte ; Dijkstra (tas binaire, heuristique A*
  optionnelle) sur les cellules de tous les étages, arêtes verticales =
  escaliers / ascenseurs. Les salles sont les régions fermées par murs et portes.
- **WebGPU uniquement** : `WebGPURenderer` (Three.js r187) pour la vue 3D et
  pour l'AR (fonctionnalité de session `webgpu`, `XRGPUBinding`). Aucun
  renderer n'est créé sans adaptateur WebGPU. La liaison WebXR/WebGPU est
  encore derrière `chrome://flags/#webxr-webgpu-binding` dans Chrome.
- **Boussole** : cap de la caméra arrière via la matrice DeviceOrientation,
  déclinaison +3,5° ; le décalage entre le nord et le monde AR oriente flèche
  et chevrons selon le cap réel du couloir.
- **GPS seulement dehors** : précision 5–30 m, inutilisable entre deux
  couloirs ; à l'intérieur, les QR codes restent la référence.
- **Cache-first pour les assets, network-first pour la navigation** ; hors
  ligne, une page non gardée mène à `offline.html` (redirection du Service
  Worker) au lieu de l'accueil.
- **Dijkstra par défaut** (A* seulement avec `?astar`), comme ci-dessus.
- **Sortie de secours** : la sortie la plus proche à pied en une seule
  recherche (`Router.findNearest`), par les escaliers, jamais l'ascenseur
  (`EvacuationStrategy`) ; les sorties sont les ouvertures des portes du
  plan vers l'extérieur.
- **Visite de plusieurs lieux** : tous les ordres sont essayés (720 pour 6
  lieux) sur des distances de marche mesurées par Dijkstra
  (`Router.distancesTo`) : l'ordre est exact, pas une approximation.
- **Recherche tolérante sans bibliothèque** (`core/search-rank.mjs`) :
  accents retirés, distance de frappe, sons du français, codes sans tiret.
- **Dernière position** dans `localStorage` (12 h au plus), jamais envoyée.

## 9. Plan de test

| Test | Attendu |
|---|---|
| Campus + routage | 400 tests Node au total (`npm test`, `src/scripts/tests/`) ; campus et routage : données, amphis ≈ 310 m², alias QR, GPS, toutes les paires de lieux, sans escaliers ; Dijkstra par défaut, A* de même coût en explorant moins (`router-algorithms.test.mjs`) |
| AR (simulateur) | session `webgpu` + `hit-test`, images rendues, ancre, sortie |
| Guidage AR | 12 marches simulées (`guidance.test.mjs`) : erreur moyenne < 0,6 m malgré une boussole faussée de ±15°, escaliers, recalcul, demi-tour |
| Mode caméra | pas (0,7 m) simulés (`camera-guide.test.mjs`), marche Entrée → Amphi IBN KHALDOUN, escalier jusqu'à l'étage 3 ; clavier dans Chrome |
| Boussole | cap téléphone debout nord/est, téléphone à plat ; filtre et déclinaison |
| QR | 15 cartes décodées par l'application (`scanImage`) |
| Vue 3D | coupe de jour de chaque étage (salles, murs coupés, escaliers, ascenseurs, 4 amphithéâtres avec gradins), « Tous » empilé, vue Plan de nuit, toucher = position |
| Vue Campus | maquette de jour d'après la vidéo officielle SUP'COM (tours, aile vitrée, arche, enseigne, drapeaux, parvis, ombres) ; contours testés (`exterior.test.mjs`) ; aucun asset externe chargé |
| Voix | une annonce par virage (12 m puis 3 m), escalier et arrivée une fois, demi-tour au plus toutes les 8 s |
| Diagnostic | verdicts `diagnostic.test.mjs` : HTTPS, WebGPU, WebXR, XRGPUBinding, caméra, boussole |
| AR (téléphone) | Samsung S23, Chrome + ARCore + flag WebXR/WebGPU — **à valider** |
| Hors ligne | shell, plan du campus et Three.js r187 après un premier chargement ; le vrai `sw.mjs` exécuté dans un contexte `vm` (`service-worker.test.mjs`) : installation, activation, pages en ligne et hors ligne, page hors ligne ; Chrome : réseau coupé, serveur arrêté |
| Patrons | `observable.test.mjs`, `navigation-service.test.mjs` (façade sur le vrai bâtiment), `commands.test.mjs` (annuler / rétablir, sortie de secours annulée en une étape) |
| Sortie de secours | `exits.test.mjs` (ouvertures vers l'air libre, pas les cours intérieures), `evacuation.test.mjs` (la plus proche par les escaliers, déjà dehors, sans position) |
| Cartes QR, visite, dernière position | `landmarks.test.mjs` (trajet raconté par ses cartes), `qr-cards.test.mjs` (6 par page A4), `visit-planner.test.mjs` (comparé aux 720 ordres de 6 lieux), `visit-sheet.test.mjs`, `session-store.test.mjs` |
| Écrans | `ui-dialogs.test.mjs`, `ui-guidance.test.mjs` sur un faux DOM (`fake-dom.mjs`) |
| Liaison téléphone | `phone-link.test.mjs`, `phone-pairing.test.mjs`, `link-quality.test.mjs`, `phone-requests.test.mjs`, `link-relays.test.mjs` (deux relais, copies et retards), `phone-trip.test.mjs` (trajet choisi sur le téléphone) : relais en mémoire, minuteries simulées ; scénario complet avec deux navigateurs et les vrais relais |
| Personnage suivi | `figure-view.test.mjs` (caméra derrière lui sur des trajets entiers, marches montées), `stair-route.test.mjs` (l'itinéraire passe par la première et la dernière marche), `walkability.test.mjs` (sens des escaliers) |
| PWA | `pwa.test.mjs` (installation, réseau, paramètres de lancement), `manifest.test.mjs` (raccourcis, captures, publication) |
| Recherche | `search-rank.test.mjs` : « b205 », « amfi », « amphi khal » sur le vrai bâtiment |
| En-têtes et version | `headers.test.mjs` (en-tête complet de chaque fichier de `src/`), `release.test.mjs` (une seule version, CHANGELOG, liens des documents) |

## 10. Risques et mitigation

| Risque | Mitigation |
|---|---|
| Liaison WebXR/WebGPU non publiée dans Chrome | Flag documenté ; diagnostic ; **mode caméra** en repli ; pas de repli WebGL (exigence WebGPU) |
| Portes absentes du plan CAD | Itinéraire jusqu'au point le plus proche + « accès à confirmer » ; passages relevés dans `corrections.json` |
| Noms de salles inconnus | Codes stables `A1-07` ; mode relevé pour saisir les noms des plaques |
| Boussole perturbée (acier, électronique) | Filtre, indicateur de fiabilité, conseil « faire un 8 », rescanner un QR |
| `BarcodeDetector` absent | Fallback jsQR |
| Performance mobile | Géométrie fusionnée par étage, rendu suspendu hors écran, pixel ratio ≤ 2 |
| Pas de réseau dans le bâtiment | Application gardée sur l'appareil (Service Worker) ; étiquette « Hors ligne » ; page hors ligne pour une page non gardée ; la liaison téléphone le dit au lieu d'attendre |
| Évacuation sans position connue | L'écran de scan s'ouvre ; la sortie part du QR lu ou du départ choisi ; dernière position exacte de moins de 15 min |
| Mise à jour pendant un guidage | Rechargement différé à la fin du guidage ; cache nommé par la version et une empreinte des fichiers |
| Relais MQTT public dont les serveurs ne se parlent plus, ou qui tombe | Les deux relais du projet à la fois, chaque message lu une seule fois ; un seul suffit ; le téléphone réessaie tout seul |
| Sens d'un escalier faux sur le plan | Bout ouvert déduit des murs des deux étages ; **à vérifier sur place** |
| Relais MQTT public qui perd des messages (QoS 0) | Requêtes renvoyées toutes les 2,5 s (3 essais), réponse répétée sans refaire le travail ; ping toutes les 3 s, liaison « muette » signalée |

## 11. Répartition et planning

| Sprint | Objectif | État |
|---|---|---|
| 1 | Shell PWA, Three.js, accessibilité, offline | ✅ |
| 2 | Caméra, QR | ✅ |
| 3 | Destinations, itinéraire, distances | ✅ |
| 4 | Session `immersive-ar`, hit test, flèche | ✅ code, 🟡 test S23 |
| 5 | Campus SUP'COM réel, multi-étages, boussole, GPS, WebGPU | ✅ code, 🟡 relevé des noms sur place |
| 6 | Calibration sur site, docs, vidéo, soutenance | 🟡 docs v5.0.0 ; S23 + vidéo à faire |
| 7 | Retours du superviseur : visite 3D immersive, arborescence, boucle d'animation, bâtiments génériques, états des portes | ✅ code v4.1.0, 🟡 performances S23 |
| 8 | Corrections : écran gardé allumé, Dijkstra par défaut, lien téléphone, cache nommé par empreinte, vibrations | ✅ 142 tests |
| 9 | Patrons du cahier des charges dans le code : Observer, Façade (`NavigationService`), Commande (annuler / rétablir) ; `app.mjs` découpé en modules `ui/` | ✅ 218 tests |
| 10 | Téléphone relié : cartes QR du parcours, sortie de secours, qualité de liaison | ✅ 253 tests, 🟡 essai sur le téléphone |
| 11 | Sortie de secours partout, cartes QR du trajet et à imprimer, dernière position, flèche glTF, visite de plusieurs lieux | ✅ 311 tests, 🟡 essai sur le téléphone |
| 12 | PWA : installation, page hors ligne, raccourci « Scanner » ; recherche tolérante ; en-têtes vérifiés ; workflow GitHub Pages | ✅ 338 tests, 🟡 essai sur le téléphone, workflow à lancer |
| 13 | Documents à jour, version 5.0.0, contrôle de version (`npm run check-release`) | ✅ 344 tests |
| 14 | Version 5.1.0 : liaison par deux relais, QR d'abord, trajet choisi sur le téléphone, personnage qui marche et monte les escaliers, sens des escaliers | ✅ 400 tests, 🟡 essai sur le téléphone dans le bâtiment |
| – | Version 5.1.1 : revue complète de la v5.1.0 ; première personne par défaut sur le PC, fin de la sortie de secours, retour à une version précédente | ✅ 403 tests, 🟡 essai sur le téléphone dans le bâtiment |

## 12. Livrables

- Code sur `main`, selon l'arborescence du superviseur : `src/index.html`,
  `src/styles/*.css`, `src/scripts/main.mjs` et les modules `app/`, `core/`,
  `render/` (dont `animation-loop.mjs`, `webgpu.mjs`, `building/`,
  `immersive/`), `xr/`, `link/`, `guidance/`, `sensors/`, `ui/`,
  `diagnostic/`, `tools/`, `tests/` ; `src/sw.mjs`,
  `src/manifest.webmanifest`, `src/assets/`, `package.json`.
- `docs/technical.md`, `docs/user-manual.md`, `docs/demo-phone-setup.md`,
  `docs/demo-session.md`, ce design notebook.
- Pages : `src/index.html`, `src/phone.html`, `src/xr-lab.html`,
  `src/diagnostic.html`, `src/qr-cards.html` (cartes QR à imprimer),
  `src/offline.html` (page hors ligne) ; `.github/workflows/pages.yml`
  (tests puis GitHub Pages).
- `ATTRIBUTION.md` à jour (v2.9, sprints 8 à 14 déclarés) et `CHANGELOG.md`
  (entrée 5.1.0).
- Vidéo de démonstration de 5 minutes — **à enregistrer**.
