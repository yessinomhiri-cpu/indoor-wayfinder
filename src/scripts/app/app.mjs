/**
 * ==========================================================================
 * Module       : app/app.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-11-04
 * Modified     : 2026-12-13
 * Version      : 5.0.0 (phone link: QR checkpoints and emergency exit from the phone, link quality, screen kept on while linked; NavigationService facade, Command pattern with « Annuler » / « Rétablir », Observer base class, screens split into ui/ modules; screen kept on again after the page was hidden; Dijkstra by default, ?astar for A*; start by reading a door plaque in the Scanner; AR guidance arrow on the phone and the PC, steps reached; « QR du départ »: any start's QR, scanned links; phone ↔ PC link, doorway start; default start at the entrance, search focus; the user walks the building in first person; rebuilt UI; supervisor layout, animation loop, generic buildings, access states; routes through doors, clearer labels; daylight cut-away floors in 3D; opens on the Campus view; daylight SUP'COM exterior; guidance UI, voice, journey bar; camera mode; guide arrow HUD; diagnostic AR WebGPU; SUP'COM campus – WebGPU, multi-floor, compass, GPS)
 * Description  : Application controller. It wires the parts together and
 *                keeps no navigation state of its own:
 *                - NavigationService (app/navigation-service.mjs), the
 *                  Facade over the building, the router and its strategy:
 *                  where the user is, where they go, the route;
 *                - CommandHistory (core/commands.mjs): every choice of the
 *                  user is a command, « ↶ Annuler » / « ↷ Rétablir »;
 *                - the screens (ui/): scan screen, destination sheet,
 *                  route card, AR and camera HUDs, survey panel, menu;
 *                - the WebGPU 3D view, the immersive-ar guidance, the
 *                  camera mode, the phone ↔ PC link, compass, outdoor GPS,
 *                  screen wake lock and the Service Worker (app/pwa.mjs).
 *                Observer pattern everywhere: the screens follow the
 *                NavigationService, the history, the sensors.
 * ==========================================================================
 */

import { QrScanner } from '../sensors/qr-scanner.mjs';
import { loadBuilding } from '../core/building-loader.mjs';
import { Router } from '../core/router.mjs';
import { AccessControl } from '../core/access.mjs';
import { AccessPanel } from '../ui/access-panel.mjs';
import { MapView } from '../render/map-view.mjs';
import { ImmersiveView } from '../render/immersive/immersive-view.mjs';
import { ImmersiveHud } from '../ui/immersive-hud.mjs';
import { SearchResults } from '../ui/search-results.mjs';
import { PhonePairing } from '../ui/phone-pairing.mjs';
import { PlaceQrSheet, readPlaceQr } from '../ui/place-qr.mjs';
import { phoneGuide } from '../guidance/ar-guide.mjs';
import { PlaqueReader } from '../sensors/plaque-reader.mjs';
import { plaqueIndex, matchPlaque } from '../core/auto-locate.mjs';
import { ARGuide, isUserActivationError } from '../xr/ar-session.mjs';
import { CameraGuide } from '../xr/camera-guide.mjs';
import { Voice, VoiceAnnouncer } from '../guidance/voice.mjs';
import { Compass, GpsTracker, shortCardinal } from '../sensors/geo.mjs';
import { SurveyStore } from '../core/survey-store.mjs';
import { hasWebGPU } from '../render/webgpu.mjs';
import { ScreenWakeLock, WAKE_REASON } from '../sensors/wake-lock.mjs';
import { vibrate, HAPTIC } from '../sensors/haptics.mjs';
import { NavigationService, NAV_CHANGE, STRATEGY, POSITION_SOURCE, strategyLabel, journeyStep } from './navigation-service.mjs';
import {
  CommandHistory, ActionCommand, SelectDestinationCommand, SetStartCommand, ChangeStrategyCommand, CancelRouteCommand,
  EvacuateCommand
} from '../core/commands.mjs';
import { evacuationRoute, evacuationFacts, evacuationText } from '../core/evacuation.mjs';
import { checkpointPlaces, nextCheckpoint, checkpointFacts } from '../core/checkpoints.mjs';
import { qualityText } from '../link/link-quality.mjs';
import { AppUpdates, watchNetworkStatus } from './pwa.mjs';
import { StatusToast, showRenderFallback } from '../ui/toast.mjs';
import { trapFocus } from '../ui/focus-trap.mjs';
import { NavCard } from '../ui/nav-card.mjs';
import { MiniMap } from '../ui/minimap.mjs';
import { RoutePanel, mapHintText } from '../ui/route-panel.mjs';
import { DestinationSheet } from '../ui/destination-sheet.mjs';
import { ScanOverlay } from '../ui/scan-overlay.mjs';
import { ArHud, arUnavailableMessage, arBadgeText } from '../ui/ar-hud.mjs';
import { CameraHud } from '../ui/camera-hud.mjs';
import { SurveyPanel, applySurveyNames } from '../ui/survey-panel.mjs';
import { AppMenu } from '../ui/menu.mjs';
import { HistoryControls } from '../ui/history-controls.mjs';

const APP_VERSION = '4.7.1';

// ---------------------------------------------------------------------------
// DOM references
// ---------------------------------------------------------------------------

const $ = (id) => document.getElementById(id);

const sceneContainer = $('scene-container');
const uiOverlayElement = $('ui-overlay');
const mapViewElement = $('map-view');
const map3dElement = $('map-3d');
const mapUnsupportedElement = $('map-unsupported');
const mapHintElement = $('map-hint');
const mapEyebrowElement = $('map-eyebrow');
const floorTabsElement = $('floor-tabs');
const view3dButton = $('btn-view-3d');
const viewExteriorButton = $('btn-view-exterior');
const viewTopButton = $('btn-view-top');
const gpsButton = $('btn-gps');
const compassButton = $('btn-compass');
const compassRoseElement = $('compass-rose');
const compassReadoutElement = $('compass-readout');
const arSupportBadgeElement = $('ar-support-badge');

const avoidStairsInput = $('route-avoid-stairs');
const startArButton = $('btn-start-ar');
const startArLabelElement = $('btn-start-ar-label');
const startModeChipElement = $('btn-start-ar-mode');
const startCameraButton = $('btn-start-camera');
const stopArButton = $('btn-stop-ar');

const positionChipElement = $('position-chip');
const positionLabelElement = $('position-label');
const scanTriggerButton = $('btn-scan');
const destinationTriggerButton = $('btn-destination');
const sheetBackdropElement = $('sheet-backdrop');

const cameraGuideElement = $('camera-guide');
const cameraFloorButton = $('btn-camera-floor');

const renderFallback = { root: $('render-fallback'), message: $('render-fallback-message') };

// ---------------------------------------------------------------------------
// Navigation core, sensors and services
// ---------------------------------------------------------------------------

