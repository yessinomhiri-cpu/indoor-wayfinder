# 📄 Fichier d'Attribution et d'Origine des Ressources (ATTRIBUTION.md)

**Projet :** Indoor Wayfinder — Navigation intérieure en réalité augmentée
**Équipe :** Yassine Mhiri, Oussema Harrabi, Amin Jarbaoui
**Superviseur :** Mohamed-Becha Kaâniche — INDP3-SIA 26-27
**Version :** 2.9 — Évaluation SUP'COM (2026/2027)
**Dernière mise à jour :** 2 janvier 2027 (v5.1.1)

---

## 1. Modèles 3D, Textures et Assets Graphiques

Tout asset tri-dimensionnel ou visuel importé doit être consigné ci-dessous.

*   **Asset :** Plans des étages de SUP'COM (RDC, étages 1 à 3) et étiquettes (blocs A/B/C, amphithéâtres, escaliers, ascenseurs, accueil, entrée) — convertis dans `src/assets/buildings/supcom/map.json`
    *   **Source originale :** Couche publique ArcGIS Online « SUPCOM Basemap » publiée par SUP'COM (propriétaire `SUPCOM_TUN`), utilisée par l'ancien site https://supnav.supcom.tn — service https://services-eu1.arcgis.com/Vx1BvPxWQ9O0WzWh/arcgis/rest/services/supcom_basemaps_gdb/FeatureServer
    *   **Auteur / Créateur :** SUP'COM — École Supérieure des Communications de Tunis
    *   **Licence :** Données publiées en accès public par SUP'COM, sans licence explicite ; usage académique interne à SUP'COM, crédit « Plans © SUP'COM » affiché dans l'application ; autorisation formelle à confirmer auprès de l'administration
    *   **Modifications apportées par l'équipe :** Import par `src/scripts/tools/import-plans.mjs` : conversion WGS84 → mètres locaux (origine : entrée principale), simplification Douglas–Peucker, grille de circulation 25 cm par étage (portes ouvertes à partir des symboles de porte), détection automatique des salles (233 locaux codés `A1-07`…), connecteurs escaliers/ascenseurs entre étages ; v3.7.0 : contour de chaque étage (`floors[].outline`, marching squares sur l'emprise de l'étage, simplifié) et parvis de 6 m (`exterior.apron`) pour la maquette extérieure ; aucune géométrie inventée

*   **Asset :** Bâtiments, parkings et voies autour de SUP'COM (Technopôle El Ghazala) — `context` dans `src/assets/buildings/supcom/map.json`
    *   **Source originale :** OpenStreetMap — https://www.openstreetmap.org (API https://api.openstreetmap.org/api/0.6/map)
    *   **Auteur / Créateur :** © Contributeurs OpenStreetMap
    *   **Licence :** Open Database License (ODbL 1.0) — https://www.openstreetmap.org/copyright ; crédit « © OpenStreetMap » affiché dans l'application
    *   **Modifications apportées par l'équipe :** Conversion en mètres locaux, extrusion des bâtiments selon `building:levels` (3,2 m par niveau, 2 niveaux par défaut), le bâtiment principal de SUP'COM étant dessiné à partir des plans SUP'COM

