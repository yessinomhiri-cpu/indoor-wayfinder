# Changelog

All notable changes to Indoor Wayfinder are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [5.1.1] - 2027-01-02

**The PC in first person again, and the faults found by a full review of 5.1.0.**
No new library and no new service.

### Changed

- **The PC's 3D view goes into the walker's eyes** once the phone is
  calibrated, as up to 4.7.1: what the phone sees, in the model. The figure
  seen from behind stays one click away (*Voir le personnage*).

### Fixed

- « Sortie de secours » never ended: after another destination was chosen,
  the next QR code scanned led to an exit again. Another destination, or ✕,
  ends it; one « Annuler » gives it back.
- Going back to an earlier version left the first page opened on « Application
  interrompue » (the page of one version with the modules of the other): it
  loads again by itself once its files are there
  (`src/scripts/app/startup-recovery.mjs`), the phone page too.
- Camera mode: reading the destination's own card goes back to the map, where
  « Vous êtes arrivé » shows; the arrow stayed on its last direction.
- Phone link: the same start chosen again after an arrival starts the walk
  over; a phone page loaded again no longer gets the answers of the page
  before it.
- `SkeletonUtils.js`, imported by the glTF loader, is kept offline: the arrow
  model also loads when the first AR guidance starts without a network.
- `npm test` on Windows: `.gitattributes` keeps the line endings of
  `arrow.gltf`, which a test compares byte for byte.

### Known issue

- A phone held more than about 0.6 m lower than at the start, close to a
  staircase, may be placed on it.

## [5.1.0] - 2026-12-25

**Scan, choose your trip on the phone, and see yourself walk on the PC.**
The phone link, corrected after a full trial of 5.0.0 with two browsers.
No new library and no new service: the two relays were already the
project's.

### Added

- **The QR first**: menu ☰ → *Relier un téléphone*, without choosing a trip
  on the PC; the QR shows at once.
- **The trip chosen on the phone** (`src/phone.html`): « Où êtes-vous ? »
  then « Où allez-vous ? », with the PC's forgiving search
  (`src/scripts/ui/place-picker.mjs`, `src/scripts/ui/phone-trip-panel.mjs`,
  `src/scripts/link/phone-trip.mjs`). The PC computes the route and opens
  the 3D walk on the figure; a trip changed on the PC shows on the phone.
  After an arrival, the next trip leaves from there.
- **The figure walks with the phone** in the PC's 3D view, seen from behind
  for the whole walk (`src/scripts/guidance/figure-view.mjs`): its legs move
  with the metres walked, and it climbs the real flights step by step at the
  phone's height. It never leaves the screen: whatever stands between the
  camera and it is cut away, and its outline shows through the rest. The
  button *Voir par ses yeux* gives the first-person view of 5.0.0.
- A warning beside the QR codes when their address cannot work on a phone
  (`localhost`, or `http://`: no camera and no AR).

### Changed

- **Both relays at once** (`src/scripts/link/phone-link.mjs`): the PC and the
  phone each join EMQX and HiveMQ, every message goes through both and is
  read once (`src/scripts/link/message-filter.mjs`). 15 s to connect
  instead of 6, and the phone tries again by itself for as long as its page
  is open.
- Closing the 3D walk on the PC no longer cuts the link: another trip, or
  *Visite 3D*, and the figure walks again.
- The phone page replaces old files kept from the previous version at once
  (`src/scripts/app/fresh-page.mjs`).
- Floors of the 3D view are built about five times faster, and those the
  route crosses are ready before the walk starts.

### Fixed

- **Pairing stuck on « En attente du PC… »**: the public relay EMQX has two
  servers that sometimes stop passing messages to each other; a PC on one
  and a phone on the other never met.
- On the stairs, the walk following a phone computed a new route again and
  again (the view froze 0.4 to 0.9 s each time), and the walker waited up to
  2.4 m behind the phone where the plan leaves the stair hall solid.
- The route followed with a phone led to the staircase's point on the plan,
  1 to 7 m from the first step: the arrow pointed beside the stairs, then
  « Hors itinéraire » came up on them. It now goes through the real first and
  last steps and round the opening
  (`src/scripts/guidance/stair-route.mjs`); for the whole climb the
  instruction is « Prenez l'escalier jusqu'à l'étage… ».
- Two staircases stood the wrong way round between the ground floor and
  floor 1, *Escalier Bloc A (2)* and *Escalier Bloc B (2)*: their first step
  was against a wall of the plan. A staircase is now entered by the end the
  walls leave open on both floors (`src/scripts/core/stairwells.mjs`); from
  the reception, the first step of Bloc B (2) is 10.7 m away instead of 19.4.
- The banner « Application interrompue » appeared after 30 s on a slow
  connection and stayed once the app was ready. It is now « Chargement en
  cours… », which goes by itself.
- In a low window the last entries of the menu were under the buttons at the
  bottom of the screen. The menu now scrolls, and those buttons step aside
  while it is open.
- The scanner closed while its camera preview was starting no longer logs an
  error.
- `npm test` could pass on one computer and fail on another with the same
  files: the name of the offline cache counted the line endings, which Git may
  change on Windows (`src/scripts/tools/precache-list.mjs`).
- Each push to `main` was marked as failed while GitHub Pages is not enabled
  in the repository's settings, though the tests passed. Publishing is now
  skipped until it is enabled (`.github/workflows/pages.yml`).
- Documents: 5.0.0 said that the figure on the PC followed the phone. The
  view did; the figure itself was hidden as soon as the walk began.

### Checked

- 400 Node tests (344 in 5.0.0), `npm run check-headers`,
  `npm run check-release`.
- The whole scenario with two Chromes (the PC, an Android phone with
  simulated AR) through the two real relays: QR read off the PC's screen,
  linked in 2.5 to 4 s, trip chosen on the phone, reception → B1-05 by the
  stairs, arrival on both screens, second trip from there; the link also with
  the PC and the phone on two different EMQX servers, the case that hung.
- The figure 0.06 s behind the phone, 0.07 m off on average (95 % under
  0.22 m, 0.56 m at most), always on screen (the phone's side run outside the
  browser; in 5.0.0: hidden for 99 % of the walk).
- Not yet tried on a real phone inside the building; which way each staircase
  faces is read from the plans and is to check on site.

## [5.0.0] - 2026-12-16