/** @type {import('../core/building.mjs').BuildingMap|null} */
let buildingMap = null;
/** @type {Router|null} */
let router = null;
/** @type {AccessControl|null} doors, lifts, stairs and opening hours */
let access = null;
/** @type {MapView|null} */
let view = null;
/** First-person walk (Visite 3D) and its screen */
let immersiveHud = null;
/** Phone ↔ PC link: a phone in AR drives the 3D walk */
let phonePairing = null;
/** @type {ARGuide|null} */
let arGuide = null;
let arStatus = { supported: false, reason: 'loading' };
/** @type {GpsTracker|null} */
let gps = null;
/** @type {CameraGuide|null} */
let cameraGuide = null;
/** Rescan asked from the camera mode: the camera guidance comes back after it. */
let resumeCameraAfterScan = false;
let plaqueIndexCache = null;

/** Facade: position, destination, strategy and route (Observer subject). */
const navigation = new NavigationService();
/** Command pattern: the choices of the user, for « Annuler » / « Rétablir ». */
const history = new CommandHistory();
const qrScanner = new QrScanner();
const plaqueReader = new PlaqueReader();
const compass = new Compass();
const survey = new SurveyStore();
/** Screen kept on while guiding (taken again after the page was hidden). */
const screenWakeLock = new ScreenWakeLock();
const voice = new Voice();
const voiceAnnouncer = new VoiceAnnouncer();
const miniMap = new MiniMap();

// ---------------------------------------------------------------------------
// Screens
// ---------------------------------------------------------------------------

const toast = new StatusToast({ root: $('status-toast'), message: $('status-message') });

/**
 * showStatusToast
 * ---------------
 * @param {string} message – Text of the discreet status toast.
 * @param {number} [durationMs=4200]
 */
function showStatusToast(message, durationMs) {
  toast.show(message, durationMs);
}

const routePanel = new RoutePanel({
  panel: $('route-panel'),
  title: $('route-title'),
  summary: $('route-summary'),
  steps: $('route-steps'),
  guidanceButtons: [startArButton, startCameraButton],
  onLayout: () => { if (view) view.resize(); }
});

const destinationSheet = new DestinationSheet({
  elements: {
    sheet: $('destination-sheet'),
    backdrop: sheetBackdropElement,
    handle: $('sheet-drag-handle-bar'),
    closeButton: $('btn-close-destination'),
    trigger: destinationTriggerButton,
    searchInput: $('destination-search-input'),
    list: $('destination-list-scroll'),
    loading: $('destinations-loading'),
    empty: $('no-destinations-found'),
    filters: $('search-filters'),
    startSelect: $('start-select')
  },
  inertWhileOpen: [uiOverlayElement, mapViewElement],
  navigation,
  onSelect: chooseDestination,
  onStartChange: chooseStart
});

const scanOverlay = new ScanOverlay({
  elements: {
    overlay: $('scan-overlay'),
    video: $('scan-video'),
    canvas: $('scan-canvas'),
    closeButton: $('btn-close-scan'),
    retryButton: $('btn-scan-retry'),
    pickStartButton: $('btn-scan-pick-start'),
    fileInput: $('qr-file-input'),
    error: $('scan-error'),
    errorTitle: $('scan-error-title'),
    errorText: $('scan-error-text'),
    plaque: $('scan-plaque'),
    trigger: scanTriggerButton
  },
  inertWhileOpen: [uiOverlayElement, mapViewElement],
  scanner: qrScanner,
  plaqueReader,
  matchPlaque: (lines) => (buildingMap ? matchPlaque(lines, placesIndex()) : null),
  onPlaque: placeFromPlaque,
  onImageCode: handleQrDetection,
  onCancel: () => { resumeCameraAfterScan = false; },
  onPickStart: () => destinationSheet.openOnStart(),
  toast: showStatusToast
});

/** Guidance cards of the AR and camera screens. */
const arCard = new NavCard({
  root: $('ar-instruction'), icon: $('ar-turn-icon'), distance: $('ar-instruction-distance'),
  text: $('ar-instruction-text'), sub: $('ar-instruction-sub'), progress: $('ar-progress')
});
const cameraCard = new NavCard({
  root: $('camera-guide-instruction'), icon: $('camera-guide-icon'), distance: $('camera-guide-distance'),
  text: $('camera-guide-text'), sub: $('camera-guide-sub'), progress: $('camera-guide-progress')
});

const arHud = new ArHud({
  elements: {
    root: $('ar-hud'),
    minimap: $('ar-minimap'),
    calibration: $('ar-calibration'),
    liftButton: $('btn-ar-lift'),
    landmarkSelect: $('ar-landmark')
  },
  card: arCard,
  miniMap,
  navigation
});

const cameraHud = new CameraHud({
  elements: { minimap: $('camera-guide-minimap'), floorButton: cameraFloorButton, hint: $('camera-guide-hint') },
  card: cameraCard,
  miniMap,
  navigation
});

const surveyPanel = new SurveyPanel({
  elements: {
    toggle: $('btn-survey'),
    panel: $('survey-panel'),
    help: $('survey-help'),
    nameInput: $('survey-name'),
    saveButton: $('btn-survey-save'),
    passageButton: $('btn-survey-passage'),
    undoButton: $('btn-survey-undo'),
    exportButton: $('btn-survey-export'),
    count: $('survey-count')
  },
  survey,
  navigation,
  toast: showStatusToast,
  onNamesChanged: () => {
    destinationSheet.renderStartOptions();
    destinationSheet.renderList();
  },
  onHintChange: () => updateMapHint(),
  focusPlace: (place) => { if (view) view.focusPlace(place); }
});

new AppMenu({ button: $('btn-menu'), menu: $('app-menu') });

new HistoryControls({
  history,
  elements: { group: $('history-controls'), undoButton: $('btn-undo'), redoButton: $('btn-redo') },
  onDone: (action, command) => showStatusToast(`${action === 'undo' ? '↶ Annulé' : '↷ Rétabli'} — ${command.label}`, 3000),
  // The keys belong to the guidance, the 3D visit (Z Q S D) and the dialogs
  canUseShortcuts: () => !isGuiding() && !uiOverlayElement.inert && !mapViewElement.inert && !document.body.classList.contains('is-immersive')
});

const updates = new AppUpdates({
  isGuiding,
  onDeferred: () => showStatusToast('Nouvelle version téléchargée : elle s’appliquera à la fin du guidage', 4000)
});

// ===========================================================================
// Navigation state → screens (Observer of the NavigationService)
// ===========================================================================

navigation.subscribe(onNavigationChange);

/**
 * onNavigationChange
 * ------------------
 * Every change of the start, the destination, the strategy or the route
 * refreshes the chip, the route card, the 3D view, the hint and the steps.
 */
function onNavigationChange(change) {
  if (change.type === NAV_CHANGE.ARRIVED) {
    vibrate(HAPTIC.HERE);
    showStatusToast('🎉 Vous êtes arrivé à destination', 6000);
    return;
  }
  // Rerouted during the AR guidance: the AR view draws the new route itself
  if (change.reroute) return;
  updatePositionChip();
  renderTrip();
  scheduleDistanceUpdate();
  if (change.type === NAV_CHANGE.DESTINATION || change.type === NAV_CHANGE.RESTORE) destinationSheet.renderList();
  if (avoidStairsInput) avoidStairsInput.checked = navigation.strategyId === STRATEGY.AVOID_STAIRS;
}