*   **Asset :** Maquette 3D du campus et de l'itinéraire (`src/scripts/render/map-view.mjs`)
    *   **Source originale :** Aucun modèle importé — murs, dalles, portes, escaliers, ascenseurs, bâtiments voisins, tube d'itinéraire, chevrons, balise, marqueurs GPS / position / cap, flèche du nord générés par code avec Three.js à partir de `src/assets/buildings/supcom/map.json` ; étiquettes dessinées sur un canvas 2D
    *   **Auteur / Créateur :** Équipe Indoor Wayfinder
    *   **Licence :** Code du projet (projet académique SUP'COM)
    *   **Modifications apportées par l'équipe :** Rendu WebGPU (`WebGPURenderer`), 4 niveaux empilés à 3,6 m, sélecteur d'étage, vue orbite et vue « Plan » nord en haut ; vue Campus v3.6.0 (nocturne) remplacée en v3.7.0 par la maquette extérieure de jour ci-dessous

*   **Asset :** Intérieur des étages en coupe — bouton « 3D » (`src/scripts/render/building/interior.mjs`, `src/scripts/render/building/mesh-soup.mjs`, v3.8.0)
    *   **Source originale :** Aucun modèle importé — sols des salles, murs coupés, portes, marches, cages d'ascenseur et amphithéâtres générés par code à partir des plans SUP'COM (`src/assets/buildings/supcom/map.json`) ; les plans ne contenant pas de mobilier, les gradins, sièges, tableau et pupitre des amphithéâtres sont une **disposition plausible inventée par l'équipe**, pas un relevé
    *   **Auteur / Créateur :** Équipe Indoor Wayfinder
    *   **Licence :** Code du projet (projet académique SUP'COM)
    *   **Modifications apportées par l'équipe :** Salles retrouvées par remplissage de la grille de circulation, coupe du bâtiment extérieur par un plan de coupe WebGPU (`ClippingGroup`)

*   **Asset :** Mobilier, portes intérieures, plaques de porte et matières des salles — visite 3D v4.1.0 (`src/scripts/render/building/furniture.mjs`, `doorways.mjs`, `interior-textures.mjs`, `src/scripts/core/room-types.mjs`)
    *   **Source originale :** Aucun modèle, image ou texture importé — tables, chaises, bureaux, tableaux blancs, paillasses informatiques, étagères, plantes… construits par code à partir de pavés (`Soup.box`) avec couleurs par sommet ; sols carrelés, murs avec plinthe, faux plafonds à dalles et panneaux LED, plaques de nom dessinés sur canvas 2D par le code ; les plans SUP'COM ne contenant **aucun mobilier**, la disposition (rangées face au tableau, bureau face à la porte…) et le type de chaque salle (d'après son nom ou sa surface) sont une **disposition plausible inventée par l'équipe**, pas un relevé
    *   **Auteur / Créateur :** Équipe Indoor Wayfinder
    *   **Licence :** Code du projet (projet académique SUP'COM)
    *   **Modifications apportées par l'équipe :** Portes placées sur les symboles de porte des plans (`floors[].doorways`, exportés par `src/scripts/tools/import-plans.mjs` : axe, largeur et salles de part et d'autre), fermées par défaut et ouvertes à l'approche pendant la visite ; code de la salle sur la porte (deux faces) et nom sur la plaque côté couloir ; générique pour tout bâtiment importé

*   **Asset :** Carte repère du suivi d'image (`src/scripts/xr/image-target.mjs`, v4.3.4)
    *   **Source originale :** Aucune image importée — formes géométriques colorées, cadre et texte « SUP'COM / INDOOR WAYFINDER » dessinés par code sur un canvas, à partir d'une graine fixe (même image sur le PC et le téléphone)
    *   **Auteur / Créateur :** Équipe Indoor Wayfinder
    *   **Licence :** Code du projet (projet académique SUP'COM)
    *   **Modifications apportées par l'équipe :** Remplace le logo du projet, trop pauvre en détails pour le suivi d'image ; affichage plein écran sur le PC

*   **Asset :** Personnage du lien téléphone ↔ PC (`src/scripts/render/immersive/start-avatar.mjs`, v4.4.1 ; il marche et monte les escaliers depuis la v5.1.0)
    *   **Auteur / Source :** Équipe Indoor Wayfinder (création originale, générée par code : capsules, sphère, boîtes, anneau et flèche Three.js)
    *   **Licence :** Propriété de l'équipe (projet académique)
    *   **Modifications apportées :** Sans objet (aucun fichier de modèle 3D)

*   **Asset :** Escaliers 3D praticables (`src/scripts/core/stairwells.mjs`, `src/scripts/render/building/stairs.mjs`, v4.3.0)
    *   **Source originale :** Aucun modèle importé — marches, nez de marche, palier, mur d'échiffre et mains courantes générés par code ; l'emprise, le sens et la forme (droit ou en U) de chaque escalier sont déduits des traits de marches des plans SUP'COM autour de chaque connecteur ; le nombre de marches (17 cm) et la forme exacte des volées sont une **reconstitution plausible**, pas un relevé
    *   **Auteur / Créateur :** Équipe Indoor Wayfinder
    *   **Licence :** Code du projet (projet académique SUP'COM)
    *   **Modifications apportées par l'équipe :** Trémies ouvertes dans le plafond et la dalle ; montée / descente marche par marche dans la visite ; générique pour tout bâtiment importé

*   **Asset :** Visite 3D à la première personne (`src/scripts/render/immersive/immersive-view.mjs`, `player-controls.mjs`, `route-ribbon.mjs`, `src/scripts/ui/immersive-hud.mjs`)
    *   **Source originale :** Aucun asset importé — chevrons lumineux au sol, colonnes de lumière aux escaliers, balise de destination, mini-carte (canvas 2D) et flèche de direction générés par code
    *   **Auteur / Créateur :** Équipe Indoor Wayfinder
    *   **Licence :** Code du projet (projet académique SUP'COM)
    *   **Modifications apportées par l'équipe :** L'utilisateur se déplace lui-même (ZQSD / WASD / flèches, souris, joystick tactile), collisions contre les murs, portes fermées et mobilier ; plus de personnage guide ni de déplacement automatique

*   **Asset :** Maquette extérieure de SUP'COM — vue « Campus » (`src/scripts/render/building/exterior.mjs`, `src/scripts/render/building/textures.mjs`, v3.7.0)
    *   **Source originale :** Aucun modèle, image ou texture importé — façades extrudées par code à partir des contours d'étage des plans SUP'COM (`floors[].outline`), corniches, poteaux, arche parabolique, mâts, palmiers, arbres, lampadaires, voies (OpenStreetMap) et ciel générés avec des primitives Three.js ; textures (baie de tour, mur-rideau, dallage, enseigne, drapeau) dessinées sur canvas 2D par le code
    *   **Auteur / Créateur :** Équipe Indoor Wayfinder
    *   **Licence :** Code du projet (projet académique SUP'COM)
    *   **Modifications apportées par l'équipe :** Proportions et composition d'après la vidéo officielle SUP'COM (référence visuelle ci-dessous) ; l'enseigne reprend seulement le nom « SUP'COM » en texte (SUP bleu marine, 'COM rouge) et le nom de l'école, sans copier le logo ; le drapeau tunisien est redessiné selon sa description officielle (fond rouge, disque blanc, croissant et étoile rouges)

*   **Référence visuelle :** Vidéo 3D officielle du bâtiment SUP'COM II — https://www.supcom.tn/public/supcom.mp4 (page d'accueil de https://www.supcom.tn, consultée le 26 novembre 2026)
    *   **Source originale :** Site officiel de SUP'COM ; la vidéo a été visionnée et des images fixes ont été extraites **localement, hors dépôt**, uniquement pour étudier l'architecture (tours blanches, vitrages, poteaux, corniche grise, aile vitrée, enseigne, arche, drapeaux, parvis) ; **aucune image, image de la vidéo ni extrait n'est intégré, copié ou redistribué** dans l'application ou le dépôt
    *   **Auteur / Créateur :** SUP'COM — École Supérieure des Communications de Tunis (et l'auteur de la vidéo)
    *   **Licence :** Aucune licence explicite ; consultation seulement, aucune réutilisation du média
    *   **Modifications apportées par l'équipe :** Reproduction de l'architecture par une maquette procédurale originale (voir l'asset précédent) ; la seconde partie de la vidéo (projet d'aménagement de la cour intérieure) n'est pas reproduite

*   **Référence visuelle :** Modèle 3D du campus du site **Forum SUP'COM** — https://forum.supcom.tn/ (scène Three.js/WebGL visible sur la page d'accueil, consultée le 26 novembre 2026)
    *   **Source originale :** Site Forum SUP'COM, section d'accueil ; les bundles ont seulement été consultés pour comprendre le rendu ; **aucun fichier de modèle, texture, code ou asset n'a été intégré, copié ni redistribué** dans l'application
    *   **Auteur / Créateur :** Forum SUP'COM / ses auteurs
    *   **Licence :** Aucune licence explicite fournie ; **aucune réutilisation** de leur code, géométrie ou texture
    *   **Modifications apportées par l'équipe :** Adaptation du **langage visuel** uniquement (tours circulaires, bandeaux de fenêtres, éclairage nocturne, place, palmiers, portail) avec des primitives Three.js originales, à partir des plans SUP'COM et d'OpenStreetMap déjà documentés ci-dessus — utilisé pour la vue Campus v3.6.0 ; en v3.7.0, seule la présence de l'arche et des tours a servi de recoupement, la maquette suivant la vidéo officielle

*   **Asset :** Flèche de navigation AR, réticule et chevrons au sol (`createTurnArrow()`, `createGuideArrow()` et géométries dans `src/scripts/xr/ar-session.mjs`)
    *   **Source originale :** Aucune URL externe — formes 2D (`THREE.Shape`) extrudées avec `ExtrudeGeometry` / `ShapeGeometry`, anneau `RingGeometry`
    *   **Auteur / Créateur :** Équipe Indoor Wayfinder
    *   **Licence :** Code du projet
    *   **Modifications apportées par l'équipe :** Flèche plate de 1 m orientée par la boussole selon le cap réel du couloir ; chevrons tous les 1 m sur les 40 premiers mètres de l'itinéraire

*   **Asset :** Modèle 3D de la flèche au format GLB
    *   **Source originale :** Aucun modèle GLB importé
    *   **Auteur / Créateur :** Sans objet
    *   **Licence :** Sans objet
    *   **Modifications apportées par l'équipe :** La flèche est générée par code ; cette entrée documente explicitement l'absence de ressource externe

*   **Asset :** Icônes PWA (`src/assets/icons/icon-180.png`, `icon-192.png`, `icon-512.png`, `maskable-192.png`, `maskable-512.png`)
    *   **Source originale :** Aucune URL externe — générées par l'équipe avec Python/Pillow à partir du logo boussole du projet
    *   **Auteur / Créateur :** Équipe Indoor Wayfinder
    *   **Licence :** Code du projet
    *   **Modifications apportées par l'équipe :** Variantes `any` et `maskable`, marges de sécurité, export PNG 180/192/512

*   **Asset :** Icônes SVG et rose des vents de l'interface (`src/index.html`)
    *   **Source originale :** Aucune URL externe — SVG et CSS inline dessinés par l'équipe (boussole, scanner, destination, recherche, fermeture, AR, rose N/E/S/O)
    *   **Auteur / Créateur :** Équipe Indoor Wayfinder
    *   **Licence :** Code du projet
    *   **Modifications apportées par l'équipe :** Aucune bibliothèque d'icônes externe

*   **Asset :** Police de caractères
    *   **Source originale :** Pile de polices système : `system-ui`, `-apple-system`, `BlinkMacSystemFont`, `Segoe UI`, `Roboto`, `Helvetica`, `Arial`
    *   **Auteur / Créateur :** Fournisseurs des systèmes d'exploitation et navigateurs
    *   **Licence :** Licences système/navigateur ; aucune police web n'est redistribuée
    *   **Modifications apportées par l'équipe :** Aucune police téléchargée ni modifiée

*   **Asset :** Voix de guidage (français)
    *   **Source originale :** Aucun fichier audio importé — synthèse vocale locale du navigateur via `speechSynthesis` / `SpeechSynthesisUtterance`, voix fr-FR
    *   **Auteur / Créateur :** Fournisseur du système/navigateur (voix installée sur le téléphone) ; textes des consignes écrits par l'équipe
    *   **Licence :** Aucune piste audio redistribuée ; la voix est fournie par le système de l'utilisateur
    *   **Modifications apportées par l'équipe :** Choix de la langue fr-FR, textes (« Dans 10 mètres, tournez à gauche »…), coupure 🔊/🔇 mémorisée ; aucun enregistrement humain

*   **Asset :** QR codes des lieux de SUP'COM (`docs/qr-codes/*.png`, `docs/qr-codes/full-sheet.png`)
    *   **Source originale :** Aucune URL externe — images générées localement par l'équipe avec la bibliothèque Python `qrcode` et Pillow ; chaque QR encode l'identifiant d'un lieu de `src/assets/buildings/supcom/map.json`
    *   **Auteur / Créateur :** Équipe Indoor Wayfinder
    *   **Licence :** Code du projet ; `qrcode` (licence BSD) et Pillow (licence HPND) ne sont utilisés qu'à la génération et ne sont pas redistribués avec l'application
    *   **Modifications apportées par l'équipe :** 15 cartes (entrée, accueil, bureau d'ordre, buvette, 4 amphithéâtres, 7 escaliers/ascenseurs) et une planche complète ; vérifiées avec le décodeur de l'application

*   **Asset :** Planche de QR codes imprimable (`docs/qr-codes.html`)
    *   **Source originale :** Page HTML de l'équipe ; images QR générées à la volée par l'API externe QuickChart — https://quickchart.io/qr
    *   **Auteur / Créateur :** Équipe Indoor Wayfinder pour la page ; service QuickChart pour le rendu QR
    *   **Licence :** Code de la page : projet ; service QuickChart : conditions d'utilisation du service externe
    *   **Modifications apportées par l'équipe :** Lit `src/assets/buildings/supcom/map.json` et imprime un QR par lieu (lieux principaux ou toutes les salles d'un étage)

*   **Asset :** Modèle glTF de la flèche de guidage (`src/assets/models/arrow.gltf`, v5.0.0)
    *   **Source originale :** Aucun modèle importé — fichier produit par le script `src/scripts/tools/make-arrow-model.mjs` (extrusion et biseau du contour de la flèche en JavaScript pur, 240 sommets), avec Claude (Anthropic, voir § 4)
    *   **Auteur / Créateur :** Équipe Indoor Wayfinder
    *   **Licence :** Propriété de l'équipe (projet académique)
    *   **Modifications apportées par l'équipe :** Chargé à la demande par le `GLTFLoader` de Three.js r187 (`src/scripts/xr/arrow-model.mjs`) en AR et en mode caméra ; la forme intégrée reste en secours

*   **Asset :** Captures d'écran du manifeste (`src/assets/screenshots/home.png`, `src/assets/screenshots/camera-guide.png`, v5.0.0)
    *   **Source originale :** Captures de l'application elle-même dans Chrome
    *   **Auteur / Créateur :** Équipe Indoor Wayfinder
    *   **Licence :** Propriété de l'équipe (projet académique)
    *   **Modifications apportées par l'équipe :** Taille vérifiée par `src/scripts/tools/image-size.mjs` et un test du manifeste

*   **Asset :** Cartes QR à imprimer (`src/qr-cards.html`, `src/scripts/core/qr-cards.mjs`, `src/scripts/ui/qr-cards-page.mjs`, `src/styles/qr-cards.css`, v5.0.0)
    *   **Source originale :** Page de l'équipe ; QR dessinés dans le navigateur par qrcode-generator 1.4.4 (déjà épinglé, § 2), sans service externe (contrairement à `docs/qr-codes.html`)
    *   **Auteur / Créateur :** Équipe Indoor Wayfinder
    *   **Licence :** Propriété de l'équipe (projet académique)
    *   **Modifications apportées par l'équipe :** Les 15 cartes du bâtiment (`qrCodes` de `building.json`), 6 par page A4, chacune avec le lien `?depart=ID`

*   **Asset :** Page hors ligne (`src/offline.html`, `src/styles/offline.css`, v5.0.0)
    *   **Source originale :** Création originale, aucune image ni police importée
    *   **Auteur / Créateur :** Équipe Indoor Wayfinder
    *   **Licence :** Propriété de l'équipe (projet académique)
    *   **Modifications apportées par l'équipe :** Sans objet

---

## 2. Bibliothèques tierces et Modules externes (Pinnés)

Rappel : L'usage des versions "latest" depuis les CDN est proscrit.

