/**
 * ==========================================================================
 * Module       : tests/ui-dialogs.test.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-13
 * Modified     : 2026-12-16
 * Version      : 5.0.0
 * Description  : Node tests of the dialogs and controls split from app.mjs
 *                (fake DOM of tests/fake-dom.mjs, real SUP'COM building):
 *                - ui/focus-trap.mjs: Tab stays in the open dialog;
 *                - ui/menu.mjs: the ☰ menu and its arrow keys, hidden
 *                  entries skipped;
 *                - ui/history-controls.mjs: « Annuler » / « Rétablir » and
 *                  Ctrl+Z / Ctrl+Y over the CommandHistory;
 *                - ui/destination-sheet.mjs: search reset on reopening (bug
 *                  of v4.7.1), choice by click and keyboard, start picker,
 *                  swipe-down;
 *                - ui/scan-overlay.mjs: one plaque timer per opening (leak
 *                  of v4.7.1), plaque confirmation, camera errors, photos;
 *                - ui/survey-panel.mjs: room names (an erased name gives back
 *                  the plan's name at once), undo, passages, export.
 * ==========================================================================
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeDocument, fire, keyEvent, withGlobals, MemoryStorage, flush } from './fake-dom.mjs';
import { loadTestBuilding } from './helpers.mjs';
import { focusableItems, trapFocus } from '../ui/focus-trap.mjs';
import { AppMenu, nextMenuIndex } from '../ui/menu.mjs';
import { HistoryControls, historyButtonState } from '../ui/history-controls.mjs';
import { Command, CommandHistory } from '../core/commands.mjs';
import { DestinationSheet, startGroups, SWIPE_CLOSE_PX } from '../ui/destination-sheet.mjs';
import { comparePlaces } from '../app/navigation-service.mjs';
import {
  ScanOverlay, PlaqueConfirmation, PLAQUE_TEXT, PLAQUE_EVERY_MS, PLAQUE_CONFIRM_MS, NO_FRAMES_AFTER_MS
} from '../ui/scan-overlay.mjs';
import { describeCameraError } from '../sensors/qr-scanner.mjs';
import { SurveyPanel, SURVEY_HELP, roomDetails, applySurveyNames } from '../ui/survey-panel.mjs';
import { SurveyStore } from '../core/survey-store.mjs';

/** Shared by the read-only tests (the survey tests load their own copy). */
const buildingMap = loadTestBuilding();

// ===========================================================================
// Focus trap
// ===========================================================================

test('trapFocus: Tab and Maj+Tab loop inside the dialog; disabled, hidden and inert elements are skipped', () => {
  const doc = new FakeDocument();
  const dialog = doc.createElement('section');
  const close = doc.createElement('button');
  const disabled = doc.createElement('button');
  disabled.disabled = true;
  const hiddenLink = doc.createElement('a');
  hiddenLink.setAttribute('href', '#aide');
  hiddenLink.hidden = true;
  const search = doc.createElement('input');
  const inertBox = doc.createElement('div');
  inertBox.inert = true;
  inertBox.appendChild(doc.createElement('button'));
  const item = doc.createElement('article');
  item.setAttribute('tabindex', '0');
  const skipped = doc.createElement('div');
  skipped.setAttribute('tabindex', '-1');
  dialog.append(close, disabled, hiddenLink, search, inertBox, item, skipped);
  const outside = doc.createElement('button');
  doc.body.append(dialog, outside);

  assert.deepEqual(focusableItems(dialog), [close, search, item]);

  item.focus();
  let event = keyEvent('Tab');
  trapFocus(event, dialog, doc);
  assert.equal(doc.activeElement, close, 'Tab on the last element: back to the first');
  assert.equal(event.defaultPrevented, true);

  event = keyEvent('Tab', { shiftKey: true });
  trapFocus(event, dialog, doc);
  assert.equal(doc.activeElement, item, 'Maj+Tab on the first element: to the last');

  search.focus();
  event = keyEvent('Tab');
  trapFocus(event, dialog, doc);
  assert.equal(event.defaultPrevented, false, 'in the middle, the browser moves the focus');
  assert.equal(doc.activeElement, search);

  outside.focus();
  event = keyEvent('Tab', { shiftKey: true });
  trapFocus(event, dialog, doc);
  assert.equal(doc.activeElement, item, 'focus outside the dialog: brought back in');

  event = keyEvent('Enter');
  trapFocus(event, dialog, doc);
  assert.equal(event.defaultPrevented, false, 'other keys are left alone');

  event = keyEvent('Tab');
  trapFocus(event, doc.createElement('div'), doc);
  assert.equal(event.defaultPrevented, true, 'nothing to focus: the focus does not leave');
});

// ===========================================================================
// Menu
// ===========================================================================

