/**
 * ==========================================================================
 * Module       : ui/place-picker.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-25
 * Modified     : 2026-12-25
 * Version      : 5.1.0
 * Description  : Full-screen list to choose one place on the linked phone
 *                (phone.html): the same search, filters and order as the
 *                PC's list (ui/search-results.mjs), for the start or for
 *                the destination. The phone's « retour » closes the list
 *                instead of leaving the page (which would cut the link
 *                with the PC).
 * ==========================================================================
 */

import { SearchResults } from './search-results.mjs';

/** Mark of the list in the browser's history. */
const HISTORY_MARK = 'place-picker';

export class PlacePicker {
  /**
   * @param {Object} options
   * @param {Object} options.elements – panel, title, closeButton,
   *        searchInput, filters, list, empty, page (what the list covers).
   * @param {Function} options.onPick – (field, place) a place was chosen →
   *        what to choose next (see open()), or null to close the list.
   * @param {Window} [options.window]
   */
  constructor({ elements, onPick, window: win = globalThis.window }) {
    this.elements = elements;
    this.onPick = onPick;
    this.window = win;
    this.#bind();
  }

  /** @type {import('../core/building.mjs').BuildingMap|null} */
  #building = null;
  /** @type {SearchResults|null} */
  #results = null;
  /** What the open list is for: {field, startId, selectedId}. */
  #purpose = null;

  /** @returns {boolean} */
  get isOpen() {
    return !this.elements.panel.hidden;
  }

  /** @returns {boolean} True once there are places to list. */
  get ready() {
    return Boolean(this.#building);
  }

  /** @param {import('../core/building.mjs').BuildingMap} building */
  setBuilding(building) {
    this.#building = building;
    const { list, filters, empty } = this.elements;
    this.#results = new SearchResults({
      list,
      filters,
      empty,
      getBuilding: () => this.#building,
      getSelectedId: () => (this.#purpose ? this.#purpose.selectedId : null),
      describe: (place) => {
        const wing = place.block && building.blocks.find((block) => block.id === place.block);
        return { isStart: Boolean(this.#purpose) && place.id === this.#purpose.startId, distance: null, wing: wing ? wing.name : null };
      }
    });
  }

  /**
   * open
   * ----
   * @param {Object} purpose
   * @param {string} purpose.field – 'start' or 'destination', given back to onPick.
   * @param {string} purpose.title – « Où êtes-vous ? »
   * @param {string|null} [purpose.selectedId] – Place chosen now.
   * @param {string|null} [purpose.startId] – The start (marked « Départ »).
   * @returns {boolean} False while the plan is not loaded.
   */
  open({ field, title, selectedId = null, startId = null }) {
    if (!this.ready) return false;
    const { panel, title: heading, searchInput, list, page } = this.elements;
    const wasOpen = this.isOpen;
    this.#purpose = { field, selectedId, startId };
    heading.textContent = title;
    searchInput.value = '';
    searchInput.setAttribute('aria-label', title);
    this.#results.setQuery('');
    panel.hidden = false;
    page.inert = true;
    list.scrollTop = 0;
    // The keyboard only opens when the user taps the field: the list stays whole
    if (!wasOpen) this.window.history.pushState({ mark: HISTORY_MARK }, '');
    return true;
  }

  /** @param {boolean} [fromHistory=false] – The « retour » already took the mark away. */
  close(fromHistory = false) {
    if (!this.isOpen) return;
    this.elements.panel.hidden = true;
    this.elements.page.inert = false;
    this.elements.searchInput.blur();
    this.#purpose = null;
    const state = this.window.history.state;
    if (!fromHistory && state && state.mark === HISTORY_MARK) this.window.history.back();
  }

  #pick(placeId) {
    const place = placeId && this.#building.getPlace(placeId);
    if (!place || !this.#purpose) return;
    // The start, then the destination: the same list goes on (closing it and
    // opening it again would leave two « retour » crossing each other)
    const next = this.onPick(this.#purpose.field, place);
    if (!next || !this.open(next)) this.close();
  }

  #bind() {
    const { closeButton, searchInput, list } = this.elements;
    closeButton.addEventListener('click', () => this.close());
    this.window.addEventListener('popstate', () => this.close(true));
    searchInput.addEventListener('input', () => { if (this.#results) this.#results.setQuery(searchInput.value || ''); });
    searchInput.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') { this.close(); return; }
      if (this.#results) this.#pick(this.#results.handleKey(event));
    });
    const pick = (event) => {
      const item = event.target.closest('.destination-item');
      if (item) this.#pick(item.dataset.destinationId);
    };
    list.addEventListener('click', pick);
    list.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); pick(event); }
    });
  }
}
