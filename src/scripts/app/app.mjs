/**
 * ==========================================================================
 * Module       : app/app.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-11-04
 * Modified     : 2026-12-10
 * Version      : 4.7.0 (start by reading a door plaque in the Scanner; AR guidance arrow on the phone and the PC, steps reached; « QR du départ »: any start's QR, scanned links; phone ↔ PC link, doorway start; default start at the entrance, search focus; the user walks the building in first person; rebuilt UI; supervisor layout, animation loop, generic buildings, access states; routes through doors, clearer labels; daylight cut-away floors in 3D; opens on the Campus view; daylight SUP'COM exterior; guidance UI, voice, journey bar; camera mode; guide arrow HUD; diagnostic AR WebGPU; SUP'COM campus – WebGPU, multi-floor, compass, GPS)
 * Description  : Application controller and NavigationService facade: wires
 *                the QR scanner, the SUP'COM campus model and router, the
 *                WebGPU 3D view, immersive-ar guidance, compass, outdoor GPS,
 *                survey mode and the mobile UI (accessible dialogs, toast,
 *                destination sheet, route panel), plus Service Worker
 *                registration.
 * ==========================================================================
 */

import { QrScanner, describeCameraError } from '../sensors/qr-scanner.mjs';
import { loadBuilding } from '../core/building-loader.mjs';
import { Router } from '../core/router.mjs';
import { AccessControl } from '../core/access.mjs';
import { AccessPanel } from '../ui/access-panel.mjs';
import { ShortestPathStrategy, AvoidStairsStrategy } from '../core/strategies.mjs';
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
import { formatInstruction, formatRemaining, TURN_ICONS } from '../guidance/nav-format.mjs';
import { Compass, GpsTracker, shortCardinal } from '../sensors/geo.mjs';
import { SurveyStore } from '../core/survey-store.mjs';
import { hasWebGPU } from '../render/webgpu.mjs';

const APP_VERSION = '4.7.1';
const WALKING_SPEED = 1.2; // m/s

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
const surveyButton = $('btn-survey');
const compassButton = $('btn-compass');
const compassRoseElement = $('compass-rose');
const compassReadoutElement = $('compass-readout');
const arSupportBadgeElement = $('ar-support-badge');

const renderFallbackElement = $('render-fallback');
const renderFallbackMessageElement = $('render-fallback-message');
const statusToastElement = $('status-toast');
const statusMessageElement = $('status-message');
const networkStatusBadge = $('network-status-badge');
const networkStatusLabel = $('network-status-label');

const surveyPanelElement = $('survey-panel');
const surveyHelpElement = $('survey-help');
const surveyNameInput = $('survey-name');
const surveySaveButton = $('btn-survey-save');
const surveyPassageButton = $('btn-survey-passage');
const surveyUndoButton = $('btn-survey-undo');
const surveyExportButton = $('btn-survey-export');
const surveyCountElement = $('survey-count');

const routePanelElement = $('route-panel');
const routeTitleElement = $('route-title');
const routeSummaryElement = $('route-summary');
const routeStepsElement = $('route-steps');
const avoidStairsInput = $('route-avoid-stairs');
const startArButton = $('btn-start-ar');
const startArLabelElement = $('btn-start-ar-label');
const startModeChipElement = $('btn-start-ar-mode');
const stopArButton = $('btn-stop-ar');
const closeRouteButton = $('btn-close-route');
const rescanRouteButton = $('btn-rescan-route');

const positionChipElement = $('position-chip');
const positionLabelElement = $('position-label');
const rescanButton = $('btn-rescan');
const scanTriggerButton = $('btn-scan');
const destinationTriggerButton = $('btn-destination');

const scanOverlayElement = $('scan-overlay');
const scanVideoElement = $('scan-video');
const scanCanvasElement = $('scan-canvas');
const closeScanButton = $('btn-close-scan');
const qrFileInput = $('qr-file-input');

const sheetBackdropElement = $('sheet-backdrop');
const destinationSheetElement = $('destination-sheet');
const sheetDragHandleBar = $('sheet-drag-handle-bar');
const closeDestinationButton = $('btn-close-destination');
const startSelectElement = $('start-select');
const destinationSearchInput = $('destination-search-input');
const destinationListScroll = $('destination-list-scroll');
const destinationsLoadingElement = $('destinations-loading');
const noDestinationsFoundMsg = $('no-destinations-found');

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

/** @type {BuildingMap|null} */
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
/** Search panel results (filters, ranking) */
let searchResults = null;
/** @type {ARGuide|null} */
let arGuide = null;
let arStatus = { supported: false, reason: 'loading' };

const qrScanner = new QrScanner();
const compass = new Compass();
const survey = new SurveyStore();
/** @type {GpsTracker|null} */
let gps = null;

/**
 * Where the user is: a place (QR / picker) or a point (map tap / GPS).
 * @type {{level:number, x:number, y:number, name:string, placeId:string|null, source:string}|null}
 */
let currentPosition = null;
/** @type {string|null} */
let currentDestinationId = null;
/** @type {Object|null} */
let currentRoute = null;
/** @type {Map<string, number>} */
let distanceCache = new Map();
let distanceCacheKey = '';
let surveyMode = false;
let surveySelection = null;
let passageStart = null;
let wakeLock = null;
let toastTimer = null;

// ===========================================================================
// UI helpers
// ===========================================================================

/**
 * showStatusToast
 * ---------------
 * @param {string} message – Text of the discreet status toast.
 * @param {number} [durationMs=4200]
 */
