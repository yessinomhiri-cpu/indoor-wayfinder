/**
 * ==========================================================================
 * Module       : link/phone-trip.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-25
 * Modified     : 2026-12-25
 * Version      : 5.1.0
 * Description  : The trip (« Où êtes-vous ? », « Où allez-vous ? ») shared by
 *                the linked phone and the PC. The PC computes and holds it
 *                (NavigationService); the phone chooses and shows it:
 *                - tripFacts(navigation): what the PC tells the phone (the
 *                  two places, the route in words, or why there is none);
 *                - TripChoice: the phone's side. A place chosen shows at
 *                  once and waits until the PC has answered; the message
 *                  carries every choice still waiting, so a lost message
 *                  never loses the first of two choices.
 *                No DOM, no network: tested in Node.
 * ==========================================================================
 */

/** The two fields of a trip. */
export const TRIP_FIELD = Object.freeze({ START: 'start', DESTINATION: 'destination' });

const NO_TRIP = Object.freeze({ start: null, destination: null, route: null, reason: '' });

/**
 * tripFacts  (PC)
 * ---------
 * @param {import('../app/navigation-service.mjs').NavigationService} navigation
 * @returns {{start:{id:string|null, name:string, levelName:string}|null,
 *            destination:{id:string, name:string, levelName:string}|null,
 *            route:{text:string, distance:number, floors:number}|null,
 *            reason:string}} `route` null: nothing to walk yet, `reason`
 *          says why once both places are chosen.
 */
export function tripFacts(navigation) {
  const { position, destination, route } = navigation;
  const walkable = Boolean(navigation.hasRoute && destination && route.legs && route.legs.length);
  const summary = walkable ? navigation.summary() : null;
  return {
    start: position ? { id: position.placeId, name: position.name, levelName: navigation.levelName(position.level) } : null,
    destination: destination ? { id: destination.id, name: destination.name, levelName: navigation.levelName(destination.level) } : null,
    route: summary ? { text: summary.text, distance: summary.distance, floors: summary.floorsChanged } : null,
    reason: position && destination && !summary ? navigation.describe() : ''
  };
}

/**
 * TripChoice  (phone)
 * ----------
 * What the PC holds, and over it the places chosen here that the PC has not
 * confirmed yet.
 */
export class TripChoice {
  #facts = NO_TRIP;
  /** @type {{start:Object|null, destination:Object|null}} */
  #waiting = { start: null, destination: null };
  /** Arrived here: the start that goes with the next destination. */
  #arrivedAt = null;

  /** @returns {{id:string|null, name:string, levelName:string}|null} */
  get start() { return this.#waiting.start || this.#facts.start; }

  /** @returns {{id:string, name:string, levelName:string}|null} */
  get destination() { return this.#waiting.destination || this.#facts.destination; }

  /** @returns {boolean} True while a choice has not been answered by the PC. */
  get waiting() { return Boolean(this.#waiting.start || this.#waiting.destination); }

  /** @returns {boolean} True when the PC has a route for what is shown. */
  get complete() { return !this.waiting && Boolean(this.#facts.route); }

  /** @returns {string|null} The field still to choose, the start first. */
  get missing() {
    if (!this.start) return TRIP_FIELD.START;
    return this.destination ? null : TRIP_FIELD.DESTINATION;
  }

  /**
   * choose
   * ------
   * @param {string} field – TRIP_FIELD value.
   * @param {{id:string, name:string, levelName:string}} place
   * @returns {Object} The message for the PC (message()).
   */
  choose(field, { id, name, levelName }) {
    this.#waiting[field] = { id, name, levelName };
    return this.message();
  }

  /**
   * startFrom
   * ---------
   * Arrived: the next trip leaves from here. Nothing is sent now; the start
   * goes with the next destination (a start chosen by hand replaces it).
   *
   * @returns {boolean} False when the arrival place is unknown.
   */
  startFrom(place) {
    if (!place || !place.id) return false;
    this.#facts = { ...NO_TRIP, start: { ...place } };
    this.#waiting = { start: null, destination: null };
    this.#arrivedAt = { ...place };
    return true;
  }

  /** @returns {{t:'trip', start?:string, destination?:string}|null} Every choice that waits, null when none does. */
  message() {
    if (!this.waiting) return null;
    const message = { t: 'trip' };
    const start = this.#waiting.start || this.#arrivedAt;
    if (start) message.start = start.id;
    if (this.#waiting.destination) message.destination = this.#waiting.destination.id;
    return message;
  }

  /** The PC answered the last choice: what it holds is the trip. */
  confirm(facts) {
    this.#waiting = { start: null, destination: null };
    this.update(facts);
  }

  /**
   * The trip changed on the PC: shown too, under a choice still waiting.
   * A PC page from before v5.1 sends no `route`: it only links a phone to a
   * trip that has one.
   */
  update({ start = null, destination = null, route, reason = '' } = {}) {
    const known = route === undefined && start && destination ? { text: '' } : route || null;
    this.#facts = { start, destination, route: known, reason: String(reason || '') };
    this.#arrivedAt = null;
  }

  /** @returns {string} The line under the two fields. */
  get text() {
    if (this.waiting) return 'Envoi au PC…';
    if (this.missing) return '';
    const { route, reason } = this.#facts;
    if (route) return [route.text, 'itinéraire affiché sur le PC ✓'].filter(Boolean).join(' — ');
    return reason || 'Aucun itinéraire disponible.';
  }
}