**The report's design patterns in the code, an emergency exit from
anywhere, a visit of several places, and an app that installs and works
offline.** Sprints 8 to 13, with the report's technologies only: no new
library (the glTF loader is Three.js r187's own); 115 → 344 Node tests.

### Added

- **Emergency exit from anywhere** (`src/scripts/core/evacuation.mjs`):
  the red button of the map, the camera mode, AR, the linked phone (two
  taps) and the home-screen shortcut (`?urgence=1`). The nearest exit on
  foot, by the stairs, never the lift (`EvacuationStrategy`,
  `Router.findNearest`, one search); the exits are the 74 openings of the
  36 doors of the plan onto the open air, not the inner courtyards. During
  an evacuation the doors on opening hours open from inside. Without a
  known position the Scanner opens and the exit follows the QR read or the
  start chosen (2 min). Red route card; « Annuler » goes back to the trip.
- **Undo / redo** (`src/scripts/core/commands.mjs`): the choices of
  destination, start, strategy, a cleared route and an evacuation are
  undone with ↶ / ↷ in the top bar, or Ctrl+Z / Ctrl+Y (never in a text
  field nor during guidance); undoing never moves the position followed by
  AR or GPS.
- **Visit of several places** (menu ☰ → *Visite de plusieurs lieux*,
  `src/scripts/core/visit-planner.mjs`, `src/scripts/ui/visit-sheet.mjs`):
  2 to 6 places in the shortest order from the start (every order tried,
  720 at most) on walking costs measured by Dijkstra
  (`Router.distancesTo`); « Revenir au départ » reorders without a new
  search. Each stop reached (QR card, arrival in AR or in camera mode)
  leads to the next; the route card shows « Visite 2/4 »; another
  destination or « Annuler » stops the visit.
- **QR cards along the route** (`src/scripts/core/checkpoints.mjs`):
  `building.json` lists the building's 15 cards (`qrCodes`); the route
  card tells the trip by its cards (« Accueil → Escalier Bloc B (2) →
  Local B2-05 ») and the next one to scan (« Prochain QR : …, dans 14 m »,
  in walking metres). The camera mode reads the cards on its own image
  (BarcodeDetector, else jsQR; 400 ms, images ≤ 960 px) and starts again
  from the card read; the linked phone reads them between two AR sessions.
- **Printable QR cards** (`src/qr-cards.html`, menu ☰ → *Cartes QR à
  imprimer*): the building's cards, 6 per A4 page, each with the link
  `…/?depart=ID` (the phone's camera opens the app placed there);
  `?lieux=ID,ID` for chosen places; kept offline.
- **Last position kept on the device** (localStorage,
  `src/scripts/core/session-store.mjs`): on the next opening « Continuer »
  or « Rescanner » (an old or estimated position: the scan first);
  forgotten after 12 h; the emergency exit starts from an exact position
  less than 15 min old.
- **Guide arrow in glTF** (`src/assets/models/arrow.gltf`, made by
  `src/scripts/tools/make-arrow-model.mjs`: extrusion and bevel in plain
  JS, 240 vertices), loaded on demand by Three.js r187's `GLTFLoader`
  (jsDelivr, pinned) in AR and in camera mode; the built-in shape stays as
  a fallback.
- **Phone link quality and safe requests**
  (`src/scripts/link/link-quality.mjs`, `src/scripts/link/phone-requests.mjs`):
  ping / pong every 3 s both ways, smoothed round trip, lost pings, a link
  « silent » after 8 s, shown on the phone and in the 3D walk; an MQTT
  connection silent for 50 s is closed, then reopened; a request on the
  public relay (QoS 0) is resent every 2.5 s until answered (3 tries) and a
  repeat gets the same answer without redoing the work; screen kept on
  while a phone is linked.
- **Install the app** (menu ☰ → *Installer l'application*, `InstallPrompt`
  in `src/scripts/app/pwa.mjs`): shown when the browser offers it (the
  dialog opens within the tap), hidden once installed; on iPhone, the
  steps (Partager → Sur l'écran d'accueil).
- **Offline**: « Application gardée sur l'appareil » once everything is
  cached on the first visit; a « Hors ligne » tag beside the network dot,
  then « De nouveau en ligne »; the phone link says it needs Internet
  instead of waiting. A page not kept on the device, opened offline, now
  leads to **`src/offline.html`**, which names that page, offers the pages
  that work offline and opens it when the network is back (never another
  site, never a loop).
- **« Scanner » home-screen shortcut** (`?scan=1`), beside « Sortie de
  secours ».
- **Forgiving search** (`src/scripts/core/search-rank.mjs`, the same for
  the search and the visit): codes without a dash (« b205 », « B2 05 »),
  several words (« amphi khal »), typos and French sounds (« amfi »,
  « khaldon », « acceuil », « ascenceur »), each part found highlighted.
- **Checks before a commit**: `npm run check-headers`
  (`src/scripts/tools/check-headers.mjs`: every file of `src/` opens with
  its full header) and `npm run check-release`
  (`src/scripts/tools/check-release.mjs`: one version everywhere, the
  latest CHANGELOG entry, the document links); both are also tests.
- **GitHub Pages workflow** (`.github/workflows/pages.yml`): runs
  `npm test`, then publishes `src/` as it is. Pages still has to be set to
  « GitHub Actions » by the repository's owner (Settings → Pages).
- Tests: a fake DOM for the `ui/` modules (`src/scripts/tests/fake-dom.mjs`),
  the real `sw.mjs` run in a `vm` context, the phone link on an in-memory
  relay with simulated timers, the evacuation, QR cards, visit planner
  (checked against all 720 orders of 6 places) and search on the real
  building.

### Changed

- **The report's design patterns are real classes**:
  - Observer — `Observable` (`src/scripts/core/observable.mjs`; a failing
    subscriber, sync or async, no longer stops the others), extended by
    `Compass`, `GpsTracker`, `QrScanner`, `SurveyStore`, `AccessControl`,
    `LinkChannel`, `ScreenWakeLock`, `NavigationService`, `CommandHistory`
    and `InstallPrompt`;
  - Facade — `NavigationService` (`src/scripts/app/navigation-service.mjs`):
    start, destination, strategy, route, route card sentence, cached
    distances, snapshots; no DOM, tested on the real building;
  - Command — `CommandHistory` and its commands
    (`src/scripts/core/commands.mjs`);
  - Strategy — `ShortestPathStrategy`, `AvoidStairsStrategy` and the new
    `EvacuationStrategy`.
- `app.mjs` split: the screens are modules of `src/scripts/ui/` (toast,
  guidance card, mini-map, route card, search sheet, scan screen, AR and
  camera HUD, survey, menu, undo / redo, focus trap, resume banner, visit
  sheet), the Service Worker and install code is `src/scripts/app/pwa.mjs`.
- **Dijkstra by default**, as in the design notebook; A* only with
  `?astar`. The route result names its algorithm and the cells explored.
- The Service Worker's cache is named after a hash of the files
  (`npm run precache`; a test fails when it is stale) and installs fresh
  files (`cache: 'reload'`): no more `CACHE_NAME` to bump by hand.
- The launch parameters (`?depart`, `?destination`, `?urgence`, `?scan`)
  leave the address once applied: a reload no longer puts the user back at
  the printed QR card nor restarts the evacuation.
- The phone's hello sends only the device family, no longer the full user
  agent, on the public relay; malformed messages are refused.
- Vibrations have named patterns (`src/scripts/sensors/haptics.mjs`) and
  none before the first touch (no more Chrome warning).
- Real manifest screenshots (`src/assets/screenshots/`).
- Every file of `src/` has its full header: 20 style sheets completed, 15
  stale module names fixed (`view3d.js` → `render/map-view.mjs`…), the
  doctype first in each page.

### Fixed

- The screen is kept on again after the page was hidden
  (`src/scripts/sensors/wake-lock.mjs`); 4.7.1 never took the lock back.
- `MqttSocket` no longer loses the packets of a frame when a handler fails,
  and closes a socket refused by the broker.
- A QR photo missed by BarcodeDetector is tried again with jsQR.
- The search is emptied for good when its sheet opens again; one plaque
  reader per scan screen; Escape cancels the scan like ✕; a plaque restarts
  the camera mode like a QR; no stale AR position after a failed restart; a
  cleared room name gives back the plan's name at once; the route card
  hidden before its animation stays closed; ↑ ↓ Home End in the menu; the
  toast calls its timers without `this` (« Illegal invocation » in Chrome).
- In AR, the arrival of a new route is announced again (next stop of a
  visit, emergency exit after an arrival). During an evacuation, a
  corrected start (QR card, plaque, list, map) searches the nearest exit
  again instead of keeping the one of the last position.
- Escape in the visit sheet no longer also closes the route card; a hidden
  menu entry is no longer reached by the arrows and stays hidden.
- A code search no longer brings rooms by chance (« a2-0 »: only the 9
  rooms A2-0x).
- Offline, a page that was not kept used to get the home page instead,
  broken outside the root folder: it gets the offline page.

### Checked

- `npm test`: 344 tests, all green (3 min). `npm run check-headers`: 164
  file headers right. `npm run check-release`: one version, 5.0.0.
- In Chrome (WebGPU, headless), sprint by sprint: emergency exit from
  B2-05 → the door PORTE_B_6, 48 m; a corrected start → PORTE_B_1, 4 m;
  visit of several places; QR cards and their print page; installation
  offered (a real `beforeinstallprompt`); network cut: « Hors ligne » tag
  and messages, the phone link refused with its message; server stopped:
  the offline page names the page asked for, and the app still opens from
  the cache (241 places); search « b205 », « amfi », « amphi khal ».
- On a real Android phone (16 December, HTTPS test deployment, outside
  SUP'COM): the QR of « Relier un téléphone (AR) » opened, PC and phone
  linked through the relay, AR started, the 3D view on the PC followed the
  phone. Two Chromes (PC + Android phone) through the real relay: 4 m of
  AR poses → 4.28 m in the walk.
- Not checked: a walk inside SUP'COM; on the phone, installation, offline
  use, the « Scanner » shortcut, the camera mode reopened after « Quitter »
  (fails in headless Chrome with its fake camera); the GitHub Pages workflow
  had not run before this push.
- Known, not fixed: the app waits 6 s for a relay, the public relays
  sometimes take longer (« Relais injoignable »: try again); a phone that
  misses the PC's relay in time may join the other one and wait
  « En attente du PC… » (reload the phone page).

## [4.7.1] - 2026-12-10

**The phone's AR start never stalls on the « localising » card.**

### Fixed

- In a demo, after « Démarrer la réalité augmentée » the phone stayed on
  the card « Placez-vous au départ » and the guidance never started. Its
  button stayed grey until the tracking was steady **and** the floor was
  seen (never, when the phone looks ahead rather than down), and a
  calibration lost on the public relay was never answered.
  (`src/scripts/xr/phone-companion.mjs`, `src/scripts/ui/phone-pairing.mjs`)
  - « Je suis au départ » is offered once the tracking is steady: the floor
    is awaited 2.5 s at most (the height under the phone is guessed until
    the hit test finds it), 6 s at most in all.
  - It then happens **by itself** after a visible 3 s countdown
    (« Je suis au départ — auto dans 3 s »); tapping does it at once.
  - The calibration is resent every 2.5 s until the PC answers (4 tries),
    then « Le PC ne répond pas… » and the button is offered again. The PC
    answers a resent calibration again without redoing it.
  - Calibrated but no guidance within 3 s: the phone says it waits for the
    PC, whose page must stay open and visible.

### Checked

- In Chrome, phone page driven by a simulated WebXR session, paired over
  the real relay with a PC tab (A2-05 → A2-20):
  - floor never seen: offered at 5.3 s, automatic start at 8.5 s, PC
    answered, arrow drawn (14 shapes) at 9.0 s; before, it waited forever;
  - the PC's first answer dropped: resent 2.5 s later, answered, arrow
    drawn;
  - the PC never answering: 4 tries, then the message and the button; a
    tap then calibrates;
  - after the start, the PC's walker moves with the phone.
- Not checked: on the demo phone itself.

### Added

- QR card for **Local A2-05** (`docs/qr-codes/A2-05.png`): it holds the
  app's link with this start, so the phone's own camera opens the app
  already placed there.

## [4.7.0] - 2026-12-10

**Placed by the door plaque: no QR code, no searching.**

### Added

- **The Scanner reads door plaques** (`src/scripts/sensors/plaque-reader.mjs`,
  `src/scripts/core/auto-locate.mjs`): while it looks for a QR code, the
  camera image is also read every 1.2 s; a plaque « A2-05 » (or « Salle A
  2.05 », « Amphi Ibn Rochd »…) read twice in a row places the user at that
  room, floor included. An imported photo without a QR code is read too.
- Text engine: Chrome's built-in TextDetector when the phone has it,
  otherwise Tesseract.js 5.1.1 (WebAssembly, run on the phone: no image
  leaves it), loaded from jsDelivr only then (~7 MB, once).
- Matching from the building data: room codes « letter, floor, number »
  and distinctive place names, tolerant of the usual misreads (O/0, I/1,
  S/5…). Generic: any building with numbered doors.
- Tests: plaque matching — 115 tests.

### Checked

- In Chrome, 7 plaque photos drawn on a wall, imported in the Scanner: 6
  placed at the right room (straight, tilted −10° to +8°, noise, a second
  line, a name plaque « Amphi Ibn Rochd »); missed: small text tilted 4°.
  « Sortie » is refused. 0.3–2.6 s per photo once the reader is loaded.
- Measured on the way: Tesseract reads nothing on a plaque tilted by more
  than ~3° or with very big letters, so each attempt uses a variant
  (straightened ±3° / ±5° / ±10°, resized; the camera cycles through them,
  a photo tries them all); the sparse page mode read nothing at all.
- Not checked: real SUP'COM plaques (their size, font, reflections) and
  whether the app's room codes match them.

## [4.6.0] - 2026-12-10

**AR guidance on the phone, in sync with the PC: a 3D arrow, chevrons on the floor, a pin over the destination, and each step reached shown on both.**

### Added

- **The phone draws the guidance over the camera** (WebXR immersive-ar,
  raw WebGPU, `src/scripts/xr/guide-renderer.mjs`): a 3D arrow 1.4 m in
  front of the user (0.45 m below the eyes) aimed 2.5 m further along the
  route, cyan, orange when the route is behind (« faites demi-tour »);
  chevrons on the floor every metre for the next 12 m (floor height from
  the WebXR hit test); a green pin turning over the destination. Drawn in
  the room's coordinates (XRView projection and pose) at the camera's
  frame rate: the arrow turns with the phone at once, without waiting for
  the network.
- **Steps reached** (`src/scripts/guidance/ar-guide.mjs`): the route's
  turns, stairs or lift and the arrival; « ✓ Étape 2/3 atteinte » shows on
  the phone (with a vibration) and on the PC at the same moment, then
  « ✓ Arrivé ». The phone also shows the next step (« ↰ Ensuite : à gauche
  dans 7 m ») and « étape n/N ». The turn out of the start doorway is not
  counted.
- **The PC draws the same arrow** in the 3D walk that follows the phone
  (`src/scripts/render/immersive/guide-arrow.mjs`): same shape, place and
  aim, computed with the same functions.
- How: the PC sends, with each status (twice a second, at once when a step
  is reached), the next 12 m of the route converted into the phone's AR
  coordinates (`PhoneCalibration.toArGround`, the inverse of the
  calibration) and the steps.
- Tests: steps, aim, plan → AR conversion, one phone frame — 113 tests.

### Checked

- A simulated phone linked to the PC through the public relay walked
  A2-05 → A2-20 by following only the route the PC sent it, and arrived;
  « Étape 1/3 », « 2/3 », « Arrivé » on the PC and the phone at the same
  moments; the arrow never pointed back while walking the route.
- The phone's WebGPU drawing rendered off-screen in Chrome with the same
  code: no validation error, arrow at the expected place, pin drawn.
- Not checkable without the real phone: the drawing inside an actual
  WebXR session.

## [4.5.1] - 2026-12-10

### Fixed

- **QR button hidden under « Guidage »**: the bottom bar is 420 px wide at
  most, and the new « QR » text button pushed the start chip under the
  Guidage button (seen on the live site, phone and desktop). The QR button
  is now an icon (named for screen readers), the chip keeps its buttons
  whole, the Scanner button shows its icon only while the chip (whose
  « Changer » opens the scanner too) is shown, and on phones « Guidage »
  drops its mode tag (below 360 px: its icon only). Checked at 320, 375,
  440, 470 and 1280 px wide: no overlap, every label whole.

## [4.5.0] - 2026-12-10

**« QR du départ » : choose any room as your start and show its QR code; the phone scans it and stands there.**

### Added

- **QR of the chosen start** (`src/scripts/ui/place-qr.mjs`,
  `src/scripts/core/place-link.mjs`): once a start is chosen (start list, QR
  scan or deep link), a **QR** button next to « Changer » in the start chip
  opens a sheet with that place's QR code, drawn locally
  (qrcode-generator), its floor, and a « Imprimer pour la porte » button
  (prints the card alone). Every place of the building has one: the printed
  set covered only 16 places.
- The QR holds a link `…/?depart=ID[&destination=ID]` (the destination when
  one is chosen): the phone's own camera opens the app already placed there;
  the app's **Scanner** reads it too, and applies the destination if none is
  chosen yet. Printed QR codes with a plain place id still work.
- Tests: place link and scanned QR content — 107 tests.

## [4.4.2] - 2026-12-10

**A real trip for the session: from the professor's office (A2-05) to a room of floor 2.**

### Added

- **Demo guide** [`docs/demo-session.md`](docs/demo-session.md): direct
  links A2-05 → A2-20 / A2-12 / A2-15, what to check the day before, the
  steps for the professor, measured results, troubleshooting.
- **Start in a room's doorway**: when the trip starts inside a room, the
  start figure stands just outside the plan's doorway the route leaves by,
  back to the room, facing straight out of the door (before: at the point
  where the route line crossed the room edge, 1.2 m from the door centre at
  the door post, facing the route's first diagonal, 28° off). The phone says
  « dans l'encadrement de la porte (Local A2-05), dos à la salle, face au
  couloir ».
- PC told when the phone starts its AR (`ar-started`, with the tracking
  space), and when the phone loses tracking (the walker waits instead of
  drifting).

### Fixed

- **Judder while following the phone**: measured on the real route A2-05 →
  A2-20, the walker drew 33.4 m of back-and-forth for 21.7 m walked. Two
  causes: the public broker drops ~22 % of messages at 15 poses/s (bursts of
  0.4 s without a pose; 0 % at 10/s), and in each gap the prediction snapped
  back to the last pose. The phone now sends 10 poses/s and the prediction
  holds at most 0.3 s ahead during a gap: 22.16 m walked → 22.12 m drawn.
- **Link**: the QR carries the PC's broker (`&b=0`), so the phone never ends
  up on the other relay; a dropped relay reconnects by itself (2.5 s
  measured) and is shown in the AR overlay (it was written in the page
  hidden behind the AR).
- **« Je suis au départ »** is enabled only once the tracking has been
  steady for 1 s and the floor is found (calibrating while ARCore starts
  shifted the walk).
- The PC's view follows the phone's pitch damped and limited to ±20° (a
  phone held toward the floor no longer makes it stare at the floor).
- Service worker: each page is cached under its own path (`phone.html` used
  to overwrite the app shell cached as `index.html`).
- Phone overlay wording: « Suivi illimité (unbounded) », « lumière estimée ✓ ».
- Tests: prediction bounded during a gap, no judder with broker bursts
  (fails on 4.4.1: 18.4 m drawn for 11.4 m), broker in the phone URL —
  105 tests.

## [4.4.1] - 2026-12-10

**Phone ↔ PC: stand like the figure, and a metre walked is a metre in 3D.**

### Added

- **Start figure** (`src/scripts/render/immersive/start-avatar.mjs`): as soon
  as the phone joins, the PC's walk opens in third person (over the
  shoulder) on a figure holding a phone, standing where the user must stand,
  with a ring under its feet and an arrow on the floor in the direction to
  face. The phone repeats it (« Placez-vous au départ : … ») with a compass
  hint. On « Je suis au départ » the camera glides into the figure's eyes and
  the phone drives the walk. Leaving the AR brings the figure back where the
  walker is (« Reprenez ici »).

### Fixed

- **Start pose**: the calibration anchored on the start place's centre and
  the direction of the route's first metre, while the walk started on the
  route's first point facing its first 3 m — every walk began shifted and
  turned. Now both use the figure's exact pose. The compass (tens of degrees
  off indoors) is only a hint, no longer the calibration.
- **Lag**: measured in the page, the walker trailed a walking phone by
  0.28 m (≈ 0.3 s: network + 15 poses/s + easing), which read as « slower ».
  Poses now carry the phone's timestamp and the PC predicts the phone's
  position (`MotionPredictor`): 6–9 cm behind at 1 m/s; distance exact
  (3.000 m walked → 3.000 m in 3D).
- **Field of view**: following a phone, the PC's camera uses the phone
  camera's own vertical angle (from the WebXR projection, e.g. 64° instead of
  72°), so a metre walked looks the same size on both screens.
- Tests: walk replay with network delay (with / without prediction), no
  runaway when poses stop — 104 tests.

## [4.4.0] - 2026-12-10

**Phone ↔ PC digital twin: the PC's 3D view walks with the phone in AR.**

### Added

- **« Relier un téléphone (AR) »** on the route card (`src/scripts/ui/phone-pairing.mjs`):
  a sheet shows a QR code with a room code; scanned with the phone's camera
  it opens `phone.html?room=…`. The steps tick as they happen: relay ready,
  phone joined, AR started, calibrated.
- **Phone page** (`src/phone.html`, `src/scripts/xr/phone-companion.mjs`): one
  button « Démarrer la réalité augmentée » opens a WebXR `immersive-ar`
  session rendered with WebGPU (`XRGPUBinding`; unbounded tracking, hit test,
  anchors, planes, depth, light, dom-overlay). Over the camera: « Je suis au
  départ » to calibrate, then the PC's instruction, room, floor and remaining
  distance; the sensors at work (floor found, walls, distance ahead, light,
  compass); « Recaler » and « Terminer ».
- **Real-time link** (`src/scripts/link/`): a minimal MQTT 3.1.1 client over
  WebSocket written for the project (no library), through a public broker
  (EMQX, HiveMQ as fallback), two topics per room. The phone sends its 6-DoF
  pose 15 times a second; the PC sends the guidance back twice a second.
  Measured: 40–50 ms broker round trip.
- **Calibration** (`src/scripts/guidance/phone-pose.mjs`): at the start the
  compass heading (or, without a compass, the route's first direction) fixes
  the turn between the AR space and the plan; every step and turn of the
  phone then moves the walker on the plan, and the floor follows the height
  (± 3.6 m). « Recaler » re-aligns on the route without moving the walker.
- **Following mode of the 3D walk**: position, heading and pitch eased toward
  the phone's; kept on walkable floor when tracking drifts into a wall; floor
  change shown; route followed, rerouted when the phone leaves it; arrival
  pop-up at the door. Badge « La vue suit le téléphone », « signal perdu »
  when poses stop. If the phone quits AR or disconnects, the keyboard walks
  again; started again, it resumes where the 3D view is.
- Tests: MQTT packets and stream, room codes and messages, calibration — 102
  tests.

## [4.3.4] - 2026-12-10

**A lab test you can actually pass: targets at 1–2 m, a real image repère.**

### Changed

- **Image repère drawn by code** (`src/scripts/xr/image-target.mjs`): the
  plain logo had too few details for image tracking; the new card is full of
  contrasted, non-repeating shapes with a frame and « SUP'COM / INDOOR
  WAYFINDER », drawn from a fixed seed so the PC and the phone draw the same
  image. **Afficher en plein écran** shows it full screen on the PC.
- **Clearer tasks**: in AR the camera keeps a fixed focus for tracking, so
  nothing closer than ~50 cm is sharp. Wall: aim at a wall with details at
  1–2 m and move slowly left–right for 5 s. Depth: aim at furniture, a door
  or a person at 1–2 m (ticks on the first valid distance). Image: the card
  full screen on the PC, at 50 cm–1 m, still for 2–3 s.

## [4.3.3] - 2026-12-10

**The WebXR lab guides the tester; no more 20-second rush.**

### Changed

- **Lab checklist over the camera**: « À faire (ça se coche tout seul) » —
  aim at the floor, keep it aimed (anchor), sweep a wall, hand at 50 cm,
  show the logo from the PC, light measured — each line ticks itself when
  its WebXR feature delivers; features the phone refuses are marked
  unavailable. No time limit: « Terminer et voir le bilan » when done.
- **Report on screen**: after the session the report appears at the bottom
  of the page in a box with « Copier le rapport » and « Partager »; it stays
  there after a reload. A « Comment faire » section explains the steps.
- **Diagnostic**: the real AR test lasts 60 s instead of 20 s (« Arrêter le
  test » still ends it sooner).
- Tests: checklist — 96 tests.

## [4.3.2] - 2026-12-10

**WebXR feature lab (step 0 of the phone ↔ PC AR plan).**

### Added

- **`xr-lab.html`** (menu ☰ → *Laboratoire WebXR*): an explicit
  « Démarrer la réalité augmentée » button opens an `immersive-ar` session
  rendered with WebGPU (`webgpu` required, `XRGPUBinding`) that asks for every
  WebXR Device API feature — `hit-test`, `anchors`, `depth-sensing`,
  `plane-detection`, `mesh-detection`, `image-tracking`, `light-estimation`,
  `camera-access`, `local-floor` / `unbounded` reference spaces, `dom-overlay`.
  Each one is shown live over the camera (floor distance, anchor tracked,
  depth at the centre, floors / walls found, the project logo recognised,
  light intensity, camera image, 6-DoF pose); the camera image is tinted
  with WebGPU (green floor, blue image, orange obstacle). At the end, a
  verdict per feature with the fix (Chrome flags) and a report to copy.
  If the complete request is refused, the next tap tries a smaller one.
- `src/scripts/xr/xr-features.mjs` (feature catalogue, session requests,
  verdicts, report) and `src/scripts/xr/feature-lab.mjs`; link from the
  diagnostic page; phone procedure in `docs/demo-phone-setup.md`.
- Tests: `xr-features.test.mjs` — 95 tests.

### Changed

- Includes Yassine's PRs #22 and #23 (7 Dec): the *Guidage* button stays
  visible in the bottom bar, and a route now needs a start (scan the QR code
  of the place where you are, or pick a start).

## [4.3.1] - 2026-12-03

**No more glass across the way, a full ceiling in the halls.**

### Fixed

- **The route no longer runs into glass.** The exterior model draws its walls
  along the floor outline, but the plans are open in places along it (open
  hall fronts, passages): the walls are now open wherever the plan is
  walkable on both sides, so you go through an opening, not through glass.
- **Full ceilings.** Every cell inside the floor's outline is roofed, even
  where the plan marks the ground as outdoor (glazed entrance halls); cracks
  and notches between roofed areas are closed (≈ 1.5 m); stairwells stay
  open.
- **Wall tips**: where the plan import left the last cell of a wall line
  open, that cell is now blocked, so routes go round the wall's end (doors
  and open gaps between walls stay open).

## [4.3.0] - 2026-12-03

**Walkable staircases, clean doors.**

### Changed

- **Real staircases you walk up and down.** Each stairwell is found from the
  tread lines of the plans around the stairs (any building): its footprint,
  its direction, straight or U-shaped (a wall down its middle) — the foot of
  the first flight faces walkable floor. The 3D model has 17 cm steps with a
  nosing, the half-landing and middle wall of a U, and handrails; the ceiling
  below and the floor above are open over the stairwell. In the visit,
  taking the stairs walks the walker to the first step (round the stairwell's
  walls), up or down every flight and across the landing, looking where the
  steps go, and off onto the other floor — no more appearing in a room.
- **No room around the stairs and the lifts.** Stair halls and lift shafts are
  taken out of the room regions of the plan import (some classrooms
  "contained" the stairs): no tables on the stairs, no false room.
- **Doors fitted to the walls.** Each doorway is fitted to the gap between
  the wall ends on both sides (width and centre), so the frame posts stand
  against the walls; single leaf up to 1.6 m, double door above.
- The stairs prompt and the « hors itinéraire » notice are hidden while on
  the stairs.
- **README rewritten**: shorter, one-minute try-out with the controls, where
  the rendering and WebXR happen, layout, run, verified, limits.

### Added

- `src/scripts/core/stairwells.mjs` (stairwells, flights, climb paths, lift
  shafts), `src/scripts/render/building/stairs.mjs` (3D staircases).
- Tests: stairwells and stair halls out of rooms — 90 tests.

## [4.2.0] - 2026-12-02

**Doors that open as you come, arrival at the door, a walk you can rely on.**

### Changed

- **Every room has its door, closed.** Interior doors are shut by default;
  each opens smoothly when the walker is in front of it (within its width,
  1.8 m away), away from the walker, and closes behind (a system of the
  animation loop); openings wider than 1.2 m get a double door. The room's
  code is on the door itself, on both faces, at eye height; the name plate
  stays above the door.
- **Arrival at the door.** The walk now ends at the destination's doorway
  (one step inside), not in the middle of the room; going 30 cm past the
  door's plane shows a pop-up « Vous êtes arrivé » with the room, the floor,
  the distance walked and the walk time, and two buttons (visit the room /
  back to the plan). Rooms the plan does not connect (no doorway reachable)
  end with « Fin de l'itinéraire · accès non relié » instead.
- **Navigation made reliable** (30 routes on all floors walked by a
  simulated player, then a QA agent):
  - routes keep 20 cm free on each side of their shortcuts, so they never
    slip between two wall cells that touch only at a corner;
  - the walker's body is 0.24 m wide (0.17 m on the route line, for narrow
    doors) and also keeps clear of the plan's wall lines (wall ends and thin
    partitions the grid misses; lines across a door opening are doors), so
    the camera does not go into a wall;
  - when blocked near the route, the walker is pulled back onto the route
    line (or squeezed along it at thin wall ends) before sliding along the
    wall; pushing without getting anywhere for 0.6 s finds a short way round
    the obstacle (breadth-first search on the grid);
  - the progress along the route keeps to the walker's stretch of it (no
    jump between the two arms of a U-turn round a wall end);
  - stairs and lifts: the prompt is measured to the connector's walkable
    spot and to where the route reaches it (some connector points lie inside
    the stair block or the lift shaft), stairs serve every floor they reach,
    the walker arrives where the route goes on, and no false « Nouvel
    itinéraire » after a climb;
  - « Dans 2 m, tournez à droite » just before the stairs became « Dans 2 m,
    l'escalier »; Entrée is left to the buttons (E takes the stairs);
  - the walker's lamp is softer and lower (no glare on the ceiling);
  - stairs climb, arrival turn and the off-route timer run on the walk's own
    clock (no freeze after a pause).
