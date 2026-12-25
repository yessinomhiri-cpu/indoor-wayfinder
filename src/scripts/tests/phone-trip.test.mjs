/**
 * ==========================================================================
 * Module       : tests/phone-trip.test.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-25
 * Modified     : 2026-12-25
 * Version      : 5.1.0
 * Description  : Node tests of the trip chosen on the linked phone:
 *                - link/phone-trip.mjs: what the PC tells of its trip, with
 *                  the real building and routes; the choices waiting on
 *                  the phone, the answer, the next trip after an arrival;
 *                - ui/phone-trip-panel.mjs and ui/place-picker.mjs on the
 *                  fake DOM: the two fields, the list with the PC's
 *                  search, the start then the destination in one go, the
 *                  phone's « retour », a choice made before the PC
 *                  answers, a plan that loads at the second try;
 *                - app/fresh-page.mjs: the modules of the version before
 *                  replaced once, never in a loop.
 * ==========================================================================
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTestBuilding } from './helpers.mjs';
import { FakeDocument, MemoryStorage, fire, flush, withGlobals } from './fake-dom.mjs';
import { Router } from '../core/router.mjs';
import { NavigationService } from '../app/navigation-service.mjs';
import { TripChoice, TRIP_FIELD, tripFacts } from '../link/phone-trip.mjs';
import { isWellFormed } from '../link/phone-link.mjs';
import { PhoneTripPanel, PLAN_RETRY_MS } from '../ui/phone-trip-panel.mjs';
import { replaceOldFiles } from '../app/fresh-page.mjs';

const { START, DESTINATION } = TRIP_FIELD;
const buildingMap = loadTestBuilding();
const place = (id) => {
  const found = buildingMap.getPlace(id);
  return { id: found.id, name: found.name, levelName: buildingMap.levelName(found.level) };
};
const ACCUEIL = place('ACCUEIL');
const OFFICE = place('B2-05');

// ---------------------------------------------------------------------------
// link/phone-trip.mjs
// ---------------------------------------------------------------------------

test('tripFacts: what the PC tells, from no choice to a route', () => {
  const navigation = new NavigationService({ buildingMap, router: new Router(buildingMap) });
  assert.deepEqual(tripFacts(navigation), { start: null, destination: null, route: null, reason: '' });
  navigation.setPlace('ACCUEIL');
  assert.deepEqual(tripFacts(navigation), { start: ACCUEIL, destination: null, route: null, reason: '' });
  navigation.selectDestination('B2-05');
  const facts = tripFacts(navigation);
  assert.deepEqual(facts.destination, OFFICE);
  assert.equal(facts.route.text, navigation.summary().text, 'the words of the route card');
  assert.equal(facts.route.floors, 2);
  assert.ok(facts.route.distance > 50);
  assert.ok(isWellFormed({ t: 'trip-ok', id: 1, ...facts }), 'accepted by the link');

  // The same place twice: nothing to walk, and why
  navigation.setPlace('B2-05');
  assert.equal(tripFacts(navigation).route, null);
  assert.equal(tripFacts(navigation).reason, 'Vous êtes déjà sur place.');
  // A point of the plan (AR, GPS): a name, no code
  navigation.setPosition({ level: 0, x: buildingMap.getPlace('ACCUEIL').x, y: buildingMap.getPlace('ACCUEIL').y, name: 'Couloir (RDC)' });
  assert.equal(tripFacts(navigation).start.id, null);
  assert.equal(tripFacts(navigation).start.name, 'Couloir (RDC)');
});

test('TripChoice: a choice shows at once and waits; both choices travel until the PC has answered', () => {
  const choice = new TripChoice();
  assert.equal(choice.missing, START);
  assert.equal(choice.message(), null);
  assert.deepEqual(choice.choose(START, ACCUEIL), { t: 'trip', start: 'ACCUEIL' });
  assert.equal(choice.start.name, ACCUEIL.name);
  assert.equal(choice.waiting, true);
  assert.equal(choice.missing, DESTINATION);
  // The first message may have been lost: the second one carries both
  assert.deepEqual(choice.choose(DESTINATION, OFFICE), { t: 'trip', start: 'ACCUEIL', destination: 'B2-05' });
  assert.equal(choice.text, 'Envoi au PC…');
  assert.equal(choice.complete, false, 'not before the PC has a route');

  choice.confirm({ start: ACCUEIL, destination: OFFICE, route: { text: '107 m · ≈ 2 min', distance: 107, floors: 2 }, reason: '' });
  assert.equal(choice.waiting, false);
  assert.equal(choice.complete, true);
  assert.equal(choice.text, '107 m · ≈ 2 min — itinéraire affiché sur le PC ✓');
  assert.equal(choice.message(), null);

  choice.confirm({ start: ACCUEIL, destination: OFFICE, route: null, reason: 'Local B2-05 est fermé' });
  assert.equal(choice.complete, false);
  assert.equal(choice.text, 'Local B2-05 est fermé');
});

test('TripChoice: a change on the PC shows under a choice still waiting; a PC of before v5.1', () => {
  const choice = new TripChoice();
  choice.choose(DESTINATION, OFFICE);
  choice.update({ start: ACCUEIL, destination: null, route: null });
  assert.equal(choice.start.name, ACCUEIL.name, 'the PC\'s start');
  assert.equal(choice.destination.id, 'B2-05', 'and the choice made here');
  assert.deepEqual(choice.message(), { t: 'trip', destination: 'B2-05' });

  const old = new TripChoice();
  old.update({ start: { name: 'Accueil' }, destination: { name: 'Bureau' } }); // no `route` in its `ready`
  assert.equal(old.complete, true, 'it only links a phone to a trip that has a route');
  assert.equal(old.text, 'itinéraire affiché sur le PC ✓');
});

test('TripChoice: arrived, the next trip leaves from there, with the next destination only', () => {
  const choice = new TripChoice();
  choice.confirm({ start: ACCUEIL, destination: OFFICE, route: { text: 'x' }, reason: '' });
  assert.equal(choice.startFrom(choice.destination), true);
  assert.equal(choice.start.id, 'B2-05');
  assert.equal(choice.destination, null);
  assert.equal(choice.missing, DESTINATION);
  assert.equal(choice.message(), null, 'nothing to send yet');
  assert.deepEqual(choice.choose(DESTINATION, ACCUEIL), { t: 'trip', start: 'B2-05', destination: 'ACCUEIL' });
  assert.equal(choice.startFrom({ name: 'Couloir', id: null }), false);
});

// ---------------------------------------------------------------------------
// ui/phone-trip-panel.mjs, ui/place-picker.mjs
// ---------------------------------------------------------------------------

/** history + popstate of the browser (back() is not immediate there either). */
class FakeWindow extends EventTarget {
  constructor() {
    super();
    const entries = [null];
    const win = this;
    this.entries = entries;
    this.history = {
      get state() { return entries.at(-1); },
      pushState(state) { entries.push(state); },
      back() { queueMicrotask(() => win.back()); }
    };
  }
  /** The phone's « retour ». */
  back() {
    this.entries.pop();
    this.dispatchEvent(new Event('popstate'));
  }
}