*   **Bibliothèque :** Three.js — build WebGPU (`three.webgpu.js`, avec ses modules `three.core.js` et `three.tsl.js`)
    *   **Version fixée :** 0.187.0 (r187, 30 octobre 2026)
    *   **Licence :** MIT — https://github.com/mrdoob/three.js/blob/dev/LICENSE
    *   **Lien CDN de référence :** https://cdn.jsdelivr.net/npm/three@0.187.0/build/three.webgpu.js
    *   **Rôle dans le projet :** Moteur 3D, rendu exclusivement par `WebGPURenderer` sur le backend WebGPU : vue 3D du campus (`src/scripts/render/map-view.mjs`) et session WebXR `immersive-ar` rendue via `XRGPUBinding` (`src/scripts/xr/ar-session.mjs`) ; création contrôlée dans `src/scripts/render/webgpu.mjs` (aucun renderer créé sans adaptateur WebGPU)

*   **Bibliothèque :** Three.js addons (import map)
    *   **Version fixée :** 0.187.0 (r187)
    *   **Licence :** MIT (même dépôt Three.js)
    *   **Lien CDN de référence :** https://cdn.jsdelivr.net/npm/three@0.187.0/examples/jsm/
    *   **Rôle dans le projet :** Chemin d'import `three/addons/` des modules complémentaires de Three.js r187. Depuis la v5.0.0 : `GLTFLoader` (`examples/jsm/loaders/GLTFLoader.js`), qui importe lui-même `BufferGeometryUtils` et `SkeletonUtils` (`examples/jsm/utils/`), charge à la demande la flèche `src/assets/models/arrow.gltf` (`src/scripts/xr/arrow-model.mjs`) ; les trois fichiers sont mis en cache par `src/sw.mjs`

*   **Bibliothèque :** jsQR
    *   **Version fixée :** 1.4.0
    *   **Licence :** Apache-2.0 — https://github.com/cozmo/jsQR/blob/master/LICENSE
    *   **Lien CDN de référence :** https://cdn.jsdelivr.net/npm/jsqr@1.4.0/+esm
    *   **Rôle dans le projet :** Décodage des QR codes lorsque `BarcodeDetector` n'est pas disponible ; chargé dynamiquement dans `src/scripts/sensors/qr-scanner.mjs`, mis en cache par `src/sw.mjs`

*   **Bibliothèque :** qrcode-generator (Kazuhiko Arase)
    *   **Version fixée :** 1.4.4
    *   **Licence :** MIT — https://github.com/kazuhikoarase/qrcode-generator/blob/master/LICENSE
    *   **Lien CDN de référence :** https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/+esm
    *   **Rôle dans le projet :** QR code d'appairage affiché sur le PC (« Relier un téléphone ») dans `src/scripts/ui/phone-pairing.mjs`, et QR du départ choisi (v4.5.0) dans `src/scripts/ui/place-qr.mjs` ; import map de `src/index.html`, mis en cache par `src/sw.mjs`

*   **Asset :** Flèche de guidage 3D, chevron au sol et épingle de destination (maillages `ARROW_MESH` / `CHEVRON_MESH` de `src/scripts/guidance/ar-guide.mjs`, shader WGSL de `src/scripts/xr/guide-renderer.mjs`, copie PC dans `src/scripts/render/immersive/guide-arrow.mjs`, v4.6.0)
    *   **Auteur / Source :** Équipe Indoor Wayfinder (création originale : contours extrudés et shader écrits à la main)
    *   **Licence :** Propriété de l'équipe (projet académique)
    *   **Modifications apportées :** Sans objet

*   **Asset :** Carte « QR du départ » (`src/scripts/ui/place-qr.mjs`, `#place-qr-sheet` de `src/index.html`, styles dans `src/styles/pair.css`, v4.5.0)
    *   **Auteur / Source :** Équipe Indoor Wayfinder (création originale ; QR dessiné par qrcode-generator, icône QR en SVG écrite à la main)
    *   **Licence :** Propriété de l'équipe (projet académique)
    *   **Modifications apportées :** Sans objet

*   **Bibliothèque :** Tesseract.js 5.1.1 (Naptha / projet Tesseract.js), avec tesseract.js-core 5.1.1 et les données de langue `eng` (4.0.0_best_int, projet Tesseract OCR)
    *   **Rôle dans le projet :** lecture du texte des plaques de porte dans le Scanner (`src/scripts/sensors/plaque-reader.mjs`, v4.7.0), seulement quand le TextDetector de Chrome est absent ; exécuté sur le téléphone en WebAssembly, aucune image n'est envoyée
    *   **Licence :** Apache-2.0 — https://github.com/naptha/tesseract.js/blob/master/LICENSE (Tesseract OCR et ses données : Apache-2.0)
    *   **Lien CDN de référence :** https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.esm.min.js (import map de `src/index.html`)

*   **Service externe :** Brokers MQTT publics (relais du lien téléphone ↔ PC)
    *   **Version fixée :** MQTT 3.1.1 sur WebSocket TLS — `wss://broker.emqx.io:8084/mqtt` (EMQX, service public gratuit) et `wss://broker.hivemq.com:8884/mqtt` (HiveMQ, service public gratuit), les deux à la fois depuis la v5.1.0
    *   **Lien CDN de référence :** Sans objet (aucun code chargé : le client MQTT est écrit dans `src/scripts/link/mqtt-socket.mjs`)
    *   **Rôle dans le projet :** Relayer en temps réel la pose WebXR du téléphone vers le PC et les consignes du PC vers le téléphone (`src/scripts/link/phone-link.mjs`) ; seuls des nombres (position, orientation, cap) et de courts textes de guidage transitent, sur un sujet propre à un code de salle aléatoire ; aucune donnée personnelle