- **Ceilings:** outdoor ground-floor cells with the floor above over them
  (covered galleries, porches) get a ceiling too.

### Added

- `src/scripts/tests/walkability.test.mjs`: routes never inside a wall,
  shortcut clearance, hairpin-safe projection, rooms entered by their
  doorways — 88 tests.
- `ImmersiveView.fits(x, y)`: collision probe for tests and `?debug`.
- A second QA agent (31 walks, scan of the 233 rooms) found the stairs /
  lift prompts, early arrival, wall clipping and door issues fixed above;
  re-checked with the simulated player: 29/29 routes reached, lift-only
  routes included.

## [4.1.0] - 2026-11-28

**You walk SUP'COM yourself: first-person 3D visit, furnished rooms, rebuilt UI.**

### Changed

- **Visite 3D is now driven by the user.** The blue guide character and the
  automatic "video" walk are gone. Z Q S D / W A S D / arrows walk, Shift
  runs, the mouse looks (pointer lock, or drag), E takes the stairs or the
  lift; on a phone a joystick (bottom left) walks and the right half looks.
  Collisions with walls, closed doors and furniture (body 0.24 m wide, so
  the eyes stay off the walls; only the centre on the route line, which may
  slip diagonally between two wall cells), smooth sliding along the wall's
  tangent, and a gentle pull back to the route line when you walk straight
  into a wall end or a door frame. Stairs and lifts: floor choice (the
  route's next floor highlighted), a 1.1 s climb with a short fade, arrival
  facing the way on. Rerouting when you leave the route; on arrival the view
  turns toward the room.
- **Interiors look like a university:** rooms get a type from their name or
  area (classroom, office, lab, library, meeting room, cafeteria, storage,
  sanitary) and matching furniture — rows of tables with two chairs facing a
  whiteboard and the teacher's desk, computer benches with stools, desks
  with monitors, cabinets, shelves, plants. Every doorway of the plans gets
  a metal frame, a wooden leaf folded flat against the wall (never in the
  way) and the room's name plate on the corridor side, readable from there. Tiled floors tinted by room type, walls
  with skirting, suspended ceilings with LED panels that meet every wall,
  warm indoor light and a lamp that follows the walker.
- **New UI, built from scratch:** a slim top bar (search pill + menu), a
  context chip, a right rail (floors, view modes, zoom, recentre, compass),
  a compact route card and a start chip at the bottom. Big header and footer
  bars removed; on wide screens the panels sit on the left.
- **Search:** type filters (Amphis, Salles, Labos, Bureaux, Services, Accès),
  ranking by exact code, start of name, start of word, anywhere, letters in
  order; matched letters highlighted; recent destinations first; ↑ ↓ Entrée.
- **Map camera:** zoom toward the pointer (wheel, pinch, double-click),
  eased rotation with inertia, two-finger twist, keyboard (arrows / ZQSD
  pan, A / E turn, + / − zoom), +, − and recentre buttons.
- Outside entrances: a 2 m double glass door in the façade, which stays
  closed around it, instead of cutting the whole plan opening (up to 7 m).
- Choosing a destination with no start uses the building's entrance as the
  start (changeable on the chip), so **Visite 3D** works at once; the search
  field takes the keyboard as soon as it opens.
- The walk's remaining distance matches the route card (stairs' height not
  counted). Map labels shrink near the camera instead of covering the map.