/** The phone page's fields and list, on a building given by loadPlan. */
function tripPanel({ loadPlan = async () => buildingMap } = {}) {
  const doc = new FakeDocument();
  const make = (tag) => {
    const element = doc.createElement(tag);
    doc.body.append(element);
    return element;
  };
  const list = make('div');
  const empty = doc.createElement('p');
  list.append(empty);
  const panelElement = make('section');
  panelElement.hidden = true;
  const elements = {
    startButton: make('button'),
    startName: make('strong'),
    destinationButton: make('button'),
    destinationName: make('strong'),
    route: make('p'),
    picker: {
      page: make('main'),
      panel: panelElement,
      title: make('h2'),
      closeButton: make('button'),
      searchInput: make('input'),
      filters: make('div'),
      list,
      empty
    }
  };
  const win = new FakeWindow();
  const sent = [];
  const panel = new PhoneTripPanel({ elements, loadPlan, onChoose: (message) => sent.push(message), window: win });
  const names = () => list.querySelectorAll('.destination-item').map((item) => item.dataset.destinationId);
  const tap = (id) => fire(list.querySelectorAll('.destination-item').find((item) => item.dataset.destinationId === id), 'click');
  return { doc, elements, panel, sent, win, names, tap, run: (body) => withGlobals({ document: doc, localStorage: new MemoryStorage() }, body) };
}