function showStatusToast(message, durationMs = 4200) {
  if (!statusToastElement || !statusMessageElement) return;
  statusMessageElement.textContent = message;
  statusToastElement.classList.remove('toast-hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => statusToastElement.classList.add('toast-hidden'), durationMs);
}

function showRenderFallback(message) {
  if (renderFallbackMessageElement && message) renderFallbackMessageElement.textContent = message;
  if (renderFallbackElement) renderFallbackElement.hidden = false;
}

const levelLabel = (level) => (buildingMap ? buildingMap.levelName(level) : `Niveau ${level}`);
const levelShort = (level) => (buildingMap ? buildingMap.levelShort(level) : String(level));
const blockLabel = (block) => (buildingMap && buildingMap.blocks.find((b) => b.id === block)?.name) || 'Hall';

/** Selector for elements that can receive keyboard focus. */
const FOCUSABLE_SELECTOR = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function trapFocus(event, container) {
  if (event.key !== 'Tab') return;
  const items = [...container.querySelectorAll(FOCUSABLE_SELECTOR)]
    .filter((element) => !element.closest('[inert]') && element.getClientRects().length > 0);
  if (!items.length) { event.preventDefault(); return; }
  const first = items[0];
  const last = items[items.length - 1];
  if (!container.contains(document.activeElement)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  } else if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

// ===========================================================================
// Position & destination (NavigationService)
// ===========================================================================

/**
 * setCurrentPlace
 * ---------------
 * Applies a place as the current position (QR scan or start picker).
 *
 * @param {string} placeId – Place id, room code or alias.
 * @param {string} source – 'qr' | 'manual'.
 * @returns {boolean} True when the place exists.
 */
function setCurrentPlace(placeId, source) {
  const place = buildingMap && buildingMap.getPlace(placeId);
  if (!place) return false;
  setCurrentPosition({ level: place.level, x: place.x, y: place.y, name: place.name, placeId: place.id, source });
  return true;
}

/**
 * setCurrentPosition
 * ------------------
 * Observer entry point: every position change refreshes the chip, the
 * distances, the route and the 3D view.
 */
function setCurrentPosition(position) {
  currentPosition = position;
  updatePositionChip();
  distanceCacheKey = '';
  scheduleDistanceUpdate();
  updateRoute();

  if (currentDestinationId && position.placeId === currentDestinationId) {
    if ('vibrate' in navigator) {
      try { navigator.vibrate([200, 100, 200]); } catch (error) { /* not supported */ }
    }
    showStatusToast('🎉 Vous êtes arrivé à destination', 6000);
  }
}

function currentEndpoint() {
  if (!currentPosition) return null;
  return currentPosition.placeId || { level: currentPosition.level, x: currentPosition.x, y: currentPosition.y };
}

function updatePositionChip() {
  if (positionChipElement) positionChipElement.hidden = !currentPosition;
  if (positionLabelElement) {
    positionLabelElement.textContent = currentPosition
      ? `${currentPosition.name} (${levelShort(currentPosition.level)})`
      : '—';
  }
  if (startSelectElement) startSelectElement.value = currentPosition && currentPosition.placeId ? currentPosition.placeId : '';
}

/**
 * createPhonePairing
 * ------------------
 * PC side of the phone ↔ PC link: the trip comes from the current start and
 * destination; once the phone is calibrated the 3D walk opens and follows it,
 * and the walk's guidance goes back to the phone.
 */
function createPhonePairing() {
  return new PhonePairing({
    buildingMap,
    sheet: $('pair-sheet'),
    backdrop: sheetBackdropElement,
    inertWhileOpen: [uiOverlayElement, mapViewElement],
    getTrip: () => {
      const destination = currentDestinationId && buildingMap.getPlace(currentDestinationId);
      if (!currentPosition || !destination || !currentRoute || !currentRoute.found) return null;
      return {
        route: currentRoute,
        start: { x: currentPosition.x, y: currentPosition.y, level: currentPosition.level, name: currentPosition.name },
        destination
      };
    },
    onJoined: (pairing) => {
      const destination = buildingMap.getPlace(currentDestinationId);
      let guideDone = null;   // steps reached, for the « étape atteinte » notice
      let guideFrom = null;   // where the phone started on the route
      // Already walking (phone re-linked): the figure appears where the walker is
      if (immersiveHud.view.active) { immersiveHud.setRemote(pairing); immersiveHud.setPreview(true); return; }
      immersiveHud.open(currentRoute, router, currentDestinationId, {
        remote: pairing,
        preview: true,
        onState: (state) => {
          const cell = buildingMap.cellIndex(state.player.x, state.player.y);
          const room = buildingMap.getPlace(buildingMap.roomAt(state.level, cell));
          const pose = pairing.current();
          const anchor = state.preview ? pairingAnchor() : null;
          $('walk-follow').textContent = anchor
            ? `📱 Placez-vous comme le personnage : ${anchor.name}, regardez dans le sens de la flèche. Puis sur le téléphone : « Démarrer la réalité augmentée » et « ${pairing.followed ? 'Je suis en place' : 'Je suis au départ'} ».`
            : pose && pose.stale
              ? '📱 Signal du téléphone perdu… (suivi AR en pause ?)'
              : '📱 La vue suit le téléphone en réalité augmentée';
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
    }
  });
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
  const atStart = (walk.walked || 0) < 1 && currentPosition;
  const room = buildingMap.getPlace(buildingMap.roomAt(anchor.level, buildingMap.cellIndex(anchor.x, anchor.y)));
  const name = atStart
    ? (walk.doorOf ? `dans l’encadrement de la porte (${walk.doorOf}), dos à la salle, face au couloir` : currentPosition.name)
    : (room ? room.name : 'dans le couloir, là où est le personnage');
  return { ...anchor, name };
}

/**
 * selectDestination
 * -----------------
 * @param {string} placeId – Destination place id.
 */
function selectDestination(placeId) {
  const place = buildingMap.getPlace(placeId);
  if (!place) return;
  currentDestinationId = place.id;
  SearchResults.remember(place.id);
  closeDestinationSheet();
  showStatusToast(currentPosition
    ? `Destination : ${place.name}`
    : `Destination : ${place.name} · scannez le QR de départ pour calculer votre itinéraire`,
  currentPosition ? 3500 : 5000);
  updateRoute();
  renderDestinationList();
}

/**
 * updateRoute
 * -----------
 * Recomputes the multi-floor route (Dijkstra, current strategy) and refreshes
 * the route panel and the 3D view.
 */
function updateRoute() {
  if (!buildingMap) return;
  const destination = currentDestinationId ? buildingMap.getPlace(currentDestinationId) : null;
  currentRoute = null;
  if (destination && currentPosition) {
    currentRoute = router.findRoute(currentEndpoint(), destination.id);
  }
  renderRoutePanel(destination);
  if (view) {
    view.setState({ current: currentPosition, destination, route: currentRoute });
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
  const done = [Boolean(currentPosition), Boolean(currentDestinationId), false];
  const routeReady = Boolean(currentRoute && currentRoute.found && currentPosition);
  const current = !done[0] ? 1 : !done[1] ? 2 : 3;
  document.querySelectorAll('[data-journey-step]').forEach((item) => {
    const step = Number(item.dataset.journeyStep);
    item.classList.toggle('is-done', done[step - 1]);
    item.classList.toggle('is-current', step === current && (step !== 3 || routeReady));
    const button = item.querySelector('button');
    if (button) button.setAttribute('aria-current', step === current ? 'step' : 'false');
  });
}

function renderRoutePanel(destination) {
  if (!routePanelElement) return;
  if (!destination) {
    routePanelElement.classList.remove('is-open');
    routePanelElement.hidden = true;
    document.body.classList.remove('has-route-panel');
    return;
  }
  routeTitleElement.textContent = `${destination.name} · ${levelShort(destination.level)}`;
  routeStepsElement.replaceChildren();
  startArButton.disabled = true;
  if (startCameraButton) startCameraButton.disabled = true;

  if (!currentPosition) {
    routeSummaryElement.textContent = 'Scannez le QR de départ ou choisissez un départ sur le plan pour calculer l’itinéraire.';
  } else if (!currentRoute || !currentRoute.found) {
    routeSummaryElement.textContent = currentRoute && currentRoute.reason ? currentRoute.reason : 'Aucun itinéraire disponible.';
  } else if (currentRoute.distance === 0 && !currentRoute.legs.length) {
    routeSummaryElement.textContent = 'Vous êtes déjà sur place.';
  } else {
    const floorsChanged = currentRoute.steps.filter((s) => s.kind === 'stairs' || s.kind === 'lift').length;
    const connectorSeconds = currentRoute.steps.reduce((sum, s) => sum + (s.kind === 'stairs' ? 20 : s.kind === 'lift' ? 45 : 0), 0);
    const minutes = Math.max(1, Math.round((currentRoute.distance / WALKING_SPEED + connectorSeconds) / 60));
    routeSummaryElement.textContent =
      `${Math.round(currentRoute.distance)} m · ≈ ${minutes} min` +
      (floorsChanged ? ` · ${floorsChanged} changement${floorsChanged > 1 ? 's' : ''} d’étage` : '') +
      (currentRoute.approximate ? ' · accès à confirmer' : '');

    let index = 0;
    for (const step of currentRoute.steps) {
      const item = document.createElement('li');
      item.className = 'route-step';
      if (step.kind === 'warning') item.classList.add('is-warning');
      if (step.kind === 'stairs' || step.kind === 'lift') item.classList.add('is-connector');
      if (step.kind === 'door') item.classList.add('is-door');
      const badge = document.createElement('span');
      badge.className = 'route-step-index';
      badge.textContent = step.kind === 'start' ? '•' : step.kind === 'arrive' ? '★' : step.kind === 'stairs' ? '▤' : step.kind === 'lift' ? '⇅' : step.kind === 'door' ? '⇥' : step.kind === 'warning' ? '!' : String(++index);
      const label = document.createElement('span');
      label.className = 'route-step-name';
      label.textContent = step.text;
      item.append(badge, label);
      if (step.kind === 'walk') {
        const distance = document.createElement('span');
        distance.className = 'route-step-distance';
        distance.textContent = shortCardinal(step.bearing);
        item.appendChild(distance);
      }
      routeStepsElement.appendChild(item);
    }
    startArButton.disabled = false;
    if (startCameraButton) startCameraButton.disabled = false;
  }

  routePanelElement.hidden = false;
  document.body.classList.add('has-route-panel');
  routePanelElement.classList.add('is-compact');
  requestAnimationFrame(() => {
    routePanelElement.classList.add('is-open');
    if (view) view.resize();
  });
}

function hideRoutePanel() {
  routePanelElement.classList.remove('is-open');
  routePanelElement.hidden = true;
  document.body.classList.remove('has-route-panel');
  if (view) view.resize();
}

function updateMapHint() {
  if (!mapHintElement) return;
  if (!buildingMap) { mapHintElement.textContent = 'Chargement du plan…'; return; }
  if (surveyMode) {
    mapHintElement.textContent = passageStart
      ? 'Relevé : touchez l’autre côté du passage manquant.'
      : 'Relevé : touchez une salle pour la nommer.';
    return;
  }
  if (!currentPosition) {
    mapHintElement.textContent = 'Scannez le QR de départ pour afficher votre position réelle, puis choisissez une destination.';
    return;
  }
  if (currentRoute && currentRoute.found && currentRoute.distance > 0) {
    mapHintElement.textContent = 'Suivez la ligne cyan · glissez pour pivoter, pincez pour zoomer.';
    return;
  }
  mapHintElement.textContent = `Position : ${currentPosition.name}. Choisissez une destination.`;
}

// ===========================================================================
// Distances for the destination list (one Dijkstra pass, deferred)
// ===========================================================================

let distanceTimer = null;
function scheduleDistanceUpdate() {
  clearTimeout(distanceTimer);
  distanceTimer = setTimeout(() => {
    const endpoint = currentEndpoint();
    const key = endpoint ? `${JSON.stringify(endpoint)}|${router.strategy.label}|${access ? access.stateKey : ''}` : '';
    if (!endpoint || key === distanceCacheKey) return;
    distanceCache = router.distancesFrom(endpoint);
    distanceCacheKey = key;
    renderDestinationList();
  }, 120);
}

// ===========================================================================
// Destination sheet & start picker
// ===========================================================================

const KIND_ORDER = { amphi: 0, place: 1, stairs: 2, lift: 3, room: 4 };

function sortedPlaces() {
  return buildingMap.getPlaces().sort((a, b) =>
    (b.official || b.surveyed ? 1 : 0) - (a.official || a.surveyed ? 1 : 0) ||
    (KIND_ORDER[a.kind] ?? 9) - (KIND_ORDER[b.kind] ?? 9) ||
    a.level - b.level ||
    String(a.code || a.id).localeCompare(String(b.code || b.id), 'fr', { numeric: true }));
}

function renderStartOptions() {
  if (!startSelectElement || !buildingMap) return;
  const placeholder = startSelectElement.querySelector('option[value=""]');
  startSelectElement.replaceChildren();
  if (placeholder) startSelectElement.appendChild(placeholder);
  const groups = new Map();
  for (const place of sortedPlaces()) {
    const key = place.official || place.surveyed ? 'Lieux principaux' : levelLabel(place.level);
    if (!groups.has(key)) {
      const group = document.createElement('optgroup');
      group.label = key;
      groups.set(key, group);
      startSelectElement.appendChild(group);
    }
    const option = document.createElement('option');
    option.value = place.id;
    option.textContent = `${place.name} — ${levelShort(place.level)}`;
    groups.get(key).appendChild(option);
  }
  startSelectElement.value = currentPosition && currentPosition.placeId ? currentPosition.placeId : '';
}

function renderDestinationList() {
  if (!destinationListScroll || !buildingMap) return;
  if (destinationsLoadingElement) destinationsLoadingElement.style.display = 'none';
  if (!searchResults) {
    searchResults = new SearchResults({
      list: destinationListScroll,
      filters: $('search-filters'),
      empty: noDestinationsFoundMsg,
      getBuilding: () => buildingMap,
      getSelectedId: () => currentDestinationId,
      describe: (place) => ({
        isStart: Boolean(currentPosition && currentPosition.placeId === place.id),
        distance: currentPosition && distanceCache.has(place.id) ? distanceCache.get(place.id) : null,
        wing: place.block ? blockLabel(place.block) : null
      })
    });
  }
  searchResults.render();
}

function filterDestinations(query) {
  if (searchResults) searchResults.setQuery(query || '');
}

const normalize = (text) => (text || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

function openDestinationSheet() {
  if (!destinationSheetElement || !buildingMap) return;
  uiOverlayElement.inert = true;
  mapViewElement.inert = true;
  destinationSheetElement.inert = false;
  sheetBackdropElement.classList.add('is-open');
  destinationSheetElement.classList.add('is-open');
  destinationSheetElement.setAttribute('aria-hidden', 'false');
  destinationTriggerButton.setAttribute('aria-expanded', 'true');
  destinationSearchInput.value = '';
  renderDestinationList();
  destinationSearchInput.focus({ preventScroll: true }); // at once: nothing typed is lost during the slide-in
}

function closeDestinationSheet() {
  if (!destinationSheetElement) return;
  destinationSheetElement.style.transform = '';
  sheetBackdropElement.classList.remove('is-open');
  destinationSheetElement.classList.remove('is-open');
  destinationSheetElement.setAttribute('aria-hidden', 'true');
  destinationSheetElement.inert = true;
  uiOverlayElement.inert = false;
  mapViewElement.inert = false;
  destinationTriggerButton.setAttribute('aria-expanded', 'false');
}

function setupTouchDismissSheet(sheet, handle) {
  if (!sheet || !handle) return;
  let startY = 0;
  let currentY = 0;
  const reset = () => { sheet.style.transform = ''; startY = currentY = 0; };
  handle.addEventListener('touchstart', (e) => { startY = currentY = e.touches[0].clientY; }, { passive: true });
  handle.addEventListener('touchmove', (e) => {
    currentY = e.touches[0].clientY;
    const delta = currentY - startY;
    sheet.style.transform = delta > 0 ? `translateY(${Math.min(delta, 200)}px)` : '';
  }, { passive: true });
  handle.addEventListener('touchend', () => {
    const dismiss = currentY - startY > 60;
    reset();
    if (dismiss) closeDestinationSheet();
  });
  handle.addEventListener('touchcancel', reset);
}

// ===========================================================================
// QR scanner
// ===========================================================================

function handleQrDetection(rawQrCode) {
  // A printed place id, or a « QR du départ » link (?depart=ID&destination=ID)
  const { placeId: value, destinationId } = readPlaceQr(rawQrCode);
  if (!buildingMap) { showStatusToast('Plan du bâtiment en cours de chargement…', 3000); return; }
  const resumeCamera = resumeCameraAfterScan;
  if (setCurrentPlace(value, 'qr')) {
    if (destinationId && !currentDestinationId && buildingMap.getPlace(destinationId)) selectDestination(destinationId);
    resumeCameraAfterScan = false;
    if ('vibrate' in navigator) {
      try { navigator.vibrate([100, 50, 100]); } catch (error) { /* not supported */ }
    }
    const place = buildingMap.getPlace(value);
    showStatusToast(`📍 Vous êtes ici : ${place.name} (${levelShort(place.level)})`, 6000);
    closeScanOverlay();
    if (view) view.focusPlace(place);
    // Rescan from the camera mode: go straight back to the camera guidance
    if (resumeCamera && currentRoute && currentRoute.found) startCameraGuide();
  } else {
    showStatusToast(`⚠️ QR code inconnu : ${value}`, 3500);
  }
}

// ---------------------------------------------------------------------------
// Door plaques (v4.7.0): the Scanner also reads « A2-05 » on a door, so the
// user is placed without a QR code. The same room read twice within 6 s
// (the camera tries a different variant each time) places the user.
// ---------------------------------------------------------------------------

const plaqueReader = new PlaqueReader();
let plaqueTimer = null;
let plaqueCandidate = null;   // { placeId, at } of the last room read
let plaqueIndexCache = null;
const PLAQUE_EVERY_MS = 1200;
const PLAQUE_CONFIRM_MS = 6000;

function plaqueStatus(text) {
  const element = $('scan-plaque');
  if (element) element.textContent = text;
}

function placesIndex() {
  if (!plaqueIndexCache) plaqueIndexCache = plaqueIndex(buildingMap.places.values());
  return plaqueIndexCache;
}

function startPlaqueReading() {
  stopPlaqueReading();
  plaqueStatus('Ou visez la plaque d’une porte (ex. A2-05)…');
  plaqueReader.ready(plaqueStatus).then(() => {
    if (!scanOverlayElement.classList.contains('is-open')) return;
    plaqueStatus('Ou visez la plaque d’une porte (ex. A2-05), à 1 m environ');
    plaqueTimer = setInterval(readPlaqueFrame, PLAQUE_EVERY_MS);
  }).catch((error) => {
    console.warn('[plaque] reader unavailable:', error);
    plaqueStatus('Lecture des plaques indisponible (connexion ?) : scannez un QR code');
  });
}

function stopPlaqueReading() {
  clearInterval(plaqueTimer);
  plaqueTimer = null;
  plaqueCandidate = null;
}

async function readPlaqueFrame() {
  if (!buildingMap) return;
  let lines = null;
  try { lines = await plaqueReader.readVideo(scanVideoElement); } catch (error) { console.warn('[plaque] read failed:', error); }
  if (!lines || !plaqueTimer) return;
  const match = matchPlaque(lines, placesIndex());
  if (!match) return;
  const now = performance.now();
  if (plaqueCandidate && plaqueCandidate.placeId === match.placeId && now - plaqueCandidate.at < PLAQUE_CONFIRM_MS) placeFromPlaque(match);
  else { plaqueCandidate = { placeId: match.placeId, at: now }; plaqueStatus(`Plaque lue : ${match.read}… gardez-la dans le cadre`); }
}

/** The plaque read is a place: the user is there. */
function placeFromPlaque(match) {
  const place = buildingMap.getPlace(match.placeId);
  if (!place || !setCurrentPlace(place.id, 'plaque')) return;
  stopPlaqueReading();
  resumeCameraAfterScan = false;
  if ('vibrate' in navigator) {
    try { navigator.vibrate([100, 50, 100]); } catch (error) { /* not supported */ }
  }
  showStatusToast(`📍 Plaque « ${match.read} » lue — vous êtes ici : ${place.name} (${levelShort(place.level)})`, 6000);
  closeScanOverlay();
  if (view) view.focusPlace(place);
}

async function openScanOverlay() {
  if (!scanOverlayElement) return;
  uiOverlayElement.inert = true;
  mapViewElement.inert = true;
  scanOverlayElement.inert = false;
  scanOverlayElement.classList.add('is-open');
  scanOverlayElement.setAttribute('aria-hidden', 'false');
  scanTriggerButton.setAttribute('aria-expanded', 'true');
  closeScanButton.focus();
  await startScanCamera();
  startPlaqueReading();
}

/**
 * startScanCamera
 * ---------------
 * Starts the QR camera. A failure is explained ON the scan screen (the
 * toast layer is underneath it): reason, fix, Réessayer / Choisir mon départ.
 * A camera that opens but sends no image is reported after 4 s.
 */
async function startScanCamera() {
  hideScanError();
  const attempt = ++scanAttempt;
  try {
    await qrScanner.start(scanVideoElement, scanCanvasElement);
  } catch (error) {
    console.warn('[main] Caméra indisponible :', error);
    if (attempt === scanAttempt && scanOverlayElement.classList.contains('is-open')) showScanError(error && error.name);
    return;
  }
  setTimeout(() => {
    const open = scanOverlayElement.classList.contains('is-open');
    const noImage = scanVideoElement.readyState < 2 || !scanVideoElement.videoWidth;
    if (attempt === scanAttempt && open && noImage) showScanError('NoFrames');
  }, 4000);
}

let scanAttempt = 0;

function showScanError(name) {
  const { title, text } = describeCameraError(name);
  $('scan-error-title').textContent = title;
  $('scan-error-text').textContent = text;
  $('scan-error').hidden = false;
  scanOverlayElement.classList.add('has-camera-error');
}

function hideScanError() {
  $('scan-error').hidden = true;
  scanOverlayElement.classList.remove('has-camera-error');
}

function closeScanOverlay() {
  if (!scanOverlayElement) return;
  scanAttempt++;
  hideScanError();
  stopPlaqueReading();
  qrScanner.stop();
  scanOverlayElement.classList.remove('is-open');
  scanOverlayElement.setAttribute('aria-hidden', 'true');
  scanOverlayElement.inert = true;
  uiOverlayElement.inert = false;
  mapViewElement.inert = false;
  scanTriggerButton.setAttribute('aria-expanded', 'false');
  scanTriggerButton.focus();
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
    mapEyebrowElement.textContent = [buildingMap.profile.site, view.showAllFloors ? 'Tous les niveaux' : levelLabel(view.getFloor())].filter(Boolean).join(' · ');
  }
}

function getRoutePanelOcclusion() {
  if (!map3dElement || !routePanelElement || routePanelElement.hidden) return 0;
  const canvasRect = map3dElement.getBoundingClientRect();
  const panelRect = routePanelElement.getBoundingClientRect();
  return Math.max(0, canvasRect.bottom - panelRect.top);
}

/**
 * placeAt
 * -------
 * Room or place under a point of the plan (smallest room bbox first).
 */
function placeAt(level, x, y) {
  let best = null;
  for (const place of buildingMap.getPlaces()) {
    if (place.level !== level) continue;
    if (place.bbox) {
      const [x0, y0, x1, y1] = place.bbox;
      if (x >= x0 && x <= x1 && y >= y0 && y <= y1) {
        const area = (x1 - x0) * (y1 - y0);
        if (!best || area < best.area) best = { place, area };
      }
    }
  }
  if (best) return best.place;
  let nearest = null;
  for (const place of buildingMap.getPlaces()) {
    if (place.level !== level) continue;
    const distance = Math.hypot(place.x - x, place.y - y);
    if (distance < 6 && (!nearest || distance < nearest.distance)) nearest = { place, distance };
  }
  return nearest ? nearest.place : null;
}

function handleMapPick({ level, x, y, outdoor }) {
  if (surveyMode) {
    handleSurveyPick(level, x, y);
    return;
  }
  const place = placeAt(level, x, y);
  setCurrentPosition({
    level,
    x,
    y,
    name: place ? place.name : outdoor ? 'Extérieur (point du plan)' : `Point du plan (${levelShort(level)})`,
    placeId: null,
    source: 'map'
  });
  showStatusToast(`Démo — position placée : ${place ? place.name : 'point du plan'} (${levelShort(level)})`, 3500);
}

// ===========================================================================
// Survey mode
// ===========================================================================

function setSurveyMode(enabled) {
  surveyMode = enabled;
  surveyButton.setAttribute('aria-pressed', String(enabled));
  surveyPanelElement.hidden = !enabled;
  surveySelection = null;
  passageStart = null;
  surveyPassageButton.setAttribute('aria-pressed', 'false');
  surveyNameInput.value = '';
  surveyNameInput.disabled = true;
  surveySaveButton.disabled = true;
  surveyHelpElement.textContent = 'Touchez une salle sur le plan pour lui donner le nom affiché sur sa porte.';
  updateSurveyCount();
  updateMapHint();
}

function handleSurveyPick(level, x, y) {
  if (surveyPassageButton.getAttribute('aria-pressed') === 'true') {
    if (!passageStart) {
      passageStart = { level, x, y };
      surveyHelpElement.textContent = 'Passage : touchez maintenant l’autre côté de la porte manquante.';
    } else {
      if (passageStart.level !== level) {
        showStatusToast('Les deux points du passage doivent être au même étage', 3500);
        return;
      }
      survey.addPassage({ level, from: [passageStart.x, passageStart.y], to: [x, y], note: 'Passage relevé sur place' });
      showStatusToast('Passage enregistré (pris en compte après export + import)', 4000);
      passageStart = null;
      surveyHelpElement.textContent = 'Passage enregistré. Touchez deux points pour un autre passage.';
    }
    updateMapHint();
    return;
  }

  const place = placeAt(level, x, y);
  if (!place) {
    surveyHelpElement.textContent = 'Aucune salle détectée ici — touchez l’intérieur d’une salle.';
    return;
  }
  surveySelection = place;
  surveyNameInput.disabled = false;
  surveySaveButton.disabled = false;
  surveyNameInput.value = survey.names[place.code || place.id] || (place.official || place.surveyed ? place.name : '');
  surveyHelpElement.textContent = `${place.code || place.id} · ${blockLabel(place.block)} · ${levelLabel(place.level)}${place.area ? ` · ${place.area} m²` : ''}`;
  surveyNameInput.focus();
  if (view) view.focusPlace(place);
}

function saveSurveyName() {
  if (!surveySelection) return;
  const code = surveySelection.code || surveySelection.id;
  const name = surveyNameInput.value.trim();
  survey.nameRoom(code, name);
  if (name) buildingMap.renamePlace(surveySelection.id, name);
  showStatusToast(name ? `Salle ${code} : « ${name} » enregistrée` : `Nom de ${code} effacé`, 3500);
  renderStartOptions();
  renderDestinationList();
}

function updateSurveyCount() {
  if (surveyCountElement) surveyCountElement.textContent = String(survey.count);
}

/** Applies names saved on this device (survey mode) to the campus model. */
function applySurveyNames() {
  for (const [code, name] of Object.entries(survey.names)) buildingMap.renamePlace(code, name);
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
  if (!currentPosition || currentPosition.source === 'gps') {
    setCurrentPosition({ level: 0, x: fix.x, y: fix.y, name: `Position GPS (± ${Math.round(fix.accuracy)} m)`, placeId: null, source: 'gps' });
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
  arHudElement.hidden = !isActive;
  setARView(isActive);
  if (isActive) {
    requestWakeLock();
    voiceAnnouncer.reset();
    arLandmarkRefresh = 0;
    lastArState = null;
    renderNavCard(arCard, { card: { distance: '', text: 'Initialisation du suivi…', icon: 'straight' }, sub: 'Visez le sol et marchez lentement', remaining: NaN });
  } else {
    releaseWakeLock();
    voice.silence();
    // Back on the map: show where the AR tracking left the user
    if (lastArState && lastArState.position && buildingMap) {
      const p = lastArState.position;
      const place = placeAt(p.level, p.x, p.y);
      setCurrentPosition({ level: p.level, x: p.x, y: p.y, name: place ? place.name : 'Position AR', placeId: null, source: 'ar' });
    }
    reloadIfUpdatePending();
  }
}

// ===========================================================================
// Live AR guidance HUD
// ===========================================================================

const arHudElement = $('ar-hud');
const arMinimap = $('ar-minimap');
const arCalibrationElement = $('ar-calibration');
const arLiftButton = $('btn-ar-lift');
const arAlignButton = $('btn-ar-align');
const arLandmarkSelect = $('ar-landmark');
const arQuitButton = $('btn-ar-quit');
let lastArState = null;
let arLandmarkRefresh = 0;
/** @type {Map<number, Float32Array>} wall segments per floor for the mini-map */
const minimapWalls = new Map();

/**
 * updateArHud
 * -----------
 * Observer of ARGuidance (≈ 6 Hz): instruction, live direction arrow,
 * remaining distance, location, calibration and mini-map.
 */
function updateArHud(state) {
  lastArState = state;
  if (!state) return;
  const { position } = state;
  const place = placeAt(position.level, position.x, position.y);

  if (state.awaitingLift) {
    renderNavCard(arCard, {
      card: { distance: '', text: `Prenez l’ascenseur jusqu’${state.awaitingLift.toLevel === 0 ? 'au rez-de-chaussée' : `à l’étage ${state.awaitingLift.toLevel}`}`, icon: 'lift' },
      sub: 'À la sortie, touchez « Je suis sorti de l’ascenseur ».',
      remaining: state.remaining
    });
  } else {
    renderNavCard(arCard, {
      card: formatInstruction(state.instruction, { arrived: state.arrived, offRoute: state.offRoute }),
      sub: state.arrived
        ? (currentDestinationId ? buildingMap.getPlace(currentDestinationId).name : '')
        : [state.remaining !== undefined ? formatRemaining(state.remaining, WALKING_SPEED) : null, levelLabel(position.level), place ? place.name : null].filter(Boolean).join(' · '),
      remaining: state.remaining,
      arrived: state.arrived,
      offRoute: state.offRoute
    });
  }
  announce(state);
  arLiftButton.hidden = !state.awaitingLift;

  const calibration = state.calibration;
  const source = calibration.source === 'map' ? 'calée sur les murs' : calibration.source === 'manual' ? 'alignement manuel' : 'boussole';
  const floorText = state.floor === 'detected' ? 'sol détecté' : state.floor === 'estimated' ? 'sol estimé' : 'recherche du sol…';
  // Grey guide arrow = position not reliable yet: say how to fix it
  const arrowHint = state.guideArrow === 'calibrating' ? 'Calibrage… marchez quelques mètres (flèche grise) · ' : '';
  arCalibrationElement.textContent = `${arrowHint}Position ${source} · confiance ${Math.round(calibration.confidence * 100)} % · ${floorText}`;

  drawMiniMap(state, arMinimap);

  // Nearby places for "Je suis à…" (refreshed every ~2 s)
  if (performance.now() - arLandmarkRefresh > 2000) {
    arLandmarkRefresh = performance.now();
    const nearby = buildingMap.getPlaces()
      .filter((p) => p.level === position.level)
      .map((p) => ({ p, d: Math.hypot(p.x - position.x, p.y - position.y) }))
      .filter(({ d }) => d < 25)
      .sort((a, b) => a.d - b.d)
      .slice(0, 12);
    const selected = arLandmarkSelect.value;
    arLandmarkSelect.replaceChildren(new Option('Je suis à…', ''));
    for (const { p, d } of nearby) arLandmarkSelect.appendChild(new Option(`${p.name} (≈ ${Math.round(d)} m)`, p.id));
    arLandmarkSelect.value = selected && buildingMap.getPlace(selected) ? selected : '';
  }
}

/** Heading-up mini-map of the real walls around the user (Canvas 2D). */
function drawMiniMap(state, canvas) {
  const context = canvas.getContext('2d');
  const size = canvas.width;
  const scale = size / 2 / 18; // 18 m radius
  const { x, y, level } = state.position;
  context.clearRect(0, 0, size, size);
  context.save();
  context.beginPath();
  context.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
  context.clip();
  context.translate(size / 2, size / 2);
  context.rotate(-state.bearing * Math.PI / 180); // heading up
  const px = (wx) => (wx - x) * scale;
  const py = (wy) => -(wy - y) * scale;

  if (!minimapWalls.has(level)) {
    const floor = buildingMap.getFloor(level);
    const segments = [];
    for (const part of [...(floor.walls || []), ...(floor.facade || [])]) {
      for (let i = 0; i + 3 < part.length; i += 2) segments.push(part[i], part[i + 1], part[i + 2], part[i + 3]);
    }
    minimapWalls.set(level, new Float32Array(segments));
  }
  const walls = minimapWalls.get(level);
  context.strokeStyle = 'rgba(203, 213, 225, 0.85)';
  context.lineWidth = 1.5;
  context.beginPath();
  const range = 20;
  for (let i = 0; i < walls.length; i += 4) {
    if (Math.abs(walls[i] - x) > range && Math.abs(walls[i + 2] - x) > range) continue;
    if (Math.abs(walls[i + 1] - y) > range && Math.abs(walls[i + 3] - y) > range) continue;
    context.moveTo(px(walls[i]), py(walls[i + 1]));
    context.lineTo(px(walls[i + 2]), py(walls[i + 3]));
  }
  context.stroke();

  if (state.ahead && state.ahead.length > 1) {
    context.strokeStyle = '#00d2ff';
    context.lineWidth = 4;
    context.lineCap = 'round';
    context.beginPath();
    state.ahead.forEach(([ax, ay], i) => (i ? context.lineTo(px(ax), py(ay)) : context.moveTo(px(ax), py(ay))));
    context.stroke();
  }
  context.restore();

  // User (always at the centre, pointing up)
  context.fillStyle = '#10b981';
  context.beginPath();
  context.moveTo(size / 2, size / 2 - 12);
  context.lineTo(size / 2 + 8, size / 2 + 8);
  context.lineTo(size / 2, size / 2 + 3);
  context.lineTo(size / 2 - 8, size / 2 + 8);
  context.closePath();
  context.fill();
  // North tick
  const n = -state.bearing * Math.PI / 180;
  context.fillStyle = '#f87171';
  context.font = 'bold 20px system-ui';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText('N', size / 2 + Math.sin(n) * (size / 2 - 14), size / 2 - Math.cos(n) * (size / 2 - 14));
}

/** Off route for a few seconds: new route from the tracked position. */
function rerouteFrom(position) {
  if (!currentDestinationId) return;
  const route = router.findRoute({ level: position.level, x: position.x, y: position.y, maxSnap: 6 }, currentDestinationId);
  if (!route.found) return;
  currentRoute = route;
  arGuide.setRoute(route);
  showStatusToast('Itinéraire recalculé depuis votre position', 3000);
}

function handleArArrival() {
  if ('vibrate' in navigator) {
    try { navigator.vibrate([200, 100, 200, 100, 300]); } catch (error) { /* not supported */ }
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

function arUnavailableMessage() {
  switch (arStatus.reason) {
    case 'webgpu-binding':
      return 'AR WebGPU : activez chrome://flags/#webxr-webgpu-binding dans Chrome Android, puis relancez Chrome. Itinéraire affiché en 3D. Touchez le badge AR pour le diagnostic.';
    case 'webgpu':
      return 'WebGPU indisponible sur ce téléphone : AR impossible. Itinéraire affiché en 3D. Touchez le badge AR pour le diagnostic.';
    case 'immersive-ar':
      return 'AR non disponible (Chrome Android + Google Play Services for AR requis). Itinéraire affiché en 3D. Touchez le badge AR pour le diagnostic.';
    case 'webxr':
      return 'WebXR non disponible sur ce navigateur. Itinéraire affiché en 3D.';
    default:
      return 'Vérification de l’AR en cours…';
  }
}

/**
 * startGuidance
 * -------------
 * The single "Démarrer le guidage" button: immersive AR when supported,
 * otherwise the camera mode (compass + step counter). Called synchronously
 * from the tap so the AR session request keeps the user activation.
 */
function startGuidance() {
  if (arGuide && arGuide.isActive) { arGuide.stop(); return; }
  if (arGuide && arStatus.supported) {
    startARGuide();
  } else {
    startCameraGuide();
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
  if (!currentRoute || !currentRoute.found || !currentPosition) {
    showStatusToast('Choisissez un départ et une destination', 3500);
    return;
  }
  if (!arGuide || !arStatus.supported) {
    if (view) {
      view.setViewMode('3d');
      syncViewButtons('3d');
    }
    showStatusToast(arUnavailableMessage(), 8000);
    return;
  }

  const minimal = arGuide.sessionMode === 'minimal';
  const startPromise = arGuide.start(
    currentRoute,
    { level: currentPosition.level, x: currentPosition.x, y: currentPosition.y },
    buildingMap.getPlace(currentDestinationId)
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
  const text = arStatus.supported ? 'AR : WebGPU prête'
    : arStatus.reason === 'webgpu-binding' ? 'AR : flag WebGPU-XR'
    : arStatus.reason === 'loading' ? 'AR : vérification…'
    : 'AR : non disponible';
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
// Camera guidance mode: camera image + 3D arrow (compass + step counter)
// ===========================================================================

const startCameraButton = $('btn-start-camera');
const cameraMinimap = $('camera-guide-minimap');

// ===========================================================================
// Guidance card + voice, shared by the AR and camera modes
// ===========================================================================

/** Card elements of each guidance screen. */
const arCard = {
  root: $('ar-instruction'), icon: $('ar-turn-icon'), distance: $('ar-instruction-distance'),
  text: $('ar-instruction-text'), sub: $('ar-instruction-sub'), progress: $('ar-progress')
};
const cameraCard = {
  root: $('camera-guide-instruction'), icon: $('camera-guide-icon'), distance: $('camera-guide-distance'),
  text: $('camera-guide-text'), sub: $('camera-guide-sub'), progress: $('camera-guide-progress')
};
const voice = new Voice();
const voiceAnnouncer = new VoiceAnnouncer();

/**
 * renderNavCard
 * -------------
 * Fills a guidance card: turn icon, big distance, action, progress, details.
 */
function renderNavCard(card, { card: info, sub, remaining, arrived = false, offRoute = false }) {
  card.icon.setAttribute('d', TURN_ICONS[info.icon] || TURN_ICONS.straight);
  card.distance.textContent = info.distance;
  card.text.textContent = info.text;
  card.sub.textContent = sub || '';
  const total = currentRoute && currentRoute.distance ? currentRoute.distance : 0;
  const done = arrived ? 1 : total > 0 && Number.isFinite(remaining) ? Math.min(1, Math.max(0, 1 - remaining / total)) : 0;
  card.progress.style.width = `${Math.round(done * 100)}%`;
  card.root.classList.toggle('is-arrived', Boolean(arrived));
  card.root.classList.toggle('is-off-route', Boolean(offRoute));
}

/** Speaks / vibrates the announcements decided by VoiceAnnouncer. */
function announce(state) {
  const said = voiceAnnouncer.next(state, performance.now());
  if (!said) return;
  voice.speak(said.text);
  if (said.vibrate && !state.arrived && 'vibrate' in navigator) {
    try { navigator.vibrate(150); } catch (error) { /* not supported */ }
  }
}

/** Syncs every 🔊/🔇 button with the voice setting. */
function updateVoiceButtons() {
  document.querySelectorAll('[data-voice-toggle]').forEach((button) => {
    button.hidden = !voice.supported;
    button.setAttribute('aria-pressed', String(voice.enabled));
    button.setAttribute('aria-label', voice.enabled ? 'Couper le guidage vocal' : 'Activer le guidage vocal');
  });
}
const cameraGuideElement = $('camera-guide');
const cameraGuideHint = $('camera-guide-hint');
const cameraFloorButton = $('btn-camera-floor');
const cameraRescanButton = $('btn-camera-rescan');
const cameraQuitButton = $('btn-camera-quit');
/** @type {CameraGuide|null} */
let cameraGuide = null;
let resumeCameraAfterScan = false;

/**
 * startCameraGuide
 * ----------------
 * Opens the camera mode for the current route (after a QR scan or a chosen
 * start). Works without ARCore and without the WebXR/WebGPU flag.
 */
async function startCameraGuide() {
  if (!currentRoute || !currentRoute.found || !currentPosition) {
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
      onState: updateCameraHud,
      onArrive: handleArArrival
    });
  }
  if (cameraGuide.isActive) return;
  renderNavCard(cameraCard, { card: { distance: '', text: 'Ouverture de la caméra…', icon: 'straight' }, sub: 'Tenez le téléphone devant vous', remaining: NaN });
  cameraFloorButton.hidden = true;
  cameraGuideHint.hidden = true;
  try {
    // The 3D campus view pauses: one WebGPU scene at a time on the phone
    if (view) view.setActive(false);
    voiceAnnouncer.reset();
    await cameraGuide.start(currentRoute);
    document.body.classList.add('is-camera-guide');
    requestWakeLock();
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
  releaseWakeLock();
  if (view) view.setActive(true);
  if (state && state.position && buildingMap && state.steps > 0) {
    const p = state.position;
    const place = placeAt(p.level, p.x, p.y);
    setCurrentPosition({ level: p.level, x: p.x, y: p.y, name: place ? place.name : 'Position estimée', placeId: null, source: 'camera' });
  }
  reloadIfUpdatePending();
}

/**
 * updateCameraHud
 * ---------------
 * Observer of CameraGuide (≈ 5 Hz): instruction, distance, floor, hints.
 */
function updateCameraHud(state) {
  const place = buildingMap ? placeAt(state.position.level, state.position.x, state.position.y) : null;
  renderNavCard(cameraCard, {
    card: formatInstruction(state.instruction, { arrived: state.arrived }),
    sub: state.arrived
      ? (currentDestinationId ? buildingMap.getPlace(currentDestinationId).name : '')
      : [formatRemaining(state.remaining, WALKING_SPEED), levelLabel(state.position.level), place ? place.name : null].filter(Boolean).join(' · '),
    remaining: state.remaining,
    arrived: state.arrived
  });
  drawMiniMap({ ...state, bearing: state.heading !== null && state.heading !== undefined ? state.heading : state.targetBearing }, cameraMinimap);
  announce(state);
  cameraFloorButton.hidden = !state.awaitingFloorChange;
  if (state.awaitingFloorChange) cameraFloorButton.textContent = `Je suis ${state.nextLevel === 0 ? 'au rez-de-chaussée' : `à l’étage ${state.nextLevel}`}`;

  let hint = '';
  if (!state.hasCompass) hint = 'Pas de boussole : clavier ↑ avancer · ↓ reculer · ← → tourner';
  else if (!state.compassReliable) hint = 'Boussole perturbée : faites un 8 avec le téléphone';
  else if (!state.motionSensor) hint = 'Capteur de pas indisponible';
  cameraGuideHint.textContent = hint;
  cameraGuideHint.hidden = !hint;
}

async function requestWakeLock() {
  try {
    if ('wakeLock' in navigator && !wakeLock) wakeLock = await navigator.wakeLock.request('screen');
  } catch (error) {
    wakeLock = null;
  }
}

function releaseWakeLock() {
  if (wakeLock) wakeLock.release().catch(() => {});
  wakeLock = null;
}

// ===========================================================================
// Events
// ===========================================================================

function initUIEventListeners() {
  scanTriggerButton.addEventListener('click', openScanOverlay);
  closeScanButton.addEventListener('click', () => { resumeCameraAfterScan = false; closeScanOverlay(); });
  $('btn-scan-retry').addEventListener('click', () => {
    qrScanner.stop();
    startScanCamera();
  });
  $('btn-scan-pick-start').addEventListener('click', () => {
    resumeCameraAfterScan = false;
    closeScanOverlay();
    openDestinationSheet();
    if (startSelectElement) startSelectElement.focus();
  });
  destinationTriggerButton.addEventListener('click', openDestinationSheet);
  closeDestinationButton.addEventListener('click', closeDestinationSheet);
  sheetBackdropElement.addEventListener('click', closeDestinationSheet);
  setupTouchDismissSheet(destinationSheetElement, sheetDragHandleBar);
  destinationSearchInput.addEventListener('input', (event) => filterDestinations(event.target.value));
  destinationSearchInput.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') { closeDestinationSheet(); return; }
    const id = searchResults && searchResults.handleKey(event);
    if (id) selectDestination(id);
  });

  const pick = (event) => {
    const item = event.target.closest('.destination-item');
    if (item) selectDestination(item.dataset.destinationId);
  };
  destinationListScroll.addEventListener('click', pick);
  destinationListScroll.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); pick(event); }
  });

  startSelectElement.addEventListener('change', () => {
    const id = startSelectElement.value;
    if (id && setCurrentPlace(id, 'manual')) {
      const place = buildingMap.getPlace(id);
      showStatusToast(`Départ : ${place.name} (${levelShort(place.level)}) — « QR » pour le scanner avec le téléphone`, 4000);
    }
  });

  // « QR du départ »: the chosen start's QR, scanned by the phone to stand there
  const placeQrSheet = new PlaceQrSheet({
    sheet: $('place-qr-sheet'),
    backdrop: sheetBackdropElement,
    inertWhileOpen: [uiOverlayElement, mapViewElement],
    levelName: (level) => buildingMap.levelName(level)
  });
  sheetBackdropElement.addEventListener('click', () => placeQrSheet.close());
  $('btn-start-qr').addEventListener('click', () => {
    const place = currentPosition && currentPosition.placeId && buildingMap.getPlace(currentPosition.placeId);
    if (!place) { showStatusToast('Choisissez d’abord un départ (un lieu du plan)', 3500); return; }
    placeQrSheet.open(place, currentDestinationId ? buildingMap.getPlace(currentDestinationId) : null);
  });

  qrFileInput.addEventListener('change', async () => {
    const [file] = qrFileInput.files || [];
    if (!file) return;
    showStatusToast('Lecture de l’image…', 2500);
    try {
      const value = await qrScanner.scanImage(file);
      if (value) { handleQrDetection(value); return; }
      // No QR code: a door plaque?
      stopPlaqueReading();
      const match = await plaqueReader.findInImage(file, (lines) => matchPlaque(lines, placesIndex()));
      if (match) placeFromPlaque(match);
      else showStatusToast('Aucun QR code ni plaque de porte lisible dans cette image', 4500);
    } catch (error) {
      console.error('[main] QR image decode failed:', error);
      showStatusToast('Impossible de lire cette image', 4000);
    } finally {
      qrFileInput.value = '';
    }
  });

  rescanButton.addEventListener('click', openScanOverlay);
  rescanRouteButton.addEventListener('click', openScanOverlay);
  closeRouteButton.addEventListener('click', () => { hideRoutePanel(); destinationTriggerButton.focus(); });
  // The map leaves exactly the height of the bottom bar (buttons, chip, steps)
  const bottomBar = document.querySelector('.bottom-bar-container');
  if (bottomBar && 'ResizeObserver' in window) {
    new ResizeObserver(() => {
      document.documentElement.style.setProperty('--bottom-ui-height', `${Math.ceil(bottomBar.getBoundingClientRect().height)}px`);
    }).observe(bottomBar);
  }
  document.querySelectorAll('[data-journey]').forEach((button) => button.addEventListener('click', () => {
    const action = button.dataset.journey;
    if (action === 'scan') openScanOverlay();
    else if (action === 'destination') openDestinationSheet();
    else if (currentRoute && currentRoute.found && currentPosition) startGuidance();
    else showStatusToast(currentPosition ? 'Choisissez d’abord une destination' : 'Scannez d’abord un QR code', 3000);
  }));
  // Synchronous dispatch: the AR session request must stay inside the tap
  startArButton.addEventListener('click', startGuidance);
  startCameraButton.addEventListener('click', startCameraGuide);
  cameraQuitButton.addEventListener('click', () => stopCameraGuide());
  document.querySelectorAll('[data-voice-toggle]').forEach((button) => button.addEventListener('click', () => {
    if (voice.toggle()) voice.speak('Guidage vocal activé');
    updateVoiceButtons();
  }));
  updateVoiceButtons();
  cameraRescanButton.addEventListener('click', () => {
    stopCameraGuide();
    resumeCameraAfterScan = true;
    openScanOverlay();
  });
  cameraFloorButton.addEventListener('click', () => {
    if (cameraGuide && cameraGuide.nextLeg()) showStatusToast('Étage suivant : continuez à suivre la flèche', 3000);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && cameraGuide && cameraGuide.isActive) stopCameraGuide();
  });
  stopArButton.addEventListener('click', () => arGuide && arGuide.stop());
  arQuitButton.addEventListener('click', () => arGuide && arGuide.stop());
  arAlignButton.addEventListener('click', () => {
    if (arGuide && arGuide.alignToRoute()) showStatusToast('Aligné : face au trajet affiché sur la mini-carte', 3000);
  });
  arLiftButton.addEventListener('click', () => {
    if (!arGuide) return;
    arGuide.confirmLiftExit();
    showStatusToast('Étage confirmé, guidage repris', 3000);
  });
  arLandmarkSelect.addEventListener('change', () => {
    const place = buildingMap.getPlace(arLandmarkSelect.value);
    if (!place || !arGuide) return;
    arGuide.snapToPlace(place);
    arLandmarkSelect.value = '';
    showStatusToast(`Position recalée : ${place.name}`, 3000);
  });
  avoidStairsInput.addEventListener('change', () => {
    router.setStrategy(avoidStairsInput.checked ? new AvoidStairsStrategy() : new ShortestPathStrategy());
    distanceCacheKey = '';
    scheduleDistanceUpdate();
    updateRoute();
    showStatusToast(router.strategy.label, 2500);
  });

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
    if (!currentRoute || !currentRoute.found) { showStatusToast('Choisissez un départ et une destination', 3500); return; }
    immersiveHud.open(currentRoute, router, currentDestinationId);
  });
  // Menu (building state, GPS, survey, AR diagnostic)
  const menuButton = $('btn-menu');
  const menu = $('app-menu');
  const setMenu = (open) => {
    menu.hidden = !open;
    menuButton.setAttribute('aria-expanded', String(open));
    if (open) menu.querySelector('.menu-item')?.focus();
  };
  menuButton.addEventListener('click', (event) => { event.stopPropagation(); setMenu(menu.hidden); });
  menu.addEventListener('click', (event) => { if (event.target.closest('.menu-item')) setMenu(false); });
  document.addEventListener('click', (event) => { if (!menu.hidden && !event.target.closest('.menu-wrap')) setMenu(false); });
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && !menu.hidden) { setMenu(false); menuButton.focus(); } });
  // View controls of the rail
  $('btn-zoom-in').addEventListener('click', () => view && view.zoomBy(0.7));
  $('btn-zoom-out').addEventListener('click', () => view && view.zoomBy(1.4));
  $('btn-recenter').addEventListener('click', () => view && view.recenter());
  gpsButton.addEventListener('click', toggleGps);
  compassButton.addEventListener('click', () => startCompass(true));

  surveyButton.addEventListener('click', () => setSurveyMode(!surveyMode));
  surveySaveButton.addEventListener('click', saveSurveyName);
  surveyNameInput.addEventListener('keydown', (event) => { if (event.key === 'Enter') saveSurveyName(); });
  surveyPassageButton.addEventListener('click', () => {
    const on = surveyPassageButton.getAttribute('aria-pressed') !== 'true';
    surveyPassageButton.setAttribute('aria-pressed', String(on));
    passageStart = null;
    surveyHelpElement.textContent = on
      ? 'Passage manquant : touchez un côté de la porte absente du plan, puis l’autre côté.'
      : 'Touchez une salle sur le plan pour lui donner le nom affiché sur sa porte.';
    updateMapHint();
  });
  surveyUndoButton.addEventListener('click', () => {
    const undone = survey.undo();
    if (undone) {
      buildingMap.resetSurveyNames();
      applySurveyNames();
      renderStartOptions();
      renderDestinationList();
    }
    showStatusToast(undone ? 'Dernière saisie annulée' : 'Rien à annuler', 2500);
  });
  surveyExportButton.addEventListener('click', () => {
    if (!survey.count) { showStatusToast('Aucune saisie à exporter', 2500); return; }
    survey.download();
    showStatusToast('corrections.json exporté : à fusionner dans assets/buildings/supcom/', 4500);
  });
  survey.subscribe(updateSurveyCount);

  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      if (scanOverlayElement.classList.contains('is-open')) closeScanOverlay();
      else if (destinationSheetElement.classList.contains('is-open')) closeDestinationSheet();
      else if (routePanelElement.classList.contains('is-open')) hideRoutePanel();
    } else if (event.key === 'Tab') {
      if (scanOverlayElement.classList.contains('is-open')) trapFocus(event, scanOverlayElement);
      else if (destinationSheetElement.classList.contains('is-open')) trapFocus(event, destinationSheetElement);
    }
  });

  window.addEventListener('online', updateNetworkStatus);
  window.addEventListener('offline', updateNetworkStatus);
  updateNetworkStatus();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && arGuide && arGuide.isActive) requestWakeLock();
  });
}

