/**
 * ==========================================================================
 * Module       : ui/visit-sheet.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-16
 * Modified     : 2026-12-16
 * Version      : 5.0.0 (ranked by core/search-rank.mjs, as the destination list)
 * Description  : « Visite de plusieurs lieux » sheet (menu): the user ticks
 *                2 to 6 places (search ranked as in the destination list),
 *                « Calculer l’ordre » measures the walks between them
 *                (progress shown, the page keeps drawing), the shortest
 *                order is listed with the minutes of each walk, « Revenir
 *                au départ » reorders it at once (no new search), and
 *                « Démarrer la visite » hands the plan to the app, which
 *                leads to the stops one after the other.
 * ==========================================================================
 */

import { VISIT_LIMITS, isVisitable, reorderVisit, visitMinutes } from '../core/visit-planner.mjs';
import { normalizeSearch, searchScore, compareMatches } from '../core/search-rank.mjs';

/** Places listed at most for a search (the ticked ones are always there). */
export const VISIT_LIST_LIMIT = 30;

/**
 * visitCountText
 * --------------
 * @param {number} count – Places ticked.
 * @returns {string} « Aucun lieu choisi (2 à 6) », « 3 lieux choisis »…
 */
export function visitCountText(count) {
  const range = `${VISIT_LIMITS.min} à ${VISIT_LIMITS.max}`;
  if (count <= 0) return `Aucun lieu choisi (${range})`;
  if (count < VISIT_LIMITS.min) return `${count} lieu choisi : encore ${VISIT_LIMITS.min - count} au moins`;
  if (count >= VISIT_LIMITS.max) return `${count} lieux choisis (maximum)`;
  return `${count} lieux choisis`;
}

/**
 * visitPlaces
 * -----------
 * The places listed for a query: the ticked ones first (in the order they
 * were ticked), then the best matches (official or surveyed places first
 * on a tie, then by name),
 * at most `limit` of them.
 *
 * @param {Object[]} places – Every place of the building.
 * @param {string} query – As typed.
 * @param {Object} [options]
 * @param {string[]} [options.selected=[]] – Ids ticked.
 * @param {string|null} [options.exclude] – The start place.
 * @param {number} [options.limit=VISIT_LIST_LIMIT]
 * @returns {{places:Object[], matches:number, more:number}} The places to
 *          list, the places matching the query (ticked ones apart) and how
 *          many of them are not shown.
 */
export function visitPlaces(places, query, { selected = [], exclude = null, limit = VISIT_LIST_LIMIT } = {}) {
  const byId = new Map(places.map((place) => [place.id, place]));
  const ticked = selected.map((id) => byId.get(id)).filter(Boolean);
  const text = normalizeSearch((query || '').trim());
  const matches = [];
  for (const place of places) {
    if (!isVisitable(place) || place.id === exclude || selected.includes(place.id)) continue;
    const relevance = searchScore(place, text);
    if (relevance > 0) matches.push({ place, relevance });
  }
  matches.sort((a, b) => compareMatches(a, b)
    || a.place.name.localeCompare(b.place.name, 'fr', { numeric: true }));
  return {
    places: [...ticked, ...matches.slice(0, limit).map((match) => match.place)],
    matches: matches.length,
    more: Math.max(0, matches.length - limit)
  };
}

export class VisitSheet {
  /** @type {string[]} ids ticked, in order */
  #selected = [];
  /** @type {Object|null} the plan shown */
  #plan = null;
  /** Bumped when the plan being computed no longer matches the choice. */
  #token = 0;
  #busy = false;
  /** @type {Map<string, HTMLInputElement>} the boxes listed, by place id */
  #inputs = new Map();

  /**
   * @param {Object} options
   * @param {Object} options.elements – sheet, backdrop, closeButton, startLine,
   *        search, count, list, returnInput, planButton, status, plan,
   *        startButton; trigger (menu entry), returnFocus (☰).
   * @param {Function} options.places – () → every place of the building.
   * @param {Function} options.start – () → the position ({name, level,
   *        placeId}) or null.
   * @param {Function} options.onPlan – async (ids, {returnToStart,
   *        onProgress}) → planVisit() result.
   * @param {Function} options.onStart – (plan) → the visit begins.
   * @param {Function} [options.levelShort] – level → « RDC », « E2 »…
   * @param {number} [options.walkingSpeed=1.2] – m/s, for the minutes.
   * @param {HTMLElement[]} [options.inertWhileOpen] – Disabled while open.
   * @param {Document} [options.document=document]
   */
  constructor({
    elements, places, start, onPlan, onStart, levelShort = (level) => String(level), walkingSpeed = 1.2,
    inertWhileOpen = [], document: doc = globalThis.document
  }) {
    this.elements = elements;
    this.places = places;
    this.start = start;
    this.onPlan = onPlan;
    this.onStart = onStart;
    this.levelShort = levelShort;
    this.walkingSpeed = walkingSpeed;
    this.inertWhileOpen = inertWhileOpen;
    this.document = doc;
    this.#bind();
  }