function updatePositionChip() {
  const position = navigation.position;
  if (positionChipElement) positionChipElement.hidden = !position;
  if (positionLabelElement) {
    positionLabelElement.textContent = position ? `${position.name} (${navigation.levelShort(position.level)})` : '—';
  }
  destinationSheet.syncStart();
}

/**
 * renderTrip
 * ----------
 * Route card, 3D view, hint, floor tabs and journey bar from the
 * NavigationService.
 */
function renderTrip() {
  if (!buildingMap) return;
  const destination = navigation.destination;
  routePanel.render({
    destination,
    position: navigation.position,
    route: navigation.route,
    sentence: navigation.describe(),
    levelShort: (level) => navigation.levelShort(level)
  });
  if (view) {
    view.setState({ current: navigation.position, destination, route: navigation.route });
    if (compass.heading !== null) view.setHeading(compass.heading);
  }
  updateMapHint();
  updateFloorTabs();
  updateJourneySteps();
}

/**
 * updateJourneySteps
 * ------------------
 * 3-step bar: ① Scanner (position known) ② Destination ③ Guidage (route ready).
 */
function updateJourneySteps() {
  const journey = navigation.journey();
  document.querySelectorAll('[data-journey-step]').forEach((item) => {
    const look = journeyStep(journey, Number(item.dataset.journeyStep));
    item.classList.toggle('is-done', look.done);
    item.classList.toggle('is-current', look.current);
    const button = item.querySelector('button');
    if (button) button.setAttribute('aria-current', look.ariaCurrent);
  });
}

function updateMapHint() {
  if (!mapHintElement) return;
  mapHintElement.textContent = mapHintText({
    loaded: Boolean(buildingMap),
    surveying: surveyPanel.active,
    passageStarted: surveyPanel.passageStarted,
    position: navigation.position,
    route: navigation.route
  });
}

// ---------------------------------------------------------------------------
// Distances of the destination list (one Dijkstra pass, deferred)
// ---------------------------------------------------------------------------

let distanceTimer = null;

function scheduleDistanceUpdate() {
  clearTimeout(distanceTimer);
  distanceTimer = setTimeout(() => {
    if (!navigation.distancesStale) return;
    navigation.distances();
    destinationSheet.renderList();
  }, 120);
}

// ===========================================================================
// Choices of the user (Command pattern: undoable)
// ===========================================================================

/** Toast of a chosen destination. */
function announceDestination(place) {
  showStatusToast(navigation.position
    ? `Destination : ${place.name}`
    : `Destination : ${place.name} · scannez le QR de départ pour calculer votre itinéraire`,
  navigation.position ? 3500 : 5000);
}

/**
 * chooseDestination
 * -----------------
 * @param {string} placeId – Destination place id.
 */
function chooseDestination(placeId) {
  const place = buildingMap && buildingMap.getPlace(placeId);
  if (!place) return;
  SearchResults.remember(place.id);
  history.execute(new SelectDestinationCommand(navigation, place.id));
  destinationSheet.close();
  announceDestination(place);
  destinationSheet.renderList();
}

/**
 * chooseStart
 * -----------
 * A start picked in the list of the destination sheet.
 *
 * @param {string} placeId
 */
function chooseStart(placeId) {
  const place = buildingMap && buildingMap.getPlace(placeId);
  if (!place) return;
  history.execute(new SetStartCommand(navigation, place.id, POSITION_SOURCE.MANUAL));
  showStatusToast(`Départ : ${place.name} (${navigation.levelShort(place.level)}) — « QR » pour le scanner avec le téléphone`, 4000);
}

/** ✕ of the route card: the route is cleared (« Annuler » brings it back). */
function cancelRoute() {
  if (history.execute(new CancelRouteCommand(navigation))) {
    showStatusToast('Itinéraire effacé — ↶ Annuler pour le retrouver', 3500);
  } else {
    routePanel.hide();
  }
}

/** « Sans escaliers (ascenseurs) » switched. */
function changeStrategy() {
  const strategyId = avoidStairsInput.checked ? STRATEGY.AVOID_STAIRS : STRATEGY.SHORTEST;
  history.execute(new ChangeStrategyCommand(navigation, strategyId, strategyLabel(strategyId)));
  showStatusToast(navigation.strategyLabel, 2500);
}

/** Opens the scan screen (an action: nothing to undo). */
function openScan() {
  history.execute(new ActionCommand('Scanner', () => {
    scanOverlay.open().catch((error) => console.warn('[main] scan screen failed:', error));
  }));
}

/**
 * startGuidance
 * -------------
 * The single "Démarrer le guidage" button: immersive AR when supported,
 * otherwise the camera mode (compass + step counter). Called synchronously
 * from the tap so the AR session request keeps the user activation.
 */
function startGuidance() {
  history.execute(new ActionCommand('Démarrer le guidage', () => {
    if (arGuide && arGuide.isActive) { arGuide.stop(); return; }
    if (arGuide && arStatus.supported) startARGuide();
    else startCameraGuide();
  }));
}

// ===========================================================================
// Scanner: QR codes and door plaques
// ===========================================================================

function placesIndex() {
  if (!plaqueIndexCache) plaqueIndexCache = plaqueIndex(buildingMap.places.values());
  return plaqueIndexCache;
}

/**
 * handleQrDetection
 * -----------------
 * A printed place id, or a « QR du départ » link (?depart=ID&destination=ID).
 */
function handleQrDetection(rawQrCode) {
  const { placeId, destinationId } = readPlaceQr(rawQrCode);
  if (!buildingMap) { showStatusToast('Plan du bâtiment en cours de chargement…', 3000); return; }
  const place = buildingMap.getPlace(placeId);
  if (!place) {
    showStatusToast(`⚠️ QR code inconnu : ${placeId}`, 3500);
    return;
  }
  history.execute(new SetStartCommand(navigation, place.id, POSITION_SOURCE.QR));
  if (destinationId && !navigation.destinationId && buildingMap.getPlace(destinationId)) chooseDestination(destinationId);
  vibrate(HAPTIC.SCAN);
  showStatusToast(`📍 Vous êtes ici : ${place.name} (${navigation.levelShort(place.level)})`, 6000);
  standAt(place);
}

/** The plaque read twice is a place: the user is there. */
function placeFromPlaque(match) {
  const place = buildingMap && buildingMap.getPlace(match.placeId);
  if (!place) return;
  history.execute(new SetStartCommand(navigation, place.id, POSITION_SOURCE.PLAQUE));
  vibrate(HAPTIC.SCAN);
  showStatusToast(`📍 Plaque « ${match.read} » lue — vous êtes ici : ${place.name} (${navigation.levelShort(place.level)})`, 6000);
  standAt(place);
}