function updateNetworkStatus() {
  if (!networkStatusBadge || !networkStatusLabel) return;
  const online = navigator.onLine;
  networkStatusBadge.classList.toggle('is-offline', !online);
  networkStatusLabel.textContent = online ? 'En ligne' : 'Hors ligne';
  if (!online) showStatusToast('Mode hors ligne actif', 3500);
}

// ===========================================================================
// PWA
// ===========================================================================

/** True while AR or camera guidance runs: an update must not interrupt it. */
function isGuiding() {
  return Boolean((arGuide && arGuide.isActive) || (cameraGuide && cameraGuide.isActive));
}

/** Update downloaded during guidance: reload when the guidance ends. */
let reloadWhenIdle = false;

function reloadIfUpdatePending() {
  if (reloadWhenIdle && !isGuiding()) window.location.reload();
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const hadController = Boolean(navigator.serviceWorker.controller);
  let refreshing = false;
  // Reload once when a NEW worker takes over an already-controlled page, so
  // the HTML and the cached modules come from the same deployment. Never on
  // a first visit, and never in the middle of a guidance.
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || refreshing) return;
    refreshing = true;
    if (isGuiding()) {
      reloadWhenIdle = true;
      showStatusToast('Nouvelle version téléchargée : elle s’appliquera à la fin du guidage', 4000);
      return;
    }
    window.location.reload();
  });
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.mjs', { type: 'module', updateViaCache: 'none' })
      .then((registration) => registration.update().catch(() => {}))
      .catch((error) => console.warn('[Indoor Wayfinder] Service worker registration failed:', error));
  });
}

