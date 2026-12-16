/**
 * ==========================================================================
 * Module       : ui/route-panel.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-13
 * Modified     : 2026-12-16
 * Version      : 5.0.0 (the stage of a visit of several places and its next stops; the route told by its QR cards and the next card to scan; the way out in red; split from app/app.mjs; a card hidden before its slide-in frame stays closed)
 * Description  : The route card of the dock (destination, sentence, the
 *                route told by its QR cards « Accueil → Escalier A →
 *                Local A2-05 », the next card to scan, during a visit its
 *                stage « Visite 2/4 » and the stops still ahead, steps with their
 *                badges and directions, guidance buttons) and the hint line
 *                above it. The texts come from the NavigationService; this
 *                module only draws them.
 * ==========================================================================
 */

import { shortCardinal } from '../sensors/geo.mjs';
import { nextQrText } from '../core/checkpoints.mjs';

/** Badge of each kind of step (numbers for the walking steps). */
const STEP_BADGES = Object.freeze({
  start: '•', arrive: '★', stairs: '▤', lift: '⇅', door: '⇥', warning: '!'
});

/**
 * stepBadge
 * ---------
 * @param {{kind:string}} step
 * @param {number} index – Walking steps numbered so far.
 * @returns {{text:string, index:number}} Badge and the new count.
 */
export function stepBadge(step, index) {
  if (STEP_BADGES[step.kind]) return { text: STEP_BADGES[step.kind], index };
  return { text: String(index + 1), index: index + 1 };
}

/**
 * stepClasses
 * -----------
 * @param {{kind:string}} step
 * @returns {string[]} CSS classes of the list item.
 */
export function stepClasses(step) {
  const classes = ['route-step'];
  if (step.kind === 'warning') classes.push('is-warning');
  if (step.kind === 'stairs' || step.kind === 'lift') classes.push('is-connector');
  if (step.kind === 'door') classes.push('is-door');
  return classes;
}

/**
 * hasSteps
 * --------
 * @returns {boolean} True when the route card lists steps and allows the
 *          guidance (a start, a route found, somewhere to walk to).
 */
export function hasSteps(position, route) {
  return Boolean(position && route && route.found && !(route.distance === 0 && !(route.legs && route.legs.length)));
}

/**
 * mapHintText
 * -----------
 * The line above the dock: what to do next.
 *
 * @param {Object} state
 * @param {boolean} state.loaded – Building loaded.
 * @param {boolean} [state.surveying=false] – Survey mode on.
 * @param {boolean} [state.passageStarted=false] – First side of a passage touched.
 * @param {Object|null} state.position
 * @param {Object|null} state.route
 * @returns {string}
 */
export function mapHintText({ loaded, surveying = false, passageStarted = false, position, route }) {
  if (!loaded) return 'Chargement du plan…';
  if (surveying) {
    return passageStarted
      ? 'Relevé : touchez l’autre côté du passage manquant.'
      : 'Relevé : touchez une salle pour la nommer.';
  }
  if (!position) return 'Scannez le QR de départ pour afficher votre position réelle, puis choisissez une destination.';
  if (route && route.found && route.distance > 0) return 'Suivez la ligne cyan · glissez pour pivoter, pincez pour zoomer.';
  return `Position : ${position.name}. Choisissez une destination.`;
}

export class RoutePanel {
  /**
   * @param {Object} options
   * @param {HTMLElement} options.panel – #route-panel
   * @param {HTMLElement} options.title
   * @param {HTMLElement} options.summary
   * @param {HTMLOListElement} options.steps
   * @param {HTMLElement} [options.outline] – « Accueil → Escalier A → Local A2-05 ».
   * @param {HTMLElement} [options.nextQr] – « Prochain QR : …, dans N m ».
   * @param {HTMLElement} [options.visit] – « Ensuite : B → C » during a visit.
   * @param {HTMLButtonElement[]} [options.guidanceButtons] – Enabled with a route.
   * @param {Function} [options.onLayout] – The card changed height (resize the 3D view).
   * @param {HTMLElement} [options.body=document.body] – Gets « has-route-panel ».
   */
  constructor({ panel, title, summary, steps, outline = null, nextQr = null, visit = null, guidanceButtons = [], onLayout = () => {}, body = globalThis.document && globalThis.document.body }) {
    this.panel = panel;
    this.title = title;
    this.summary = summary;
    this.steps = steps;
    this.outline = outline;
    this.nextQr = nextQr;
    this.visitLine = visit;
    this.guidanceButtons = guidanceButtons.filter(Boolean);
    this.onLayout = onLayout;
    this.body = body;
  }

