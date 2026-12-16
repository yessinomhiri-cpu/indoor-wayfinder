/**
 * ==========================================================================
 * Module       : ui/search-results.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-11-28
 * Modified     : 2026-12-16
 * Version      : 5.0.0 (the ranking moved to core/search-rank.mjs, shared with the visit sheet: codes typed without their dash, every word of a query, spelling slips; each matched word highlighted)
 * Description  : Results of the search panel:
 *                  - type filters (Tout, Amphis, Salles, Labos, Bureaux,
 *                    Services, Accès) from the room types;
 *                  - ranking by core/search-rank.mjs: exact name or code
 *                    (« b205 » for « B2-05 »), start of the code, of the
 *                    name, of a word, every word of the query, anywhere,
 *                    written as it sounds or with a slip (« amfi »,
 *                    « khaldon »), letters in order; then official
 *                    places, then walking distance;
 *                  - without a query: recent destinations, main places, then
 *                    every floor; with a query: best matches first, the
 *                    matched part of each name highlighted;
 *                  - keyboard: ↑ ↓ to move, Entrée to choose.
 * ==========================================================================
 */

import { roomTypeOf, ROOM_TYPE_LABEL } from '../core/room-types.mjs';
import { normalizeSearch, searchScore, matchRanges, compareMatches } from '../core/search-rank.mjs';

const FILTERS = [
  ['all', 'Tout'],
  ['amphi', 'Amphis'],
  ['classroom', 'Salles'],
  ['lab', 'Labos'],
  ['office', 'Bureaux'],
  ['service', 'Services'],
  ['access', 'Accès']
];

const ICONS = {
  amphi: '🎓', classroom: '🏫', meeting: '🗣️', lab: '🖥️', office: '💼', library: '📚',
  cafeteria: '☕', storage: '📦', sanitary: '🚻', service: '🏛️', stairs: '🪜', lift: '🛗', entrance: '🚪'
};

const RECENT_KEY = 'iw.recent';
const MAX_RECENT = 5;

/** Category of a place for the filters and the icon. */
function categoryOf(place, profileTypes) {
  if (place.kind === 'stairs' || place.kind === 'lift') return { filter: 'access', icon: place.kind, label: place.kind === 'lift' ? 'Ascenseur' : 'Escalier' };
  if (place.kind === 'amphi') return { filter: 'amphi', icon: 'amphi', label: 'Amphithéâtre' };
  if (place.kind === 'place') {
    const entrance = /entr[ée]e/i.test(place.name);
    return { filter: entrance ? 'access' : 'service', icon: entrance ? 'entrance' : 'service', label: entrance ? 'Entrée' : 'Service' };
  }
  const type = roomTypeOf(place, profileTypes);
  const filter = type === 'meeting' ? 'classroom' : ['library', 'cafeteria', 'sanitary', 'storage'].includes(type) ? 'service' : type;
  return { filter, icon: type, label: ROOM_TYPE_LABEL[type] || 'Salle' };
}

/**
 * highlight
 * ---------
 * Wraps the matched parts of the name in <mark> (matchRanges(): the query
 * itself, or the start of each word the query's words begin).
 *
 * @param {HTMLElement} element
 * @param {string} text – The name.
 * @param {string} query – Normalised.
 * @param {Document} [doc]
 */
export function highlight(element, text, query, doc = globalThis.document) {
  const ranges = matchRanges(text, query);
  if (!ranges.length) { element.textContent = text; return; }
  const parts = [];
  let last = 0;
  for (const [start, end] of ranges) {
    if (start > last) parts.push(text.slice(last, start));
    const mark = doc.createElement('mark');
    mark.textContent = text.slice(start, end);
    parts.push(mark);
    last = end;
  }
  if (last < text.length) parts.push(text.slice(last));
  element.append(...parts);
}

export class SearchResults {
  /**
   * @param {Object} options
   * @param {HTMLElement} options.list – #destination-list-scroll
   * @param {HTMLElement} options.filters – #search-filters
   * @param {HTMLElement} options.empty – "no result" message
   * @param {Function} options.getBuilding – () → BuildingMap
   * @param {Function} options.describe – (place) → { distance, isStart, level, wing }
   * @param {Function} options.getSelectedId – () → current destination id
   */
  constructor({ list, filters, empty, getBuilding, describe, getSelectedId }) {
    this.list = list;
    this.filtersElement = filters;
    this.empty = empty;
    this.getBuilding = getBuilding;
    this.describe = describe;
    this.getSelectedId = getSelectedId;
    this.filter = 'all';
    this.query = '';
    this.active = -1;
    this.#renderFilters();
  }