test('phone: the start, then the destination, in one go; the PC gets both; its answer gives the route', async () => {
  const page = tripPanel();
  await page.run(async () => {
    const { panel, elements, sent, win, tap } = page;
    assert.equal(elements.startButton.disabled, true);
    assert.equal(elements.startName.textContent, 'Chargement du plan…');
    await panel.load();
    assert.equal(elements.startButton.disabled, false);
    assert.equal(elements.startName.textContent, 'Choisir mon départ');
    panel.link({ start: null, destination: null, route: null, reason: '' });

    fire(elements.startButton, 'click');
    assert.equal(elements.picker.panel.hidden, false);
    assert.equal(elements.picker.title.textContent, 'Où êtes-vous ?');
    assert.equal(elements.picker.page.inert, true);
    tap('ACCUEIL');
    assert.deepEqual(sent, [{ t: 'trip', start: 'ACCUEIL' }]);
    assert.equal(elements.picker.panel.hidden, false, 'the list goes on');
    assert.equal(elements.picker.title.textContent, 'Où allez-vous ?');
    await flush();
    assert.equal(elements.picker.panel.hidden, false, 'no « retour » left behind');

    // The PC's search: a code typed without its dash
    elements.picker.searchInput.value = 'b205';
    fire(elements.picker.searchInput, 'input');
    assert.equal(page.names()[0], 'B2-05');
    fire(elements.picker.searchInput, 'keydown', { key: 'Enter' });
    assert.deepEqual(sent.at(-1), { t: 'trip', start: 'ACCUEIL', destination: 'B2-05' });
    assert.equal(elements.picker.panel.hidden, true);
    await flush();
    assert.equal(win.entries.length, 1, 'the list left nothing in the history');
    assert.equal(elements.picker.page.inert, false);
    assert.equal(elements.route.textContent, 'Envoi au PC…');
    assert.equal(panel.complete, false);

    panel.confirm({ start: ACCUEIL, destination: OFFICE, route: { text: '107 m · ≈ 2 min' }, reason: '' });
    assert.equal(panel.complete, true);
    assert.equal(elements.startName.textContent, `${ACCUEIL.name} (Rez-de-chaussée)`);
    assert.match(elements.route.textContent, /^107 m .* sur le PC ✓$/);

    // Changing only the start keeps the destination
    fire(elements.startButton, 'click');
    tap('ESCALIER_B2');
    assert.equal(elements.picker.panel.hidden, true, 'nothing else to choose');
    assert.deepEqual(sent.at(-1), { t: 'trip', start: 'ESCALIER_B2' });
  });
});

test('phone: « retour » closes the list and stays on the page; a second « retour » is the browser\'s', async () => {
  const page = tripPanel();
  await page.run(async () => {
    const { panel, elements, win } = page;
    await panel.load();
    fire(elements.destinationButton, 'click');
    assert.equal(win.entries.length, 2);
    win.back();
    assert.equal(elements.picker.panel.hidden, true);
    assert.equal(win.entries.length, 1);
    fire(elements.destinationButton, 'click');
    fire(elements.picker.closeButton, 'click');
    await flush();
    assert.equal(elements.picker.panel.hidden, true);
    assert.equal(win.entries.length, 1, '« Fermer » takes its mark back too');
  });
});