- Classrooms always try to fit the teacher's desk (closer to the board in
  small rooms).

### Added

- `src/scripts/render/immersive/player-controls.mjs`,
  `render/building/furniture.mjs`, `doorways.mjs`, `interior-textures.mjs`,
  `core/room-types.mjs`, `ui/search-results.mjs`; `styles/controls.css`,
  `shell.css`, `route-card.css`, `search.css`, `walk.css`.
- An independent reviewer agent walked both test routes and listed the
  problems fixed above (sticky walls, stairs teleport, arrival framing,
  mirrored plates, Visite 3D without a start).
- `floors[].doorways` in the plan data (`npm run import-plans`): axis, width
  and the rooms on each side of every door symbol (111 on the ground floor).

### Removed

- The guide runner (`render/immersive/guide-runner.mjs`) and the old header,
  action bar and destination styles.

## [4.0.0] - 2026-11-28

**Supervisor's project layout, explicit animation loop, any building, door states.**

### Changed

- **Project layout** as given by the supervisor: `docs/`, `src/assets/`,
  `src/scripts/{main.mjs, app, core, render, xr, guidance, sensors, ui,
  diagnostic, tools, tests}`, `src/styles/*.css` (out of `index.html`),
  `src/index.html` with module scripts in the head, `src/sw.mjs` (module
  Service Worker), `src/manifest.webmanifest`. `main.mjs` only checks WebGPU
  and starts the app.