  /** Remembers a chosen destination (shown first next time). */
  static remember(id) {
    try {
      const recent = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]').filter((r) => r !== id);
      recent.unshift(id);
      localStorage.setItem(RECENT_KEY, JSON.stringify(recent.slice(0, MAX_RECENT)));
    } catch { /* private mode */ }
  }

  #recent() {
    try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); } catch { return []; }
  }

  setQuery(query) {
    this.query = normalizeSearch(query.trim());
    this.active = -1;
    this.render();
  }

  #renderFilters() {
    this.filtersElement.replaceChildren(...FILTERS.map(([key, label]) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'filter-chip';
      chip.textContent = label;
      chip.setAttribute('aria-pressed', String(key === this.filter));
      chip.addEventListener('click', () => {
        this.filter = key;
        this.filtersElement.querySelectorAll('.filter-chip').forEach((c) => c.setAttribute('aria-pressed', String(c === chip)));
        this.active = -1;
        this.render();
      });
      return chip;
    }));
  }

  render() {
    const map = this.getBuilding();
    this.list.querySelectorAll('.destination-item, .result-group-title').forEach((node) => node.remove());
    if (!map) return;
    const profileTypes = (map.profile && map.profile.roomTypes) || {};
    const query = this.query;
    const entries = [];
    for (const place of map.getPlaces()) {
      const category = categoryOf(place, profileTypes);
      if (this.filter !== 'all' && category.filter !== this.filter) continue;
      const relevance = searchScore(place, query);
      if (!relevance) continue;
      entries.push({ place, category, relevance, info: this.describe(place) });
    }
    const byRank = (a, b) => compareMatches(a, b)
      || (a.info.distance ?? 1e9) - (b.info.distance ?? 1e9)
      || a.place.level - b.place.level
      || String(a.place.code || a.place.name).localeCompare(String(b.place.code || b.place.name), 'fr', { numeric: true });
    entries.sort(byRank);

    const groups = [];
    if (query) {
      groups.push(['Résultats', entries.slice(0, 80)]);
    } else {
      const recentIds = this.#recent();
      const recent = recentIds.map((id) => entries.find((e) => e.place.id === id)).filter(Boolean);
      if (recent.length && this.filter === 'all') groups.push(['Récents', recent]);
      const main = entries.filter((e) => (e.place.official || e.place.surveyed) && !recent.includes(e));
      if (main.length) groups.push(['Lieux principaux', main]);
      for (const level of map.levels) {
        const items = entries.filter((e) => e.place.level === level && !main.includes(e) && !recent.includes(e));
        if (items.length) groups.push([map.levelName(level), items]);
      }
    }

    const fragment = document.createDocumentFragment();
    let count = 0;
    for (const [title, items] of groups) {
      const heading = document.createElement('div');
      heading.className = 'result-group-title';
      heading.textContent = title;
      fragment.append(heading);
      for (const entry of items) {
        fragment.append(this.#item(entry, map, query));
        count++;
      }
    }
    this.list.insertBefore(fragment, this.empty);
    this.empty.style.display = count ? 'none' : 'block';
  }

  #item({ place, category, info }, map, query) {
    const item = document.createElement('article');
    item.className = 'destination-item';
    item.setAttribute('role', 'option');
    item.setAttribute('tabindex', '0');
    item.setAttribute('aria-selected', String(this.getSelectedId() === place.id));
    item.dataset.destinationId = place.id;

    const icon = document.createElement('div');
    icon.className = 'dest-icon-badge';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = ICONS[category.icon] || '📍';

    const details = document.createElement('div');
    details.className = 'dest-details';
    const name = document.createElement('div');
    name.className = 'dest-name';
    highlight(name, place.name, query);
    const description = document.createElement('div');
    description.className = 'dest-description';
    description.textContent = [category.label, info.wing, place.code && place.code !== place.id ? place.code : null, place.area ? `${place.area} m²` : null]
      .filter(Boolean).join(' · ');
    details.append(name, description);

    const meta = document.createElement('div');
    meta.className = 'dest-meta';
    const tag = document.createElement('span');
    tag.className = 'dest-tag';
    tag.textContent = map.levelShort(place.level);
    const distance = document.createElement('span');
    distance.className = 'dest-distance';
    distance.textContent = info.isStart ? 'Départ' : info.distance !== undefined && info.distance !== null ? `${Math.round(info.distance)} m` : '';
    meta.append(tag, distance);
    item.append(icon, details, meta);
    return item;
  }

  /** ↑ ↓ from the search field; returns the id to choose on Entrée. */
  handleKey(event) {
    const items = [...this.list.querySelectorAll('.destination-item')];
    if (!items.length) return null;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      this.active = Math.max(0, Math.min(items.length - 1, this.active + (event.key === 'ArrowDown' ? 1 : -1)));
      items.forEach((item, i) => item.classList.toggle('is-active', i === this.active));
      items[this.active].scrollIntoView({ block: 'nearest' });
      return null;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      return items[Math.max(0, this.active)].dataset.destinationId;
    }
    return null;
  }
}