*   **Bibliothèque :** API natives du navigateur (aucune bibliothèque tierce)
    *   **Version fixée :** APIs standard du navigateur (pas de version CDN)
    *   **Lien CDN de référence :** Sans objet
    *   **Rôle dans le projet :** WebGPU (`navigator.gpu`), WebXR Device API (`immersive-ar`, hit test, ancres, détection de plans, profondeur, suivi d'image, estimation de lumière, accès caméra, espaces `unbounded` / `local-floor`, DOM overlay, liaison WebXR/WebGPU `XRGPUBinding`), WebSocket (lien téléphone ↔ PC), DeviceOrientation (boussole), DeviceMotion (podomètre du mode caméra), Web Speech API / `speechSynthesis` (voix fr-FR), Geolocation (GPS extérieur), `getUserMedia` (caméra arrière), `BarcodeDetector`, Vibration API, Screen Wake Lock, Service Worker / Cache API, localStorage (mode relevé ; v5.0.0 : dernière position, préférences), installation PWA (`beforeinstallprompt`, `appinstalled`, raccourcis du manifeste), événements `online` / `offline`, History API (`history.replaceState`, adresse nettoyée)

*   **Outil de génération (non distribué) :** Node.js 24 et 26 (`src/scripts/tools/import-plans.mjs`, `update-precache.mjs`, `precache-list.mjs`, `check-headers.mjs`, `check-release.mjs`, `make-arrow-model.mjs`, `image-size.mjs`, `fetch` natif, `node --test`), Python `qrcode` + Pillow (cartes QR)
    *   **Version fixée :** Node.js 24.18 (poste de l'équipe) et 26 (sprints 8 à 13, workflow GitHub Pages) ; `qrcode` et Pillow 12.3 (poste de l'équipe)
    *   **Lien CDN de référence :** Sans objet (outils locaux)
    *   **Rôle dans le projet :** Import des plans SUP'COM et d'OpenStreetMap (`npm run import-plans`), liste et nom du cache hors ligne (`npm run precache`), tests (`npm test`), en-têtes (`npm run check-headers`), version et liens des documents (`npm run check-release`), modèle glTF de la flèche ; génération des QR ; rien n'est chargé par l'application

*   **Service externe :** GitHub Pages et GitHub Actions (publication du site, v5.0.0)
    *   **Version fixée :** actions officielles de GitHub, versions majeures fixées : `actions/checkout@v5`, `actions/setup-node@v5` (Node 26), `actions/configure-pages@v5`, `actions/upload-pages-artifact@v4`, `actions/deploy-pages@v4`
    *   **Lien CDN de référence :** Sans objet (rien n'est chargé par l'application)
    *   **Rôle dans le projet :** `.github/workflows/pages.yml` lance `npm test` puis publie `src/` sur GitHub Pages, hébergement demandé par le cahier des charges ; à activer par le propriétaire du dépôt (Settings → Pages → GitHub Actions) ; les tests y tournent à chaque push, la publication attend cette activation. Le site est hébergé en attendant par **Vercel** (https://indoor-wayfinder-lyart.vercel.app, offre gratuite, fichiers statiques de `src/`)

---

## 3. Extraits de code copiés ou adaptés (StackOverflow, Tutoriels, Dépôts tiers)

L'usage de code tiers sans citation est un motif d'annulation de la note technique.

*   **Fonction / Fichier :** Aucun extrait de code tiers copié ou adapté dans `src/` ni `scripts/`
    *   **Source du code original :** Sans objet — les modules ont été écrits par l'équipe avec l'assistance IA déclarée en section 4, à partir de la documentation officielle
    *   **Auteur :** Équipe Indoor Wayfinder
    *   **Adaptation effectuée :** Aucune adaptation d'un extrait externe ; les algorithmes classiques (Dijkstra / tas binaire, Bresenham, Douglas–Peucker, distance de chanfrein 3-4, matrice de rotation Z-X'-Y'' de la spécification DeviceOrientation) ont été réimplémentés

Références techniques consultées :

| Sujet | Référence |
|---|---|
| WebXR `immersive-ar`, `hit-test`, ancres | https://immersiveweb.dev/ et spécification W3C WebXR Device API |
| Liaison WebXR / WebGPU (`XRGPUBinding`) | https://immersive-web.github.io/WebXR-WebGPU-Binding/ (Editor's Draft) ; https://chromestatus.com/feature/5077077997649920 |
| Three.js `WebGPURenderer` et `XRManager` | https://threejs.org/manual/en/webgpurenderer.html ; source r187 |
| WebGPU | https://www.w3.org/TR/webgpu/ |
| DeviceOrientation (cap absolu) | https://www.w3.org/TR/orientation-event/ |
| Geolocation | https://developer.mozilla.org/fr/docs/Web/API/Geolocation_API |
| ArcGIS REST (requête GeoJSON d'une couche) | https://developers.arcgis.com/rest/services-reference/enterprise/query-feature-service-layer/ |
| OpenStreetMap API / ODbL | https://wiki.openstreetmap.org/wiki/API_v0.6 ; https://www.openstreetmap.org/copyright |
| `getUserMedia` | https://developer.mozilla.org/fr/docs/Web/API/MediaDevices/getUserMedia |
| `BarcodeDetector` | https://developer.mozilla.org/en-US/docs/Web/API/BarcodeDetector |
| jsQR | https://github.com/cozmo/jsQR |
| Dijkstra | Cours d'algorithmique / documentation algorithmique standard |

Si un extrait tiers est ajouté plus tard, il devra être consigné ici avec le fichier et les lignes, l'URL source, l'auteur, la licence et l'adaptation réalisée.

---

## 4. Déclaration de l'usage des Assistants IA (Copilot, ChatGPT, Claude)

L'utilisation d'IA est un outil de complétion. Elle doit être documentée et maîtrisée.

**Outils utilisés par l'équipe :** Claude (Anthropic ; pour les sprints 8 à 13, Claude Code avec le modèle Claude Opus 5.5 ; pour le sprint 14 et la v5.1.1, Claude Opus 5.6), Antigravity, OMP (agent de codage), GitHub Copilot (PR #22 et #23, voir plus bas). Aucun autre assistant IA n'est utilisé pour le code du dépôt à ce jour.

*   **Composant ou Shader concerné :** Shell PWA et design system (`src/index.html`)
    *   **Prompt ou usage principal :** Génération de la structure mobile-first, du système de design glassmorphism, des dialogues scanner/destination et des états d'accessibilité ; v3 : barre d'outils (étages, 3D/Plan, GPS, relevé), rose des vents, panneau de relevé
    *   **Axe de vérification appliqué par l'étudiant :** Relecture de l'équipe, rendu dans Chrome desktop/mobile (375 × 812), parcours clavier (Tab/Escape), contraste AA, validation du manifest

*   **Composant ou Shader concerné :** Scanner caméra et QR (`src/scripts/sensors/qr-scanner.mjs`)
    *   **Prompt ou usage principal :** Implémentation de `getUserMedia`, de `BarcodeDetector`, du fallback jsQR, de la boucle de détection et de la libération caméra ; v3.5.1 : causes d'échec réelles (caméra bloquée / occupée / absente / image vide), réglages simplifiés, jsQR chargé en parallèle
    *   **Axe de vérification appliqué par l'étudiant :** Décodage des 15 QR SUP'COM par `scanImage` (jsQR), libération des pistes, 3 tests caméra (64 au total), caméra factice dans Chrome (QR lu, refus, occupation, réglages stricts) ; test Android réel encore à faire

*   **Composant ou Shader concerné :** Analyse de SupNav et import du campus (`src/scripts/tools/import-plans.mjs`, `src/assets/buildings/supcom/map.json`, `src/assets/buildings/supcom/corrections.json`)
    *   **Prompt ou usage principal :** Claude (Anthropic) : analyse du bundle de https://supnav.supcom.tn (React + ArcGIS ; service `supws` en erreur 400, d'où « Error importing Data »), découverte de la couche publique ArcGIS des plans SUP'COM, décodage des types de traits (murs, portes, escaliers, ascenseurs, façade, poteaux), import, grille de circulation, détection des salles et connecteurs, corrections relevées
    *   **Axe de vérification appliqué par l'étudiant :** Rendus PNG de chaque étage comparés aux plans ; 4 amphithéâtres détectés à ≈ 310 m² chacun ; 233 salles ; 25 locaux sans porte sur le plan signalés « accès à confirmer » au lieu d'un passage inventé ; 13 tests campus (64 au total)

*   **Composant ou Shader concerné :** Routage multi-étages (`src/scripts/core/building.mjs`, `router.mjs`, `strategies.mjs`, `route-steps.mjs` — `BuildingMap`, `Router`, stratégies, étapes)
    *   **Prompt ou usage principal :** Claude (Anthropic) : Dijkstra sur la grille de tous les étages (tas binaire, heuristique A* optionnelle), arêtes verticales escaliers/ascenseurs, stratégies « plus court » / « sans escaliers », lissage, consignes en français avec caps (Nord, Sud-Ouest…), distances depuis un point en une passe
    *   **Axe de vérification appliqué par l'étudiant :** `node --test scripts/test-navigation.mjs` (13 tests) : toutes les paires de lieux officiels, tous les lieux depuis l'entrée, trajet vers l'étage 3, stratégie sans escaliers, cohérence des distances ; ≈ 70 ms par itinéraire

*   **Composant ou Shader concerné :** Migration WebGPU (`src/scripts/render/webgpu.mjs`, `src/scripts/render/map-view.mjs`, `src/scripts/xr/ar-session.mjs`, import map de `src/index.html`, `src/sw.mjs`)
    *   **Prompt ou usage principal :** Claude (Anthropic) : passage de Three.js r160 à r187 (build WebGPU), `WebGPURenderer` pour la vue 3D et pour l'AR (fonctionnalité de session `webgpu`, `XRGPUBinding`), suppression de toute référence WebGL dans le code, ordre `setAnimationLoop` avant `setSession` exigé par r187
    *   **Axe de vérification appliqué par l'étudiant :** Chrome 152 : console « renderer WebGPU: true » ; simulateur WebXR avec `XRGPUBinding` adossé à de vraies textures GPU : session `webgpu` + `hit-test` démarrée, 280 images rendues, ancre posée, sortie propre ; recherche « webgl » vide dans `src/`, `index.html`, `src/sw.mjs` ; **validation sur le Samsung S23 (flag chrome://flags/#webxr-webgpu-binding) encore requise**

*   **Composant ou Shader concerné :** Boussole, flèche orientée et GPS (`src/scripts/sensors/geo.mjs`, `src/scripts/xr/ar-session.mjs` — `#updateNorthOffset`, `#buildTrail`, `#routeBearingAt`)
    *   **Prompt ou usage principal :** Claude (Anthropic) : cap de la caméra arrière à partir de la matrice de rotation DeviceOrientation, filtre circulaire, déclinaison magnétique de Tunis (+3,5°), décalage nord ↔ monde AR, chevrons de l'itinéraire réel au sol, GPS extérieur converti en coordonnées du campus
    *   **Axe de vérification appliqué par l'étudiant :** Tests unitaires du cap (téléphone debout nord/est, téléphone à plat) ; simulateur : flèche orientée à 208° = cap du couloir « Sud-Ouest » ; rose N/E/S/O et lecture « N 4° » ; **calibration sur site encore requise**

*   **Composant ou Shader concerné :** Guidage AR en temps réel (`src/scripts/guidance/ar-guidance.mjs`, `src/scripts/xr/ar-session.mjs`, HUD dans `src/scripts/app/app.mjs` / `src/index.html`, `src/scripts/tests/guidance.test.mjs`)
    *   **Prompt ou usage principal :** Claude (Anthropic) : localisation continue pendant la session AR (départ QR + suivi ARCore + boussole), recalage par correspondance cartographique sur les murs et l'itinéraire (recherche globale de l'angle et de la translation, champs de distance), suivi des étages, consignes pas à pas, détection de sortie d'itinéraire et recalcul, chevrons au sol, flèches de virage, murs occultants invisibles, HUD et mini-carte
    *   **Axe de vérification appliqué par l'étudiant :** 12 marches simulées sur les vrais plans (angle AR inconnu, boussole faussée de ±15°) : erreur moyenne < 0,6 m, alignement à moins de 3°, arrivée détectée ; dans l'application (WebGPU + simulateur WebXR) : Entrée → Amphi Ibn Khaldoun 55 m, erreur moyenne 0,64 m, angle 40,2° pour 40° réel ; Entrée → A3-18 par l'escalier, étages 0→3 suivis, erreur max 1,3 m ; demi-tour et recalcul vérifiés ; **essai réel dans SUP'COM sur le S23 encore requis**

*   **Composant ou Shader concerné :** Mode caméra, carte de guidage et voix (`src/scripts/xr/camera-guide.mjs`, `src/scripts/guidance/route-follower.mjs`, `src/scripts/guidance/nav-format.mjs`, `src/scripts/guidance/voice.mjs`)
    *   **Prompt ou usage principal :** Claude (Anthropic) : caméra arrière en plein écran avec canvas WebGPU transparent, flèche 3D orientée par la boussole et le tangage, podomètre `DeviceMotion` (0,7 m par pas, seuils de direction), changement d'étage confirmé, carte de guidage (icône, distance, action, progression), décision des annonces vocales et synthèse `speechSynthesis` fr-FR
    *   **Axe de vérification appliqué par l'étudiant :** `camera-guide.test.mjs` (pas, secousses, marche Entrée → Amphi IBN KHALDOUN, escalier étage 3) et `guidance.test.mjs` (voix) : 64 tests au total ; parcours clavier dans Chrome avec webcam ; **marche réelle, voix et vibrations sur le S23 encore à valider**

*   **Composant ou Shader concerné :** Diagnostic AR WebGPU (`src/diagnostic.html`, `src/scripts/diagnostic/diagnostic.mjs`, `src/scripts/tests/diagnostic.test.mjs`)
    *   **Prompt ou usage principal :** Claude (Anthropic) : page de diagnostic qui vérifie HTTPS, Chrome Android, adaptateur WebGPU, device GPU, WebXR, ARCore, `XRGPUBinding`, caméra, `BarcodeDetector`, boussole, Wake Lock, vibration, Service Worker et cache ; test AR réel de 20 s et rapport copiable
    *   **Axe de vérification appliqué par l'étudiant :** Tests Node des verdicts ; page ouverte dans Chrome desktop (les deux blocages ARCore/flag sont affichés avec leur correctif) ; **rapport sur le S23 encore à produire**

*   **Composant ou Shader concerné :** Mode relevé (`src/scripts/core/survey-store.mjs`, `src/scripts/app/app.mjs` — `handleSurveyPick`, `saveSurveyName`)
    *   **Prompt ou usage principal :** Claude (Anthropic) : nommage des salles depuis le plan, passages manquants, annulation (patron Command), export `corrections.json` réinjecté par le script d'import
    *   **Axe de vérification appliqué par l'étudiant :** Touché sur l'amphithéâtre A0-35 → sélection correcte ; nom enregistré, retrouvé par la recherche, annulé ; export JSON

*   **Composant ou Shader concerné :** Corrections AR antérieures (`src/scripts/xr/ar-session.mjs` — une requête par geste, choix de l'espace de référence, racine DOM overlay)
    *   **Prompt ou usage principal :** Claude (Anthropic) : diagnostic des erreurs relevées sur le Samsung S23 (« requires user activation », espace `local-floor` non demandé) et correctifs conservés dans la version WebGPU
    *   **Axe de vérification appliqué par l'étudiant :** Simulateur WebXR reproduisant mot pour mot l'erreur du téléphone, puis démarrage correct ; **validation sur le S23 encore requise**

*   **Composant ou Shader concerné :** Passage par les portes et étiquettes (`src/scripts/tools/import-plans.mjs` — `grid.rooms`, `src/scripts/core/building.mjs`, `router.mjs`, `strategies.mjs`, `route-steps.mjs` — `ROOM_EXIT_COST`, `roomAt`, `#lineClear`, `src/scripts/render/map-view.mjs` — `createLabelSprite`)
    *   **Prompt ou usage principal :** Claude (Anthropic) : export des régions de salles des plans, coût de sortie d'une salle autre que celle du départ dans Dijkstra, lissage qui n'entre pas dans une autre salle, étiquettes opaques et nettes
    *   **Axe de vérification appliqué par l'étudiant :** 383 itinéraires : traversées de salles 326 → 247 (le reste n'a pas d'autre passage sur les plans) ; 2 nouveaux tests (70 au total) ; itinéraire Entrée → A0-36 vérifié dans la vue 3D (contourne l'amphithéâtre IBN EL HAITHEM)

*   **Composant ou Shader concerné :** Vue en coupe des étages (`src/scripts/render/building/interior.mjs`, `src/scripts/render/building/mesh-soup.mjs`, `src/scripts/render/building/exterior.mjs` — `setCut`, `src/scripts/render/map-view.mjs` — `#updateScene`)
    *   **Prompt ou usage principal :** Claude (Anthropic) : intérieur de jour de chaque étage (sols par salle, murs coupés à 2,2 m, portes, marches, ascenseurs vitrés), amphithéâtres en gradins avec sièges instanciés, coupe de l'enveloppe extérieure par `ClippingGroup`, logique des vues 3D / Tous / Campus / Plan
    *   **Axe de vérification appliqué par l'étudiant :** Chrome WebGPU : RDC (4 amphithéâtres), étage 1, « Tous », Plan et Campus ; itinéraire Entrée → Amphi IBN KHALDOUN dessiné dans la coupe ; 68 tests ; recherche « webgl » vide ; **performances sur le S23 encore à vérifier**

*   **Composant ou Shader concerné :** Maquette extérieure de SUP'COM (`src/scripts/render/building/exterior.mjs`, `src/scripts/render/building/textures.mjs`, `src/scripts/render/map-view.mjs` — `#applyEnvironment`, `src/scripts/tools/import-plans.mjs` — `outlinePolygons`, `src/scripts/tests/exterior.test.mjs`)
    *   **Prompt ou usage principal :** Claude (Anthropic) : analyse des images de la vidéo officielle SUP'COM, contours d'étage par marching squares, extrusion des façades par étage avec coordonnées de texture alignées (baies des tours, mur-rideau de l'aile), corniches et poteaux sur les bords de toit, arche, mâts, enseigne, végétation instanciée, routes en rubans, ciel et ombres du soleil ; palette de jour pour la vue Campus (vue d'ouverture du site, v3.7.1), arche posée contre le mur de l'entrée et retour automatique à la vue 3D
    *   **Axe de vérification appliqué par l'étudiant :** Données régénérées comparées à l'ancien `supcom.json` (grille, salles, lieux et connecteurs identiques ; seuls les contours et le parvis sont ajoutés, plus deux bâtiments OSM édités entre-temps) ; 4 tests sur les contours (68 au total) ; rendu Chrome WebGPU comparé aux images de la vidéo (arche, enseigne, drapeaux, aile vitrée, tours) ; recherche « webgl » vide

*   **Composant ou Shader concerné :** Restructuration v4.0.0 selon l'arborescence du superviseur (`src/index.html`, `src/styles/*.css`, `src/scripts/main.mjs`, `src/scripts/render/animation-loop.mjs`, `src/scripts/render/webgpu.mjs`, `src/scripts/xr/ar-session.mjs`, `src/scripts/core/building-loader.mjs`, `src/assets/buildings/`)
    *   **Prompt ou usage principal :** Claude (Anthropic) : découpage du code en modules (`app`, `core`, `render`, `xr`, `guidance`, `sensors`, `ui`, `tools`, `tests`), CSS extraites de `index.html`, scripts en `type="module"` dans le `head`, `main.mjs` court, **boucle d'animation explicite** (`AnimationLoop` : systèmes mis à jour puis rendu, statistiques i/s) qui montre où se fait le rendu WebGPU et où la WebXR Device API intervient, chargement générique d'un bâtiment (`index.json` → profil `building.json` + plan `map.json`) pour tout bâtiment importé
    *   **Axe de vérification appliqué par l'étudiant :** Tous les identifiants HTML utilisés par le code présents ; `npm test` (84 tests) ; recherche « webgl » vide dans `src/` ; chargement et itinéraires vérifiés dans Chrome WebGPU

*   **Composant ou Shader concerné :** États d'accès du bâtiment (`src/scripts/core/access.mjs`, `src/scripts/ui/access-panel.mjs`, `src/scripts/render/building/doors.mjs`, `src/scripts/tests/access.test.mjs`)
    *   **Prompt ou usage principal :** Claude (Anthropic) : entrées principale et extérieures ouvertes / fermées / selon les horaires (heure simulée), ascenseurs et escaliers hors service, salles fermées ; le routeur contourne ce qui est fermé et l'explique ; portes vitrées animées par la boucle d'animation (voyant vert / rouge) ; état sauvegardé
    *   **Axe de vérification appliqué par l'étudiant :** 11 tests (entrée principale fermée → autre entrée, nuit → aucun accès sauf porte forcée, ascenseurs hors service → pas d'itinéraire sans escalier, sauvegarde/restauration) ; essai dans l'application