/**
 * standAt
 * -------
 * After a QR code or a plaque: the scan screen closes, the 3D view shows
 * the place, and a rescan from the camera mode goes straight back to it.
 */
function standAt(place) {
  const resumeCamera = resumeCameraAfterScan;
  resumeCameraAfterScan = false;
  scanOverlay.close();
  if (view) view.focusPlace(place);
  if (resumeCamera && navigation.hasRoute) startCameraGuide();
}

// ===========================================================================
// 3D view, floors, map taps
// ===========================================================================

/** Marks the active view button (3D / Campus / Plan). */
function syncViewButtons(mode) {
  view3dButton.setAttribute('aria-pressed', String(mode === '3d'));
  viewExteriorButton.setAttribute('aria-pressed', String(mode === 'exterior'));
  viewTopButton.setAttribute('aria-pressed', String(mode === 'top'));
}

/** Page texts that depend on the building (name, site, credits). */
function applyBuildingProfile() {
  const { profile } = buildingMap;
  document.title = `Indoor Wayfinder · ${buildingMap.name}`;
  const title = $('map-title');
  if (title) title.textContent = buildingMap.name;
  const credit = $('map-credit');
  if (credit) credit.textContent = profile.credits || '';
  const subtitle = $('sheet-subtitle');
  if (subtitle) subtitle.textContent = `${buildingMap.name} · ${buildingMap.levels.length} niveaux · départ et arrivée quelconques`;
}

function updateFloorTabs() {
  if (!floorTabsElement || !view) return;
  const shown = view.showAllFloors ? 'all' : String(view.getFloor());
  floorTabsElement.querySelectorAll('[data-floor]').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.floor === shown));
  });
  if (mapEyebrowElement) {
    mapEyebrowElement.textContent = [buildingMap.profile.site, view.showAllFloors ? 'Tous les niveaux' : navigation.levelName(view.getFloor())].filter(Boolean).join(' · ');
  }
}

/** A tap on the plan: survey entry, or a start there (demo). */
function handleMapPick({ level, x, y, outdoor }) {
  if (surveyPanel.active) {
    surveyPanel.pick(level, x, y);
    return;
  }
  const place = navigation.placeAt(level, x, y);
  const name = place ? place.name : outdoor ? 'Extérieur (point du plan)' : `Point du plan (${navigation.levelShort(level)})`;
  history.execute(new SetStartCommand(navigation, { level, x, y, name, placeId: null }, POSITION_SOURCE.MAP));
  showStatusToast(`Démo — position placée : ${place ? place.name : 'point du plan'} (${navigation.levelShort(level)})`, 3500);
}

// ===========================================================================
// Compass & GPS
// ===========================================================================

function handleHeading(heading) {
  if (compassRoseElement) compassRoseElement.style.transform = `rotate(${-heading}deg)`;
  if (compassButton) compassButton.classList.toggle('is-off', !compass.isReliable);
  if (compassReadoutElement) compassReadoutElement.textContent = `${shortCardinal(heading)} ${Math.round(heading)}°`;
  if (view) view.setHeading(heading);
}

async function startCompass(fromGesture) {
  const ok = await compass.start();
  if (!ok && fromGesture && compass.heading === null) {
    showStatusToast(compass.permission === 'denied'
      ? 'Boussole refusée : autorisez « Capteurs de mouvement » pour ce site dans Chrome'
      : 'Boussole indisponible sur cet appareil', 4500);
  }
  if (fromGesture) {
    setTimeout(() => {
      if (compass.heading === null) showStatusToast('Boussole : aucune mesure (capteur absent ou ordinateur)', 4500);
      else if (!compass.isReliable) showStatusToast('Boussole perturbée : faites un 8 avec le téléphone pour la calibrer', 5000);
    }, 2500);
  }
}

function toggleGps() {
  if (!gps) return;
  if (gps.isRunning) {
    gps.stop();
    gpsButton.setAttribute('aria-pressed', 'false');
    if (view) view.setGps(null);
    showStatusToast('GPS désactivé', 2500);
    return;
  }
  if (!GpsTracker.isSupported()) {
    showStatusToast('GPS non disponible sur ce navigateur', 3500);
    return;
  }
  gps.start();
  gpsButton.setAttribute('aria-pressed', 'true');
  showStatusToast('GPS : recherche de la position… (à l’extérieur des bâtiments)', 4000);
}

function handleGpsFix(fix, error) {
  if (error && !fix) {
    showStatusToast(error.code === 1 ? 'Localisation refusée : autorisez-la dans Chrome' : 'Position GPS indisponible', 4500);
    gpsButton.setAttribute('aria-pressed', 'false');
    return;
  }
  if (!fix) return;
  const near = Math.hypot(fix.x, fix.y) < 700;
  if (view) view.setGps(near ? fix : null);
  if (!near) {
    showStatusToast(`GPS : vous êtes à ${Math.round(Math.hypot(fix.x, fix.y))} m de ${buildingMap.name}`, 4000);
    return;
  }
  // Outdoors only: GPS is too imprecise inside the building (use QR codes)
  if (fix.accuracy > 30) {
    showStatusToast(`GPS imprécis (± ${Math.round(fix.accuracy)} m) : scannez un QR code à l’intérieur`, 4000);
    return;
  }
  // A position from the GPS is not a choice: no command, nothing to undo
  const position = navigation.position;
  if (!position || position.source === POSITION_SOURCE.GPS) {
    navigation.setPosition({ level: 0, x: fix.x, y: fix.y, name: `Position GPS (± ${Math.round(fix.accuracy)} m)`, placeId: null, source: POSITION_SOURCE.GPS });
  }
}

// ===========================================================================
// AR guidance (WebXR immersive-ar on WebGPU)
// ===========================================================================

function setARView(isAR) {
  mapViewElement.hidden = isAR;
  sceneContainer.classList.toggle('is-ar-active', isAR);
  if (view) view.setActive(!isAR);
}

function updateARControls(isActive) {
  startArButton.hidden = isActive;
  stopArButton.hidden = !isActive;
  document.body.classList.toggle('is-ar-session', isActive);
  arHud.setVisible(isActive);
  setARView(isActive);
  if (isActive) {
    screenWakeLock.acquire(WAKE_REASON.AR);
    voiceAnnouncer.reset();
    arHud.start();
    return;
  }
  screenWakeLock.release(WAKE_REASON.AR);
  voice.silence();
  // Back on the map: show where the AR tracking left the user (once: a
  // failed restart must not bring back the end of an older session)
  const last = arHud.lastState;
  arHud.lastState = null;
  if (last && last.position && buildingMap) {
    const p = last.position;
    const place = navigation.placeAt(p.level, p.x, p.y);
    navigation.setPosition({ level: p.level, x: p.x, y: p.y, name: place ? place.name : 'Position AR', placeId: null, source: POSITION_SOURCE.AR });
  }
  updates.reloadIfPending();
}

/** Observer of the AR guidance (≈ 6 Hz). */
function handleArState(state) {
  arHud.update(state);
  if (state) announce(state);
}