// ===========================================================================
// Bootstrap
// ===========================================================================

async function init() {
  initUIEventListeners();
  qrScanner.onDetect((code) => handleQrDetection(code));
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
    showRenderFallback('Le plan du bâtiment n’a pas pu être chargé. Vérifiez votre connexion, puis réinitialisez.');
    return;
  }
  applyBuildingProfile();
  applySurveyNames();
  access = new AccessControl(buildingMap);
  router = new Router(buildingMap, undefined, access);
  new AccessPanel({
    access,
    sheet: $('access-sheet'),
    backdrop: sheetBackdropElement,
    trigger: $('btn-access'),
    inertWhileOpen: [uiOverlayElement, mapViewElement]
  });
  // Doors / lifts / hours changed: new route, new distances, doors redrawn
  access.subscribe(() => {
    updateRoute();
    scheduleDistanceUpdate();
    if (view) view.setAccess(access);
  });
  access.watchClock();
  gps = new GpsTracker(buildingMap);
  gps.subscribe(handleGpsFix);
  renderStartOptions();
  renderDestinationList();
  updateMapHint();

  // WebGPU campus view
  if (await hasWebGPU()) {
    view = new MapView({
      container: map3dElement,
      buildingMap,
      onPick: handleMapPick,
      getBottomOcclusion: getRoutePanelOcclusion,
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
          updateRoute();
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
    onGuidance: updateArHud,
    onReroute: rerouteFrom,
    onArrive: handleArArrival
  });
  arStatus = await arGuide.prepare().catch(() => ({ supported: false, reason: 'webgpu' }));
  updateArBadge();

  // Deep link: ?depart=ID&destination=ID (e.g. from a printed QR poster)
  const params = new URLSearchParams(window.location.search);
  if (params.get('depart')) setCurrentPlace(params.get('depart'), 'qr');
  if (params.get('destination')) selectDestination(params.get('destination'));
  // Field tests: ?debug exposes the live AR tracking state in the console
  if (params.has('debug')) window.__iwDebug = { get arState() { return lastArState; }, buildingMap, router, view, access, get walk() { return immersiveHud && immersiveHud.view; }, get pairing() { return phonePairing; } };

  console.log(`[Indoor Wayfinder] v${APP_VERSION} – ${buildingMap.name}, ${buildingMap.getPlaces().length} places, renderer WebGPU: ${Boolean(view)}`);
}

/**
 * startApp
 * --------
 * Starts the application (called once by scripts/main.mjs).
 */
export async function startApp() {
  registerServiceWorker();
  try {
    await init();
  } catch (error) {
    console.error('[Indoor Wayfinder] init failed:', error);
    showRenderFallback('Une erreur a interrompu le démarrage. Réinitialisez l’application.');
  }
}