test('phone: places chosen before the PC answers leave with its « ready »; no answer: sent again when it is heard', async () => {
  const page = tripPanel();
  await page.run(async () => {
    const { panel, elements, sent, tap } = page;
    await panel.load();
    fire(elements.startButton, 'click');
    tap('ACCUEIL');
    tap('B2-05');
    assert.deepEqual(sent, []);
    assert.equal(elements.route.textContent, 'Votre choix part dès que le PC répond.');
    panel.link({ start: null, destination: null, route: null, reason: '' });
    assert.deepEqual(sent, [{ t: 'trip', start: 'ACCUEIL', destination: 'B2-05' }]);

    panel.retry();
    assert.equal(sent.length, 1, 'still being sent: nothing to repeat');
    panel.unanswered();
    assert.match(elements.route.textContent, /^Le PC n’a pas répondu/);
    panel.retry();
    assert.equal(sent.length, 2);
    assert.deepEqual(sent[1], sent[0]);
    panel.unlink();
    fire(elements.startButton, 'click');
    tap('ESCALIER_B2');
    assert.equal(sent.length, 2, 'the PC is gone: the choice waits');
  });
});

test('phone: the plan fails to load, then comes: nothing to do for the user', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const warn = t.mock.method(console, 'warn', () => {});
  let tries = 0;
  const page = tripPanel({ loadPlan: async () => { if (++tries < 3) throw new Error('réseau'); return buildingMap; } });
  await page.run(async () => {
    const { panel, elements } = page;
    const loading = panel.load();
    for (let i = 0; i < 2; i++) {
      for (let k = 0; k < 6; k++) await Promise.resolve();
      assert.match(elements.route.textContent, /nouvel essai/);
      assert.equal(elements.startButton.disabled, true);
      t.mock.timers.tick(PLAN_RETRY_MS);
    }
    await loading;
    assert.equal(tries, 3);
    assert.equal(warn.mock.callCount(), 2);
    assert.equal(elements.startButton.disabled, false);
  });
});

test('phone: arrived, « Où êtes-vous ? » is the destination reached', async () => {
  const page = tripPanel();
  await page.run(async () => {
    const { panel, elements, sent, tap } = page;
    await panel.load();
    panel.link({ start: ACCUEIL, destination: OFFICE, route: { text: '107 m' }, reason: '' });
    assert.deepEqual(sent, []);
    panel.arrived();
    assert.match(elements.startName.textContent, new RegExp(`^${OFFICE.name}`));
    assert.equal(elements.destinationName.textContent, 'Choisir ma destination');
    fire(elements.destinationButton, 'click');
    tap('ACCUEIL');
    assert.deepEqual(sent, [{ t: 'trip', start: 'B2-05', destination: 'ACCUEIL' }]);
  });
});

// ---------------------------------------------------------------------------
// app/fresh-page.mjs
// ---------------------------------------------------------------------------

test('fresh page: the offline copies of an older version are removed and the page loaded again, once', async () => {
  const make = (names) => {
    const kept = new Set(names);
    return { kept, keys: async () => [...kept], delete: async (name) => kept.delete(name) };
  };
  const storage = new MemoryStorage();
  let reloads = 0;
  const reload = () => { reloads++; };
  const caches = make(['indoor-wayfinder-v5.0.0-301', 'indoor-wayfinder-v5.1.0-77', 'other-site']);
  assert.equal(await replaceOldFiles({ page: '5.1.0', running: '5.1.0', caches, storage, reload }), false, 'the same version: nothing');
  assert.equal(await replaceOldFiles({ page: '5.1.0', running: undefined, caches, storage, reload }), true);
  assert.deepEqual([...caches.kept], ['indoor-wayfinder-v5.1.0-77', 'other-site']);
  assert.equal(reloads, 1);
  assert.equal(await replaceOldFiles({ page: '5.1.0', running: undefined, caches: make(['indoor-wayfinder-v5.0.0-301']), storage, reload }), false, 'never a loop');
  assert.equal(reloads, 1);
  // A phone that keeps nothing offline, or without memory: the page as it is
  assert.equal(await replaceOldFiles({ page: '5.1.0', running: '5.0.0', caches: make([]), storage: new MemoryStorage(), reload }), false);
  assert.equal(await replaceOldFiles({ page: '5.1.0', running: '5.0.0', caches: undefined, storage: new MemoryStorage(), reload }), false);
  const blocked = { getItem() { throw new Error('private mode'); }, setItem() {} };
  assert.equal(await replaceOldFiles({ page: '5.1.0', running: '5.0.0', caches: make(['indoor-wayfinder-v5.0.0-1']), storage: blocked, reload }), false);
  assert.equal(reloads, 1);
});