test('nextMenuIndex: ↓ ↑ wrap around, Début / Fin go to the ends, other keys do nothing', () => {
  assert.equal(nextMenuIndex('ArrowDown', -1, 3), 0);
  assert.equal(nextMenuIndex('ArrowUp', -1, 3), 2);
  assert.equal(nextMenuIndex('ArrowDown', 1, 3), 2);
  assert.equal(nextMenuIndex('ArrowDown', 2, 3), 0);
  assert.equal(nextMenuIndex('ArrowUp', 0, 3), 2);
  assert.equal(nextMenuIndex('Home', 2, 3), 0);
  assert.equal(nextMenuIndex('End', 0, 3), 2);
  assert.equal(nextMenuIndex('Tab', 0, 3), null);
  assert.equal(nextMenuIndex('ArrowDown', 0, 0), null, 'empty menu');
});

test('AppMenu: ☰ opens it with the focus on the first entry; arrows, Début, Fin; Échap, a choice or a click outside close it', () => {
  const doc = new FakeDocument();
  const wrap = doc.createElement('div', { className: 'menu-wrap' });
  const button = doc.createElement('button');
  const menu = doc.createElement('div');
  menu.hidden = true;
  const items = ['btn-access', 'btn-gps', 'btn-survey'].map((id) => doc.createElement('button', { id, className: 'menu-item' }));
  menu.append(...items);
  wrap.append(button, menu);
  const outside = doc.createElement('main');
  doc.body.append(wrap, outside);
  const appMenu = new AppMenu({ button, menu, document: doc });
  assert.deepEqual(appMenu.items, items);

  fire(button, 'click');
  assert.equal(appMenu.isOpen, true);
  assert.equal(button.getAttribute('aria-expanded'), 'true');
  assert.equal(doc.activeElement, items[0]);

  const down = fire(items[0], 'keydown', { key: 'ArrowDown' });
  assert.equal(doc.activeElement, items[1]);
  assert.equal(down.defaultPrevented, true, 'the page does not scroll');
  fire(items[1], 'keydown', { key: 'End' });
  assert.equal(doc.activeElement, items[2]);
  fire(items[2], 'keydown', { key: 'ArrowDown' });
  assert.equal(doc.activeElement, items[0], 'wraps to the first entry');
  fire(items[0], 'keydown', { key: 'ArrowUp' });
  assert.equal(doc.activeElement, items[2]);
  fire(items[2], 'keydown', { key: 'Home' });
  assert.equal(doc.activeElement, items[0]);
  assert.equal(fire(items[0], 'keydown', { key: 'a' }).defaultPrevented, false);

  fire(items[0], 'keydown', { key: 'Escape' });
  assert.equal(appMenu.isOpen, false);
  assert.equal(button.getAttribute('aria-expanded'), 'false');
  assert.equal(doc.activeElement, button, 'Échap: focus back on ☰');

  fire(button, 'click');
  fire(menu, 'click');
  assert.equal(appMenu.isOpen, true, 'a click in the menu but not on an entry keeps it open');
  fire(items[1], 'click');
  assert.equal(appMenu.isOpen, false, 'a choice closes it');
  fire(button, 'click');
  fire(button, 'click');
  assert.equal(appMenu.isOpen, false, '☰ again closes it');
  fire(button, 'click');
  fire(outside, 'click');
  assert.equal(appMenu.isOpen, false, 'a click outside closes it');
  const focused = doc.activeElement;
  fire(doc, 'keydown', { key: 'Escape' });
  assert.equal(doc.activeElement, focused, 'Échap with the menu closed changes nothing');
  assert.equal(appMenu.isOpen, false);
});

test('AppMenu: a hidden entry (« Installer l’application » before the offer) is never focused; shown, it joins the arrows', () => {
  const doc = new FakeDocument();
  const wrap = doc.createElement('div', { className: 'menu-wrap' });
  const button = doc.createElement('button');
  const menu = doc.createElement('div');
  menu.hidden = true;
  const install = doc.createElement('button', { id: 'btn-install', className: 'menu-item' });
  install.hidden = true;
  const items = ['btn-visit', 'btn-access'].map((id) => doc.createElement('button', { id, className: 'menu-item' }));
  menu.append(install, ...items);
  wrap.append(button, menu);
  doc.body.append(wrap);
  const appMenu = new AppMenu({ button, menu, document: doc });
  assert.deepEqual(appMenu.items, items, 'the hidden entry is not listed');

  fire(button, 'click');
  assert.equal(doc.activeElement, items[0], 'the first entry shown gets the focus');
  fire(items[0], 'keydown', { key: 'ArrowUp' });
  assert.equal(doc.activeElement, items[1], 'wraps past the hidden entry');
  fire(items[1], 'keydown', { key: 'Home' });
  assert.equal(doc.activeElement, items[0]);

  install.hidden = false;
  assert.deepEqual(appMenu.items, [install, ...items]);
  fire(items[0], 'keydown', { key: 'Home' });
  assert.equal(doc.activeElement, install, 'shown: reached by the arrows');
});

// ===========================================================================
// Undo / redo buttons
// ===========================================================================

/** A command that counts its runs. */
class StepCommand extends Command {
  constructor(counter, label) {
    super(label);
    this.counter = counter;
  }

  execute() {
    this.counter.value++;
    return true;
  }

  undo() {
    this.counter.value--;
  }
}