/** Off route for a few seconds: new route from the tracked position. */
function rerouteFrom(position) {
  const route = navigation.rerouteFrom(position);
  if (!route) return;
  arGuide.setRoute(route);
  showStatusToast('Itinéraire recalculé depuis votre position', 3000);
}

function handleArArrival() {
  vibrate(HAPTIC.ARRIVED);
  showStatusToast('🎉 Vous êtes arrivé à destination', 6000);
}

function describeArError(error) {
  const name = error && error.name ? error.name : 'Error';
  const detail = error && error.message ? error.message : String(error);
  switch (name) {
    case 'NotAllowedError':
      return 'AR refusée : autorisez la caméra pour ce site dans Chrome, puis réessayez.';
    case 'SecurityError':
      if (isUserActivationError(error)) return 'Le toucher n’a pas été pris en compte par Chrome : touchez à nouveau « Guidage AR ».';
      return `AR bloquée par le navigateur (HTTPS requis) — ${detail}`;
    case 'NotSupportedError':
      return `AR WebGPU non supportée ici (Chrome + ARCore + chrome://flags/#webxr-webgpu-binding) — ${detail}`;
    default:
      return `Erreur AR (${name}) — ${detail}`;
  }
}

/**
 * startARGuide
 * ------------
 * Nothing is awaited before arGuide.start(): Chrome only accepts the session
 * request while the tap is fresh.
 */
async function startARGuide() {
  if (arGuide && arGuide.isActive) { arGuide.stop(); return; }
  if (arGuide && arGuide.isStarting) return;
  if (!navigation.hasRoute) {
    showStatusToast('Choisissez un départ et une destination', 3500);
    return;
  }
  if (!arGuide || !arStatus.supported) {
    if (view) {
      view.setViewMode('3d');
      syncViewButtons('3d');
    }
    showStatusToast(arUnavailableMessage(arStatus.reason), 8000);
    return;
  }

  const minimal = arGuide.sessionMode === 'minimal';
  const position = navigation.position;
  const startPromise = arGuide.start(
    navigation.route,
    { level: position.level, x: position.x, y: position.y },
    navigation.destination
  );
  showStatusToast(minimal
    ? 'AR (mode simplifié) : interface masquée pendant l’AR — touchez le sol pour la flèche, bouton Retour pour quitter.'
    : 'Démarrage de la session AR… tenez-vous à l’endroit du QR scanné.', minimal ? 8000 : 4000);
  setARView(true);

  try {
    await startPromise;
  } catch (error) {
    console.error('[main] AR session failed:', error);
    updateARControls(false);
    if (error && error.retryNextTap) {
      showStatusToast(`AR : configuration simplifiée prête — touchez à nouveau « Guidage AR ». (cause : ${error.name}: ${error.message})`, 15000);
      return;
    }
    // AR refused on this phone: continue with the camera mode
    showStatusToast(`${describeArError(error)} — mode caméra lancé.`, 8000);
    startCameraGuide();
  }
}

function updateArBadge() {
  if (!arSupportBadgeElement) return;
  const text = arBadgeText(arStatus);
  const detail = arSupportBadgeElement.querySelector('small');
  if (detail) detail.textContent = text.replace('AR : ', ''); else arSupportBadgeElement.textContent = text;
  arSupportBadgeElement.classList.toggle('is-ready', arStatus.supported);
  // One "Démarrer le guidage" button: AR when the phone supports it, otherwise
  // the camera mode. With AR available, "Mode caméra" stays as an option.
  if (startArLabelElement) startArLabelElement.textContent = 'Guidage';
  if (startModeChipElement) startModeChipElement.textContent = arStatus.supported ? 'AR' : 'Caméra';
  if (startCameraButton) startCameraButton.hidden = !arStatus.supported;
}

// ===========================================================================
// Voice, shared by the AR and camera modes
// ===========================================================================

/** Speaks / vibrates the announcements decided by VoiceAnnouncer. */
function announce(state) {
  const said = voiceAnnouncer.next(state, performance.now());
  if (!said) return;
  voice.speak(said.text);
  if (said.vibrate && !state.arrived) vibrate(HAPTIC.TURN);
}

/** Syncs every 🔊/🔇 button with the voice setting. */
function updateVoiceButtons() {
  document.querySelectorAll('[data-voice-toggle]').forEach((button) => {
    button.hidden = !voice.supported;
    button.setAttribute('aria-pressed', String(voice.enabled));
    button.setAttribute('aria-label', voice.enabled ? 'Couper le guidage vocal' : 'Activer le guidage vocal');
  });
}

// ===========================================================================
// Camera guidance mode: camera image + 3D arrow (compass + step counter)
// ===========================================================================

/**
 * startCameraGuide
 * ----------------
 * Opens the camera mode for the current route (after a QR scan or a chosen
 * start). Works without ARCore and without the WebXR/WebGPU flag.
 */
async function startCameraGuide() {
  if (!navigation.hasRoute) {
    showStatusToast('Scannez un QR code et choisissez une destination', 3500);
    return;
  }
  if (arGuide && arGuide.isActive) arGuide.stop();
  if (!cameraGuide) {
    cameraGuide = new CameraGuide({
      root: cameraGuideElement,
      video: $('camera-guide-video'),
      canvasHost: $('camera-guide-canvas'),
      compass,
      onState: handleCameraState,
      onArrive: handleArArrival
    });
  }
  if (cameraGuide.isActive) return;
  cameraHud.start();
  try {
    // The 3D campus view pauses: one WebGPU scene at a time on the phone
    if (view) view.setActive(false);
    voiceAnnouncer.reset();
    await cameraGuide.start(navigation.route);
    document.body.classList.add('is-camera-guide');
    screenWakeLock.acquire(WAKE_REASON.CAMERA);
  } catch (error) {
    if (view) view.setActive(true);
    console.warn('[main] Camera guide failed:', error);
    const message = error && error.message === 'webgpu'
      ? 'WebGPU indisponible : la flèche 3D ne peut pas être affichée.'
      : error && error.name === 'NotAllowedError'
        ? 'Caméra refusée : autorisez la caméra pour ce site dans Chrome.'
        : `Caméra indisponible (${error && error.name ? error.name : 'erreur'}).`;
    showStatusToast(message, 6000);
  }
}

/**
 * stopCameraGuide
 * ---------------
 * Back to the map, at the position reached by the step counter.
 */
function stopCameraGuide() {
  if (!cameraGuide || !cameraGuide.isActive) return;
  const state = cameraGuide.state;
  cameraGuide.stop();
  voice.silence();
  document.body.classList.remove('is-camera-guide');
  screenWakeLock.release(WAKE_REASON.CAMERA);
  if (view) view.setActive(true);
  if (state && state.position && buildingMap && state.steps > 0) {
    const p = state.position;
    const place = navigation.placeAt(p.level, p.x, p.y);
    navigation.setPosition({ level: p.level, x: p.x, y: p.y, name: place ? place.name : 'Position estimée', placeId: null, source: POSITION_SOURCE.CAMERA });
  }
  updates.reloadIfPending();
}