  /** @returns {boolean} True while the card is shown. */
  get isOpen() {
    return Boolean(this.panel) && this.panel.classList.contains('is-open');
  }

  /**
   * render
   * ------
   * @param {Object} trip
   * @param {Object|null} trip.destination – Place, or null to hide the card.
   * @param {Object|null} trip.position
   * @param {Object|null} trip.route
   * @param {string} trip.sentence – From NavigationService.describe().
   * @param {Function} trip.levelShort – level → « RDC », « E2 »…
   * @param {{text:string, nextQr:Object|null}|null} [trip.landmarks] – From
   *        NavigationService.landmarks(): the outline and the next card.
   * @param {{label:string, next:string}|null} [trip.visit] – During a visit
   *        (VisitTour): « Visite 2/4 » before the name, « Ensuite : … » below.
   */
  render({ destination, position, route, sentence, levelShort, landmarks = null, visit = null }) {
    if (!this.panel) return;
    if (!destination) {
      this.#close();
      return;
    }
    const exit = destination.kind === 'exit';
    this.panel.classList.toggle('is-emergency', exit);
    const stage = !exit && visit && visit.label ? `${visit.label} · ` : '';
    this.title.textContent = `${exit ? '🚨 Sortie : ' : stage}${destination.name} · ${levelShort(destination.level)}`;
    this.summary.textContent = sentence;
    this.steps.replaceChildren();
    const ready = hasSteps(position, route);
    if (ready) this.#renderSteps(route.steps);
    for (const button of this.guidanceButtons) button.disabled = !ready;
    this.#renderLandmarks(ready ? landmarks : null);
    if (this.visitLine) {
      const next = !exit && visit ? visit.next || '' : '';
      this.visitLine.textContent = next;
      this.visitLine.hidden = !next;
    }

    this.panel.hidden = false;
    if (this.body) this.body.classList.add('has-route-panel');
    this.panel.classList.add('is-compact');
    requestAnimationFrame(() => {
      if (this.panel.hidden) return; // hidden again before this frame: it stays closed
      this.panel.classList.add('is-open');
      this.onLayout();
    });
  }

  /** Hides the card (the route stays on the map). */
  hide() {
    if (!this.panel) return;
    this.#close();
    this.onLayout();
  }

  /**
   * occlusion
   * ---------
   * @param {HTMLElement} canvas – The 3D view.
   * @returns {number} Pixels of the view hidden by the card (to frame the route above it).
   */
  occlusion(canvas) {
    if (!canvas || !this.panel || this.panel.hidden) return 0;
    const canvasRect = canvas.getBoundingClientRect();
    const panelRect = this.panel.getBoundingClientRect();
    return Math.max(0, canvasRect.bottom - panelRect.top);
  }

  #close() {
    this.panel.classList.remove('is-open', 'is-emergency');
    this.panel.hidden = true;
    if (this.body) this.body.classList.remove('has-route-panel');
  }

  /** The outline and the next card: lines left empty are hidden. */
  #renderLandmarks(landmarks) {
    const lines = [
      [this.outline, landmarks ? landmarks.text : ''],
      [this.nextQr, landmarks ? nextQrText(landmarks.nextQr, { hint: false }) : '']
    ];
    for (const [element, text] of lines) {
      if (!element) continue;
      element.textContent = text || '';
      element.hidden = !text;
    }
  }

  #renderSteps(steps) {
    const doc = this.steps.ownerDocument;
    let index = 0;
    for (const step of steps) {
      const item = doc.createElement('li');
      item.className = stepClasses(step).join(' ');
      const badge = doc.createElement('span');
      badge.className = 'route-step-index';
      const numbered = stepBadge(step, index);
      index = numbered.index;
      badge.textContent = numbered.text;
      const label = doc.createElement('span');
      label.className = 'route-step-name';
      label.textContent = step.text;
      item.append(badge, label);
      if (step.kind === 'walk') {
        const direction = doc.createElement('span');
        direction.className = 'route-step-distance';
        direction.textContent = shortCardinal(step.bearing);
        item.appendChild(direction);
      }
      this.steps.appendChild(item);
    }
  }
}