test('historyButtonState: each button shows only when it can act and names the choice', () => {
  assert.deepEqual(historyButtonState({ canUndo: false, canRedo: false, undoLabel: null, redoLabel: null }), {
    undo: { hidden: true, label: 'Annuler' },
    redo: { hidden: true, label: 'Rétablir' },
    groupHidden: true
  });
  const state = historyButtonState({ canUndo: true, canRedo: true, undoLabel: 'Départ : Accueil', redoLabel: 'Destination : Local B2-05' });
  assert.deepEqual(state.undo, { hidden: false, label: 'Annuler : Départ : Accueil' });
  assert.deepEqual(state.redo, { hidden: false, label: 'Rétablir : Destination : Local B2-05' });
  assert.equal(state.groupHidden, false);
});

test('HistoryControls: buttons follow the history; Ctrl+Z / Ctrl+Y / ⌘Z / Ctrl+Maj+Z step through it, never in a text field', () => {
  const doc = new FakeDocument();
  const { group, undoButton, redoButton } = doc.build({ group: 'div', undoButton: 'button', redoButton: 'button' });
  group.append(undoButton, redoButton);
  const search = doc.createElement('input');
  doc.body.append(group, search);
  const history = new CommandHistory();
  const done = [];
  let shortcutsAllowed = true;
  const controls = new HistoryControls({
    history,
    elements: { group, undoButton, redoButton },
    onDone: (action, command) => done.push(`${action}:${command.label}`),
    canUseShortcuts: () => shortcutsAllowed,
    document: doc
  });
  assert.equal(group.hidden, true, 'nothing to undo: no buttons');
  assert.equal(undoButton.hidden, true);
  assert.equal(redoButton.hidden, true);

  const counter = { value: 0 };
  history.execute(new StepCommand(counter, 'Destination : Local B2-05'));
  assert.equal(group.hidden, false);
  assert.equal(undoButton.hidden, false);
  assert.equal(undoButton.getAttribute('aria-label'), 'Annuler : Destination : Local B2-05');
  assert.equal(undoButton.title, 'Annuler : Destination : Local B2-05 (Ctrl+Z)');
  assert.equal(redoButton.hidden, true);

  fire(undoButton, 'click');
  assert.equal(counter.value, 0);
  assert.equal(undoButton.hidden, true);
  assert.equal(redoButton.hidden, false);
  assert.equal(redoButton.title, 'Rétablir : Destination : Local B2-05 (Ctrl+Y)');

  const redoKey = fire(doc, 'keydown', { key: 'y', ctrlKey: true });
  assert.equal(redoKey.defaultPrevented, true, 'the browser does not act on the keys');
  assert.equal(counter.value, 1);

  fire(search, 'keydown', { key: 'z', ctrlKey: true });
  assert.equal(counter.value, 1, 'Ctrl+Z in the search field undoes typing, not the route');

  shortcutsAllowed = false;
  const blocked = fire(doc, 'keydown', { key: 'z', ctrlKey: true });
  assert.equal(counter.value, 1, 'not while the guidance or a dialog has the keys');
  assert.equal(blocked.defaultPrevented, false);

  shortcutsAllowed = true;
  fire(doc, 'keydown', { key: 'Z', metaKey: true });
  assert.equal(counter.value, 0, '⌘Z on a Mac');
  fire(doc, 'keydown', { key: 'z', ctrlKey: true, shiftKey: true });
  assert.equal(counter.value, 1, 'Ctrl+Maj+Z redoes');
  fire(doc, 'keydown', { key: 'z', ctrlKey: true, altKey: true });
  assert.equal(counter.value, 1, 'Ctrl+Alt+Z is another shortcut (AltGr)');

  const label = 'Destination : Local B2-05';
  assert.deepEqual(done, [`undo:${label}`, `redo:${label}`, `undo:${label}`, `redo:${label}`]);
  assert.equal(controls.step('redo'), null, 'nothing to redo');
  assert.equal(done.length, 4, 'no message when nothing happened');

  history.clear();
  assert.equal(group.hidden, true, 'history cleared: buttons gone');
});

// ===========================================================================
// Destination sheet
// ===========================================================================

test('startGroups: main places first, then one group per floor', () => {
  const places = [
    { id: 'ACCUEIL', name: 'Accueil', level: 0, official: true },
    { id: 'A0-01', name: 'Local A0-01', level: 0 },
    { id: 'B2-05', name: 'Salle des profs', level: 2, surveyed: true },
    { id: 'B2-06', name: 'Local B2-06', level: 2 }
  ];
  const groups = startGroups(places, (level) => `Niveau ${level}`);
  assert.deepEqual(groups.map((group) => [group.label, group.places.map((place) => place.id)]), [
    ['Lieux principaux', ['ACCUEIL', 'B2-05']],
    ['Niveau 0', ['A0-01']],
    ['Niveau 2', ['B2-06']]
  ]);
  assert.deepEqual(startGroups([], String), []);
});

