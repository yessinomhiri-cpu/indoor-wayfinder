/**
 * ==========================================================================
 * Module       : ui/access-panel.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-11-28
 * Modified     : 2026-11-28
 * Version      : 4.0.0
 * Description  : "État du bâtiment" sheet: opening hours (real or simulated
 *                time), the main entrance and the other entrances by wing
 *                (auto / open / closed), lifts and stairs in or out of
 *                service. Every change goes to the AccessControl, which
 *                notifies the router and the 3D views; the state is saved
 *                per building in localStorage.
 * ==========================================================================
 */

import { DOOR_MODE } from '../core/access.mjs';

const MODE_LABELS = [[DOOR_MODE.AUTO, 'Auto'], [DOOR_MODE.OPEN, 'Ouvert'], [DOOR_MODE.CLOSED, 'Fermé']];
const SIMULATED_TIMES = [['', 'Heure réelle'], ['08:00', '08:00'], ['12:30', '12:30'], ['18:45', '18:45'], ['21:00', '21:00'], ['02:00', '02:00']];
const DAY_NAMES = ['dim', 'lun', 'mar', 'mer', 'jeu', 'ven', 'sam'];

let radioGroup = 0;

/** Readable opening days, e.g. "lun–sam". */
function formatDays(days) {
  if (!days || days.length === 7) return 'tous les jours';
  const sorted = [...days].sort((a, b) => a - b);
  const consecutive = sorted.every((day, i) => i === 0 || day === sorted[i - 1] + 1);
  return consecutive ? `${DAY_NAMES[sorted[0]]}–${DAY_NAMES[sorted[sorted.length - 1]]}` : sorted.map((d) => DAY_NAMES[d]).join(', ');
}

export class AccessPanel {
  /**
   * @param {Object} options
   * @param {import('../core/access.mjs').AccessControl} options.access
   * @param {HTMLElement} options.sheet – #access-sheet
   * @param {HTMLElement} options.backdrop – shared sheet backdrop
   * @param {HTMLElement} options.trigger – toolbar button
   * @param {HTMLElement[]} [options.inertWhileOpen] – elements disabled while open
   */
  constructor({ access, sheet, backdrop, trigger, inertWhileOpen = [] }) {
    this.access = access;
    this.sheet = sheet;
    this.backdrop = backdrop;
    this.trigger = trigger;
    this.inertWhileOpen = inertWhileOpen;
    this.content = sheet.querySelector('#access-content');
    this.storageKey = `iw.access.${access.buildingMap.profile.id || 'building'}`;

    this.#restore();
    access.subscribe(() => {
      this.#save();
      if (this.isOpen) this.render();
      this.#updateTrigger();
    });
    trigger.addEventListener('click', () => this.open());
    sheet.querySelector('#btn-close-access').addEventListener('click', () => this.close());
    backdrop.addEventListener('click', () => { if (this.isOpen) this.close(); });
    sheet.addEventListener('keydown', (event) => { if (event.key === 'Escape') this.close(); });
    this.#updateTrigger();
  }

  get isOpen() {
    return this.sheet.classList.contains('is-open');
  }

  open() {
    this.render();
    for (const element of this.inertWhileOpen) element.inert = true;
    this.sheet.inert = false;
    this.backdrop.classList.add('is-open');
    this.sheet.classList.add('is-open');
    this.sheet.setAttribute('aria-hidden', 'false');
    this.trigger.setAttribute('aria-expanded', 'true');
    setTimeout(() => this.sheet.querySelector('input, select, button')?.focus(), 150);
  }

  close() {
    for (const element of this.inertWhileOpen) element.inert = false;
    this.sheet.inert = true;
    this.backdrop.classList.remove('is-open');
    this.sheet.classList.remove('is-open');
    this.sheet.setAttribute('aria-hidden', 'true');
    this.trigger.setAttribute('aria-expanded', 'false');
    this.trigger.focus();
  }

  // ------------------------------------------------------------- rendering

  render() {
    const { access } = this;
    const map = access.buildingMap;
    this.content.replaceChildren(
      this.#hoursSection(),
      this.#entrancesSection(map.doors),
      this.#connectorsSection('Ascenseurs', map.connectors.filter((c) => c.kind === 'lift')),
      this.#connectorsSection('Escaliers', map.connectors.filter((c) => c.kind === 'stairs')),
      this.#resetButton()
    );
  }

