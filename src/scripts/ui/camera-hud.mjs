/**
 * ==========================================================================
 * Module       : ui/camera-hud.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-13
 * Modified     : 2026-12-13
 * Version      : 5.0.0 (split from app/app.mjs)
 * Description  : Screen of the camera guidance mode (camera image + 3D
 *                arrow, compass + step counter), observer of CameraGuide
 *                (≈ 5 Hz): instruction card, mini-map, « Je suis à l’étage
 *                N » after a floor change, and a hint when a sensor is
 *                missing or disturbed.
 * ==========================================================================
 */

import { formatInstruction, formatRemaining } from '../guidance/nav-format.mjs';
import { detailLine } from './nav-card.mjs';

/**
 * cameraHint
 * ----------
 * @param {{hasCompass:boolean, compassReliable:boolean, motionSensor:boolean}} state
 * @returns {string} What is wrong with the sensors ('' when all is well).
 */
export function cameraHint(state) {
  if (!state.hasCompass) return 'Pas de boussole : clavier ↑ avancer · ↓ reculer · ← → tourner';
  if (!state.compassReliable) return 'Boussole perturbée : faites un 8 avec le téléphone';
  if (!state.motionSensor) return 'Capteur de pas indisponible';
  return '';
}

/**
 * floorReachedText
 * ----------------
 * @param {number} level
 * @returns {string} Label of the button pressed on the new floor.
 */
export function floorReachedText(level) {
  return `Je suis ${level === 0 ? 'au rez-de-chaussée' : `à l’étage ${level}`}`;
}

/**
 * minimapBearing
 * --------------
 * @returns {number} The compass heading when there is one, else the route's direction.
 */
export function minimapBearing(state) {
  return state.heading !== null && state.heading !== undefined ? state.heading : state.targetBearing;
}

export class CameraHud {
  /**
   * @param {Object} options
   * @param {Object} options.elements – minimap, floorButton, hint.
   * @param {import('./nav-card.mjs').NavCard} options.card
   * @param {import('./minimap.mjs').MiniMap} options.miniMap
   * @param {import('../app/navigation-service.mjs').NavigationService} options.navigation
   */
  constructor({ elements, card, miniMap, navigation }) {
    this.elements = elements;
    this.card = card;
    this.miniMap = miniMap;
    this.navigation = navigation;
  }

  /** Camera opening: waiting card, no floor button, no hint. */
  start() {
    this.card.wait('Ouverture de la caméra…', 'Tenez le téléphone devant vous');
    this.elements.floorButton.hidden = true;
    this.elements.hint.hidden = true;
  }

  /**
   * update
   * ------
   * @param {Object} state – CameraGuide state.
   */
  update(state) {
    const navigation = this.navigation;
    const { position } = state;
    const place = navigation.placeAt(position.level, position.x, position.y);
    const destination = navigation.destination;
    this.card.render({
      card: formatInstruction(state.instruction, { arrived: state.arrived }),
      sub: state.arrived
        ? (destination ? destination.name : '')
        : detailLine([formatRemaining(state.remaining, navigation.walkingSpeed), navigation.levelName(position.level), place ? place.name : null]),
      remaining: state.remaining,
      arrived: state.arrived
    }, navigation.route && navigation.route.distance ? navigation.route.distance : 0);
    this.miniMap.draw(this.elements.minimap, { ...state, bearing: minimapBearing(state) });

    const { floorButton, hint } = this.elements;
    floorButton.hidden = !state.awaitingFloorChange;
    if (state.awaitingFloorChange) floorButton.textContent = floorReachedText(state.nextLevel);
    const text = cameraHint(state);
    hint.textContent = text;
    hint.hidden = !text;
  }
}
