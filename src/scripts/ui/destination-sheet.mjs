/**
 * ==========================================================================
 * Module       : ui/destination-sheet.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-13
 * Modified     : 2026-12-13
 * Version      : 5.0.0 (split from app/app.mjs; a reopened sheet no longer keeps the previous search)
 * Description  : « Où allez-vous ? » bottom sheet: the start picker (places
 *                grouped: main places, then each floor), the search field
 *                and the results (ui/search-results.mjs) with their walking
 *                distances, swipe-down to close on a phone. The choices go
 *                back to the app through callbacks (they become commands).
 *                v4.7.1 emptied the search field on opening but kept the
 *                previous query, so the list stayed filtered by an invisible
 *                search; the query is now reset with the field.
 * ==========================================================================
 */

import { SearchResults } from './search-results.mjs';

/** Downward swipe (px) that closes the sheet. */
export const SWIPE_CLOSE_PX = 60;

/**
 * startGroups
 * -----------
 * Groups of the start picker: named places first, then one group per floor.
 *
 * @param {Object[]} places – Sorted (NavigationService.sortedPlaces()).
 * @param {Function} levelName – level → « Rez-de-chaussée »…
 * @returns {{label:string, places:Object[]}[]}
 */
export function startGroups(places, levelName) {
  const groups = new Map();
  for (const place of places) {
    const label = place.official || place.surveyed ? 'Lieux principaux' : levelName(place.level);
    if (!groups.has(label)) groups.set(label, { label, places: [] });
    groups.get(label).places.push(place);
  }
  return [...groups.values()];
}

export class DestinationSheet {
  /**
   * @param {Object} options
   * @param {Object} options.elements – sheet, backdrop, handle, closeButton,
   *        trigger, searchInput, list, loading, empty, filters, startSelect.
   * @param {HTMLElement[]} [options.inertWhileOpen] – Made inert while open.
   * @param {import('../app/navigation-service.mjs').NavigationService} options.navigation
   * @param {Function} options.onSelect – (placeId) a destination was chosen.
   * @param {Function} options.onStartChange – (placeId) a start was picked.
   */
  constructor({ elements, inertWhileOpen = [], navigation, onSelect, onStartChange }) {
    this.elements = elements;
    this.inertWhileOpen = inertWhileOpen.filter(Boolean);
    this.navigation = navigation;
    this.onSelect = onSelect;
    this.onStartChange = onStartChange;
    this.#bind();
  }

  /** @type {SearchResults|null} */
  #results = null;
  /** @type {Map<string, number>|null} distances shown by the last render */
  #distances = null;

  /** @returns {boolean} True while the sheet is open. */
  get isOpen() {
    return Boolean(this.elements.sheet) && this.elements.sheet.classList.contains('is-open');
  }

  /** Opens the sheet on an empty search, focus in the search field. */
  open() {
    const { sheet, backdrop, trigger, searchInput } = this.elements;
    if (!sheet || !this.navigation.ready) return;
    for (const element of this.inertWhileOpen) element.inert = true;
    sheet.inert = false;
    backdrop.classList.add('is-open');
    sheet.classList.add('is-open');
    sheet.setAttribute('aria-hidden', 'false');
    trigger.setAttribute('aria-expanded', 'true');
    searchInput.value = '';
    if (this.elements.loading) this.elements.loading.style.display = 'none';
    this.#ensureResults();
    this.#distances = this.navigation.cachedDistances();
    this.#results.setQuery(''); // renders: the list matches the empty field
    searchInput.focus({ preventScroll: true }); // at once: nothing typed is lost during the slide-in
  }

  close() {
    const { sheet, backdrop, trigger } = this.elements;
    if (!sheet) return;
    sheet.style.transform = '';
    backdrop.classList.remove('is-open');
    sheet.classList.remove('is-open');
    sheet.setAttribute('aria-hidden', 'true');
    sheet.inert = true;
    for (const element of this.inertWhileOpen) element.inert = false;
    trigger.setAttribute('aria-expanded', 'false');
  }

