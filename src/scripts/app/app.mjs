/**
 * ==========================================================================
 * Module       : app/app.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-11-04
 * Modified     : 2027-01-02
 * Version      : 5.1.1 (phone link: opened from the menu without a trip, the start and the destination chosen on the phone, the walk closed on the PC keeps the phone linked; « Installer l’application » in the menu, « prête hors ligne », the « Hors ligne » tag and the return of the network, « Scanner » home-screen shortcut (?scan=1), launch parameters applied once; « Visite de plusieurs lieux »: 2 to 6 places in the shortest order, each stop reached (QR card, AR or camera arrival) leads to the next one; the last position kept on the device: « Continuer » on the next visit, the way out from it; the route told by its QR cards on the route card; the camera mode reads the QR cards on the way and starts again from them; « Sortie de secours » on the map, from the home-screen shortcut (?urgence=1), in the camera mode, in AR and from the phone, by the nearest doorway; phone link: QR checkpoints and emergency exit from the phone, link quality, screen kept on while linked; NavigationService facade, Command pattern with « Annuler » / « Rétablir », Observer base class, screens split into ui/ modules; screen kept on again after the page was hidden; Dijkstra by default, ?astar for A*; start by reading a door plaque in the Scanner; AR guidance arrow on the phone and the PC, steps reached; « QR du départ »: any start's QR, scanned links; phone ↔ PC link, doorway start; default start at the entrance, search focus; the user walks the building in first person; rebuilt UI; supervisor layout, animation loop, generic buildings, access states; routes through doors, clearer labels; daylight cut-away floors in 3D; opens on the Campus view; daylight SUP'COM exterior; guidance UI, voice, journey bar; camera mode; guide arrow HUD; diagnostic AR WebGPU; SUP'COM campus – WebGPU, multi-floor, compass, GPS)
 * Description  : Application controller. It wires the parts together and
 *                keeps no navigation state of its own:
 *                - NavigationService (app/navigation-service.mjs), the
 *                  Facade over the building, the router and its strategy:
 *                  where the user is, where they go, the route;
 *                - CommandHistory (core/commands.mjs): every choice of the
 *                  user is a command, « ↶ Annuler » / « ↷ Rétablir »;
 *                - the screens (ui/): scan screen, destination sheet,
 *                  visit sheet, route card, AR and camera HUDs, survey
 *                  panel, menu;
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
import { SessionStore, resumeText, sessionStart, isSessionFresh, sessionAge, ageText, EXACT_SOURCES } from '../core/session-store.mjs';
import { hasWebGPU } from '../render/webgpu.mjs';
import { ScreenWakeLock, WAKE_REASON } from '../sensors/wake-lock.mjs';
import { vibrate, HAPTIC } from '../sensors/haptics.mjs';
import { NavigationService, NAV_CHANGE, STRATEGY, POSITION_SOURCE, strategyLabel, journeyStep } from './navigation-service.mjs';
import {
  CommandHistory, ActionCommand, SelectDestinationCommand, SetStartCommand, ChangeStrategyCommand, CancelRouteCommand,
  EvacuateCommand
} from '../core/commands.mjs';
import { evacuationRoute, evacuationFacts, evacuationText } from '../core/evacuation.mjs';
import { nextCheckpoint, checkpointFacts } from '../core/checkpoints.mjs';
import { planVisit, VisitTour } from '../core/visit-planner.mjs';
import { qualityText } from '../link/link-quality.mjs';
import { tripFacts } from '../link/phone-trip.mjs';
import { AppUpdates, watchNetworkStatus, InstallPrompt, INSTALL_STATE, installText, NETWORK_TEXT, withoutLaunchParams } from './pwa.mjs';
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
import { ResumeBanner } from '../ui/resume-banner.mjs';
import { VisitSheet } from '../ui/visit-sheet.mjs';

const APP_VERSION = '5.1.1';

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
/**
 * A « Sortie de secours » asked before the position is known waits for it
 * (a QR code scanned, a start chosen) until this time (ms); ✕ on the scan
 * screen drops it.
 */
let emergencyWaitUntil = 0;
const EMERGENCY_WAIT_MS = 120000;
let plaqueIndexCache = null;
/** @type {VisitTour|null} the visit of several places being walked */
let visitTour = null;