/** Observer of CameraGuide (≈ 5 Hz). */
function handleCameraState(state) {
  cameraHud.update(state);
  announce(state);
}

/** True while AR or camera guidance runs: an update must not interrupt it. */
function isGuiding() {
  return Boolean((arGuide && arGuide.isActive) || (cameraGuide && cameraGuide.isActive));
}

// ===========================================================================
// Phone ↔ PC link
// ===========================================================================

/**
 * createPhonePairing
 * ------------------
 * PC side of the phone ↔ PC link: the trip comes from the NavigationService;
 * once the phone is calibrated the 3D walk opens and follows it, and the
 * walk's guidance goes back to the phone.
 */
function createPhonePairing() {
  return new PhonePairing({
    buildingMap,
    sheet: $('pair-sheet'),
    backdrop: sheetBackdropElement,
    inertWhileOpen: [uiOverlayElement, mapViewElement],
    getTrip: () => navigation.trip(),
    onJoined: (pairing) => {
      const destination = navigation.destination;
      let guideDone = null;   // steps reached, for the « étape atteinte » notice
      let guideFrom = null;   // where the phone started on the route
      // Already walking (phone re-linked): the figure appears where the walker is
      if (immersiveHud.view.active) { immersiveHud.setRemote(pairing); immersiveHud.setPreview(true); return; }
      immersiveHud.open(navigation.route, router, navigation.destinationId, {
        remote: pairing,
        preview: true,
        onState: (state) => {
          const cell = buildingMap.cellIndex(state.player.x, state.player.y);
          const room = buildingMap.getPlace(buildingMap.roomAt(state.level, cell));
          const pose = pairing.current();
          const anchor = state.preview ? pairingAnchor() : null;
          const quality = pairing.quality ? ` · ${qualityText(pairing.quality)}` : '';
          $('walk-follow').textContent = (anchor
            ? `📱 Placez-vous comme le personnage : ${anchor.name}, regardez dans le sens de la flèche. Puis sur le téléphone : « Démarrer la réalité augmentée » et « ${pairing.followed ? 'Je suis en place' : 'Je suis au départ'} ».`
            : pose && pose.stale
              ? '📱 Signal du téléphone perdu… (suivi AR en pause ?)'
              : '📱 La vue suit le téléphone en réalité augmentée') + quality;
          // The route ahead in the phone's AR coordinates and the steps: the
          // phone draws the arrow itself; a step reached shows on both
          const walk = immersiveHud.view;
          const following = !anchor && pairing.following;
          if (!following) guideFrom = null;
          else if (guideFrom === null) guideFrom = walk.s ?? 0;
          const guide = following ? phoneGuide(pairing.calibration, walk.path, walk.s ?? 0, Boolean(state.arrived), guideFrom) : null;
          if (guide && guideDone !== null && guide.step.done > guideDone) {
            showStatusToast(guide.arrived ? `✓ Arrivé : ${destination ? destination.name : 'destination'}` : `✓ Étape ${guide.step.done}/${guide.step.total} atteinte`, 2500);
          }
          guideDone = guide ? guide.step.done : null;
          pairing.sendStatus({
            instruction: $('walk-instruction').textContent,
            remaining: state.remaining,
            levelName: buildingMap.levelName(state.level),
            room: room ? room.name : 'Couloir',
            arrived: Boolean(state.arrived),
            destination: destination ? destination.name : '',
            guide
          });
        }
      });
    },
    getAlignBearing: () => {
      const walk = immersiveHud && immersiveHud.view;
      return walk && walk.path ? walk.path.bearingAt(walk.s ?? 0, 3) : 0;
    },
    onFollow: () => immersiveHud.setPreview(false),
    getAnchor: pairingAnchor,
    onNotice: (text) => showStatusToast(text, 3500),
    // AR left: the figure shows where to resume; link gone: the keyboard walks again
    onLost: (kind) => {
      if (!immersiveHud || !immersiveHud.view.active) return;
      if (kind === 'ar') immersiveHud.setPreview(true);
      else immersiveHud.setRemote(null);
    },
    onCheckpoint: checkpointReached,
    onEmergency: evacuateFromWalk,
    // The PC's screen stays on while a phone is linked (the walk follows it)
    onLinked: (linked) => {
      if (linked) screenWakeLock.acquire(WAKE_REASON.LINK);
      else screenWakeLock.release(WAKE_REASON.LINK);
    },
    getNextQr: nextQrFacts
  });
}

/**
 * checkpointReached
 * -----------------
 * A QR card of the route scanned on the linked phone (between two AR
 * sessions): the user is at that place — the same command as a QR scanned
 * on the PC, so « Annuler » works — the walk goes on from there, and the
 * figure shows where to start the AR again.
 *
 * @param {Object} place – The card's place.
 * @returns {boolean} True when the walk goes on from that place.
 */
function checkpointReached(place) {
  history.execute(new SetStartCommand(navigation, place.id, POSITION_SOURCE.QR));
  vibrate(HAPTIC.CHECKPOINT);
  showStatusToast(`📍 Carte QR scannée sur le téléphone : ${place.name} (${navigation.levelShort(place.level)})`, 5000);
  if (!immersiveHud || !immersiveHud.view.active) return false;
  const moved = immersiveHud.relocate(place, `Recalé sur la carte QR : ${place.name}`);
  if (moved) immersiveHud.setPreview(true);
  return moved;
}

/**
 * evacuateFromWalk
 * ----------------
 * « Sortie de secours » asked from the linked phone: the nearest exit by
 * walking cost, stairs only, never the lift (core/evacuation.mjs), from
 * where the walker stands, else from the known position. The new
 * destination is a command (« Annuler » comes back to the trip).
 *
 * @returns {Object} evacuationFacts(): what the phone is told.
 */
function evacuateFromWalk() {
  const walk = immersiveHud && immersiveHud.view;
  const walking = Boolean(walk && walk.active && walk.player);
  const from = walking
    ? { level: walk.player.level, x: walk.player.x, y: walk.player.y, maxSnap: 4 }
    : navigation.endpoint();
  const result = router && buildingMap ? evacuationRoute(router, from) : { found: false, reason: 'plan non chargé' };
  const facts = evacuationFacts(result, (level) => buildingMap.levelName(level));
  vibrate(HAPTIC.WARNING);
  showStatusToast(evacuationText(facts), 8000);
  if (!result.found) return facts;
  // Walked away from the start: the walker's point becomes the position
  const here = walking && walk.walkedHere >= 1
    ? { level: walk.player.level, x: walk.player.x, y: walk.player.y, name: placeNameAt(walk.player), placeId: null }
    : null;
  history.execute(new EvacuateCommand(navigation, { exit: result.target, strategyId: STRATEGY.EVACUATION, from: here, source: POSITION_SOURCE.AR }));
  if (walking) immersiveHud.changeDestination(result.target.id, { route: result, notice: `🚨 Évacuation : ${result.target.name}` });
  return facts;
}