- **Animation loop made explicit:** `render/animation-loop.mjs` updates every
  system then renders the active view, with frame statistics. The rendering
  happens in `render/` (`webgpu.mjs`, `map-view.mjs`), the WebXR Device API
  in `xr/ar-session.mjs`.
- **Generic buildings:** `core/building-loader.mjs` reads
  `assets/buildings/index.json`, a profile (`building.json`) and a plan
  (`map.json`); the import script takes its settings from the profile.
  `CampusMap` / `CampusRouter` became `BuildingMap` / `Router`.

### Added

- **Building access states** (`core/access.mjs`, panel *État du bâtiment*):
  each outside entrance open / closed / on the opening hours (simulated time),
  lifts and stairs out of service, closed rooms; routes adapt and explain a
  failure; glass doors slide in 3D with a green / red light. Saved locally.
- Outside entrances exported from the plans (main entrance named), route
  steps « Entrez par : … ».
- `npm run precache` regenerates the Service Worker's file list.
- Tests: access states, route path sampling — 84 tests.

## [3.9.0] - 2026-11-26

**Routes go through doors; clearer room names.**

### Changed

- **Routes no longer cut through other rooms.** The import script now exports
  each room's region on the grid (closed by walls and door symbols, the same
  regions used to detect the rooms). The router adds a cost of 80 m for
  walking out of any room other than the start room, so routes keep to the
  corridors and only go in and out of the start and destination rooms by
  their doors. The path smoothing also refuses shortcuts that cut into a
  third room. The AR / camera guide arrow follows the same route.
  On 383 test routes, cut-throughs fell from 326 to 247; the remaining ones
  cross spaces that are the only way on the plans (lobby areas detected as
  rooms, small rooms reached only through an amphitheatre).
  Reported distances do not include that cost.
- **Labels are clearer:** opaque pills, bold white text with a dark outline,
  drawn at twice the resolution, larger room codes, no fog.
- The cut-away 3D view tints room floors with the same exact room regions.

### Added

- `CampusMap.roomIndex()` / `roomAt()`; `grid.rooms` in `supcom.json`.
- Tests: room regions (233/233 rooms found at their place) and routes that
  used to cut through rooms (A0-36, C0-04, B0-21, A0-15) — 70 tests.

## [3.8.0] - 2026-11-26

**Cut-away 3D view: every floor, room and amphitheatre in daylight.**

### Changed

- The **3D** button (and the floor tabs) now show a **cut-away** of the
  daylight SUP'COM model: the building is cut 2.2 m above the chosen floor and
  that floor's interior is shown in the same style as the Campus view. The
  route, the destination beacon, the position and the labels are drawn inside.
  **Tous** stacks the four floors without the outer shell. **Plan** keeps the
  night plan seen from above.
- Opening a route, a place or a floor from the Campus view now goes to that
  floor (a one-floor route no longer stays on « Tous »).

### Added

- `src/interior.js` (`CampusInterior`), built per floor on first display:
  - floor slab, each room's floor tinted (rooms found by a flood fill of the
    routing grid inside their bounding box, doors opening onto corridors);
  - walls from the plans cut at 2.2 m, with a dark section line on top;
  - door swings, stair treads and glass lift shafts;
  - the four amphitheatres: stage on the tower-centre side, tiers rising
    outward in arcs, red seat rows, a board and a lectern. The plans give
    no furniture, so this seating is a plausible layout, not a survey.
- `src/mesh-soup.js`: merged-mesh builder shared by the exterior and interior.
- The exterior building is a `ClippingGroup` (WebGPU clipping plane, shadows
  clipped too) so it can be cut at any floor; façades are double-sided.

### Fixed

- A pointer released before `setPointerCapture` no longer raises an error.
- Shadow map type warning (r187 WebGPU has no soft PCF variant).

### Verified

- Chrome with WebGPU: cut-away RDC (4 amphitheatres with seating), floor 1,
  « Tous », Plan and Campus; route Entrée → Amphi IBN KHALDOUN drawn inside;
  68/68 Node tests; no `webgl` in the code. Cache `v3.8.0`.

## [3.7.1] - 2026-11-26

### Changed