/** The sheet of index.html on the fake document, with a navigation stand-in. */
function sheetSetup(doc, navigationOverrides = {}) {
  const elements = doc.build({
    sheet: 'section', backdrop: 'div', handle: 'div', closeButton: 'button', trigger: 'button', searchInput: 'input',
    list: 'div', loading: 'p', empty: 'p', filters: 'div', startSelect: 'select'
  });
  elements.list.appendChild(elements.empty);
  const placeholder = doc.createElement('option');
  placeholder.textContent = 'Choisir mon départ…';
  elements.startSelect.appendChild(placeholder);
  elements.sheet.append(elements.handle, elements.closeButton, elements.searchInput, elements.filters, elements.list, elements.startSelect);
  const main = doc.createElement('main');
  doc.body.append(main, elements.sheet, elements.backdrop, elements.trigger);
  const navigation = {
    ready: true,
    buildingMap,
    destinationId: null,
    position: null,
    cachedDistances: () => null,
    blockName: (block) => `Bloc ${block}`,
    sortedPlaces: () => buildingMap.getPlaces().sort(comparePlaces),
    levelName: (level) => buildingMap.levelName(level),
    levelShort: (level) => buildingMap.levelShort(level),
    ...navigationOverrides
  };
  const chosen = { destinations: [], starts: [] };
  const sheet = new DestinationSheet({
    elements,
    inertWhileOpen: [main],
    navigation,
    onSelect: (id) => chosen.destinations.push(id),
    onStartChange: (id) => chosen.starts.push(id)
  });
  const items = () => elements.list.querySelectorAll('.destination-item');
  return { elements, main, navigation, chosen, sheet, items };
}

test('DestinationSheet: a reopened sheet starts on an empty search, not on the hidden previous one (v4.7.1)', async () => {
  const doc = new FakeDocument();
  await withGlobals({ document: doc, localStorage: new MemoryStorage() }, () => {
    const { elements, main, sheet, items } = sheetSetup(doc);
    const total = buildingMap.getPlaces().length;

    sheet.open();
    assert.equal(sheet.isOpen, true);
    assert.equal(main.inert, true, 'the page behind is inert');
    assert.equal(elements.sheet.inert, false);
    assert.equal(elements.sheet.getAttribute('aria-hidden'), 'false');
    assert.equal(elements.trigger.getAttribute('aria-expanded'), 'true');
    assert.equal(doc.activeElement, elements.searchInput, 'typing can start at once');
    assert.equal(items().length, total);

    elements.searchInput.value = 'amphi';
    fire(elements.searchInput, 'input');
    const found = items().length;
    assert.ok(found > 0 && found < total, `${found} amphis`);

    sheet.close();
    assert.equal(sheet.isOpen, false);
    assert.equal(main.inert, false);
    assert.equal(elements.sheet.inert, true);
    assert.equal(elements.trigger.getAttribute('aria-expanded'), 'false');

    sheet.open();
    assert.equal(elements.searchInput.value, '');
    assert.equal(items().length, total, 'the list matches the empty field');
    assert.equal(elements.empty.style.display, 'none');
  });
});

test('DestinationSheet: click, Entrée and the keyboard choose; distances and the start are shown; Échap closes', async () => {
  const doc = new FakeDocument();
  await withGlobals({ document: doc, localStorage: new MemoryStorage() }, () => {
    const { elements, navigation, chosen, sheet, items } = sheetSetup(doc);
    const item = (id) => items().find((element) => element.dataset.destinationId === id);
    sheet.open();

    const first = items()[0];
    fire(first.children[1], 'click'); // on the name, inside the item
    assert.deepEqual(chosen.destinations, [first.dataset.destinationId]);

    fire(item('C0-04'), 'keydown', { key: 'Enter' });
    assert.equal(chosen.destinations.at(-1), 'C0-04');

    elements.searchInput.value = 'b2-05';
    fire(elements.searchInput, 'input');
    fire(elements.searchInput, 'keydown', { key: 'Enter' });
    assert.equal(chosen.destinations.at(-1), 'B2-05', 'Entrée in the field: the best match');

    navigation.position = { placeId: 'C0-04' };
    navigation.cachedDistances = () => new Map([['B2-05', 98.4], ['C0-04', 0]]);
    elements.searchInput.value = '';
    fire(elements.searchInput, 'input');
    sheet.renderList();
    assert.equal(item('B2-05').querySelector('.dest-distance').textContent, '98 m');
    assert.equal(item('C0-04').querySelector('.dest-distance').textContent, 'Départ');

    fire(elements.searchInput, 'keydown', { key: 'Escape' });
    assert.equal(sheet.isOpen, false);
    sheet.openOnStart();
    assert.equal(sheet.isOpen, true);
    assert.equal(doc.activeElement, elements.startSelect, '« Choisir mon départ »: the focus on the start picker');
    fire(elements.closeButton, 'click');
    assert.equal(sheet.isOpen, false);
    sheet.open();
    fire(elements.backdrop, 'click');
    assert.equal(sheet.isOpen, false, 'a tap on the backdrop closes');
  });
});