/** Name of the room at a point of the plan, or « Couloir » (position chip). */
function placeNameAt(point) {
  const room = buildingMap.getPlace(buildingMap.roomAt(point.level, buildingMap.cellIndex(point.x, point.y)));
  return room ? room.name : `Couloir (${navigation.levelShort(point.level)})`;
}

/** QR cards of the building (core/checkpoints.mjs), listed once. */
let qrCards = null;

/**
 * nextQrFacts
 * -----------
 * @returns {{name:string, ahead:number}|null} The next QR card along the
 *          walk's route, for the phone (« Prochain QR : … »).
 */
function nextQrFacts() {
  const walk = immersiveHud && immersiveHud.view;
  if (!walk || !walk.active || !walk.path || !buildingMap) return null;
  if (!qrCards || qrCards.buildingMap !== buildingMap) qrCards = { buildingMap, places: checkpointPlaces(buildingMap) };
  // Not the card the user stands at (the start, or the card just scanned)
  const here = navigation.position && navigation.position.placeId;
  return checkpointFacts(nextCheckpoint(walk.path, walk.s ?? 0, qrCards.places, { exclude: here ? [here] : [] }));
}

/**
 * pairingAnchor
 * -------------
 * Where the phone user must stand and which way to face: the walk's figure
 * (the start of the route, or where the walker is when the AR restarts).
 */
function pairingAnchor() {
  const walk = immersiveHud && immersiveHud.view;
  const anchor = walk && walk.anchor;
  if (!anchor) return null;
  const position = navigation.position;
  const atStart = walk.walkedHere < 1 && position;
  const room = buildingMap.getPlace(buildingMap.roomAt(anchor.level, buildingMap.cellIndex(anchor.x, anchor.y)));
  const name = atStart
    ? (walk.doorOf ? `dans l’encadrement de la porte (${walk.doorOf}), dos à la salle, face au couloir` : position.name)
    : (room ? room.name : 'dans le couloir, là où est le personnage');
  return { ...anchor, name };
}

// ===========================================================================
// Events
// ===========================================================================

function initUIEventListeners() {
  scanTriggerButton.addEventListener('click', openScan);
  destinationTriggerButton.addEventListener('click', () => destinationSheet.open());

  // « QR du départ »: the chosen start's QR, scanned by the phone to stand there
  const placeQrSheet = new PlaceQrSheet({
    sheet: $('place-qr-sheet'),
    backdrop: sheetBackdropElement,
    inertWhileOpen: [uiOverlayElement, mapViewElement],
    levelName: (level) => navigation.levelName(level)
  });
  sheetBackdropElement.addEventListener('click', () => placeQrSheet.close());
  $('btn-start-qr').addEventListener('click', () => {
    const position = navigation.position;
    const place = position && position.placeId && buildingMap.getPlace(position.placeId);
    if (!place) { showStatusToast('Choisissez d’abord un départ (un lieu du plan)', 3500); return; }
    placeQrSheet.open(place, navigation.destination);
  });

  $('btn-rescan').addEventListener('click', openScan);
  $('btn-rescan-route').addEventListener('click', openScan);
  $('btn-close-route').addEventListener('click', () => { cancelRoute(); destinationTriggerButton.focus(); });
  // The map leaves exactly the height of the bottom bar (buttons, chip, steps)
  const bottomBar = document.querySelector('.bottom-bar-container');
  if (bottomBar && 'ResizeObserver' in window) {
    new ResizeObserver(() => {
      document.documentElement.style.setProperty('--bottom-ui-height', `${Math.ceil(bottomBar.getBoundingClientRect().height)}px`);
    }).observe(bottomBar);
  }
  document.querySelectorAll('[data-journey]').forEach((button) => button.addEventListener('click', () => {
    const action = button.dataset.journey;
    if (action === 'scan') openScan();
    else if (action === 'destination') destinationSheet.open();
    else if (navigation.hasRoute) startGuidance();
    else showStatusToast(navigation.position ? 'Choisissez d’abord une destination' : 'Scannez d’abord un QR code', 3000);
  }));
  // Synchronous dispatch: the AR session request must stay inside the tap
  startArButton.addEventListener('click', startGuidance);
  startCameraButton.addEventListener('click', startCameraGuide);
  $('btn-camera-quit').addEventListener('click', () => stopCameraGuide());
  document.querySelectorAll('[data-voice-toggle]').forEach((button) => button.addEventListener('click', () => {
    if (voice.toggle()) voice.speak('Guidage vocal activé');
    updateVoiceButtons();
  }));
  updateVoiceButtons();
  $('btn-camera-rescan').addEventListener('click', () => {
    stopCameraGuide();
    resumeCameraAfterScan = true;
    openScan();
  });
  cameraFloorButton.addEventListener('click', () => {
    if (cameraGuide && cameraGuide.nextLeg()) showStatusToast('Étage suivant : continuez à suivre la flèche', 3000);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && cameraGuide && cameraGuide.isActive) stopCameraGuide();
  });
  stopArButton.addEventListener('click', () => arGuide && arGuide.stop());
  $('btn-ar-quit').addEventListener('click', () => arGuide && arGuide.stop());
  $('btn-ar-align').addEventListener('click', () => {
    if (arGuide && arGuide.alignToRoute()) showStatusToast('Aligné : face au trajet affiché sur la mini-carte', 3000);
  });
  $('btn-ar-lift').addEventListener('click', () => {
    if (!arGuide) return;
    arGuide.confirmLiftExit();
    showStatusToast('Étage confirmé, guidage repris', 3000);
  });
  const landmarkSelect = $('ar-landmark');
  landmarkSelect.addEventListener('change', () => {
    const place = buildingMap && buildingMap.getPlace(landmarkSelect.value);
    if (!place || !arGuide) return;
    arGuide.snapToPlace(place);
    landmarkSelect.value = '';
    showStatusToast(`Position recalée : ${place.name}`, 3000);
  });
  avoidStairsInput.addEventListener('change', changeStrategy);

  floorTabsElement.addEventListener('click', (event) => {
    const button = event.target.closest('[data-floor]');
    if (!button || !view) return;
    view.setFloor(button.dataset.floor === 'all' ? 'all' : Number(button.dataset.floor));
    updateFloorTabs();
  });
  view3dButton.addEventListener('click', () => {
    if (!view) return;
    view.setViewMode('3d');
    syncViewButtons('3d');
  });
  viewExteriorButton.addEventListener('click', () => {
    if (!view) return;
    view.setFloor('all');
    updateFloorTabs();
    view.setViewMode('exterior');
    syncViewButtons('exterior');
  });
  viewTopButton.addEventListener('click', () => {
    if (!view) return;
    view.setViewMode('top');
    syncViewButtons('top');
  });
  $('btn-link-phone').addEventListener('click', () => {
    if (!phonePairing) { showStatusToast('WebGPU est requis pour la vue 3D synchronisée', 4000); return; }
    phonePairing.open();
  });
  $('btn-immersive').addEventListener('click', () => {
    if (!immersiveHud) { showStatusToast('WebGPU est requis pour la visite 3D', 4000); return; }
    if (!navigation.route || !navigation.route.found) { showStatusToast('Choisissez un départ et une destination', 3500); return; }
    immersiveHud.open(navigation.route, router, navigation.destinationId);
  });
  // View controls of the rail
  $('btn-zoom-in').addEventListener('click', () => view && view.zoomBy(0.7));
  $('btn-zoom-out').addEventListener('click', () => view && view.zoomBy(1.4));
  $('btn-recenter').addEventListener('click', () => view && view.recenter());
  gpsButton.addEventListener('click', toggleGps);
  compassButton.addEventListener('click', () => startCompass(true));

  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      if (scanOverlay.isOpen) scanOverlay.close({ cancelled: true });
      else if (destinationSheet.isOpen) destinationSheet.close();
      else if (routePanel.isOpen) routePanel.hide();
    } else if (event.key === 'Tab') {
      if (scanOverlay.isOpen) trapFocus(event, scanOverlay.elements.overlay);
      else if (destinationSheet.isOpen) trapFocus(event, destinationSheet.elements.sheet);
    }
  });

  watchNetworkStatus({
    badge: $('network-status-badge'),
    label: $('network-status-label'),
    onOffline: () => showStatusToast('Mode hors ligne actif', 3500)
  });
}