  /** Redraws the results (selected destination, start, distances). */
  renderList() {
    const { list, loading } = this.elements;
    if (!list || !this.navigation.ready) return;
    if (loading) loading.style.display = 'none';
    this.#ensureResults();
    this.#distances = this.navigation.cachedDistances();
    this.#results.render();
  }

  /** Fills the start picker (after loading and after a room is renamed). */
  renderStartOptions() {
    const select = this.elements.startSelect;
    if (!select || !this.navigation.ready) return;
    const doc = select.ownerDocument;
    const placeholder = select.querySelector('option[value=""]');
    select.replaceChildren();
    if (placeholder) select.appendChild(placeholder);
    for (const group of startGroups(this.navigation.sortedPlaces(), (level) => this.navigation.levelName(level))) {
      const optgroup = doc.createElement('optgroup');
      optgroup.label = group.label;
      for (const place of group.places) {
        const option = doc.createElement('option');
        option.value = place.id;
        option.textContent = `${place.name} — ${this.navigation.levelShort(place.level)}`;
        optgroup.appendChild(option);
      }
      select.appendChild(optgroup);
    }
    this.syncStart();
  }

  /** Shows the current start in the picker ('' for a point of the plan). */
  syncStart() {
    const select = this.elements.startSelect;
    const position = this.navigation.position;
    if (select) select.value = position && position.placeId ? position.placeId : '';
  }

  /** Opens the sheet with the focus on the start picker (« Choisir mon départ »). */
  openOnStart() {
    this.open();
    if (this.elements.startSelect) this.elements.startSelect.focus();
  }

  // ---------------------------------------------------------------- private

  #ensureResults() {
    if (this.#results) return;
    const { list, filters, empty } = this.elements;
    const navigation = this.navigation;
    this.#results = new SearchResults({
      list,
      filters,
      empty,
      getBuilding: () => navigation.buildingMap,
      getSelectedId: () => navigation.destinationId,
      describe: (place) => {
        const position = navigation.position;
        const distance = this.#distances && this.#distances.has(place.id) ? this.#distances.get(place.id) : null;
        return {
          isStart: Boolean(position && position.placeId === place.id),
          distance,
          wing: place.block ? navigation.blockName(place.block) : null
        };
      }
    });
  }

  #bind() {
    const { closeButton, backdrop, searchInput, list, startSelect, sheet, handle } = this.elements;
    if (closeButton) closeButton.addEventListener('click', () => this.close());
    if (backdrop) backdrop.addEventListener('click', () => this.close());
    if (searchInput) {
      searchInput.addEventListener('input', (event) => {
        if (this.#results) this.#results.setQuery(event.target.value || '');
      });
      searchInput.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') { this.close(); return; }
        const id = this.#results && this.#results.handleKey(event);
        if (id) this.onSelect(id);
      });
    }
    if (list) {
      const pick = (event) => {
        const item = event.target.closest('.destination-item');
        if (item) this.onSelect(item.dataset.destinationId);
      };
      list.addEventListener('click', pick);
      list.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); pick(event); }
      });
    }
    if (startSelect) {
      startSelect.addEventListener('change', () => {
        if (startSelect.value) this.onStartChange(startSelect.value);
      });
    }
    this.#bindSwipe(sheet, handle);
  }

  /** Swipe down on the handle closes the sheet (phones). */
  #bindSwipe(sheet, handle) {
    if (!sheet || !handle) return;
    let startY = 0;
    let currentY = 0;
    const reset = () => { sheet.style.transform = ''; startY = currentY = 0; };
    handle.addEventListener('touchstart', (event) => { startY = currentY = event.touches[0].clientY; }, { passive: true });
    handle.addEventListener('touchmove', (event) => {
      currentY = event.touches[0].clientY;
      const delta = currentY - startY;
      sheet.style.transform = delta > 0 ? `translateY(${Math.min(delta, 200)}px)` : '';
    }, { passive: true });
    handle.addEventListener('touchend', () => {
      const dismiss = currentY - startY > SWIPE_CLOSE_PX;
      reset();
      if (dismiss) this.close();
    });
    handle.addEventListener('touchcancel', reset);
  }
}
