/**
 * ==========================================================================
 * Module       : ui/ar-hud.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-13
 * Modified     : 2026-12-13
 * Version      : 5.0.0 (split from app/app.mjs)
 * Description  : Screen of the immersive-ar session (WebXR dom-overlay),
 *                observer of the AR guidance (≈ 6 Hz): instruction card,
 *                calibration line, mini-map, « Je suis sorti de
 *                l’ascenseur », and « Je suis à… » (places within 25 m,
 *                refreshed every 2 s). Also the texts about AR support
 *                (badge of the menu, reason when AR cannot start).
 * ==========================================================================
 */

import { formatInstruction, formatRemaining } from '../guidance/nav-format.mjs';
import { detailLine } from './nav-card.mjs';

/** « Je suis à… » list refresh period (ms). */
export const LANDMARK_REFRESH_MS = 2000;

/**
 * calibrationText
 * ---------------
 * @param {Object} state – AR guidance state.
 * @returns {string} How the position is known and how good it is.
 */
export function calibrationText(state) {
  const calibration = state.calibration || { source: 'compass', confidence: 0 };
  const source = calibration.source === 'map' ? 'calée sur les murs' : calibration.source === 'manual' ? 'alignement manuel' : 'boussole';
  const floor = state.floor === 'detected' ? 'sol détecté' : state.floor === 'estimated' ? 'sol estimé' : 'recherche du sol…';
  // Grey guide arrow = position not reliable yet: say how to fix it
  const arrowHint = state.guideArrow === 'calibrating' ? 'Calibrage… marchez quelques mètres (flèche grise) · ' : '';
  return `${arrowHint}Position ${source} · confiance ${Math.round(calibration.confidence * 100)} % · ${floor}`;
}

/**
 * liftText
 * --------
 * @param {number} toLevel
 * @returns {string} « Prenez l’ascenseur jusqu’au rez-de-chaussée / à l’étage N »
 */
export function liftText(toLevel) {
  return `Prenez l’ascenseur jusqu’${toLevel === 0 ? 'au rez-de-chaussée' : `à l’étage ${toLevel}`}`;
}

/**
 * arUnavailableMessage
 * --------------------
 * @param {string} reason – Why AR cannot start (ARGuide.prepare()).
 * @returns {string} What the user can do.
 */
export function arUnavailableMessage(reason) {
  switch (reason) {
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
 * arBadgeText
 * -----------
 * @param {{supported:boolean, reason:string}} status
 * @returns {string} Text of the « Diagnostic AR » menu entry.
 */
export function arBadgeText(status) {
  if (status.supported) return 'AR : WebGPU prête';
  if (status.reason === 'webgpu-binding') return 'AR : flag WebGPU-XR';
  if (status.reason === 'loading') return 'AR : vérification…';
  return 'AR : non disponible';
}

export class ArHud {
  /**
   * @param {Object} options
   * @param {Object} options.elements – root, minimap, calibration, liftButton, landmarkSelect.
   * @param {import('./nav-card.mjs').NavCard} options.card
   * @param {import('./minimap.mjs').MiniMap} options.miniMap
   * @param {import('../app/navigation-service.mjs').NavigationService} options.navigation
   * @param {Function} [options.now] – Clock (ms).
   */
  constructor({ elements, card, miniMap, navigation, now = () => performance.now() }) {
    this.elements = elements;
    this.card = card;
    this.miniMap = miniMap;
    this.navigation = navigation;
    this.now = now;
    this.lastState = null;
    this.#landmarksAt = -Infinity;
  }

  #landmarksAt;

  /** Shows or hides the HUD with the session. */
  setVisible(visible) {
    if (this.elements.root) this.elements.root.hidden = !visible;
  }

  /** Session starting: waiting card, nothing tracked yet. */
  start() {
    this.lastState = null;
    this.#landmarksAt = -Infinity;
    this.card.wait('Initialisation du suivi…', 'Visez le sol et marchez lentement');
  }

  /**
   * update
   * ------
   * @param {Object|null} state – AR guidance state (position, instruction,
   *        remaining, calibration, floor, awaitingLift, ahead, bearing…).
   */
  update(state) {
    this.lastState = state;
    if (!state) return;
    const navigation = this.navigation;
    const { position } = state;
    const place = navigation.placeAt(position.level, position.x, position.y);
    const total = navigation.route && navigation.route.distance ? navigation.route.distance : 0;

    if (state.awaitingLift) {
      this.card.render({
        card: { distance: '', text: liftText(state.awaitingLift.toLevel), icon: 'lift' },
        sub: 'À la sortie, touchez « Je suis sorti de l’ascenseur ».',
        remaining: state.remaining
      }, total);
    } else {
      const destination = navigation.destination;
      this.card.render({
        card: formatInstruction(state.instruction, { arrived: state.arrived, offRoute: state.offRoute }),
        sub: state.arrived
          ? (destination ? destination.name : '')
          : detailLine([
            state.remaining !== undefined ? formatRemaining(state.remaining, navigation.walkingSpeed) : null,
            navigation.levelName(position.level),
            place ? place.name : null
          ]),
        remaining: state.remaining,
        arrived: state.arrived,
        offRoute: state.offRoute
      }, total);
    }
    const { liftButton, calibration, minimap } = this.elements;
    liftButton.hidden = !state.awaitingLift;
    calibration.textContent = calibrationText(state);
    this.miniMap.draw(minimap, state);
    if (this.now() - this.#landmarksAt > LANDMARK_REFRESH_MS) {
      this.#landmarksAt = this.now();
      this.#renderLandmarks(position);
    }
  }

  /** Places around the user for « Je suis à… » (the choice is kept if still listed). */
  #renderLandmarks(position) {
    const select = this.elements.landmarkSelect;
    const selected = select.value;
    select.replaceChildren(new Option('Je suis à…', ''));
    for (const { place, distance } of this.navigation.nearbyPlaces(position)) {
      select.appendChild(new Option(`${place.name} (≈ ${Math.round(distance)} m)`, place.id));
    }
    const buildingMap = this.navigation.buildingMap;
    select.value = selected && buildingMap && buildingMap.getPlace(selected) ? selected : '';
  }
}