test('DestinationSheet: the start picker groups every place and follows the current start; swipe-down closes on a phone', async () => {
  const doc = new FakeDocument();
  await withGlobals({ document: doc, localStorage: new MemoryStorage() }, () => {
    const { elements, navigation, chosen, sheet } = sheetSetup(doc);
    const select = elements.startSelect;
    navigation.position = { placeId: 'B2-05' };
    sheet.renderStartOptions();
    assert.equal(select.children[0].textContent, 'Choisir mon départ…', 'the placeholder stays first');
    const groups = select.children.slice(1);
    assert.equal(groups[0].label, 'Lieux principaux');
    assert.deepEqual(groups.slice(1).map((group) => group.label), buildingMap.levels.map((level) => buildingMap.levelName(level)));
    const options = groups.flatMap((group) => group.children);
    assert.equal(options.length, buildingMap.getPlaces().length);
    assert.equal(options.find((option) => option.value === 'B2-05').textContent, `${buildingMap.getPlace('B2-05').name} — ${buildingMap.levelShort(2)}`);
    assert.equal(select.value, 'B2-05', 'the current start is selected');

    navigation.position = { level: 0, x: 3, y: 4, placeId: null };
    sheet.syncStart();
    assert.equal(select.value, '', 'a point of the plan is no place');

    select.value = 'C0-04';
    fire(select, 'change');
    select.value = '';
    fire(select, 'change');
    assert.deepEqual(chosen.starts, ['C0-04'], 'the placeholder is no start');

    sheet.open();
    const swipe = (from, to, end = 'touchend') => {
      fire(elements.handle, 'touchstart', { touches: [{ clientY: from }] });
      fire(elements.handle, 'touchmove', { touches: [{ clientY: to }] });
      const transform = elements.sheet.style.transform;
      fire(elements.handle, end);
      return transform;
    };
    assert.equal(swipe(100, 100 + SWIPE_CLOSE_PX), `translateY(${SWIPE_CLOSE_PX}px)`, 'the sheet follows the finger');
    assert.equal(sheet.isOpen, true, `${SWIPE_CLOSE_PX} px is not enough`);
    assert.equal(elements.sheet.style.transform, '', 'it slides back');
    assert.equal(swipe(100, 50), '', 'an upward move does not lift it');
    assert.equal(swipe(100, 400, 'touchcancel'), 'translateY(200px)', '200 px at most');
    assert.equal(sheet.isOpen, true, 'a cancelled touch never closes');
    swipe(100, 400);
    assert.equal(sheet.isOpen, false);
  });
});

test('DestinationSheet: nothing opens or renders before the building is ready', async () => {
  const doc = new FakeDocument();
  await withGlobals({ document: doc, localStorage: new MemoryStorage() }, () => {
    const { elements, sheet, items } = sheetSetup(doc, { ready: false });
    sheet.open();
    sheet.renderList();
    sheet.renderStartOptions();
    assert.equal(sheet.isOpen, false);
    assert.equal(items().length, 0);
    assert.equal(elements.startSelect.children.length, 1);
  });
});

// ===========================================================================
// Scan screen
// ===========================================================================

test('PlaqueConfirmation: the same room read twice within 6 s, nothing else', () => {
  const confirmation = new PlaqueConfirmation();
  assert.equal(confirmation.windowMs, PLAQUE_CONFIRM_MS);
  assert.equal(confirmation.offer({ placeId: 'A2-05' }, 0), false, 'one reading can be wrong');
  assert.equal(confirmation.offer({ placeId: 'A2-05' }, PLAQUE_CONFIRM_MS - 1), true);
  assert.equal(confirmation.offer({ placeId: 'A2-05' }, 7000), false, 'a confirmation starts again from zero');
  assert.equal(confirmation.offer({ placeId: 'A2-05' }, 7000 + PLAQUE_CONFIRM_MS), false, 'too late');
  assert.equal(confirmation.offer({ placeId: 'A2-06' }, 13001), false, 'another room');
  assert.equal(confirmation.offer({ placeId: 'A2-05' }, 13002), false);
  confirmation.reset();
  assert.equal(confirmation.candidate, null);
});

/** The scan screen with a scripted camera and plaque reader. */
function scanSetup({ now = () => 0 } = {}) {
  const doc = new FakeDocument();
  const elements = doc.build({
    overlay: 'section', video: 'video', canvas: 'canvas', closeButton: 'button', retryButton: 'button',
    pickStartButton: 'button', fileInput: 'input', error: 'div', errorTitle: 'h3', errorText: 'p', plaque: 'p', trigger: 'button'
  });
  Object.assign(elements.video, { readyState: 0, videoWidth: 0 });
  elements.error.hidden = true;
  const page = doc.createElement('main');
  doc.body.append(page, elements.overlay, elements.trigger);
  const scanner = {
    starts: 0,
    stops: 0,
    /** Behaviour of the next start() calls (default: the camera opens). */
    next: [],
    start() {
      this.starts++;
      const behaviour = this.next.shift();
      return behaviour ? behaviour() : Promise.resolve();
    },
    stop() { this.stops++; },
    scanImage: async () => null
  };
  const readiness = [];
  const plaqueReader = {
    lines: null,
    ready: (onStatus) => new Promise((resolve, reject) => readiness.push({ resolve, reject, onStatus })),
    readVideo: async () => plaqueReader.lines,
    findInImage: async () => null
  };
  const events = { plaques: [], codes: [], cancels: 0, cancelReasons: [], pickStarts: 0, toasts: [] };
  const scan = new ScanOverlay({
    elements,
    inertWhileOpen: [page],
    scanner,
    plaqueReader,
    matchPlaque: (lines) => (lines && lines.includes('A2-05') ? { placeId: 'A2-05', read: 'A2-05' } : null),
    onPlaque: (match) => events.plaques.push(match.placeId),
    onImageCode: (value) => events.codes.push(value),
    onCancel: (reason) => { events.cancels++; events.cancelReasons.push(reason); },
    onPickStart: () => events.pickStarts++,
    toast: (text) => events.toasts.push(text),
    now
  });
  return { doc, elements, page, scanner, plaqueReader, readiness, events, scan };
}