*   **Composant ou Shader concerné :** Visite 3D pilotée par l'utilisateur et intérieurs meublés v4.1.0 (`src/scripts/render/immersive/*`, `src/scripts/render/building/furniture.mjs`, `doorways.mjs`, `interior-textures.mjs`, `interior.mjs`, `src/scripts/core/room-types.mjs`, `src/scripts/ui/immersive-hud.mjs`, export `doorways` de `src/scripts/tools/import-plans.mjs`)
    *   **Prompt ou usage principal :** Claude (Anthropic) : suppression du personnage guide et du déplacement automatique ; contrôles première personne (clavier ZQSD/WASD, verrouillage du pointeur, joystick tactile), collisions avec glissement le long des murs et aide douce vers l'itinéraire, escaliers/ascenseurs avec choix de l'étage, recalcul hors itinéraire, mini-carte ; types de salles, mobilier par type, portes et plaques de nom, plafonds à dalles LED, éclairage intérieur ; mobilier masqué sur l'itinéraire pour qu'il reste toujours praticable
    *   **Axe de vérification appliqué par l'étudiant :** Marches complètes au clavier dans Chrome WebGPU, en coupant les virages comme un utilisateur : Entrée principale → Amphi IBN KHALDOUN (arrivée) et Accueil → B2-05 (RDC → étage 1 → étage 2 par les escaliers, arrivée) ; coins de murs, passages en diagonale et mobilier qui bloquaient corrigés ; vues des salles de classe, labos, couloirs et plaques ; affichage téléphone 375 × 812 ; relecture par un agent réviseur indépendant (Claude, expérience utilisateur : murs collants, escalier téléporté, arrivée mal cadrée, plaques en miroir, départ manquant — corrigés) ; **performances et marche réelle sur le S23 encore à vérifier**