// ===========================================================================
// Bootstrap
// ===========================================================================

async function init() {
  initUIEventListeners();
  qrScanner.onDetect(handleQrDetection);
  compass.subscribe(handleHeading);
  // Start the compass now (Android needs no permission) and again on the
  // first tap, which is the user gesture iOS / recent Chrome require.
  startCompass(false).catch(() => {});
  const startCompassOnTap = (event) => {
    if (compass.permission === 'granted' || compass.heading !== null) {
      document.removeEventListener('pointerdown', startCompassOnTap, true);
      return;
    }
    // Never on the AR button: that tap's activation belongs to requestSession()
    if (event.target.closest && event.target.closest('#btn-start-ar')) return;
    startCompass(false).catch(() => {});
  };
  document.addEventListener('pointerdown', startCompassOnTap, true);

  try {
    buildingMap = await loadBuilding({ id: new URLSearchParams(window.location.search).get('building') });
  } catch (error) {
    console.error('[Indoor Wayfinder] Building load failed:', error);
    if (mapHintElement) mapHintElement.textContent = 'Plan du bâtiment indisponible.';
    showRenderFallback(renderFallback, 'Le plan du bâtiment n’a pas pu être chargé. Vérifiez votre connexion, puis réinitialisez.');
    return;
  }
  applyBuildingProfile();
  applySurveyNames(buildingMap, survey);
  access = new AccessControl(buildingMap);
  router = new Router(buildingMap, undefined, access);
  // Dijkstra by default (design notebook); ?astar switches the optional A* heuristic on
  router.useHeuristic = new URLSearchParams(window.location.search).has('astar');
  navigation.attach({ buildingMap, router, access });
  miniMap.setBuilding(buildingMap);
  new AccessPanel({
    access,
    sheet: $('access-sheet'),
    backdrop: sheetBackdropElement,
    trigger: $('btn-access'),
    inertWhileOpen: [uiOverlayElement, mapViewElement]
  });
  // Doors / lifts / hours changed: new route, new distances, doors redrawn
  access.subscribe(() => {
    navigation.recalculate();
    if (view) view.setAccess(access);
  });
  access.watchClock();
  gps = new GpsTracker(buildingMap);
  gps.subscribe(handleGpsFix);
  destinationSheet.renderStartOptions();
  destinationSheet.renderList();
  updateMapHint();

  // WebGPU campus view
  if (await hasWebGPU()) {
    view = new MapView({
      container: map3dElement,
      buildingMap,
      onPick: handleMapPick,
      getBottomOcclusion: () => routePanel.occlusion(map3dElement),
      onViewModeChange: syncViewButtons
    });
    const ok = await view.init().catch((error) => { console.error('[view3d] init failed:', error); return false; });
    if (ok) {
      view.setActive(true);
      view.setAccess(access);
      immersiveHud = new ImmersiveHud({
        view: new ImmersiveView(view),
        buildingMap,
        onClose: () => {
          if (phonePairing && phonePairing.following) phonePairing.disconnect();
          navigation.recalculate();
          $('btn-immersive')?.focus();
        },
        onReroute: () => {}
      });
      phonePairing = createPhonePairing();
      // The site opens on the building exterior; a route or a floor goes inside
      view.setFloor('all');
      view.setViewMode('exterior', { immediate: true });
      syncViewButtons('exterior');
      updateFloorTabs();
    } else {
      view = null;
    }
  }
  if (!view) {
    mapUnsupportedElement.hidden = false;
    showStatusToast('WebGPU indisponible : vue 3D désactivée', 5000);
  } else {
    showStatusToast(`Plan de ${buildingMap.name} chargé : ${buildingMap.getPlaces().length} lieux sur ${buildingMap.levels.length} niveaux`, 4500);
  }

  // AR on WebGPU (prepared ahead so the tap only requests the session)
  arGuide = new ARGuide({
    container: sceneContainer,
    buildingMap,
    overlayRoot: uiOverlayElement,
    compass,
    onStatus: (message) => showStatusToast(message, 6000),
    onSessionState: updateARControls,
    onGuidance: handleArState,
    onReroute: rerouteFrom,
    onArrive: handleArArrival
  });
  arStatus = await arGuide.prepare().catch(() => ({ supported: false, reason: 'webgpu' }));
  updateArBadge();

  // Deep link: ?depart=ID&destination=ID (e.g. from a printed QR poster).
  // The trip the page opens on, not a choice: nothing to undo.
  const params = new URLSearchParams(window.location.search);
  if (params.get('depart')) navigation.setPlace(params.get('depart'), POSITION_SOURCE.QR);
  if (params.get('destination')) {
    const place = navigation.selectDestination(params.get('destination'));
    if (place) {
      SearchResults.remember(place.id);
      announceDestination(place);
    }
  }
  // Field tests: ?debug exposes the live state in the console
  if (params.has('debug')) {
    window.__iwDebug = {
      get arState() { return arHud.lastState; },
      buildingMap, router, view, access, navigation, history,
      get walk() { return immersiveHud && immersiveHud.view; },
      get pairing() { return phonePairing; },
      get wakeLock() { return screenWakeLock.state; }
    };
  }

  console.log(`[Indoor Wayfinder] v${APP_VERSION} – ${buildingMap.name}, ${buildingMap.getPlaces().length} places, renderer WebGPU: ${Boolean(view)}, route search: ${router.algorithm}`);
}

/**
 * startApp
 * --------
 * Starts the application (called once by scripts/main.mjs).
 */
export async function startApp() {
  updates.register();
  try {
    await init();
  } catch (error) {
    console.error('[Indoor Wayfinder] init failed:', error);
    showRenderFallback(renderFallback, 'Une erreur a interrompu le démarrage. Réinitialisez l’application.');
  }
}