test('ScanOverlay: a plaque reader ready after the screen closed starts no timer; the next opening reads plaques (v4.7.1 leak)', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  try {
    const { doc, elements, page, scanner, readiness, events, scan } = scanSetup();
    const opening = scan.open();
    assert.equal(scan.isOpen, true);
    assert.equal(page.inert, true);
    assert.equal(elements.overlay.inert, false);
    assert.equal(elements.overlay.getAttribute('aria-hidden'), 'false');
    assert.equal(elements.trigger.getAttribute('aria-expanded'), 'true');
    assert.equal(doc.activeElement, elements.closeButton);
    await opening;
    assert.equal(scanner.starts, 1);
    assert.equal(readiness.length, 1, 'the plaque reader is loading');
    assert.equal(elements.plaque.textContent, PLAQUE_TEXT.LOADING);
    readiness[0].onStatus('Lecteur de plaques… 40 %');
    assert.equal(elements.plaque.textContent, 'Lecteur de plaques… 40 %');

    fire(elements.closeButton, 'click');
    assert.equal(scan.isOpen, false);
    assert.equal(events.cancels, 1, '✕ is a cancel');
    assert.deepEqual(events.cancelReasons, ['close']);
    assert.equal(page.inert, false);
    assert.equal(elements.overlay.inert, true);
    assert.equal(elements.trigger.getAttribute('aria-expanded'), 'false');
    assert.equal(doc.activeElement, elements.trigger, 'focus back on « Scanner »');
    assert.equal(scanner.stops, 1);

    readiness[0].resolve();
    await flush();
    assert.equal(scan.isReadingPlaques, false, 'the late reader of the closed screen starts nothing');

    await scan.open();
    readiness[1].resolve();
    await flush();
    assert.equal(scan.isReadingPlaques, true);
    assert.equal(elements.plaque.textContent, PLAQUE_TEXT.READY);
    scan.close();
    assert.equal(scan.isReadingPlaques, false);
    assert.equal(events.cancels, 1, 'closed by the app (a code was read): not a cancel');

    t.mock.method(console, 'warn', () => {});
    await scan.open();
    readiness[2].reject(new Error('offline'));
    await flush();
    assert.equal(elements.plaque.textContent, PLAQUE_TEXT.UNAVAILABLE);
    assert.equal(scan.isReadingPlaques, false);
    scan.close();
  } finally {
    t.mock.timers.reset();
  }
});

test('ScanOverlay: a door plaque read twice places the user; one reading only says what was read', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  try {
    let clock = 0;
    const { elements, plaqueReader, readiness, events, scan } = scanSetup({ now: () => clock });
    await scan.open();
    readiness[0].resolve();
    await flush();

    plaqueReader.lines = ['SUP’COM', 'A2-05'];
    t.mock.timers.tick(PLAQUE_EVERY_MS);
    await flush();
    assert.deepEqual(events.plaques, []);
    assert.equal(elements.plaque.textContent, PLAQUE_TEXT.seen('A2-05'));

    clock = PLAQUE_EVERY_MS;
    t.mock.timers.tick(PLAQUE_EVERY_MS);
    await flush();
    assert.deepEqual(events.plaques, ['A2-05']);

    plaqueReader.lines = ['illisible'];
    t.mock.timers.tick(PLAQUE_EVERY_MS);
    await flush();
    assert.deepEqual(events.plaques, ['A2-05'], 'an unreadable frame changes nothing');
    scan.close();
  } finally {
    t.mock.timers.reset();
  }
});