- **The site opens on the Campus view** (SUP'COM exterior, all floors).
  Choosing a floor, a place or a route still switches to the 3D interior.
- **Entrance arch set against the front wall** of the glazed wing: its back
  face is placed on the most protruding point of the façade under its span
  (measured on the floor outlines), instead of standing 13 m out. The three
  flagpoles moved to the left of the arch, 3 m from the wall.
- Shadow map type `PCFShadowMap` (r187 WebGPU no longer has the soft
  variant; removes a console warning). Cache bumped to `v3.7.1`.

## [3.7.0] - 2026-11-26

**Real SUP'COM exterior in the Campus view (daylight, WebGPU).**

### Changed

- **Campus view redesigned** after the official SUP'COM 3D video
  (`https://www.supcom.tn/public/supcom.mp4`, SUP'COM II building):
  white rendered towers with tall glazed curtains, a ring of steel columns
  under a grey sloped crown, the glazed entrance wing with its grey fascia
  and **SUP'COM** sign, the white parabolic arch over the entrance steps,
  three Tunisian flags, a paved forecourt, lawn beds, palms, trees and lamp
  posts, roads drawn as ribbons, a gradient sky and sun shadows.
- The building is **extruded from the real floor outlines** of the SUP'COM
  plans (one prism per floor), so the towers, the wing, the set-backs and the
  partial upper floors match the plans instead of generic cylinders.
- Campus view switches to a **daylight palette** (sky, fog, lights, ground,
  OSM areas by kind) and hides the interior floors; 3D and Plan keep the
  night palette. Choosing a floor, a place or a route from the Campus view
  returns to the 3D view and updates the toolbar.

### Added

- `src/exterior.js` (`CampusExterior`): the exterior model, built once at
  start-up from `assets/campus/supcom.json`; instanced columns, palms, trees.
- `src/exterior-textures.js`: procedural canvas textures (tower bay,
  curtain wall, paving, sign, flag). No image, model or texture is copied
  from supcom.tn or forum.supcom.tn.
- `scripts/build-campus.mjs` now writes `floors[].outline` (marching squares
  on each floor footprint, simplified) and `exterior.apron` (6 m forecourt).
  Routing grid, places, rooms and connectors are unchanged.
- `scripts/test-exterior.mjs`: 4 tests on the outline and forecourt data.

### Removed

- The previous night exterior (lit window bands, rims, radial plaza, toy
  palms, floating gate, stars) and the window bands drawn on every floor.

### Verified

- Chrome with WebGPU: Campus view renders with shadows; 3D / Plan / floor
  tabs switch back to the interior; 68/68 Node tests pass; no `webgl` in the
  code. Cache bumped to `v3.7.0` with the two new modules.

## [3.6.0] - 2026-11-26

**Campus exterior view, adapted from the SUP'COM Forum 3D visual language.**

### Added

- **Campus view button** (`3D / Campus / Plan`) in the WebGPU map toolbar.
  It lowers the camera and frames the whole building with the new exterior
  layer.
- **Exterior layer** around the real three-block plan: lit façade window
  bands on the three circular towers, tower rims, a night plaza with radial
  paving, palms, lamp posts and a SUP'COM entrance gate. Everything is
  generated from the existing campus JSON and Three.js primitives; no GLB or
  external asset is loaded.
- The visual language is adapted from the public Forum SUP'COM 3D campus
  (`https://forum.supcom.tn`); no model, texture or source code was copied.
  The reference is recorded in `ATTRIBUTION.md`.

### Verified

- Chrome with WebGPU: default 3D map, **Campus** view, route and floor
  controls render without console errors; 64/64 Node tests still pass.
- Cache bumped to `v3.6.0` so installed PWAs receive the new `view3d.js`.

## [3.5.1] - 2026-11-18

### Fixed

- **QR scan on the phone: black screen, nothing read, no explanation.** When
  the camera could not start (permission blocked, camera used by another
  app…), the scan screen stayed dark with the sweep line still moving, and
  the error message was drawn UNDER the scan screen. The scan screen now
  shows the reason and the fix (« Caméra bloquée pour ce site » → cadenas →
  Autorisations → Caméra, or Android settings; « Caméra occupée »; « Aucune
  caméra trouvée »; « La caméra ne renvoie pas d'image » after 4 s), with
  **Réessayer** and **Choisir mon départ** buttons.
- The scanner kept only « Accès à la caméra refusé » for every failure; the
  real reason (`NotAllowedError`, `NotReadableError`…) is now kept.
- Phones that refuse the preferred camera settings: the scanner retries with
  simpler ones (rear camera, then any camera).
- Without the native BarcodeDetector, the camera waited for jsQR to download
  before opening; it now opens immediately and jsQR loads in parallel.

### Verified

- Chrome with a fake camera showing a real QR card: read, « Vous êtes ici :
  Entrée principale ». Refused camera → « Caméra bloquée pour ce site » on
  the scan screen. Busy camera → « Caméra occupée ». Strict camera → second
  settings accepted, QR read. 3 new Node tests (64).

## [3.5.0] - 2026-11-18

**Design pass: one guidance button, voice, 3-step bar, Google Maps-style
guidance card, arrow polish, lighter 3D map. Plus a real bug fix.**

### Fixed

- **The page reloaded by itself ~10 s after the first visit.** On activation
  the service worker called `client.navigate()` on every open tab: a first
  visitor saw the app reload in the middle of a QR scan, and after each
  deploy open tabs reloaded even during AR / camera guidance. The worker now
  only claims the page; after an update the page reloads once, and waits for
  the end of the guidance if one is running. (This was also the "3D view
  freeze" wrongly reported in 3.2.0.)

### Added

- **One « Démarrer le guidage » button** with a chip saying which mode it
  starts: AR when the phone supports it, otherwise the camera mode. If the
  AR session is refused, the camera mode starts instead. « Mode caméra »
  stays available as an option when AR exists.
- **Voice guidance** (`src/voice.js`, Web Speech API, fr-FR) for AR and
  camera modes: first instruction, each turn ~12 m before (« Dans 10 mètres,
  tournez à gauche ») and ~3 m before (« Tournez à gauche ») with a
  vibration, stairs / lift once, « Faites demi-tour » at most every 8 s,
  arrival once. 🔊/🔇 button, remembered on the phone.
- **3-step bar** ① Scanner ② Destination ③ Guidage above the bottom
  buttons: ✓ when done, the next step highlighted, tap to open it.
- **Google Maps-style guidance card** (`src/nav-format.js`) in both modes:
  turn icon (straight, left, right, slight, U-turn, stairs, lift, arrival),
  distance in large type, short action, progress bar, « 42 m restants ·
  ≈ 1 min · floor · place ». The camera mode also gets the wall mini-map.
- **Guide arrow polish:** soft shadow under it, leans into the turn, pop-in
  animation, colour changes fade.
- 7 Node tests (voice on real walks, the card formatter); 61 in total.

### Changed

- **3D map frame budget** (`view3d.js`): full speed while touched or moving,
  30 fps for the route animation, 4 fps when nothing moves. Measured in
  Chrome: idle map with a route 720 → 144 frames in 5 s; idle map without a
  route 720 → 20 frames in 5 s. Hidden room labels are no longer drawn
  (125 → 54 draw calls zoomed out).
- The map leaves exactly the height of the bottom bar (no more hint text
  under the buttons).
- Cache bumped to `v3.5.0`.

### Verified

- Full app in headless Chrome (WebGPU, service worker on): home screen with
  the 3-step bar; route panel with the single button; camera guidance with
  the new card, mini-map and polished arrow (keyboard walk, 45° turn).

### Not covered

- Room names (item 7 of the design plan) need the survey at SUP'COM.

## [3.4.0] - 2026-11-18

**Camera mode: the camera image with a 3D arrow, on any Android phone.**

### Added

- **Caméra** button in the route panel (after the QR scan and the choice of
  destination). The rear camera fills the screen like the photo app, and a
  transparent WebGPU canvas draws the big 3D guide arrow on top of it.
  No ARCore and no `chrome://flags` needed.
- `src/camera-guide.js` (`CameraGuide`): camera stream, WebGPU overlay, the
  compass turns the arrow towards the route relative to the phone, the
  phone tilt pitches the virtual camera, the accelerometer counts steps.
- `src/route-follower.js`: `StepDetector` (peak detection on the
  acceleration norm, ≤ 3 steps/s) and `RouteFollower` (each step moves the
  user 0.7 m along the route: forward when facing the route, backward when
  facing away, no move when looking sideways; waits on the stairs until
  « Je suis à l'étage N »). Same French instructions as the AR mode.
- HUD: instruction, metres left, floor, step count; **Rescanner** reopens
  the camera mode automatically after the new QR scan; **Quitter** puts the
  position reached on the map.
- Desktop test without a compass: keyboard ↑ step, ↓ step back, ← → turn.
- `scripts/test-camera-guide.mjs`: 11 Node tests (step counting on simulated
  walks and shaking, the Entrée → Amphi IBN KHALDOUN walk with a ±15°
  compass, backward / sideways steps, stairs to the 3rd floor, instructions).

### Changed

- The 3D campus view pauses during the camera mode (one WebGPU scene at a
  time on the phone).
- Cache bumped to `v3.4.0`; `npm test` runs 54 tests.

### Verified

- Chrome with a fake webcam: `CameraGuide` on the real SUP'COM route; the
  camera image is visible through the transparent WebGPU canvas; 10 steps
  = 7 m; turning right 90° → « Tournez-vous vers la gauche »; 76 steps →
  « Vous êtes arrivé », green arrow.

## [3.3.0] - 2026-11-18

**Floating guide arrow ("Live View" style).**

### Added

- A big 3D arrow (≈ 64 cm, blue with a white rim) floats 2 m in front of the
  user at chest height (45 cm under the phone), follows them as they walk and
  always points along the route (bearing to the route point 4 m ahead).
  Position and direction are smoothed (120 ms / 180 ms) so it neither shakes
  with the hand nor snaps at corners; it turns the short way round.
- Colours: **blue** follow · **grey, half transparent** while the position is
  not reliable yet (confidence < 50 %, the HUD says « Calibrage… marchez
  quelques mètres ») · **orange** off route · **green, pointing down and
  bouncing** at arrival.
- Drawn without depth test, so walls and occluders never hide it; the floor
  chevrons and the tap-to-place arrow are kept.
- 3 Node tests: colour modes, angle smoothing, and a simulated walk (unknown
  AR yaw, compass off by 12°) where the blue arrow stays within 25° of the
  true route direction and turns blue within the first 15 m.

### Changed

- Cache bumped to `v3.3.0`; `npm test` runs 43 tests.

### Verified

- The four arrow states rendered with Three.js r187 `WebGPURenderer` in Chrome
  (corridor scene, camera at phone height).

## [3.2.1] - 2026-11-17

### Changed

- Cache bumped to `v3.2.1` so phones that cached 3.2.0 download the floor
  fallback (`ar.js`, `ar-guidance.js`).

## [3.2.0] - 2026-11-17

**Demo-phone readiness for WebGPU AR.** WebGPU stays the only renderer
(supervisor requirement); this release makes it checkable on the phone.

### Added

- `diagnostic.html` + `src/diagnostic.js`: checks HTTPS, Chrome Android,
  `xrCompatible` WebGPU adapter, GPU device (test render), WebXR,
  `immersive-ar` (ARCore), `XRGPUBinding` (`chrome://flags/#webxr-webgpu-binding`),
  camera permission, BarcodeDetector, compass, Wake Lock, vibration, Service
  Worker and offline cache, with a French fix for every failure and a verdict.
- Live tests: rear camera + QR read, compass rate, and a **real 20 s
  `immersive-ar` + `webgpu` session** rendered through `XRGPUBinding` with raw
  WebGPU (start time, FPS, p95 frame time, stutters, tracking %, time to
  floor, anchor). Plain-text report to copy into the test log.
- `docs/demo-phone-setup.md`: one-time phone setup, live test targets,
  defence-day checklist and test log.
- `scripts/test-diagnostic.mjs`: 9 Node tests for the verdict logic.
- **Fixed-distance arrow fallback** (cahier risk "Hit Testing instable"):
  `FloorEstimator` (`src/ar-guidance.js`) tracks the floor as *searching*,
  *detected* (median of ARCore hits) or *estimated* (no floor after 3 s:
  1.45 m under the phone, smoothed over 1.2 s). A tap with no floor places the
  arrow 1.5 m ahead on the estimated floor, anchored with
  `XRFrame.createAnchor` when available. One status message when the floor
  state changes; the HUD shows « sol détecté / estimé ».
- 6 Node tests for the floor fallback and the fixed-distance arrow.

### Changed

- The **AR : …** badge links to the diagnostic; "AR unavailable" messages
  point to it.
- Cache bumped to `v3.2.0` (diagnostic precached); `npm test` runs 40 tests.

### Fixed

- Without an ARCore floor hit, the chevrons followed the hand (floor = phone
  height − 1.45 m every frame); the estimate is now smoothed.
- A tap without a floor hit did nothing; it now places the arrow at 1.5 m.
- After a storey change, old floor hits outvoted the new floor for up to 8
  hits; they are now dropped when they no longer match the phone height.
- A new tap now deletes the previous `XRAnchor` instead of leaking it.

### Known issue (corrected in 3.5.0)

- ~~The 3D campus view freezes headless Chrome.~~ Wrong diagnosis: the
  cause was the service worker forcing a reload of every open tab when it
  activated (see 3.5.0, Fixed).

### Verified

- Desktop Chrome (real clock, phone viewport): every check completes, the
  verdict lists ARCore and the flag as the two blockers.
- After opening the app twice: Service Worker in control, the 5 critical
  files cached (6.9 MB).
- Simulated ARCore device whose `XRGPUBinding` returns real GPU textures:
  floor found → "AR WebGPU fonctionnelle"; no floor → warning; flag off →
  AR test disabled with the flag card; session refused → flag fix shown.
  No WebGPU validation errors.

## [3.1.0] - 2026-11-12

**Real turn-by-turn AR guidance.** The AR mode now knows where the user is at
every moment and guides step by step, instead of placing one arrow.

### Added

- `src/ar-guidance.js` (`ARGuidance`): live localization during the AR session.
  The QR scan fixes the start point, ARCore tracks every step and rotation, and
  the yaw between the AR world and true north starts from the compass and is
  then corrected by **map matching**: the walked trajectory is fitted to the
  walkable cells of the SUP'COM plan (walls are a hard constraint, the route a
  soft one). Floors are followed from the phone height on stairs, and the
  position is re-anchored on the stairs landing; lifts are confirmed with a
  button.
- AR visuals in a frame aligned with the plan: the next 25 m of the route as
  flowing chevrons on the floor, large turn arrows at the coming turns,
  stairs / lift signs, destination pin, and the **real walls as invisible depth
  occluders** so guidance never shows through a wall.
- AR HUD (DOM overlay): live instruction ("Dans 6 m, tournez à gauche",
  "Faites demi-tour"), an arrow that turns with the user, remaining distance,
  floor and current room / corridor, position confidence, heading-up mini-map
  of the real walls, **Aligner sur le trajet**, **Je suis à…** (snap to a nearby
  place), **Je suis sorti de l'ascenseur**, **Quitter AR**.
- Automatic rerouting after leaving the route; arrival detection with
  vibration; the map shows where AR tracking left the user.
- `scripts/test-guidance.mjs`: 12 simulated walks through SUP'COM (unknown AR
  yaw, compass biased by ±15°): mean position error < 0.6 m, alignment within
  3°, arrival, stairs to the 3rd floor, rerouting and "Faites demi-tour".
- `?debug` exposes the live tracking state for field tests.

### Changed

- Cache bumped to `v3.1.0`; `npm test` runs both test files (25 tests).

## [3.0.0] - 2026-11-12

The app now maps the **real SUP'COM building** (four floors) and renders
everything with **WebGPU**.

### Added

- `scripts/build-campus.mjs` imports SUP'COM's own floor plans (public ArcGIS
  layer behind supnav.supcom.tn: walls, doors, stairs, lifts, façade, columns
  of the RDC and floors 1–3, plus 18 labels) and the surrounding campus from
  OpenStreetMap into `assets/campus/supcom.json`: 25 cm walkable grid per
  floor, 233 auto-detected rooms with stable codes (`A1-07`), official places
  (4 amphitheatres, accueil, bureau d'ordre, buvette, entrée), 7 stair / lift
  connectors, 34 neighbouring buildings.
- Multi-floor Dijkstra router (`CampusRouter`) with stairs / lifts edges, the
  *Sans escaliers* strategy (lifts only), path smoothing, French turn-by-turn
  steps with compass bearings, single-pass distances to all places.
- WebGPU 3D campus (`CampusView3D`): 4 stacked floors, floor tabs, plan view
  (north up), neighbouring buildings, route tube + chevrons, beacon, position,
  heading, GPS fix; tap to place yourself.
- Compass (`deviceorientationabsolute`, Tunis declination) with an N/E/S/O rose;
  the AR arrow and new floor chevrons follow the real corridor bearing.
- Outdoor GPS (`watchPosition`) as a start point when accurate (≤ 30 m).
- Survey mode: name rooms from their door plates, record doorways missing from
  the CAD plans, undo, export `corrections.json` (re-imported by the script).
- QR cards for the real SUP'COM places; printable board per floor; deep links
  `?depart=…&destination=…`; Screen Wake Lock during AR; arrival vibration.

### Changed

- Three.js r160 → **r187** (`three.webgpu.js`). `WebGPURenderer` everywhere;
  no WebGL in the app code. AR sessions require the `webgpu` feature
  (`XRGPUBinding`; Chrome flag `#webxr-webgpu-binding` until enabled by
  default). The XR loop is registered before `setSession()` as r187 requires.
- The fictional "Bâtiment A" graph, its QR cards and screenshots are removed.
- Destinations: all 241 places of the 4 floors, searchable.
- Cache bumped to `v3.0.0`; the page reloads on a worker update only when it
  was already controlled.

### Known limits

- 25 RDC rooms (outer rings of Blocs A and B) have no doorway on the plan:
  routes stop at the nearest point with "Accès à confirmer".
- AR on WebGPU is verified on a simulated WebXR device, not yet on the S23.

## [2.3.2] - 2026-11-12

### Fixed

- **"The requested session requires user activation" on Android.** When the
  full AR configuration (DOM overlay + anchors) was rejected, `ar.js`
  silently retried `requestSession()` in the same tap. Chrome treats the tap
  as used by the first request, so the retry always failed with this message
  and the real cause was hidden.
  Now there is exactly **one** `requestSession()` per tap: if the full
  configuration is rejected, the app shows the real cause and asks for a
  second tap, which uses the simplified hit-test-only configuration.
- Nothing is awaited before `requestSession()` any more (the startup support
  check is reused), and double taps while a session is starting are ignored.

### Changed

- Simplified AR mode (no DOM overlay): a message explains beforehand that the
  page UI is hidden and that the Android **Back** button exits AR.
- Cache bumped to `v2.3.2`.

## [2.3.1] - 2026-11-12

### Fixed

- **Guidage AR failed on Android.** Three.js requests the `local-floor`
  reference space inside `renderer.xr.setSession()`, but the session never
  asked for that feature. When it was refused, ending the half-initialised
  session crashed Three's own end handler (`Cannot read properties of null
  (reading 'cancelAnimationFrame')`) and the app showed the error banner.
  `ar.js` now requests `local-floor` as an optional feature and checks the
  reference space *before* `setSession`, falling back to `local`.
- The WebXR DOM overlay root is now the UI layer (`#ui-overlay`) instead of
  `document.body`, whose opaque background and WebGL canvas could hide the
  camera feed.
- `requestSession()` is the first asynchronous step after the tap, so Chrome
  still sees the user gesture.
- Taps on overlay buttons (e.g. **Quitter AR**) no longer place the arrow
  (`beforexrselect`); rejected `session.end()` / arrow placement promises are
  handled.

### Changed

- AR failures show the real reason (permission refused, ARCore/Chrome not
  supported, …) and fall back to the 3D route view instead of a generic error.
- During AR the scanner/destination bar is hidden and the route panel is
  compact; the status line names the next step of the route.
- Cache bumped to `v2.3.1`.

## [2.3.0] - 2026-11-12

The destination is now shown in real 3D on every phone, not only through
WebXR AR.

### Added

- `src/view3d.js`: real-time Three.js model of the floor generated from
  `assets/building.json` — floor slab, corridors, room blocks, labels.
- The Dijkstra route is drawn as a glowing tube with chevrons that flow toward
  the destination; the destination has a light column, a floating pin and a
  label; the scanned node has a pulsing "Vous êtes ici" marker.
- **2D / 3D** toggle on the floor plan. Choosing a destination switches to 3D
  and frames the route above the route panel.
- Touch controls in 3D: drag to rotate, pinch / wheel to zoom, tap a room to
  simulate a QR scan (demo mode, same as the 2D plan).
- **Any start, any end:** a **Départ** picker in the destination sheet sets
  the start point without a QR code, and every node of `building.json`
  (including the three corridors) can be chosen as the destination.
- QR codes for all 12 nodes in `docs/qr-codes/` (8 new cards) and a
  `full-sheet.png` with all of them, so every node can also be a scanned start.
- Node test checking all 144 start/end pairs: valid edges, symmetric distances.

### Changed

- When `immersive-ar` is not supported, the route button reads **Voir en 3D**
  and opens the 3D view instead of only showing "non supporté". A failed AR
  session also falls back to the 3D view.
- In 3D the route panel hides the step list (the steps are drawn in 3D); it is
  still shown in 2D.
- `src/view3d.js` added to the offline app shell; cache bumped to `v2.3.0`.

## [2.2.2] - 2026-11-12

### Fixed

- A new Service Worker now navigates already-open tabs after activation, so a
  phone cannot keep running an older cached `main.js` with a newer page.
- Cache bumped to `v2.2.2`.

## [2.2.1] - 2026-11-12

### Fixed

- Mobile deployment could mix an older cached `main.js`/`navigation.js` with
  the new page after a redeploy, triggering the generic fallback.
- Service Worker now reloads once after a new worker claims the page.
- Fallback banner has an explicit **Réinitialiser l'application** button that
  unregisters the worker, clears caches and reloads.
- Fallback message no longer incorrectly claims that 3D/WebXR failed; it now
  reports a startup/module failure with a recovery action.
- Cache bumped to `v2.2.1`.

## [2.2.0] - 2026-11-11

Concrete demo pass: the home screen is now the real building graph, not the
demo cube.

### Added

- Interactive SVG floor plan generated from `assets/building.json`.
- Click a graph node to simulate a QR position (explicitly labelled demo).
- Dijkstra route highlighted on the map with total distance and steps.
- QR image upload fallback for desktop browsers without a camera.
- WebXR support badge (`AR : disponible` / `AR : non disponible`).
- Map/AR view switch: the Three.js canvas is shown only during AR.

### Changed

- The demo cube, grid and ground glow are hidden outside AR.
- Map is the default view; 3D rendering is skipped while the map is visible.
- AR start shows the canvas before requesting the session; failure restores the map.
- Cache version bumped to `v2.2.0`.

### Verified

- 12 nodes, 12 edges and 9 readable labels rendered in the SVG.
- QR image `ENTREE` uploaded → position chip → Salle B12 26 m / 3 steps.
- Clicking the HALL node recomputes the route to Salle B12 (16 m / 2 steps).
- Map route highlight has 3 edges; no console errors.
- Desktop `AR : non disponible` fallback works.

## [2.1.0] - 2026-11-11

Sprint 2–4: real QR localization, real Dijkstra routing and the first
`immersive-ar` implementation. Response to the first evaluation (C-- / A / C).

### Added

- `src/scanner.js`: rear camera, native `BarcodeDetector`, jsQR fallback.
- `src/navigation.js`: weighted graph, adjacency list, Dijkstra and Strategy.
- `assets/building.json`: 12 nodes and 12 edges for Bâtiment A.
- Graph-driven destination list with computed distances (no hard-coded metres).
- Route panel with total distance, ordered legs and per-leg distances.
- `src/ar.js`: `immersive-ar`, hit test, `XRAnchor`, floor reticle and arrow.
- AR start/stop controls and unsupported-device fallback.
- Position chip, rescan actions and route recalculation after each QR.
- Nine Node tests for the graph and routing.
- `docs/technical.md`, `docs/user-manual.md`, `docs/design-notebook.md`.
- Completed `ATTRIBUTION.md` with assets, licenses and AI tools.

### Changed

- Destination IDs now match graph node IDs (`SALLE_B12`, `AMPHI_A`, …).
- Scanner throttles detection to ~6 fps and cancels pending starts safely.
- Service Worker cache bumped to `v2.1.0` and includes scanner/navigation/AR.
- File headers and package version bumped to 2.1.0.
- README updated with current status, screenshots and verification evidence.

### Verified

- `node --test scripts/test-navigation.mjs`: 9/9.
- Fake-camera `ENTREE` QR → position chip → 9 destinations → Salle B12 route
  26 m / 3 steps.
- AR unsupported path returns a clear message without a JS error.
- Offline shell and accessibility checks still pass.

## [2.0.0] - 2026-11-06

Sprint 2 initial integration by Yassine Mhiri.

### Added

- Live camera viewfinder and QR scanner module.
- Building graph JSON and Dijkstra module.
- Printable QR test board and draft attribution file.
- Service Worker cache entries for the new modules and jsQR.

## [1.2.0] - 2026-11-05

Sprint 1 audit: accessibility, failure handling, offline support and AR readiness.

### Added

- PWA icon set: 180, 192 and 512 `any` icons plus 192/512 `maskable` icons.
- Offline Service Worker: precaches the shell, icons and pinned Three.js module.
- Install metadata: stable manifest id, direction, categories and screenshot.
- Persistent fallback banner for WebGL, CDN and context-loss failures.
- `noscript` message for browsers with JavaScript disabled.
- Focus trap and `inert` background management for both dialogs.
- `aria-haspopup`, `aria-controls` and `aria-expanded` on dialog triggers.
- `aria-pressed` selected state for destination items.
- `touchcancel` handling and drag-state cleanup for the destination sheet.
- Changelog and version headers for v1.2.0.

### Changed

- Destination items are announced as buttons instead of list items.
- Status toast is informational only (no pointer-only dismiss interaction).
- Empty search results are announced as a status update.
- Muted text lifted to `#8494a8` (5.5:1 on cards).
- The reserved arrow is now a flat 1 m floor decal with its origin at the tail.
- The render loop uses `renderer.setAnimationLoop` for WebXR compatibility.
- Rendering pauses while a modal covers the 3D scene.
- Scanner sweep animation pauses while the scanner is closed.
- Viewport uses `100dvh`, a block canvas and `visualViewport` resize handling.

### Fixed

- Hidden dialogs no longer enter the tab order.
- Tab focus can no longer escape an open dialog into the background.
- Pinch zoom is no longer blocked by the viewport meta tag.
- WebGL failure no longer leaves the whole UI unresponsive.
- WebGL context loss no longer leaves a silently broken canvas.
- Swipe-to-dismiss no longer leaves the sheet offset after a cancel.
- Salle B12 is now tagged RDC, consistent with the one-floor scope.

### Verified

- Desktop Chrome: no console errors; Three.js renders.
- Keyboard: Tab skips closed dialogs, stays inside open dialogs, Escape restores focus.
- Forced WebGL failure and blocked CDN both show the fallback banner.
- Offline reload after the first controlled load boots the shell and canvas.
- Manifest is valid; every icon returns 200 with cache disabled.

## [1.1.0] - 2026-11-04

### Changed

- Dark glassmorphism design system and mobile-first UI polish.
- Cube edges, ground glow, fog and responsive camera.
- Scan overlay mockup and destination bottom sheet with live search.
- Accessibility states, reduced-motion support and network badge.

## [1.0.0] - 2026-11-04

### Added

- Initial PWA shell with Three.js r160 loaded from jsDelivr.
- Rotating cube scene, responsive renderer and import map.
- Base manifest and module structure.