*   **Composant ou Shader concerné :** Portes fermées, arrivée à la porte et fiabilité de la navigation v4.2.0 (`src/scripts/render/building/doorways.mjs` — `DoorSet`, `src/scripts/render/immersive/immersive-view.mjs` — `#moveBy`, `#wayAround`, `#toDoor`, `src/scripts/guidance/route-path.mjs` — `project`, `src/scripts/core/router.mjs` — `#lineClear`, `src/scripts/ui/immersive-hud.mjs` — fenêtre d'arrivée, `src/scripts/tests/walkability.test.mjs`)
    *   **Prompt ou usage principal :** Claude (Anthropic) : portes intérieures fermées qui s'ouvrent à l'approche (animation dans la boucle), code de la salle sur chaque porte, fin de l'itinéraire à la porte de la destination et fenêtre « Vous êtes arrivé », dégagement latéral des raccourcis de l'itinéraire, réponses aux collisions (retour sur l'itinéraire, contournement par recherche en largeur), projection sur l'itinéraire sans saut entre les bras d'un demi-tour ; collisions avec les lignes de mur du plan, invites escalier / ascenseur mesurées jusqu'au point praticable, portes doubles qui s'ouvrent devant le marcheur ; deux agents testeurs indépendants (Claude) ont parcouru la visite pour chercher les blocages
    *   **Axe de vérification appliqué par l'étudiant :** Joueur simulé image par image sur 30 itinéraires de tous les étages (départ entrée et accueil) : 29/29 destinations atteintes en suivant les chevrons, itinéraires sans escalier (ascenseur) compris ; rapport de l'agent testeur (31 marches, 233 salles) traité ; 4 nouveaux tests Node (88 au total) ; captures des portes, codes et plafonds ; recherche « webgl » vide

*   **Composant ou Shader concerné :** Laboratoire WebXR v4.3.2 (`src/xr-lab.html`, `src/styles/xr-lab.css`, `src/scripts/xr/feature-lab.mjs`, `src/scripts/xr/xr-features.mjs`, `src/scripts/tests/xr-features.test.mjs`)
    *   **Prompt ou usage principal :** Claude (Anthropic) : page qui démarre explicitement une session `immersive-ar` rendue en WebGPU et demande toutes les fonctions de la WebXR Device API (hit test, ancres, profondeur, plans, maillage, suivi d'image, lumière, accès caméra, espaces de référence, dom-overlay), affiche chacune en direct sur la caméra et produit un bilan par fonction ; logique pure testée en Node
    *   **Axe de vérification appliqué par l'étudiant :** Page chargée dans Chrome (prérequis détectés), session WebXR simulée dans le navigateur pour exercer chaque fonction et le bilan, 6 tests Node (96 au total), recherche « webgl » vide ; diagnostic AR réel réussi sur le téléphone de démo (WebGPU, hit test, ancres, 30 img/s) ; v4.3.3 : liste « À faire » guidée sans limite de temps et rapport affiché à l'écran après un premier essai trop court ; v4.3.4 : rapport réel du téléphone de démo, 11 fonctions sur 12 fonctionnelles (maillage refusé)

*   **Composant ou Shader concerné :** Jumeau numérique téléphone ↔ PC v4.4.0 (`src/phone.html`, `src/styles/phone.css`, `src/styles/pair.css`, `src/scripts/xr/phone-companion.mjs`, `src/scripts/link/mqtt-socket.mjs`, `src/scripts/link/phone-link.mjs`, `src/scripts/guidance/phone-pose.mjs`, `src/scripts/ui/phone-pairing.mjs`, `src/scripts/render/immersive/immersive-view.mjs` — `#followRemote`, `setRemote`, `src/scripts/ui/immersive-hud.mjs` — `setRemote`, `src/scripts/tests/phone-link.test.mjs`)
    *   **Prompt ou usage principal :** Claude (Anthropic) : appairage par QR code et code de salle, client MQTT 3.1.1 minimal sur WebSocket (relais public), page téléphone qui démarre explicitement la session WebXR `immersive-ar` en WebGPU et envoie sa pose 15 fois par seconde, calage boussole / direction du trajet de l'espace AR sur le plan, étage par la hauteur, visite 3D du PC qui suit le téléphone, consignes renvoyées au téléphone, reprise après sortie de l'AR
    *   **Axe de vérification appliqué par l'étudiant :** 6 tests Node (102 au total) ; client testé contre les deux brokers réels (aller-retour 40–50 ms) ; téléphone simulé en Node contre la page PC dans Chrome : appairage, calage, marche suivie, consignes reçues en moins de 0,5 s, recalcul hors trajet, sortie d'AR (clavier réactivé), reprise sur place, déconnexion ; page téléphone ouverte dans Chrome et appairée au PC ; recherche « webgl » vide ; essai sur le téléphone de démo : synchronisation réussie, mais déplacement jugé « plus lent » et direction de départ difficile → v4.4.1

*   **Composant ou Shader concerné :** Personnage de départ, prédiction et échelle v4.4.1 (`src/scripts/render/immersive/start-avatar.mjs`, `src/scripts/render/immersive/immersive-view.mjs` — `setPreview`, `#thirdPerson`, `#enterEyes`, champ de vision, `src/scripts/guidance/phone-pose.mjs` — `MotionPredictor`, `FOLLOW_RATE`, `src/scripts/ui/phone-pairing.mjs` — message `anchor`, calage sur le personnage, `src/scripts/xr/phone-companion.mjs` — `ts`, `fovY`, indication de boussole, `src/scripts/tests/phone-link.test.mjs`)
    *   **Prompt ou usage principal :** Claude (Anthropic) : à partir du retour de l'essai réel (« 3 m marchés ne donnent pas 3 m », « la direction de départ est cruciale »), mesure de toute la chaîne (échelle du plan via les marches d'escalier, échelle de la scène, champ de vision, retard mesuré dans la page), correction du point et du cap de départ, prédiction de la pose à partir de l'heure du téléphone, champ de vision de la caméra du téléphone, personnage en troisième personne qui montre où se placer
    *   **Axe de vérification appliqué par l'étudiant :** Mesures avant / après dans la page avec un téléphone simulé via le broker réel : retard 0,28 m → 6–9 cm, 3,000 m → 3,000 m, 3 m + 90° + 2 m à moins de 2 cm et 0,4°, reprise sur place sans saut ; 2 nouveaux tests Node (104 au total) ; captures du personnage et du passage à la première personne ; recherche « webgl » vide ; nouvel essai sur le téléphone de démo prévu en séance (v4.4.2)

*   **Composant ou Shader concerné :** Essai réel A2-05 → A2-20 et robustesse du lien v4.4.2 (`docs/demo-session.md`, `src/scripts/render/immersive/immersive-view.mjs` — `#toRoomDoor`, tangage suivi, `src/scripts/app/app.mjs` — `pairingAnchor`, `src/scripts/guidance/phone-pose.mjs` — `MotionPredictor.predict`, `src/scripts/link/phone-link.mjs` — `phoneUrl`, `LinkChannel` (broker préféré, reconnexion), `src/scripts/ui/phone-pairing.mjs` — QR après connexion, `ar-started`, perte de suivi, `src/scripts/xr/phone-companion.mjs` — 10 poses/s, bouton de calage conditionné au suivi, messages de lien dans la couche AR, `src/sw.mjs` — `pageKey`, `src/scripts/tests/phone-link.test.mjs`)
    *   **Prompt ou usage principal :** Claude (Anthropic) : préparation d'un trajet réel depuis le bureau du professeur (A2-05) vers une salle du même étage ; un agent relecteur (Claude) a examiné toute l'expérience AR « avec l'œil du professeur » (exigences WebGPU / WebXR / jumeau numérique) et listé ce qui devait changer avant l'essai ; correction du point de départ (porte du plan), mesure du débit du relais public, correction de la prédiction pendant les trous, reconnexion du lien, conditions du calage, guide de démonstration
    *   **Axe de vérification appliqué par l'étudiant :** Trajet complet A2-05 → A2-20 rejoué dans la page avec un téléphone simulé via le broker réel : personnage dans l'encadrement de la porte (capture), arrivée détectée et envoyée au téléphone, fin à 1 mm du point d'arrivée, 22,16 m marchés → 22,12 m dessinés (33,4 m avant) ; débit mesuré : 22 % de pertes à 15/s, 0 % à 10/s ; coupure du relais : reconnexion en 2,5 s ; test du tremblement qui échoue sur 4.4.1 et passe en 4.4.2 (105 tests) ; recherche « webgl » vide ; **à vérifier sur place la veille : que la porte « A2-05 » de l'application est bien celle du bureau, et le relais sur le Wi-Fi de l'école**

*   **Composant ou Shader concerné :** QR du départ v4.5.0 (`src/scripts/core/place-link.mjs`, `src/scripts/ui/place-qr.mjs`, `src/scripts/app/app.mjs` — bouton **QR**, `handleQrDetection`, `src/index.html` — `#btn-start-qr`, `#place-qr-sheet`, `src/styles/pair.css`, `src/scripts/tests/place-link.test.mjs`)
    *   **Prompt ou usage principal :** Claude (Anthropic) : à la demande de l'équipe (« choisir une salle comme position de départ et avoir son QR code pour me positionner avec le téléphone »), QR code de n'importe quel départ affiché dans l'application, contenant un lien `?depart=…&destination=…` lisible par l'appareil photo et par le scanner de l'application, carte imprimable
    *   **Axe de vérification appliqué par l'étudiant :** 2 tests Node (107 au total) ; dans Chrome : départ A2-05 → QR affiché (capture) ; le QR rendu en image et lu par le scanner de l'application depuis l'Entrée principale place à « Local A2-05 (E2) » avec la destination A2-20 ; anciens QR imprimés (identifiant brut) toujours lus ; recherche « webgl » vide ; v4.5.1 : bouton QR caché sous « Guidage » vu sur le site en ligne → icône, barre du bas recalculée, positions des boutons mesurées dans la page à 320, 375, 440, 470 et 1280 px (aucun chevauchement) et captures

*   **Composant ou Shader concerné :** Flèche de guidage AR synchronisée v4.6.0 (`src/scripts/guidance/ar-guide.mjs`, `src/scripts/xr/guide-renderer.mjs` — shader WGSL, `src/scripts/xr/phone-companion.mjs`, `src/scripts/render/immersive/guide-arrow.mjs`, `src/scripts/render/immersive/immersive-view.mjs`, `src/scripts/guidance/phone-pose.mjs` — `toArGround`, `src/scripts/ui/phone-pairing.mjs`, `src/scripts/app/app.mjs`, `src/phone.html`, `src/styles/phone.css`, `src/scripts/tests/ar-guide.test.mjs`)
    *   **Prompt ou usage principal :** Claude (Anthropic) : à la demande de l'équipe (« un indicateur pendant la navigation sur le téléphone, une flèche, qui me dit que j'ai atteint l'étape et me guide en synchronisation avec mon mouvement, et le PC aussi »), flèche 3D, chevrons au sol et épingle dessinés dans la session WebXR du téléphone en WebGPU, trajet envoyé par le PC en coordonnées AR, étapes atteintes affichées des deux côtés
    *   **Axe de vérification appliqué par l'étudiant :** 6 tests Node (113 au total) ; téléphone simulé relié au PC par le relais public, guidé uniquement par le trajet reçu : arrivé à A2-20, « Étape 1/3 », « 2/3 », « Arrivé » au même moment sur le PC et le téléphone ; deux défauts trouvés ainsi et corrigés (virage de la porte de départ compté d'avance, flèche retournée dans le dernier mètre) ; rendu WebGPU du téléphone exécuté hors écran dans Chrome (aucune erreur de validation, flèche à la place attendue) ; capture de la flèche dans la vue 3D du PC ; recherche « webgl » vide ; **à vérifier sur le vrai téléphone : le dessin dans une vraie session WebXR**

*   **Composant ou Shader concerné :** Départ par la plaque de la porte v4.7.0 (`src/scripts/core/auto-locate.mjs`, `src/scripts/sensors/plaque-reader.mjs`, `src/scripts/app/app.mjs` — lecture dans le Scanner et les photos importées, `src/index.html` — `#scan-plaque`, import map, `src/styles/scan.css`, `src/scripts/tests/auto-locate.test.mjs`)
    *   **Prompt ou usage principal :** Claude (Anthropic) : à la demande de l'équipe (« localiser le téléphone dans SUP'COM sans chercher le lieu ni QR code »), lecture des plaques de porte par la caméra du Scanner et reconnaissance du local à partir des données du bâtiment
    *   **Axe de vérification appliqué par l'étudiant :** 2 tests Node (115 au total) ; dans Chrome, 7 photos de plaques dessinées sur un mur importées dans le Scanner : 6 bons locaux (de −10° à +8°, bruit, deuxième ligne, plaque de nom), 1 manquée (petit texte incliné de 4°), texte sans lieu refusé ; variantes redressées et mode de page choisis par mesure (au-delà de ~3° d'inclinaison, ou en mode « texte épars », rien n'était lu) ; recherche « webgl » vide ; **à vérifier sur place : les vraies plaques de SUP'COM et la correspondance de leurs numéros avec ceux de l'application**