  #section(title) {
    const section = document.createElement('section');
    section.className = 'access-section';
    const heading = document.createElement('h3');
    heading.textContent = title;
    section.append(heading);
    return section;
  }

  #row(name, detail, state) {
    const row = document.createElement('div');
    row.className = 'access-row';
    const label = document.createElement('div');
    label.className = 'access-name';
    const dot = document.createElement('span');
    dot.className = `access-dot${state === 'closed' ? ' is-closed' : state === 'mixed' ? ' is-mixed' : ''}`;
    dot.setAttribute('aria-hidden', 'true');
    const text = document.createElement('div');
    text.textContent = name;
    if (detail) {
      const small = document.createElement('small');
      small.textContent = detail;
      text.append(small);
    }
    label.append(dot, text);
    row.append(label);
    return row;
  }

  /** Auto / Ouvert / Fermé radio group. */
  #segmented(label, value, onChange) {
    const group = document.createElement('div');
    group.className = 'segmented';
    group.setAttribute('role', 'radiogroup');
    group.setAttribute('aria-label', label);
    const name = `access-mode-${++radioGroup}`;
    for (const [mode, text] of MODE_LABELS) {
      const option = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = name;
      input.value = mode;
      input.checked = value === mode;
      input.addEventListener('change', () => onChange(mode));
      const span = document.createElement('span');
      span.textContent = text;
      option.append(input, span);
      group.append(option);
    }
    return group;
  }

  #hoursSection() {
    const { access } = this;
    const section = this.#section('Horaires');
    const hours = access.openingHours;
    const open = access.isBuildingOpen();
    const detail = hours ? `${hours.open}–${hours.close} · ${formatDays(hours.days)}` : 'Toujours ouvert';
    const row = this.#row(open ? 'Ouvert maintenant' : 'Fermé maintenant', detail, open ? 'open' : 'closed');
    const select = document.createElement('select');
    select.className = 'access-select';
    select.setAttribute('aria-label', 'Heure utilisée pour les entrées en mode Auto');
    for (const [value, text] of SIMULATED_TIMES) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = text;
      option.selected = (access.simulatedTime || '') === value;
      select.append(option);
    }
    select.addEventListener('change', () => access.setSimulatedTime(select.value || null));
    row.append(select);
    section.append(row);
    return section;
  }

  #entrancesSection(doors) {
    const { access } = this;
    const section = this.#section('Entrées');
    const main = doors.find((door) => door.main);
    if (main) {
      const row = this.#row(main.name, `${main.openings.length} ouverture${main.openings.length > 1 ? 's' : ''}`, access.isDoorOpen(main.id) ? 'open' : 'closed');
      row.append(this.#segmented(main.name, access.doorMode(main.id), (mode) => access.setDoorMode(main.id, mode)));
      section.append(row);
    }
    // Other entrances, grouped by wing
    const byWing = new Map();
    for (const door of doors) {
      if (door.main) continue;
      const wing = access.buildingMap.blocks.find((b) => b.id === door.block)?.name || 'Hall';
      if (!byWing.has(wing)) byWing.set(wing, []);
      byWing.get(wing).push(door);
    }
    for (const [wing, group] of [...byWing].sort(([a], [b]) => a.localeCompare(b))) {
      const modes = new Set(group.map((door) => access.doorMode(door.id)));
      const openCount = group.filter((door) => access.isDoorOpen(door.id)).length;
      const state = openCount === group.length ? 'open' : openCount === 0 ? 'closed' : 'mixed';
      const row = this.#row(`${wing}`, `${group.length} entrées · ${openCount} ouverte${openCount > 1 ? 's' : ''}`, state);
      row.append(this.#segmented(`Entrées ${wing}`, modes.size === 1 ? [...modes][0] : null,
        (mode) => access.setDoorsMode(group.map((door) => door.id), mode)));
      section.append(row);
    }
    return section;
  }

  #connectorsSection(title, connectors) {
    const { access } = this;
    const section = this.#section(title);
    if (!connectors.length) {
      section.hidden = true;
      return section;
    }
    for (const connector of connectors) {
      const available = access.isConnectorAvailable(connector.id);
      const levels = connector.levels.map((level) => access.buildingMap.levelShort(level)).join('–');
      const row = this.#row(connector.name, `${levels} · ${available ? 'en service' : 'hors service'}`, available ? 'open' : 'closed');
      const toggle = document.createElement('input');
      toggle.type = 'checkbox';
      toggle.className = 'access-switch';
      toggle.checked = available;
      toggle.setAttribute('aria-label', `${connector.name} en service`);
      toggle.addEventListener('change', () => access.setConnectorAvailable(connector.id, toggle.checked));
      row.append(toggle);
      section.append(row);
    }
    return section;
  }

  #resetButton() {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'access-reset';
    button.textContent = 'Réinitialiser (horaires du bâtiment)';
    button.addEventListener('click', () => this.access.reset());
    return button;
  }

  /** Toolbar button shows a closure in progress. */
  #updateTrigger() {
    const summary = this.access.summary();
    const closures = summary.closedDoors.length + summary.outOfService.length;
    this.trigger.setAttribute('aria-pressed', String(closures > 0));
    this.trigger.title = closures
      ? `${summary.closedDoors.length} entrée(s) fermée(s), ${summary.outOfService.length} hors service`
      : 'Portes, ascenseurs, escaliers, horaires';
  }

  // ------------------------------------------------------------ persistence

  #save() {
    try { localStorage.setItem(this.storageKey, JSON.stringify(this.access.toJSON())); } catch { /* private mode */ }
  }

  #restore() {
    try {
      const saved = localStorage.getItem(this.storageKey);
      if (saved) this.access.restore(JSON.parse(saved));
    } catch { /* unreadable: keep the defaults */ }
  }
}