test('ScanOverlay: camera errors are explained on the screen; Réessayer, no image after 4 s, a late failure, Choisir mon départ', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  t.mock.method(console, 'warn', () => {});
  try {
    const denied = Object.assign(new Error('denied'), { name: 'NotAllowedError' });
    const { elements, scanner, events, scan } = scanSetup();
    scanner.next.push(() => Promise.reject(denied));
    await scan.open();
    assert.equal(elements.error.hidden, false);
    assert.equal(elements.errorTitle.textContent, describeCameraError('NotAllowedError').title);
    assert.equal(elements.errorText.textContent, describeCameraError('NotAllowedError').text);
    assert.ok(elements.overlay.classList.contains('has-camera-error'));

    fire(elements.retryButton, 'click');
    await flush();
    assert.equal(scanner.stops, 1);
    assert.equal(scanner.starts, 2);
    assert.equal(elements.error.hidden, true, 'the camera opened');
    t.mock.timers.tick(NO_FRAMES_AFTER_MS);
    assert.equal(elements.error.hidden, false, 'but it sends no image');
    assert.equal(elements.errorTitle.textContent, describeCameraError('NoFrames').title);

    // A camera that sends images is not reported
    Object.assign(elements.video, { readyState: 4, videoWidth: 640 });
    fire(elements.retryButton, 'click');
    await flush();
    t.mock.timers.tick(NO_FRAMES_AFTER_MS);
    assert.equal(elements.error.hidden, true);

    fire(elements.pickStartButton, 'click');
    assert.equal(scan.isOpen, false);
    assert.equal(events.cancels, 1);
    assert.deepEqual(events.cancelReasons, ['pick-start'], 'the app keeps a waiting « Sortie de secours » for the start chosen');
    assert.equal(events.pickStarts, 1);

    // The camera fails after the screen was closed: nothing is shown
    let failLate;
    scanner.next.push(() => new Promise((resolve, reject) => { failLate = reject; }));
    const opening = scan.open();
    scan.close();
    failLate(denied);
    await opening;
    assert.equal(elements.error.hidden, true);
    assert.equal(elements.overlay.classList.contains('has-camera-error'), false);
  } finally {
    t.mock.timers.reset();
  }
});

test('ScanOverlay: a photo gives its QR code, else a door plaque, else says that nothing was readable', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { elements, scanner, plaqueReader, events, scan } = scanSetup();
  const photo = { name: 'porte.jpg' };

  scanner.scanImage = async () => 'IW1:ACCUEIL';
  await scan.readImage(photo);
  assert.deepEqual(events.codes, ['IW1:ACCUEIL']);
  assert.equal(events.toasts[0], 'Lecture de l’image…');

  scanner.scanImage = async () => null;
  plaqueReader.findInImage = async (file, match) => match(['Salle', 'A2-05']);
  await scan.readImage(photo);
  assert.deepEqual(events.plaques, ['A2-05'], 'no QR code: the plaque on the photo');

  plaqueReader.findInImage = async () => null;
  await scan.readImage(photo);
  assert.equal(events.toasts.at(-1), 'Aucun QR code ni plaque de porte lisible dans cette image');

  scanner.scanImage = async () => { throw new Error('decode'); };
  await scan.readImage(photo);
  assert.equal(events.toasts.at(-1), 'Impossible de lire cette image');

  scanner.scanImage = async () => 'IW1:B2-05';
  elements.fileInput.files = [photo];
  elements.fileInput.value = 'C:\\fakepath\\porte.jpg';
  fire(elements.fileInput, 'change');
  await flush();
  assert.equal(events.codes.at(-1), 'IW1:B2-05');
  assert.equal(elements.fileInput.value, '', 'emptied: the same photo can be chosen again');
});

// ===========================================================================
// Survey panel
// ===========================================================================

test('roomDetails and applySurveyNames: help line of a room, names of this device applied to the plan', () => {
  const names = { blockName: (block) => `Bloc ${block}`, levelName: (level) => (level ? `Étage ${level}` : 'Rez-de-chaussée') };
  assert.equal(roomDetails({ id: 'C0-04', code: 'C0-04', block: 'C', level: 0, area: 24 }, names), 'C0-04 · Bloc C · Rez-de-chaussée · 24 m²');
  assert.equal(roomDetails({ id: 'X-1', block: 'A', level: 1 }, names), 'X-1 · Bloc A · Étage 1', 'no area: not shown');
  const renamed = [];
  applySurveyNames({ renamePlace: (code, name) => renamed.push([code, name]) }, { names: { 'A1-07': 'Labo réseaux', 'B2-05': 'Salle des profs' } });
  assert.deepEqual(renamed, [['A1-07', 'Labo réseaux'], ['B2-05', 'Salle des profs']]);
});

/** The survey panel on its own copy of the building (names are changed). */
function surveySetup() {
  const doc = new FakeDocument();
  const elements = doc.build({
    toggle: 'button', panel: 'section', help: 'p', nameInput: 'input', saveButton: 'button',
    passageButton: 'button', undoButton: 'button', exportButton: 'button', count: 'span'
  });
  elements.panel.hidden = true;
  const building = loadTestBuilding();
  const room = building.getPlace('C0-04');
  const survey = new SurveyStore({ storage: new MemoryStorage() });
  const navigation = {
    buildingMap: building,
    placeAt: (level, x) => (level === room.level && x === 1 ? room : null),
    blockName: (block) => `Bloc ${block}`,
    levelName: (level) => building.levelName(level)
  };
  const log = { toasts: [], namesChanged: 0, hints: 0, focused: [] };
  const panel = new SurveyPanel({
    elements,
    survey,
    navigation,
    toast: (text) => log.toasts.push(text),
    onNamesChanged: () => log.namesChanged++,
    onHintChange: () => log.hints++,
    focusPlace: (place) => log.focused.push(place.id)
  });
  return { doc, elements, building, room, survey, navigation, panel, log };
}