*   **Composant ou Shader concerné :** Démarrage AR du téléphone qui ne bloque plus v4.7.1 (`src/scripts/xr/phone-companion.mjs` — `startPanel`, `calibrate`, `sendCalibrate` ; `src/scripts/ui/phone-pairing.mjs` — calage renvoyé ; `src/phone.html`) et carte QR `docs/qr-codes/A2-05.png`
    *   **Prompt ou usage principal :** Claude (Anthropic) : à la suite d'une démonstration où le téléphone restait sur « Placez-vous au départ » après « Démarrer la réalité augmentée », recherche de la cause (bouton bloqué tant que le sol n'était pas vu, calage perdu sur le relais sans nouvel envoi) et correction ; génération de la carte QR du Local A2-05 (Python `qrcode` + Pillow)
    *   **Axe de vérification appliqué par l'étudiant :** page téléphone pilotée par une session WebXR simulée, reliée par le vrai relais à un onglet PC : sol jamais vu → départ automatique à 8,5 s et flèche dessinée ; réponse du PC supprimée → calage renvoyé, flèche dessinée ; PC muet → message après 4 essais ; le marcheur du PC suit le téléphone ; carte QR décodée (OpenCV) vers le bon lien, qui place au Local A2-05 sur le site en ligne ; 115 tests ; recherche « webgl » vide ; **à vérifier sur le vrai téléphone de démonstration**

*   **Composant ou Shader concerné :** Interface « Guidage » et départ par QR (PR #22 et #23, Yassine Mhiri, 7 décembre 2026 : `src/index.html`, `src/scripts/app/app.mjs`, `docs/user-manual.md`)
    *   **Prompt ou usage principal :** GitHub Copilot (déclaré dans les commits) : bouton « Guidage » toujours visible dans la barre du bas, itinéraire calculé seulement après un départ (scan du QR de départ ou choix sur le plan), textes d'aide
    *   **Axe de vérification appliqué par l'étudiant :** Relecture des deux PR par l'équipe avant fusion ; manuel utilisateur mis à jour

*   **Composant ou Shader concerné :** Escaliers praticables, portes ajustées et README v4.3.0 (`src/scripts/core/stairwells.mjs`, `src/scripts/render/building/stairs.mjs`, `src/scripts/core/building.mjs` — `#freeConnectorCells`, `src/scripts/render/building/doorways.mjs` — `fitToWalls`, `src/scripts/render/building/interior.mjs` — trémies, `src/scripts/render/immersive/immersive-view.mjs` — `#climbStairs`, `#gridWay`, `README.md`)
    *   **Prompt ou usage principal :** Claude (Anthropic) : déduction des cages d'escalier à partir des traits de marches (boîte orientée, escalier en U si un mur court au milieu, pied de la première volée tourné vers le sol praticable), modèle 3D des volées, trémies, montée / descente suivie par la caméra avec chemin sur la grille jusqu'à la première marche, cages d'escalier et d'ascenseur retirées des salles, portes recalées sur les extrémités de murs, réécriture du README
    *   **Correctifs v4.3.1 :** façade ouverte là où le plan est praticable des deux côtés (`src/scripts/render/building/exterior.mjs` — `#doorGaps`), plafond sur toute l'emprise de l'étage avec fermeture morphologique des fissures (`src/scripts/render/building/interior.mjs` — `outlineMask`, `closeMask`), extrémités de murs fermées dans la grille (`src/scripts/core/building.mjs` — `#burnWalls`) ; vérifiés à l'accueil (captures), 29/29 itinéraires, 90 tests
    *   **Axe de vérification appliqué par l'étudiant :** Tracé ASCII des cages trouvées sur la grille (marches et murs), captures dans la cage (volées, palier, mains courantes), joueur simulé sur 30 itinéraires : 29/29 destinations atteintes en montant les escaliers ; statistiques des portes recalées (médiane 1,1–1,4 m au lieu de 1,9 m) ; 2 nouveaux tests (90 au total) ; recherche « webgl » vide

*   **Composant ou Shader concerné :** Interface reconstruite v4.1.0 (`src/index.html`, `src/styles/controls.css`, `shell.css`, `route-card.css`, `search.css`, `walk.css`, `src/scripts/ui/search-results.mjs`, commandes de caméra de `src/scripts/render/map-view.mjs`)
    *   **Prompt ou usage principal :** Claude (Anthropic) : barre du haut réduite à un champ de recherche et un menu, rail d'outils à droite (étages, vues, zoom, recentrer, boussole), carte d'itinéraire compacte en bas ; recherche avec filtres par type, classement tolérant aux fautes, lettres trouvées surlignées, récents, clavier ↑ ↓ Entrée ; caméra : zoom vers le curseur, double-clic, inertie, rotation à deux doigts, clavier
    *   **Axe de vérification appliqué par l'étudiant :** Chrome desktop et 375 × 812 ; parcours clavier ; recherche « amphi », « B2 », filtres ; boutons de zoom et recentrage

*   **Composant ou Shader concerné :** PWA, offline et icônes (`src/sw.mjs`, `src/manifest.webmanifest`, `src/assets/icons/`)
    *   **Prompt ou usage principal :** Génération du Service Worker (cache du shell, des données du campus et du build Three.js WebGPU), du manifeste et des icônes
    *   **Axe de vérification appliqué par l'étudiant :** Cache `v4.3.2`, liste `APP_SHELL` régénérée par `npm run precache` (tous les modules et feuilles de style de `src/`), Service Worker module (`type: 'module'`), mise à jour d'une version précédente sans boucle de rechargement, vérification JSON du manifeste

*   **Composant ou Shader concerné :** Documentation (`README.md`, `docs/technical.md`, `docs/user-manual.md`, `docs/demo-phone-setup.md`, `docs/design-notebook.md`, `docs/qr-codes/`, `ATTRIBUTION.md`, `CHANGELOG.md`)
    *   **Prompt ou usage principal :** Rédaction et mise à jour de la documentation technique, du manuel utilisateur, du design notebook UML, du guide téléphone, du README et des attributions
    *   **Axe de vérification appliqué par l'étudiant :** Relecture croisée avec le code, les 90 tests et le cahier des charges ; liens vérifiés ; versions alignées sur v4.3.0 ; README réécrit (essai en une minute, commandes, emplacement du rendu et de la WebXR)

*   **Composant ou Shader concerné :** Corrections du code v5 — sprint 8 (`src/scripts/sensors/wake-lock.mjs`, `src/scripts/sensors/haptics.mjs`, `src/scripts/core/router.mjs`, `src/scripts/link/mqtt-socket.mjs`, `src/scripts/link/phone-link.mjs`, `src/scripts/sensors/qr-scanner.mjs`, `src/sw.mjs`, `src/scripts/tools/precache-list.mjs`, `src/scripts/tools/update-precache.mjs`, `src/scripts/tools/image-size.mjs`, `src/assets/screenshots/`)
    *   **Prompt ou usage principal :** Claude (Anthropic, Claude Code) : à la demande de l'équipe (« améliorer et corriger le code avec les seules technologies du cahier des charges »), relecture du code v4.7.1 et corrections : verrou d'écran repris après une page masquée, Dijkstra par défaut et A* seulement avec `?astar`, hello du téléphone réduit à la famille d'appareil, paquets MQTT gardés quand un gestionnaire échoue, photo QR retentée avec jsQR, motifs de vibration nommés, cache du Service Worker nommé d'après une empreinte des fichiers, vraies captures du manifeste
    *   **Axe de vérification appliqué par l'étudiant :** Vérifications lancées pendant la session : 142 tests Node (même coût pour Dijkstra et A*, heuristique cohérente, verrou d'écran, vibrations, captures du manifeste) et contrôles dans Chrome ; **relecture du code par l'équipe et essai sur le téléphone de démo à faire**