/** Facade: position, destination, strategy and route (Observer subject). */
const navigation = new NavigationService();
/** Command pattern: the choices of the user, for « Annuler » / « Rétablir ». */
const history = new CommandHistory();
const qrScanner = new QrScanner();
/** QR cards read on the camera guidance's own image (no second camera). */
const cameraQrWatch = new QrScanner();
/** Off-screen canvas the camera mode's frames are read from. */
let cameraQrCanvas = null;
const plaqueReader = new PlaqueReader();
const compass = new Compass();
const survey = new SurveyStore();
/** The last position, kept on the device for the next visit (localStorage). */
const session = new SessionStore();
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
  outline: $('route-outline'),
  nextQr: $('route-next-qr'),
  visit: $('route-visit'),
  guidanceButtons: [startArButton, startCameraButton],
  onLayout: () => { if (view) view.resize(); }
});

const resumeBanner = new ResumeBanner({
  elements: {
    banner: $('resume-banner'),
    title: $('resume-title'),
    detail: $('resume-detail'),
    continueButton: $('btn-resume-continue'),
    scanButton: $('btn-resume-scan'),
    closeButton: $('btn-resume-close')
  },
  onContinue: (record) => resumeFrom(record),
  onScan: () => openScan()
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

const visitSheet = new VisitSheet({
  elements: {
    sheet: $('visit-sheet'),
    backdrop: sheetBackdropElement,
    closeButton: $('btn-close-visit'),
    trigger: $('btn-visit'),
    returnFocus: $('btn-menu'),
    startLine: $('visit-start'),
    search: $('visit-search'),
    count: $('visit-count'),
    list: $('visit-list'),
    returnInput: $('visit-return'),
    planButton: $('btn-visit-plan'),
    status: $('visit-status'),
    plan: $('visit-plan'),
    startButton: $('btn-visit-start')
  },
  places: () => (buildingMap ? buildingMap.getPlaces() : []),
  start: () => navigation.position,
  levelShort: (level) => navigation.levelShort(level),
  walkingSpeed: navigation.walkingSpeed,
  onPlan: planVisitFor,
  onStart: startVisit,
  inertWhileOpen: [uiOverlayElement, mapViewElement]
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
  onCancel: (reason) => {
    resumeCameraAfterScan = false;
    // « Choisir mon départ » keeps a waiting « Sortie de secours » for the start chosen
    if (reason !== 'pick-start') emergencyWaitUntil = 0;
  },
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
  elements: { minimap: $('camera-guide-minimap'), floorButton: cameraFloorButton, hint: $('camera-guide-hint'), qr: $('camera-guide-qr') },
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
  onDeferred: () => showStatusToast('Nouvelle version téléchargée : elle s’appliquera à la fin du guidage', 4000),
  onOfflineReady: () => showStatusToast(NETWORK_TEXT.ready, 5000)
});

/** « Installer l’application » of the menu (the browser's offer, or the iPhone way). */
const installPrompt = new InstallPrompt();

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
    // A visit goes on to its next stop (after this notification)
    if (visitTour && visitTour.isCurrent(navigation.destinationId)) {
      queueMicrotask(nextVisitStop);
      return;
    }
    showStatusToast('🎉 Vous êtes arrivé à destination', 6000);
    return;
  }
  // A visit leads to its stops: another destination (chosen, cleared, the
  // way out, « Annuler ») ends it
  if (visitTour && (change.type === NAV_CHANGE.DESTINATION || change.type === NAV_CHANGE.RESTORE)
    && !visitTour.isCurrent(navigation.destinationId)) {
    visitTour = null;
  }
  // Rerouted during the AR guidance: the AR view draws the new route itself
  if (change.reroute) return;
  updatePositionChip();
  renderTrip();
  scheduleDistanceUpdate();
  if (change.type === NAV_CHANGE.DESTINATION || change.type === NAV_CHANGE.RESTORE) destinationSheet.renderList();
  if (change.type === NAV_CHANGE.STRATEGY || change.type === NAV_CHANGE.RESTORE) syncEmergencyDoors();
  if (avoidStairsInput) avoidStairsInput.checked = navigation.strategyId === STRATEGY.AVOID_STAIRS;
  // The linked phone shows the same trip; the way out stays on the map
  if (phonePairing) phonePairing.tripChanged({ enter: navigation.strategyId !== STRATEGY.EVACUATION });
  // The start and the trip, kept on the device for the next visit
  if (change.type !== NAV_CHANGE.ROUTE) saveSession();
  if (navigation.position) resumeBanner.hide();
  // The position a waiting « Sortie de secours » needed (after this notification)
  if (change.type === NAV_CHANGE.POSITION && navigation.position && Date.now() < emergencyWaitUntil) {
    emergencyWaitUntil = 0;
    queueMicrotask(evacuateFromMap);
  }
  // During an evacuation, a start the user gives (QR card, plaque, list,
  // plan: « scannez un QR pour corriger ») may be nearer another way out.
  // Not the estimates (step counter, AR, GPS), nor « Annuler » (RESTORE).
  if (change.type === NAV_CHANGE.POSITION && navigation.strategyId === STRATEGY.EVACUATION
    && navigation.position && EXACT_SOURCES.includes(navigation.position.source)) {
    queueMicrotask(evacuateAgain);
  }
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
    levelShort: (level) => navigation.levelShort(level),
    landmarks: navigation.landmarks(),
    visit: visitTour ? { label: visitTour.label, next: visitTour.nextText } : null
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
 * afterEvacuation
 * ---------------
 * Another destination, or none, ends « Sortie de secours »: the trip is an
 * ordinary one again (else every start given later leads back to an exit).
 *
 * @returns {{strategyId: string|null}} Option of the commands.
 */
function afterEvacuation() {
  return { strategyId: navigation.strategyId === STRATEGY.EVACUATION ? STRATEGY.SHORTEST : null };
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
  history.execute(new SelectDestinationCommand(navigation, place.id, afterEvacuation()));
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
  if (history.execute(new CancelRouteCommand(navigation, afterEvacuation()))) {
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
  // A visit: the stop reached becomes the start (an estimate, as the
  // tracking that led there), and NAV_CHANGE.ARRIVED moves to the next one
  if (visitTour && visitTour.isCurrent(navigation.destinationId) && !navigation.isAtDestination) {
    const source = cameraGuide && cameraGuide.isActive ? POSITION_SOURCE.CAMERA : POSITION_SOURCE.AR;
    history.execute(new SetStartCommand(navigation, visitTour.current.id, source));
    return;
  }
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
    watchCameraQr();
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
  cameraQrWatch.stop();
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

/**
 * watchCameraQr
 * -------------
 * The camera mode keeps reading QR codes on its own image (BarcodeDetector,
 * else jsQR): a card on the way is read as the user walks past it, without
 * leaving the guidance.
 */
function watchCameraQr() {
  if (!cameraQrCanvas) cameraQrCanvas = document.createElement('canvas');
  cameraQrWatch.watch($('camera-guide-video'), cameraQrCanvas).then((watching) => {
    if (!watching) console.info('[main] QR cards not read in the camera mode (no decoder)');
  }).catch((error) => console.warn('[main] Camera QR watch failed:', error));
}

/**
 * cameraCheckpoint
 * ----------------
 * A QR card read by the camera mode on the way: the user is at that place.
 * The same command as a scan, so « Annuler » works, and the arrow follows
 * the route from there at once: the drift of the step counter is gone.
 * During an evacuation the way out is computed again from the card (another
 * doorway may be nearer). The card already used as the start is ignored
 * (it stays in view while the user stands there).
 *
 * @param {string} rawQrCode – Printed place id or « QR du départ » link.
 */
function cameraCheckpoint(rawQrCode) {
  if (!cameraGuide || !cameraGuide.isActive || !buildingMap) return;
  const place = buildingMap.getPlace(readPlaceQr(rawQrCode).placeId);
  const position = navigation.position;
  if (!place || (position && position.placeId === place.id)) return;
  if (navigation.strategyId === STRATEGY.EVACUATION) {
    const here = { level: place.level, x: place.x, y: place.y, name: place.name, placeId: place.id };
    const { result } = evacuate({ from: place.id, here, source: POSITION_SOURCE.QR });
    if (result.found && result.target) cameraGuide.setRoute(result);
    else if (result.outside) stopCameraGuide();
    voiceAnnouncer.reset();
    return;
  }
  // The card of the destination: the camera mode ends, « Vous êtes arrivé »
  // shows on the map (a visit goes on to its next stop in the camera mode)
  if (place.id === navigation.destinationId && !visitTour) stopCameraGuide();
  history.execute(new SetStartCommand(navigation, place.id, POSITION_SOURCE.QR));
  if (navigation.isAtDestination) return; // NAV_CHANGE.ARRIVED
  vibrate(HAPTIC.CHECKPOINT);
  showStatusToast(`📍 Carte QR lue : ${place.name} (${navigation.levelShort(place.level)}) — guidage recalé`, 4500);
  if (navigation.hasRoute) cameraGuide.setRoute(navigation.route);
  voiceAnnouncer.reset();
}

// ===========================================================================
// Visit of several places (menu « Visite de plusieurs lieux »)
// ===========================================================================

/** Resolves once the next frame is drawn: the progress shows between two searches. */
function afterPaint() {
  return new Promise((resolve) => {
    const next = () => setTimeout(resolve, 0);
    if (document.visibilityState === 'visible' && typeof requestAnimationFrame === 'function') requestAnimationFrame(next);
    else next();
  });
}

/**
 * planVisitFor
 * ------------
 * The shortest order of the places ticked in the visit sheet, from the
 * position, with the trip's strategy and the building states (stairs
 * avoided, closed doors…).
 *
 * @param {string[]} ids – Places ticked.
 * @param {Object} options – returnToStart, onProgress (VisitSheet).
 * @returns {Promise<Object>} planVisit() result.
 */
async function planVisitFor(ids, { returnToStart = false, onProgress = null } = {}) {
  if (!buildingMap || !router) return { found: false, reason: 'Plan du bâtiment en cours de chargement…' };
  if (navigation.strategyId === STRATEGY.EVACUATION) {
    return { found: false, reason: 'Pas de visite pendant une évacuation : fermez d’abord l’itinéraire de sortie' };
  }
  const start = navigation.endpoint();
  if (!start) return { found: false, reason: 'Départ inconnu : scannez d’abord le QR code le plus proche' };
  return planVisit(router, { start, stops: ids, returnToStart }, { pause: afterPaint, onProgress });
}

/**
 * startVisit
 * ----------
 * « Démarrer la visite »: the first stop becomes the destination (a
 * command: « Annuler » comes back to the trip before, and ends the visit);
 * each stop reached leads to the next one (nextVisitStop).
 *
 * @param {Object} plan – planVisit() result (found).
 */
function startVisit(plan) {
  if (!plan || !plan.found || !buildingMap) return;
  visitTour = new VisitTour(plan);
  const first = visitTour.current;
  chooseDestination(first.id);
  if (!visitTour) return;
  renderTrip();
  showStatusToast(`🗺️ Visite de ${visitTour.placeCount} lieux : d’abord ${first.name} (${navigation.levelShort(first.level)})`, 5000);
}

/**
 * nextVisitStop
 * -------------
 * The current stop is reached (its QR card, a plaque, the start chosen
 * there, or the end of the AR / camera guidance): the next stop becomes the
 * destination, and the guidance running turns to it at once.
 */
function nextVisitStop() {
  const tour = visitTour;
  if (!tour || !navigation.isAtDestination || !tour.isCurrent(navigation.destinationId)) return;
  const reached = tour.current;
  const next = tour.advance();
  if (!next) {
    visitTour = null;
    renderTrip();
    showStatusToast(`🎉 Visite terminée : ${tour.placeCount} lieux visités`, 6000);
    if (isGuiding()) voice.speak('Visite terminée');
    return;
  }
  history.execute(new SelectDestinationCommand(navigation, next.id));
  showStatusToast(`✓ ${reached.name} atteint — ${next.back ? 'retour vers' : 'étape suivante :'} ${next.name} (${navigation.levelShort(next.level)})`, 6000);
  if (navigation.hasRoute) {
    if (cameraGuide && cameraGuide.isActive) cameraGuide.setRoute(navigation.route);
    if (arGuide && arGuide.isActive) arGuide.setRoute(navigation.route, navigation.destination);
  }
  if (isGuiding()) {
    voiceAnnouncer.reset();
    voice.speak(`${reached.name} atteint. ${next.back ? 'Retour vers' : 'Étape suivante :'} ${next.name}`);
  }
}

// ===========================================================================
// Last position kept on the device
// ===========================================================================

/** @returns {string} The building the kept position belongs to. */
function sessionBuilding() {
  return buildingMap ? String(buildingMap.profile.id || buildingMap.name) : '';
}

/**
 * saveSession
 * -----------
 * Keeps the start and the trip's destination for the next visit (not the
 * way out of an evacuation: the next visit is not an emergency).
 */
function saveSession() {
  if (!buildingMap || !navigation.position) return;
  const destination = navigation.destination;
  session.save({
    building: sessionBuilding(),
    position: navigation.position,
    destinationId: destination && destination.kind !== 'exit' ? destination.id : null
  });
}

/**
 * offerResume
 * -----------
 * The page opens without a start: the last position kept, if any, with
 * « Continuer » or « Rescanner » (old or estimated: the scan first).
 */
function offerResume() {
  const record = session.load(sessionBuilding());
  if (!record) return;
  resumeBanner.show(record, resumeText(record, { now: Date.now(), levelShort: (level) => navigation.levelShort(level) }));
}

/**
 * resumeFrom
 * ----------
 * « Continuer »: the start comes back (a command: « Annuler » works), and
 * the trip's destination when none is chosen yet.
 *
 * @param {Object} record – SessionStore.load().
 */
function resumeFrom(record) {
  if (!buildingMap) return;
  history.execute(new SetStartCommand(navigation, sessionStart(record), POSITION_SOURCE.SAVED));
  if (record.destinationId && !navigation.destinationId && buildingMap.getPlace(record.destinationId)) {
    chooseDestination(record.destinationId);
  }
  if (navigation.position) showStatusToast(`📍 Départ : ${navigation.position.name} (dernière position)`, 4000);
}

/** Observer of CameraGuide (≈ 5 Hz). */
function handleCameraState(state) {
  cameraHud.update(state);
  announce(state);
}

/** True while AR, camera guidance or a linked phone runs: an update must not interrupt it. */
function isGuiding() {
  return Boolean((arGuide && arGuide.isActive) || (cameraGuide && cameraGuide.isActive) ||
    (phonePairing && (phonePairing.isOpen || phonePairing.joined)));
}

// ===========================================================================
// Phone ↔ PC link
// ===========================================================================

/**
 * openPairing
 * -----------
 * « Relier un téléphone », from the menu (no trip needed: the phone chooses
 * it) or from the route card.
 */
function openPairing() {
  if (!phonePairing) {
    showStatusToast(mapUnsupportedElement.hidden
      ? 'La vue 3D se charge encore : réessayez dans un instant'
      : 'WebGPU est requis pour la vue 3D synchronisée', 4000);
    return;
  }
  // The relay is on the Internet: say it rather than wait for it
  if (navigator.onLine === false) { showStatusToast(NETWORK_TEXT.phoneLink, 5000); return; }
  phonePairing.open();
}

/**
 * tripFromPhone
 * -------------
 * The places chosen on the linked phone: the same commands as a choice on
 * the PC (« Annuler » works). A walk still open on the old trip is closed;
 * PhonePairing opens it again on the new one.
 *
 * @param {{start:string|null, destination:string|null}} choice – Place codes, null: unchanged.
 * @returns {Object} tripFacts(): what the phone is told.
 */
function tripFromPhone({ start, destination }) {
  const startPlace = start ? buildingMap.getPlace(start) : null;
  const goal = destination ? buildingMap.getPlace(destination) : null;
  const newStart = startPlace && (!navigation.position || navigation.position.placeId !== startPlace.id);
  const newGoal = goal && goal.id !== navigation.destinationId;
  // After an evacuation, the trip chosen again is an ordinary one
  if ((newStart || newGoal) && navigation.strategyId === STRATEGY.EVACUATION) {
    history.execute(new ChangeStrategyCommand(navigation, STRATEGY.SHORTEST, strategyLabel(STRATEGY.SHORTEST)));
  }
  if (newStart) history.execute(new SetStartCommand(navigation, startPlace.id, POSITION_SOURCE.MANUAL));
  if (newGoal) history.execute(new SelectDestinationCommand(navigation, goal.id));
  // The same start chosen again after the arrival: the walk starts over too
  const again = startPlace && immersiveHud.view.active && immersiveHud.view.arrived;
  if (newStart || newGoal || again) {
    if (immersiveHud.view.active) immersiveHud.close();
    showStatusToast(`📱 Choisi sur le téléphone : ${navigation.position ? navigation.position.name : '?'} → ${navigation.destination ? navigation.destination.name : '?'}`, 4000);
  }
  return tripFacts(navigation);
}

/**
 * openLinkedWalk
 * --------------
 * A phone is linked and the trip is known: the 3D walk opens on the figure
 * that shows where to stand. Once the phone is calibrated the figure moves
 * with it, and the walk's guidance goes back to the phone.
 *
 * @param {PhonePairing} pairing
 */
function openLinkedWalk(pairing) {
  let guideDone = null;   // steps reached, for the « étape atteinte » notice
  let guideFrom = null;   // where the phone started on the route
  // Already walking (phone re-linked): the figure appears where the walker is
  if (immersiveHud.view.active) { immersiveHud.setRemote(pairing); immersiveHud.setPreview(true); return; }
  immersiveHud.open(navigation.route, router, navigation.destinationId, {
    remote: pairing,
    preview: true,
    onState: (state) => {
      const destination = navigation.destination; // a checkpoint or the way out may have changed it
      const cell = buildingMap.cellIndex(state.player.x, state.player.y);
      const room = buildingMap.getPlace(buildingMap.roomAt(state.level, cell));
      const pose = pairing.current();
      const anchor = state.preview ? pairingAnchor() : null;
      const quality = pairing.quality ? ` · ${qualityText(pairing.quality)}` : '';
      $('walk-follow').textContent = (anchor
        ? `📱 Placez-vous comme le personnage : ${anchor.name}, regardez dans le sens de la flèche. Puis sur le téléphone : « Démarrer la réalité augmentée » et « ${pairing.followed ? 'Je suis en place' : 'Je suis au départ'} ».`
        : pose && pose.stale
          ? '📱 Signal du téléphone perdu… (suivi AR en pause ?)'
          : immersiveHud.view.eyes ? '📱 La vue suit le téléphone en réalité augmentée' : '📱 Le personnage avance avec le téléphone') + quality;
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
}

/**
 * createPhonePairing
 * ------------------
 * PC side of the phone ↔ PC link: the trip is the NavigationService's,
 * chosen on the phone or on the PC.
 */
function createPhonePairing() {
  return new PhonePairing({
    buildingMap,
    sheet: $('pair-sheet'),
    backdrop: sheetBackdropElement,
    inertWhileOpen: [uiOverlayElement, mapViewElement],
    getTrip: () => tripFacts(navigation),
    onTrip: tripFromPhone,
    onJoined: openLinkedWalk,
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
      if (!linked) queueMicrotask(() => updates.reloadIfPending()); // a new version that waited for the phone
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

// ===========================================================================
// « Sortie de secours »: the way out from wherever the user is
// ===========================================================================

/**
 * evacuate
 * --------
 * The nearest way out by walking cost: a doorway onto the open air, by the
 * stairs, never the lift, through the doors that open from inside
 * (core/evacuation.mjs). Shown, spoken and felt at once. The new
 * destination is a command: « Annuler » comes back to the trip.
 *
 * @param {Object} options
 * @param {Object|string|null} options.from – Where the user is: point or place id.
 * @param {Object|null} [options.here] – A tracked point that becomes the
 *        position ({level, x, y, name, placeId: null}); null keeps the start.
 * @param {string} [options.source] – POSITION_SOURCE of `here`.
 * @param {string} [options.note] – Said after the way out on the screen
 *        (where the route starts from, when it is not a fresh scan).
 * @param {Object|null} [options.result] – evacuationRoute() already computed from `from`.
 * @returns {{facts:Object, result:Object}} evacuationFacts() and the route.
 */
function evacuate({ from, here = null, source = POSITION_SOURCE.MANUAL, note = '', result: known = null }) {
  const result = known || (router && buildingMap ? evacuationRoute(router, from) : { found: false, reason: 'plan non chargé' });
  const facts = evacuationFacts(result, (level) => buildingMap.levelName(level));
  const text = evacuationText(facts);
  vibrate(HAPTIC.WARNING);
  showStatusToast(note ? `${text} ${note}` : text, note ? 12000 : 9000);
  voice.speak(text.replace(/^🚨\s*/u, ''));
  if (result.found && result.target) {
    history.execute(new EvacuateCommand(navigation, { exit: result.target, strategyId: STRATEGY.EVACUATION, from: here, source }));
  }
  return { facts, result };
}

/**
 * evacuateFromMap
 * ---------------
 * The red « Sortie de secours » button of the map, and the home-screen
 * shortcut (?urgence=1). Without a known position: the last one kept on
 * the device when it is recent and exact (a QR card less than 15 min ago),
 * else the scan screen opens and the way out follows the QR code scanned
 * or the start chosen.
 */
function evacuateFromMap() {
  const saved = buildingMap && router && !navigation.position ? session.load(sessionBuilding()) : null;
  if (saved && isSessionFresh(saved, Date.now())) {
    emergencyWaitUntil = 0;
    history.execute(new SetStartCommand(navigation, sessionStart(saved), POSITION_SOURCE.SAVED));
    evacuate({
      from: navigation.endpoint(),
      note: `Départ : votre dernière position (${saved.name}, ${ageText(sessionAge(saved, Date.now()))}) — scannez un QR pour corriger.`
    });
    return;
  }
  if (!buildingMap || !router || !navigation.position) {
    emergencyWaitUntil = Date.now() + EMERGENCY_WAIT_MS;
    vibrate(HAPTIC.WARNING);
    if (!buildingMap) {
      showStatusToast('🚨 Plan en cours de chargement : la sortie la plus proche s’affichera ensuite. Suivez les panneaux « Sortie ».', 8000);
      return;
    }
    showStatusToast('🚨 Sortie de secours : scannez le QR le plus proche (ou choisissez où vous êtes) pour l’itinéraire. En attendant, suivez les panneaux « Sortie ».', 9000);
    openScan();
    return;
  }
  emergencyWaitUntil = 0;
  evacuate({ from: navigation.endpoint() });
}

/**
 * evacuateAgain
 * -------------
 * The start was corrected during an evacuation (a QR card scanned after
 * leaving from the last position kept, a start chosen in the list…): the
 * nearest way out from there. Announced only when it is another exit; the
 * same exit keeps its route, already computed from the new start.
 */
function evacuateAgain() {
  if (!router || !buildingMap || navigation.strategyId !== STRATEGY.EVACUATION || !navigation.position) return;
  const from = navigation.endpoint();
  const result = evacuationRoute(router, from);
  if (result.found && result.target && result.target.id === navigation.destinationId) return;
  evacuate({ from, result });
}

/**
 * evacuateFromCamera
 * ------------------
 * « 🚨 Sortie » in the camera mode: the way out from the point the step
 * counter reached; the arrow turns to it at once. Already outside: back to
 * the map.
 */
function evacuateFromCamera() {
  const state = cameraGuide && cameraGuide.isActive ? cameraGuide.state : null;
  const point = state && state.position && state.steps > 0 ? state.position : null;
  const { result } = evacuate(trackedStart(point, POSITION_SOURCE.CAMERA));
  if (!cameraGuide || !cameraGuide.isActive) return;
  if (result.found && result.target) {
    cameraGuide.setRoute(result);
    voiceAnnouncer.reset();
  } else if (result.outside) {
    stopCameraGuide();
  }
}

/**
 * evacuateFromAr
 * --------------
 * « 🚨 Sortie de secours » in AR: the way out from the tracked position; the
 * chevrons and the pin move to it. Already outside: the session ends.
 */
function evacuateFromAr() {
  const active = Boolean(arGuide && arGuide.isActive);
  const state = active ? arHud.lastState : null;
  const { result } = evacuate(trackedStart(state && state.position, POSITION_SOURCE.AR));
  if (!active) return;
  if (result.found && result.target) {
    arGuide.setRoute(result, result.target);
    voiceAnnouncer.reset();
  } else if (result.outside) {
    arGuide.stop();
  }
}

/**
 * evacuateFromWalk
 * ----------------
 * « Sortie de secours » asked from the linked phone: from where the walker
 * stands, else from the known position; the walk turns to the exit.
 *
 * @returns {Object} evacuationFacts(): what the phone is told.
 */
function evacuateFromWalk() {
  const walk = immersiveHud && immersiveHud.view;
  const walking = Boolean(walk && walk.active && walk.player);
  const from = walking
    ? { level: walk.player.level, x: walk.player.x, y: walk.player.y, maxSnap: 4 }
    : navigation.endpoint();
  // Walked away from the start: the walker's point becomes the position
  const here = walking && walk.walkedHere >= 1
    ? { level: walk.player.level, x: walk.player.x, y: walk.player.y, name: placeNameAt(walk.player), placeId: null }
    : null;
  const { facts, result } = evacuate({ from, here, source: POSITION_SOURCE.AR });
  if (walking && result.found && result.target) {
    immersiveHud.changeDestination(result.target.id, { route: result, notice: `🚨 Évacuation : sortez par ${result.target.name}` });
  }
  return facts;
}

/**
 * trackedStart
 * ------------
 * Where a guidance mode starts the way out: the tracked point when there is
 * one (it becomes the position once away from the start), else the known
 * position.
 *
 * @param {{level:number, x:number, y:number}|null} point – Tracked point.
 * @param {string} source – POSITION_SOURCE of the tracked point.
 * @returns {{from:Object|string|null, here:Object|null, source:string}} evacuate() options.
 */
function trackedStart(point, source) {
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return { from: navigation.endpoint(), here: null, source };
  const position = navigation.position;
  const away = !position || position.level !== point.level || Math.hypot(point.x - position.x, point.y - position.y) >= 1;
  return {
    from: { level: point.level, x: point.x, y: point.y, maxSnap: 6 },
    here: away ? { level: point.level, x: point.x, y: point.y, name: placeNameAt(point), placeId: null } : null,
    source
  };
}

/**
 * syncEmergencyDoors
 * ------------------
 * During an evacuation the doors on the opening hours open from inside: the
 * 3D view draws them open and the walk goes through, as the route does.
 */
function syncEmergencyDoors() {
  if (view && access) view.setAccess(access, { emergency: navigation.strategyId === STRATEGY.EVACUATION });
}

/** Name of the room at a point of the plan, or « Couloir » (position chip). */
function placeNameAt(point) {
  const room = buildingMap.getPlace(buildingMap.roomAt(point.level, buildingMap.cellIndex(point.x, point.y)));
  return room ? room.name : `Couloir (${navigation.levelShort(point.level)})`;
}

/**
 * nextQrFacts
 * -----------
 * @returns {{name:string, ahead:number}|null} The next QR card along the
 *          walk's route, for the phone (« Prochain QR : … »).
 */
function nextQrFacts() {
  const walk = immersiveHud && immersiveHud.view;
  if (!walk || !walk.active || !walk.path || !buildingMap) return null;
  // Not the card the user stands at (the start, or the card just scanned)
  const here = navigation.position && navigation.position.placeId;
  return checkpointFacts(nextCheckpoint(walk.path, walk.s ?? 0, navigation.checkpoints(), { exclude: here ? [here] : [] }));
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
  $('btn-visit').addEventListener('click', () => {
    if (!buildingMap) { showStatusToast('Plan du bâtiment en cours de chargement…', 3000); return; }
    visitSheet.open();
  });
  // « Sortie de secours »: the map, the camera mode, AR
  $('btn-emergency').addEventListener('click', evacuateFromMap);
  $('btn-camera-emergency').addEventListener('click', evacuateFromCamera);
  $('btn-ar-emergency').addEventListener('click', evacuateFromAr);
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
  $('btn-link-phone').addEventListener('click', openPairing);
  $('btn-menu-phone').addEventListener('click', openPairing);
  $('btn-immersive').addEventListener('click', () => {
    if (!immersiveHud) { showStatusToast('WebGPU est requis pour la visite 3D', 4000); return; }
    if (!navigation.route || !navigation.route.found) { showStatusToast('Choisissez un départ et une destination', 3500); return; }
    if (phonePairing && phonePairing.resume()) return; // a phone is linked: the walk it drives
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
      else if (visitSheet.isOpen) trapFocus(event, visitSheet.elements.sheet);
    }
  });

  watchNetworkStatus({
    badge: $('network-status-badge'),
    label: $('network-status-label'),
    tag: $('network-offline-tag'),
    onOffline: () => showStatusToast(NETWORK_TEXT.offline, 6000),
    onOnline: () => showStatusToast(NETWORK_TEXT.online, 2500)
  });

  // « Installer l’application »: shown once the browser offers it (or on an
  // iPhone, the way to add it by hand), gone once installed
  const installButton = $('btn-install');
  const syncInstallEntry = (state) => {
    const manual = state === INSTALL_STATE.MANUAL;
    installButton.hidden = !installPrompt.canInstall;
    $('install-label').textContent = manual ? 'Ajouter à l’écran d’accueil' : 'Installer l’application';
    $('install-hint').textContent = manual ? 'Partager, puis « Sur l’écran d’accueil »' : 'sur l’écran d’accueil, marche sans réseau';
  };
  installPrompt.subscribe(syncInstallEntry);
  installPrompt.start();
  syncInstallEntry(installPrompt.state);
  installButton.addEventListener('click', () => {
    // install() opens the browser's dialog at once: inside the tap
    installPrompt.install().then((outcome) => showStatusToast(installText(outcome), outcome === 'manual' ? 8000 : 5000));
  });
}

// ===========================================================================
// Bootstrap
// ===========================================================================

async function init() {
  initUIEventListeners();
  qrScanner.onDetect(handleQrDetection);
  cameraQrWatch.subscribe(cameraCheckpoint);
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
    syncEmergencyDoors();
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
      syncEmergencyDoors();
      immersiveHud = new ImmersiveHud({
        view: new ImmersiveView(view),
        buildingMap,
        onClose: () => {
          // The phone stays linked: another trip, or « Visite 3D », and it walks again
          if (phonePairing) phonePairing.walkClosed({ arrived: Boolean(immersiveHud.view.arrived) });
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
  // « Sortie de secours » from the home-screen shortcut (?urgence=1), or
  // tapped while the plan was loading
  if (params.has('urgence') || Date.now() < emergencyWaitUntil) evacuateFromMap();
  else {
    // Opened again without a start: the last position kept on the device
    // (still offered behind the scanner when the scan is cancelled)
    if (!navigation.position) offerResume();
    // « Scanner » home-screen shortcut (?scan=1): the QR code first
    if (params.has('scan')) openScan();
  }
  // Applied once: a reload (pull to refresh, an update) must not place the
  // user back at the printed card or start an evacuation again
  const launchFree = withoutLaunchParams(window.location.href);
  if (launchFree !== null) window.history.replaceState(window.history.state, '', launchFree);
  // Field tests: ?debug exposes the live state in the console
  if (params.has('debug')) {
    window.__iwDebug = {
      get arState() { return arHud.lastState; },
      buildingMap, router, view, access, navigation, history,
      get walk() { return immersiveHud && immersiveHud.view; },
      get cameraGuide() { return cameraGuide; },
      cameraQrWatch,
      session,
      resumeBanner,
      visitSheet,
      get visitTour() { return visitTour; },
      get install() { return installPrompt.state; },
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