test('SurveyPanel: name a room, erase the name (the plan’s name is back at once), undo both', () => {
  const { doc, elements, building, room, survey, navigation, panel, log } = surveySetup();
  const planName = room.name;
  const code = room.code;

  fire(elements.toggle, 'click');
  assert.equal(panel.active, true);
  assert.equal(elements.toggle.getAttribute('aria-pressed'), 'true');
  assert.equal(elements.panel.hidden, false);
  assert.equal(elements.help.textContent, SURVEY_HELP.DEFAULT);
  assert.equal(elements.nameInput.disabled, true);
  assert.equal(elements.count.textContent, '0');
  assert.equal(log.hints, 1);

  panel.pick(room.level, 99, 99);
  assert.equal(elements.help.textContent, SURVEY_HELP.NO_ROOM);

  panel.pick(room.level, 1, 1);
  assert.equal(panel.selection, room);
  assert.equal(elements.nameInput.disabled, false);
  assert.equal(elements.saveButton.disabled, false);
  assert.equal(elements.nameInput.value, '', 'a generic plan name (« Local … ») is not proposed');
  assert.equal(elements.help.textContent, roomDetails(room, navigation));
  assert.equal(doc.activeElement, elements.nameInput);
  assert.deepEqual(log.focused, [room.id]);

  elements.nameInput.value = '  Salle de réunion  ';
  fire(elements.nameInput, 'keydown', { key: 'Enter' });
  assert.equal(building.getPlace(code).name, 'Salle de réunion');
  assert.deepEqual(survey.names, { [code]: 'Salle de réunion' });
  assert.equal(elements.count.textContent, '1');
  assert.equal(log.toasts.at(-1), `Salle ${code} : « Salle de réunion » enregistrée`);

  panel.pick(room.level, 1, 1);
  assert.equal(elements.nameInput.value, 'Salle de réunion', 'the saved name is proposed');
  elements.nameInput.value = '   ';
  fire(elements.saveButton, 'click');
  assert.equal(building.getPlace(code).name, planName, 'the plan’s name is back now, not after a reload');
  assert.equal(Boolean(building.getPlace(code).surveyed), false);
  assert.deepEqual(survey.names, {});
  assert.equal(log.toasts.at(-1), `Nom de ${code} effacé`);
  assert.equal(log.namesChanged, 2, 'the lists are redrawn after each save');

  fire(elements.undoButton, 'click');
  assert.equal(building.getPlace(code).name, 'Salle de réunion', 'undo: the erased name comes back');
  assert.equal(log.toasts.at(-1), 'Dernière saisie annulée');
  fire(elements.undoButton, 'click');
  assert.equal(building.getPlace(code).name, planName);
  assert.equal(elements.count.textContent, '0');
  fire(elements.undoButton, 'click');
  assert.equal(log.toasts.at(-1), 'Rien à annuler');
  assert.equal(log.namesChanged, 4, 'nothing redrawn when nothing was undone');

  panel.setActive(false);
  panel.save();
  assert.equal(log.namesChanged, 4, 'survey mode off: no room selected, nothing saved');
  assert.equal(elements.nameInput.disabled, true);
});

test('SurveyPanel: a missing doorway takes two taps on one floor; the export needs entries; turning off resets the tools', () => {
  const { elements, survey, panel, log } = surveySetup();
  panel.setActive(true);
  fire(elements.passageButton, 'click');
  assert.equal(panel.passageMode, true);
  assert.equal(elements.help.textContent, SURVEY_HELP.PASSAGE);

  panel.pick(1, 10, 20);
  assert.equal(panel.passageStarted, true);
  assert.equal(elements.help.textContent, SURVEY_HELP.PASSAGE_SECOND);
  panel.pick(2, 11, 20);
  assert.equal(log.toasts.at(-1), 'Les deux points du passage doivent être au même étage');
  assert.equal(survey.passages.length, 0);
  assert.equal(panel.passageStarted, true, 'the first side is kept');
  panel.pick(1, 11, 20);
  assert.equal(survey.passages.length, 1);
  assert.deepEqual([survey.passages[0].level, survey.passages[0].from, survey.passages[0].to], [1, [10, 20], [11, 20]]);
  assert.equal(panel.passageStarted, false);
  assert.equal(elements.help.textContent, SURVEY_HELP.PASSAGE_SAVED);
  assert.equal(elements.count.textContent, '1');

  let downloads = 0;
  survey.download = () => downloads++;
  fire(elements.exportButton, 'click');
  assert.equal(downloads, 1);
  assert.match(log.toasts.at(-1), /^corrections\.json exporté/);
  survey.undo();
  fire(elements.exportButton, 'click');
  assert.equal(downloads, 1);
  assert.equal(log.toasts.at(-1), 'Aucune saisie à exporter');

  fire(elements.toggle, 'click');
  assert.equal(panel.active, false);
  assert.equal(elements.panel.hidden, true);
  assert.equal(panel.passageMode, false, 'the passage tool is off at the next opening');
  assert.equal(panel.passageStarted, false);
});