*   **Composant ou Shader concerné :** Patrons Observer, Façade et Commande — sprint 9 (`src/scripts/core/observable.mjs`, `src/scripts/app/navigation-service.mjs`, `src/scripts/core/commands.mjs`, `src/scripts/ui/history-controls.mjs` et les autres modules de `src/scripts/ui/` découpés de `src/scripts/app/app.mjs`, `src/scripts/app/pwa.mjs`, `src/scripts/tests/fake-dom.mjs`)
    *   **Prompt ou usage principal :** Claude (Anthropic, Claude Code) : mise en œuvre des patrons du cahier des charges — classe `Observable` reprise par la boussole, le GPS, le scanner, le relevé, les états d'accès, la liaison et le verrou d'écran ; façade `NavigationService` sans DOM ; `CommandHistory` (annuler / rétablir, boutons ↶ / ↷, Ctrl+Z / Ctrl+Y) ; découpage de `app.mjs` en modules d'écran ; corrections relevées pendant le découpage (recherche vidée, Échap du scan, minuteries du toast…)
    *   **Axe de vérification appliqué par l'étudiant :** Vérifications lancées pendant la session : 218 tests Node (patrons, façade sur le vrai bâtiment, écrans sur un faux DOM) et parcours dans Chrome ; **relecture du code par l'équipe à faire**

*   **Composant ou Shader concerné :** Téléphone relié — sprint 10 (`src/scripts/core/checkpoints.mjs`, `src/scripts/core/evacuation.mjs`, `src/scripts/core/strategies.mjs` — `EvacuationStrategy`, `src/scripts/core/router.mjs` — `findNearest`, `src/scripts/link/link-quality.mjs`, `src/scripts/link/phone-requests.mjs`, `src/scripts/link/mqtt-socket.mjs` — chien de garde, `src/scripts/xr/phone-companion.mjs`, `src/phone.html`, `src/scripts/ui/phone-pairing.mjs`)
    *   **Prompt ou usage principal :** Claude (Anthropic, Claude Code) : cartes QR du parcours lues par le téléphone entre deux sessions AR, sortie de secours demandée depuis le téléphone (deux appuis), requêtes renvoyées sur le relais public et réponses répétées, qualité de liaison (ping / pong, liaison muette), chien de garde MQTT, écran gardé allumé pendant la liaison
    *   **Axe de vérification appliqué par l'étudiant :** Vérifications lancées pendant la session : 253 tests Node (relais en mémoire, minuteries simulées, évacuation et cartes QR sur le vrai bâtiment) ; **essai sur le téléphone de démo à faire**

*   **Composant ou Shader concerné :** Sortie de secours, cartes QR, dernière position, flèche glTF, visite de plusieurs lieux — sprint 11 (`src/scripts/core/evacuation.mjs`, `src/scripts/core/building.mjs` — sorties, `src/scripts/core/checkpoints.mjs`, `src/scripts/core/session-store.mjs`, `src/scripts/ui/resume-banner.mjs`, `src/scripts/xr/arrow-model.mjs`, `src/scripts/tools/make-arrow-model.mjs`, `src/assets/models/arrow.gltf`, `src/scripts/core/visit-planner.mjs`, `src/scripts/ui/visit-sheet.mjs`, `src/qr-cards.html`, `src/scripts/core/qr-cards.mjs`, `src/scripts/ui/qr-cards-page.mjs`, `src/scripts/app/app.mjs`)
    *   **Prompt ou usage principal :** Claude (Anthropic, Claude Code) : sortie de secours depuis le plan, le mode caméra, l'AR et le raccourci de l'écran d'accueil (sorties = ouvertures des portes vers l'air libre, par les escaliers seulement) ; trajet raconté par ses cartes QR, lues aussi par le mode caméra ; dernière position gardée 12 h ; flèche de guidage glTF produite par code ; visite de 2 à 6 lieux dans l'ordre le plus court ; cartes QR à imprimer
    *   **Axe de vérification appliqué par l'étudiant :** Vérifications lancées pendant la session : 311 tests Node (planificateur comparé aux 720 ordres de 6 lieux, sorties, cartes, dernière position, modèle glTF) ; Chrome : évacuation depuis B2-05 vers PORTE_B_6 en 48 m, départ corrigé vers PORTE_B_1 en 4 m ; **dans Chrome sans écran, rouvrir le mode caméra après « Quitter » échoue (fausse caméra) : à vérifier sur le téléphone**

*   **Composant ou Shader concerné :** PWA, recherche et en-têtes — sprint 12 (`src/scripts/app/pwa.mjs` — `InstallPrompt`, `watchNetworkStatus`, `withoutLaunchParams`, `src/offline.html`, `src/styles/offline.css`, `src/scripts/app/offline-page.mjs`, `src/sw.mjs` — page hors ligne, `src/manifest.webmanifest` — raccourci « Scanner », `src/scripts/core/search-rank.mjs`, `src/scripts/tools/check-headers.mjs`, en-têtes de `src/`, `.github/workflows/pages.yml`)
    *   **Prompt ou usage principal :** Claude (Anthropic, Claude Code) : installation proposée dans le menu, étiquette « Hors ligne » et messages, page hors ligne servie par le Service Worker, raccourci « Scanner », paramètres de lancement retirés de l'adresse, classement de recherche tolérant aux fautes, en-têtes complets de tous les fichiers et leur contrôle, workflow GitHub Pages
    *   **Axe de vérification appliqué par l'étudiant :** Vérifications lancées pendant la session : 338 tests Node (vrai `sw.mjs` dans un contexte `vm`, installation, page hors ligne, recherche sur le vrai bâtiment, en-têtes) ; Chrome : installation proposée, réseau coupé, serveur arrêté, recherche ; **workflow GitHub Pages pas encore lancé ; essai sur le téléphone à faire**

*   **Composant ou Shader concerné :** Documentation et version 5.0.0 — sprint 13 (`README.md`, `CHANGELOG.md`, `ATTRIBUTION.md`, `docs/technical.md`, `docs/user-manual.md`, `docs/design-notebook.md`, `docs/demo-phone-setup.md`, `package.json`, `src/scripts/tools/check-release.mjs`, `src/scripts/tests/release.test.mjs`)
    *   **Prompt ou usage principal :** Claude (Anthropic, Claude Code) : mise à jour des documents pour la version 5.0.0, déclaration des sprints 8 à 13 dans ce fichier, version 5.0.0 partout, contrôle automatique de la version, de la dernière entrée du CHANGELOG et des liens des documents
    *   **Axe de vérification appliqué par l'étudiant :** Vérifications lancées pendant la session : `npm run check-release`, 344 tests Node ; noms de fichiers et de classes des documents comparés au code ; **relecture des documents et de ces déclarations par l'équipe à faire**

*   **Composant ou Shader concerné :** Téléphone relié v5.1.0 — sprint 14 (`src/scripts/link/phone-link.mjs`, `message-filter.mjs`, `phone-trip.mjs`, `src/scripts/ui/place-picker.mjs`, `phone-trip-panel.mjs`, `phone-pairing.mjs`, `src/scripts/guidance/figure-view.mjs`, `stair-route.mjs`, `src/scripts/core/router.mjs` — `avoid`, `src/scripts/core/stairwells.mjs` — sens des escaliers, `src/scripts/render/immersive/immersive-view.mjs`, `start-avatar.mjs`, `src/scripts/app/fresh-page.mjs`, `boot-guard.mjs`, `src/scripts/tools/precache-list.mjs` — empreinte sans les fins de ligne, `src/phone.html`, `src/index.html`)
    *   **Prompt ou usage principal :** Claude (Anthropic, Claude Code) : essai complet de la v5.0.0 avec deux navigateurs, puis correction — les deux relais publics à la fois (appairage bloqué quand les serveurs d'un relais ne se parlent plus), QR sans trajet choisi d'avance, départ et destination choisis sur le téléphone, personnage qui marche et monte les escaliers avec le téléphone, itinéraire par les vraies marches, deux escaliers remis dans le bon sens d'après les murs des plans, avis « Chargement en cours… »
    *   **Axe de vérification appliqué par l'étudiant :** Vérifications lancées pendant la session : 400 tests Node ; scénario complet avec deux Chrome et les vrais relais (QR lu à l’écran, trajet choisi sur le téléphone, escalier monté, second trajet ; personnage 0,06 s derrière le téléphone, écart moyen 0,07 m) ; captures regardées ; **essai sur un vrai téléphone, sens des escaliers dans le bâtiment et relecture par l'équipe à faire**

*   **Composant ou Shader concerné :** Revue et corrections v5.1.1 (`src/scripts/render/immersive/immersive-view.mjs` et `src/index.html` — première personne par défaut, `src/scripts/core/commands.mjs` et `src/scripts/app/app.mjs` — fin de la sortie de secours, arrivée en mode caméra, même trajet rechoisi, `src/scripts/ui/phone-pairing.mjs` — réponses gardées, `src/scripts/app/startup-recovery.mjs`, `boot-guard.mjs`, `src/scripts/xr/phone-companion.mjs` — retour à une version précédente, `src/sw.mjs`, `.gitattributes`)
    *   **Prompt ou usage principal :** Claude (Anthropic, Claude Code, modèle Claude Opus 5.6) : à la demande de l'équipe, comparaison de la v4.7.1 et de la v5.1.0 entre elles, avec le cahier des charges et avec les consignes du professeur, puis correction des écarts trouvés
    *   **Axe de vérification appliqué par l'étudiant :** Vérifications lancées pendant la session : 403 tests Node ; Chrome : sortie de secours puis autre destination, arrivée en mode caméra, mise à jour depuis la v4.7.1 et retour à la v4.7.1 ; lien téléphone simulé pour les autres corrections ; **essai sur un vrai téléphone et relecture du code par l'équipe à faire**

---

*Ce fichier est mis à jour à chaque sprint et avant chaque commit introduisant une ressource externe. Une absence ou un fichier non mis à jour entraîne la note de suivi à zéro, conformément à la consigne du superviseur.*
