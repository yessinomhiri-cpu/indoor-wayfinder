/**
 * ==========================================================================
 * Module       : ui/phone-trip-panel.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-25
 * Modified     : 2026-12-25
 * Version      : 5.1.0
 * Description  : « Où êtes-vous ? » and « Où allez-vous ? » on the linked
 *                phone (phone.html): two fields that open the list of
 *                places (ui/place-picker.mjs). A choice shows at once, goes
 *                to the PC, and the PC's answer gives the route in words
 *                (link/phone-trip.mjs). The start chosen, the destination's
 *                list opens by itself. The plan of the building is loaded
 *                here, tried again until it comes; places may be chosen
 *                before the PC answers, they leave as soon as it does.
 * ==========================================================================
 */

import { PlacePicker } from './place-picker.mjs';
import { SearchResults } from './search-results.mjs';
import { TripChoice, TRIP_FIELD } from '../link/phone-trip.mjs';

/** The plan could not be loaded: another try after this (ms). */
export const PLAN_RETRY_MS = 4000;

const TITLES = Object.freeze({ [TRIP_FIELD.START]: 'Où êtes-vous ?', [TRIP_FIELD.DESTINATION]: 'Où allez-vous ?' });
const PLACEHOLDERS = Object.freeze({ [TRIP_FIELD.START]: 'Choisir mon départ', [TRIP_FIELD.DESTINATION]: 'Choisir ma destination' });

export class PhoneTripPanel {
  /**
   * @param {Object} options
   * @param {Object} options.elements – startButton, startName,
   *        destinationButton, destinationName, route, picker (PlacePicker's elements).
   * @param {Function} options.loadPlan – () → Promise<BuildingMap>.
   * @param {Function} options.onChoose – (message) the `trip` to send to the PC.
   * @param {Function} [options.onChange] – () the trip shown changed.
   * @param {Window} [options.window]
   */
  constructor({ elements, loadPlan, onChoose, onChange = () => {}, window: win = globalThis.window }) {
    this.elements = elements;
    this.loadPlan = loadPlan;
    this.onChoose = onChoose;
    this.onChange = onChange;
    this.choice = new TripChoice();
    this.building = null;
    this.linked = false;
    this.failed = false;       // the PC did not answer the last choice
    this.picker = new PlacePicker({ elements: elements.picker, onPick: (field, place) => this.#picked(field, place), window: win });
    elements.startButton.addEventListener('click', () => this.open(TRIP_FIELD.START));
    elements.destinationButton.addEventListener('click', () => this.open(TRIP_FIELD.DESTINATION));
    this.render();
  }

  /** @returns {boolean} True when the PC has a route for the two places shown. */
  get complete() { return this.choice.complete; }

  /** @returns {string|null} The field still to choose. */
  get missing() { return this.choice.missing; }

  /**
   * load
   * ----
   * The plan of the building, for the list of places: tried again every
   * PLAN_RETRY_MS while the network fails.
   *
   * @returns {Promise<void>} Once the places can be chosen.
   */
  async load() {
    while (!this.building) {
      try {
        this.building = await this.loadPlan();
      } catch (error) {
        console.warn('[phone] plan:', error);
        this.elements.route.textContent = 'Le plan du bâtiment ne se charge pas : nouvel essai…';
        await new Promise((resolve) => setTimeout(resolve, PLAN_RETRY_MS));
      }
    }
    this.picker.setBuilding(this.building);
    this.render();
  }

  /** Opens the list for one of the two places. */
  open(field) {
    return this.picker.open(this.#purpose(field));
  }

  #purpose(field) {
    const { start, destination } = this.choice;
    const chosen = field === TRIP_FIELD.START ? start : destination;
    return { field, title: TITLES[field], selectedId: chosen ? chosen.id : null, startId: start ? start.id : null };
  }

  /** `ready`: the PC is there, with its trip; the choices made meanwhile leave now. */
  link(facts) {
    this.linked = true;
    this.choice.update(facts);
    this.#send();
    this.render();
  }

  /** The PC is gone. */
  unlink() {
    this.linked = false;
    this.render();
  }

  /** `trip-ok`: the PC's answer to the last choice. */
  confirm(facts) {
    this.failed = false;
    this.choice.confirm(facts);
    this.render();
  }

  /** The trip changed on the PC. */
  update(facts) {
    this.choice.update(facts);
    this.render();
  }

  /** The PC did not answer the last choice: it goes again with the next sign of life. */
  unanswered() {
    this.failed = true;
    this.render();
  }

  /** The PC is heard again: a choice left without answer goes again. */
  retry() {
    if (!this.failed) return;
    this.failed = false;
    this.#send();
    this.render();
  }

  /** Arrived: the next trip leaves from the destination. */
  arrived() {
    if (this.choice.startFrom(this.choice.destination)) this.render();
  }

  /** @returns {Object|null} What the list asks next: the start, then the destination. */
  #picked(field, place) {
    const levelName = this.building.levelName(place.level);
    this.choice.choose(field, { id: place.id, name: place.name, levelName });
    if (field === TRIP_FIELD.DESTINATION) SearchResults.remember(place.id);
    this.failed = false;
    this.#send();
    this.render();
    return this.choice.missing ? this.#purpose(this.choice.missing) : null;
  }

  #send() {
    const message = this.choice.message();
    if (this.linked && message) this.onChoose(message);
  }

  render() {
    const { startButton, startName, destinationButton, destinationName, route } = this.elements;
    const show = (button, element, place, field) => {
      button.disabled = !this.picker.ready;
      button.classList.toggle('is-empty', !place);
      element.textContent = place ? [place.name, place.levelName && `(${place.levelName})`].filter(Boolean).join(' ')
        : this.picker.ready ? PLACEHOLDERS[field] : 'Chargement du plan…';
    };
    show(startButton, startName, this.choice.start, TRIP_FIELD.START);
    show(destinationButton, destinationName, this.choice.destination, TRIP_FIELD.DESTINATION);
    if (this.failed) route.textContent = 'Le PC n’a pas répondu : votre choix repart dès qu’il est de nouveau là.';
    else if (this.choice.waiting && !this.linked) route.textContent = 'Votre choix part dès que le PC répond.';
    else route.textContent = this.choice.missing ? '' : this.choice.text;
    this.onChange();
  }
}
