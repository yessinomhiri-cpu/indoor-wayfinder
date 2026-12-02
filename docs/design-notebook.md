# Design notebook — Indoor Wayfinder

**Version :** 4.1.0
**Mise à jour :** 28 novembre 2026
**Cahier des charges :** v1.0 — 24 octobre 2026 (périmètre élargi à la demande du superviseur : campus SUP'COM complet, plusieurs étages, boussole, GPS extérieur, rendu WebGPU ; v4 : visite 3D immersive pilotée par l'utilisateur, arborescence imposée, boucle d'animation explicite, code générique pour tout bâtiment, états des portes et des ascenseurs)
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
    E[Équipe] --> U7[Mode relevé : nommer une salle, signaler un passage]
    U1 --> S[Système]
    U2 --> S
    U3 --> S
    U4 --> S
    U5 --> S
    U6 --> S
    U7 --> S
    S --> D[(src/assets/buildings/supcom/map.json)]
```

## 3. Architecture composants

```mermaid
flowchart TB
    subgraph Browser["Chrome — HTTPS"]
        UI[src/index.html + styles/*.css<br/>UI + accessibilité]
        MAIN[scripts/main.mjs<br/>point d'entrée]
        APP[app/app.mjs<br/>contrôleur / façade]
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
        XRS[xr/ar-session.mjs<br/>WebXR Device API]
        CAM[xr/camera-guide.mjs<br/>mode caméra]
        GUIDE[guidance/*<br/>localisation, carte, voix]
        SENS[sensors/*<br/>boussole, GPS, QR]
        DIAG[diagnostic.html<br/>diagnostic AR WebGPU]
        SW[sw.mjs<br/>cache hors ligne]
    end
    CDN[jsDelivr<br/>Three.js r187 WebGPU + jsQR]
    DATA[assets/buildings/&lt;id&gt;/<br/>building.json + map.json]
    BUILD[tools/import-plans.mjs]
    ARCGIS[(ArcGIS Online<br/>plans SUP'COM)]
    OSM[(OpenStreetMap)]
    XR[WebXR + XRGPUBinding / ARCore]

    UI --> MAIN --> APP
    APP --> LOADER --> DATA
    APP --> NAV --> ACCESS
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
    participant Main as main.js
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
        +findRoute(from, to)
        +distancesFrom(from)
        +setStrategy(strategy)
    }
    class RouteStrategy {
        <<interface>>
        +connectorCost(connector, levels)
    }
    class ShortestPathStrategy
    class AvoidStairsStrategy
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
    GH -.->|Settings → Pages| PAGES["«node» GitHub Pages — à activer / 404"]
    VERCEL --> PHONE["«device» Chrome Android"]
    PAGES -.-> PHONE
    PHONE --> ARCore["«device» ARCore + WebXR/WebGPU"]
    CDN["«artifact» jsDelivr r187 + jsQR"] --> PHONE
```

Vercel est le déploiement actif. GitHub Pages est demandé par le cahier des
charges mais reste à activer par le propriétaire du dépôt (accès admin).

## 7. Patrons de conception

| Patron | Usage |
|---|---|
| **Observer** | `QrScanner.onDetect`, `Compass.subscribe`, `GpsTracker.subscribe`, `SurveyStore.subscribe` notifient `main.js` ; chaque changement de position rafraîchit l'itinéraire, la vue 3D et les distances |
| **Strategy** | `ShortestPathStrategy` / `AvoidStairsStrategy` fixent le coût des escaliers et ascenseurs |
| **Facade** | `main.js` (NavigationService) masque scanner, campus, routeur, vue 3D et AR ; `ARGuide` masque WebXR ; `gpu.js` masque la création WebGPU |
| **Command** | Actions du mode relevé annulables (`SurveyStore.undo`) ; actions UI : destination, rescanner, AR |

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
- **Cache-first pour les assets, network-first pour la navigation**.

## 9. Plan de test

| Test | Attendu |
|---|---|
| Campus + routage | 68 tests Node (`npm test`) : données, amphis ≈ 310 m², alias QR, GPS, toutes les paires de lieux, sans escaliers |
| AR (simulateur) | session `webgpu` + `hit-test`, images rendues, ancre, sortie |
| Guidage AR | 12 marches simulées (`scripts/test-guidance.mjs`) : erreur moyenne < 0,6 m malgré une boussole faussée de ±15°, escaliers, recalcul, demi-tour |
| Mode caméra | pas (0,7 m) simulés (`test-camera-guide.mjs`), marche Entrée → Amphi IBN KHALDOUN, escalier jusqu'à l'étage 3 ; clavier dans Chrome |
| Boussole | cap téléphone debout nord/est, téléphone à plat ; filtre et déclinaison |
| QR | 15 cartes décodées par l'application (`scanImage`) |
| Vue 3D | coupe de jour de chaque étage (salles, murs coupés, escaliers, ascenseurs, 4 amphithéâtres avec gradins), « Tous » empilé, vue Plan de nuit, toucher = position |
| Vue Campus | maquette de jour d'après la vidéo officielle SUP'COM (tours, aile vitrée, arche, enseigne, drapeaux, parvis, ombres) ; contours testés (`test-exterior.mjs`) ; aucun asset externe chargé |
| Voix | une annonce par virage (12 m puis 3 m), escalier et arrivée une fois, demi-tour au plus toutes les 8 s |
| Diagnostic | verdicts `test-diagnostic.mjs` : HTTPS, WebGPU, WebXR, XRGPUBinding, caméra, boussole |
| AR (téléphone) | Samsung S23, Chrome + ARCore + flag WebXR/WebGPU — **à valider** |
| Hors ligne | shell, plan du campus et Three.js r187 après un premier chargement |

## 10. Risques et mitigation

| Risque | Mitigation |
|---|---|
| Liaison WebXR/WebGPU non publiée dans Chrome | Flag documenté ; diagnostic ; **mode caméra** en repli ; pas de repli WebGL (exigence WebGPU) |
| Portes absentes du plan CAD | Itinéraire jusqu'au point le plus proche + « accès à confirmer » ; passages relevés dans `corrections.json` |
| Noms de salles inconnus | Codes stables `A1-07` ; mode relevé pour saisir les noms des plaques |
| Boussole perturbée (acier, électronique) | Filtre, indicateur de fiabilité, conseil « faire un 8 », rescanner un QR |
| `BarcodeDetector` absent | Fallback jsQR |
| Performance mobile | Géométrie fusionnée par étage, rendu suspendu hors écran, pixel ratio ≤ 2 |

## 11. Répartition et planning

| Sprint | Objectif | État |
|---|---|---|
| 1 | Shell PWA, Three.js, accessibilité, offline | ✅ |
| 2 | Caméra, QR | ✅ |
| 3 | Destinations, itinéraire, distances | ✅ |
| 4 | Session `immersive-ar`, hit test, flèche | ✅ code, 🟡 test S23 |
| 5 | Campus SUP'COM réel, multi-étages, boussole, GPS, WebGPU | ✅ code, 🟡 relevé des noms sur place |
| 6 | Calibration sur site, docs, vidéo, soutenance | 🟡 docs v4.1.0 ; S23 + vidéo à faire |
| 7 | Retours du superviseur : visite 3D immersive, arborescence, boucle d'animation, bâtiments génériques, états des portes | ✅ code v4.1.0, 🟡 performances S23 |

## 12. Livrables

- Code sur `main`, selon l'arborescence du superviseur : `src/index.html`,
  `src/styles/*.css`, `src/scripts/main.mjs` et les modules `app/`, `core/`,
  `render/` (dont `animation-loop.mjs`, `webgpu.mjs`, `building/`,
  `immersive/`), `xr/`, `guidance/`, `sensors/`, `ui/`, `diagnostic/`,
  `tools/`, `tests/` ; `src/sw.mjs`, `src/manifest.webmanifest`,
  `src/assets/`, `package.json`.
- `docs/technical.md`, `docs/user-manual.md`, `docs/demo-phone-setup.md`,
  ce design notebook.
- `ATTRIBUTION.md` à jour (v2.4) et `CHANGELOG.md`.
- Vidéo de démonstration de 5 minutes — **à enregistrer**.
