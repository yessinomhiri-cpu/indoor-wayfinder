/**
 * ==========================================================================
 * Module       : ui/nav-card.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-13
 * Modified     : 2026-12-13
 * Version      : 5.0.0 (split from app/app.mjs)
 * Description  : The guidance card shared by the AR and the camera modes:
 *                turn icon, big distance, action, progress bar along the
 *                route, and the detail line (time left · floor · room).
 * ==========================================================================
 */

import { TURN_ICONS } from '../guidance/nav-format.mjs';

/**
 * routeProgress
 * -------------
 * @param {number} remaining – Metres left (NaN when unknown).
 * @param {number} total – Length of the route (m).
 * @param {boolean} [arrived=false]
 * @returns {number} Part of the route done, 0 to 1.
 */
export function routeProgress(remaining, total, arrived = false) {
  if (arrived) return 1;
  if (!(total > 0) || !Number.isFinite(remaining)) return 0;
  return Math.min(1, Math.max(0, 1 - remaining / total));
}

/**
 * detailLine
 * ----------
 * @param {Array<string|null|undefined|false>} parts
 * @returns {string} The non-empty parts joined by « · ».
 */
export function detailLine(parts) {
  return parts.filter(Boolean).join(' · ');
}

export class NavCard {
  /**
   * @param {Object} elements
   * @param {HTMLElement} elements.root – .nav-card
   * @param {SVGPathElement} elements.icon – Turn arrow path.
   * @param {HTMLElement} elements.distance
   * @param {HTMLElement} elements.text
   * @param {HTMLElement} elements.sub
   * @param {HTMLElement} elements.progress – Bar whose width is the progress.
   */
  constructor(elements) {
    this.elements = elements;
  }

  /**
   * render
   * ------
   * @param {Object} content
   * @param {{icon:string, distance:string, text:string}} content.card – From formatInstruction().
   * @param {string} [content.sub] – Detail line.
   * @param {number} [content.remaining] – Metres left.
   * @param {boolean} [content.arrived=false]
   * @param {boolean} [content.offRoute=false]
   * @param {number} [totalDistance=0] – Length of the route, for the progress bar.
   */
  render({ card: info, sub, remaining, arrived = false, offRoute = false }, totalDistance = 0) {
    const { root, icon, distance, text, sub: subElement, progress } = this.elements;
    icon.setAttribute('d', TURN_ICONS[info.icon] || TURN_ICONS.straight);
    distance.textContent = info.distance;
    text.textContent = info.text;
    subElement.textContent = sub || '';
    progress.style.width = `${Math.round(routeProgress(remaining, totalDistance, arrived) * 100)}%`;
    root.classList.toggle('is-arrived', Boolean(arrived));
    root.classList.toggle('is-off-route', Boolean(offRoute));
  }

  /**
   * wait
   * ----
   * Card shown while the guidance starts (camera opening, AR tracking).
   *
   * @param {string} text
   * @param {string} sub
   */
  wait(text, sub) {
    this.render({ card: { distance: '', text, icon: 'straight' }, sub, remaining: NaN }, 0);
  }
}