  /** @returns {boolean} */
  get isOpen() {
    return this.elements.sheet.classList.contains('is-open');
  }

  /** @returns {string[]} The ids ticked, in order. */
  get selected() {
    return [...this.#selected];
  }

  /** @returns {Object|null} The plan shown (planVisit() result, found). */
  get plan() {
    return this.#plan;
  }

  open() {
    const { sheet, backdrop, trigger, search } = this.elements;
    this.#invalidate();
    // The start may have changed since the last time: it is never a stop
    const here = this.#startPlaceId();
    if (here && this.#selected.includes(here)) this.#selected = this.#selected.filter((id) => id !== here);
    this.render();
    for (const element of this.inertWhileOpen) element.inert = true;
    sheet.inert = false;
    if (backdrop) backdrop.classList.add('is-open');
    sheet.classList.add('is-open');
    sheet.setAttribute('aria-hidden', 'false');
    if (trigger) trigger.setAttribute('aria-expanded', 'true');
    setTimeout(() => { if (this.isOpen) search.focus(); }, 150);
  }

  close() {
    const { sheet, backdrop, trigger, returnFocus } = this.elements;
    if (!this.isOpen) return;
    for (const element of this.inertWhileOpen) element.inert = false;
    sheet.inert = true;
    if (backdrop) backdrop.classList.remove('is-open');
    sheet.classList.remove('is-open');
    sheet.setAttribute('aria-hidden', 'true');
    if (trigger) trigger.setAttribute('aria-expanded', 'false');
    if (returnFocus) returnFocus.focus();
  }

  /**
   * toggle
   * ------
   * @param {string} placeId
   * @param {boolean} on – Ticked or not.
   * @returns {boolean} True when the choice changed.
   */
  toggle(placeId, on) {
    const has = this.#selected.includes(placeId);
    if (on === has) return false;
    if (on && this.#selected.length >= VISIT_LIMITS.max) return false;
    this.#selected = on ? [...this.#selected, placeId] : this.#selected.filter((id) => id !== placeId);
    this.#invalidate();
    // The list keeps its order while the boxes are ticked (the focus stays)
    this.#refreshInputs();
    this.#sync();
    return true;
  }

  /** The start, the list, the count and the buttons. */
  render() {
    const { startLine, returnInput } = this.elements;
    const position = this.start();
    if (startLine) {
      startLine.textContent = position
        ? `Départ : ${position.name} (${this.levelShort(position.level)})`
        : 'Départ inconnu : scannez d’abord le QR code le plus proche';
    }
    const canReturn = Boolean(position && position.placeId);
    returnInput.disabled = !canReturn;
    if (!canReturn) returnInput.checked = false;
    this.#renderList();
    this.#sync();
  }

  /**
   * computePlan
   * -----------
   * « Calculer l’ordre »: the walks between the places ticked, then the
   * shortest order. A choice changed meanwhile drops the result.
   *
   * @returns {Promise<Object|null>} The plan shown, or null.
   */
  async computePlan() {
    const ids = this.selected;
    if (ids.length < VISIT_LIMITS.min || this.#busy || !this.start()) return null;
    const token = ++this.#token;
    this.#busy = true;
    this.#sync();
    this.#setStatus('Calcul de l’ordre…');
    let plan;
    let running = true;
    try {
      plan = await this.onPlan(ids, {
        returnToStart: Boolean(this.elements.returnInput.checked),
        // Only while this computation runs: never over its result
        onProgress: (done, total) => {
          if (running && token === this.#token) this.#setStatus(`Calcul de l’ordre… ${done}/${total} trajets mesurés`);
        }
      });
    } catch (error) {
      console.warn('[visit] plan failed:', error);
      plan = { found: false, reason: 'Le calcul a échoué : réessayez' };
    } finally {
      running = false;
      this.#busy = false;
    }
    if (token !== this.#token) {
      this.#sync();
      return null;
    }
    // « Revenir au départ » may have been switched during the search
    if (plan && plan.found) plan = reorderVisit(plan, { returnToStart: Boolean(this.elements.returnInput.checked) });
    this.#show(plan);
    return this.#plan;
  }

  /** « Démarrer la visite ». */
  startVisit() {
    if (!this.#plan) return;
    const plan = this.#plan;
    this.close();
    this.onStart(plan);
  }

  // ----- private ------------------------------------------------------------

  #bind() {
    const { sheet, backdrop, closeButton, search, returnInput, planButton, startButton } = this.elements;
    closeButton.addEventListener('click', () => this.close());
    if (backdrop) backdrop.addEventListener('click', () => this.close());
    // Escape closes the sheet only (not the route card under it as well)
    sheet.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      this.close();
    });
    search.addEventListener('input', () => this.#renderList());
    returnInput.addEventListener('change', () => {
      if (this.#plan) this.#show(reorderVisit(this.#plan, { returnToStart: Boolean(returnInput.checked) }));
    });
    planButton.addEventListener('click', () => { this.computePlan(); });
    startButton.addEventListener('click', () => this.startVisit());
  }

  /** @returns {string|null} The start place, never a stop. */
  #startPlaceId() {
    const position = this.start();
    return position && position.placeId ? position.placeId : null;
  }

  /** The choice changed: the plan shown (or being computed) is dropped. */
  #invalidate() {
    this.#token++;
    this.#plan = null;
    const { plan, startButton } = this.elements;
    plan.replaceChildren();
    plan.hidden = true;
    startButton.hidden = true;
    this.#setStatus('');
  }

  #renderList() {
    const { list, search } = this.elements;
    const doc = this.document;
    const { places, matches, more } = visitPlaces(this.places(), search.value, { selected: this.#selected, exclude: this.#startPlaceId() });
    this.#inputs = new Map();
    const items = places.map((place) => {
      const item = doc.createElement('li');
      item.className = 'visit-item';
      const label = doc.createElement('label');
      const input = doc.createElement('input');
      input.type = 'checkbox';
      input.value = place.id;
      this.#inputs.set(place.id, input);
      input.addEventListener('change', () => {
        if (!this.toggle(place.id, input.checked)) input.checked = this.#selected.includes(place.id);
      });
      const name = doc.createElement('span');
      name.className = 'visit-item-name';
      name.textContent = place.name;
      const detail = doc.createElement('small');
      detail.textContent = [place.code && place.code !== place.name ? place.code : '', this.levelShort(place.level)].filter(Boolean).join(' · ');
      label.append(input, name, detail);
      item.append(label);
      return item;
    });
    if (!matches && search.value.trim()) items.push(this.#note('Aucun autre lieu ne correspond à la recherche.'));
    else if (more) items.push(this.#note(`… et ${more} autre${more > 1 ? 's' : ''} : précisez la recherche`));
    list.replaceChildren(...items);
    this.#refreshInputs();
  }

  /** Ticked or not; the others disabled once VISIT_LIMITS.max are ticked. */
  #refreshInputs() {
    const full = this.#selected.length >= VISIT_LIMITS.max;
    for (const [id, input] of this.#inputs) {
      input.checked = this.#selected.includes(id);
      input.disabled = full && !input.checked;
    }
  }

  #note(text) {
    const item = this.document.createElement('li');
    item.className = 'visit-note';
    item.textContent = text;
    return item;
  }

  /** The count and the buttons. */
  #sync() {
    const { count, planButton } = this.elements;
    const chosen = this.#selected.length;
    count.textContent = visitCountText(chosen);
    planButton.disabled = this.#busy || chosen < VISIT_LIMITS.min || !this.start();
  }

  #setStatus(text) {
    const { status } = this.elements;
    status.textContent = text;
    status.hidden = !text;
  }

  /** The order found, the minutes of each walk, or why there is none. */
  #show(plan) {
    const { plan: list, startButton } = this.elements;
    this.#sync();
    if (!plan || !plan.found) {
      this.#plan = null;
      list.replaceChildren();
      list.hidden = true;
      startButton.hidden = true;
      this.#setStatus(`⚠️ ${plan && plan.reason ? plan.reason : 'Aucun ordre trouvé'}`);
      return;
    }
    this.#plan = plan;
    const doc = this.document;
    const minutes = (cost) => `≈ ${visitMinutes(cost, this.walkingSpeed)} min`;
    const items = plan.stops.map((place, i) => {
      const item = doc.createElement('li');
      item.className = 'visit-stop';
      const name = doc.createElement('span');
      name.textContent = place.name;
      const detail = doc.createElement('small');
      detail.textContent = `${this.levelShort(place.level)} · ${minutes(plan.legs[i])}`;
      item.append(name, detail);
      return item;
    });
    if (plan.returnToStart && plan.start) {
      const item = doc.createElement('li');
      item.className = 'visit-stop is-back';
      const name = doc.createElement('span');
      name.textContent = `↩ ${plan.start.name}`;
      const detail = doc.createElement('small');
      detail.textContent = `retour · ${minutes(plan.legs[plan.legs.length - 1])}`;
      item.append(name, detail);
      items.push(item);
    }
    list.replaceChildren(...items);
    list.hidden = false;
    startButton.hidden = false;
    const count = plan.stops.length;
    this.#setStatus(`Ordre le plus court : ${minutes(plan.total)} de marche pour ${count} lieux${plan.returnToStart ? ', retour compris' : ''}`);
  }
}
