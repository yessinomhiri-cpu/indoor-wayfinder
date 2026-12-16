/**
 * ==========================================================================
 * Module       : tests/visit-sheet.test.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-16
 * Modified     : 2026-12-16
 * Version      : 5.0.0
 * Description  : Node tests (fake DOM) of the screens of the visit of
 *                several places (Sprint 11):
 *                - ui/visit-sheet.mjs: the places listed (ticked first,
 *                  search ranked as in the destination list, no staircase,
 *                  not the start), 2 to 6 ticked, « Calculer l’ordre » with
 *                  its progress, a result dropped when the choice changed
 *                  meanwhile, « Revenir au départ » without a new search,
 *                  « Démarrer la visite », the reasons shown, Escape;
 *                - ui/route-panel.mjs: « Visite 2/3 · » before the name and
 *                  the stops ahead, never on the way out.
 * ==========================================================================
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeDocument, fire, withGlobals, flush } from './fake-dom.mjs';
import { VisitSheet, visitPlaces, visitCountText, VISIT_LIST_LIMIT } from '../ui/visit-sheet.mjs';
import { reorderVisit } from '../core/visit-planner.mjs';
import { RoutePanel } from '../ui/route-panel.mjs';

const PLACES = [
  { id: 'ACCUEIL', name: 'Accueil', level: 0, kind: 'place', official: true },
  { id: 'AMPHI_A', name: 'Amphi Averroès', level: 0, kind: 'amphi', official: true },
  { id: 'B2-05', code: 'B2-05', name: 'Local B2-05', level: 2, kind: 'room' },
  { id: 'B2-06', code: 'B2-06', name: 'Local B2-06', level: 2, kind: 'room' },
  { id: 'BUVETTE', name: 'Buvette', level: 0, kind: 'place', official: true },
  { id: 'ESCALIER_A', name: 'Escalier A', level: 0, kind: 'stairs', official: true },
  { id: 'LABO', name: 'Laboratoire réseaux', level: 1, kind: 'room' },
  { id: 'BIBLIO', name: 'Bibliothèque', level: 1, kind: 'room' },
  { id: 'SALLE_C1', name: 'Salle C1', level: 1, kind: 'room' }
];
const byId = new Map(PLACES.map((place) => [place.id, place]));
const ACCUEIL = { name: 'Accueil', level: 0, placeId: 'ACCUEIL' };
const levelShort = (level) => (level ? `E${level}` : 'RDC');

/**
 * A plan as planVisit() gives it: walking 72 m (1 min at 1.2 m/s) per
 * place of distance in the order chosen, the way back 36 m more.
 */
function fakePlan(ids, { returnToStart = false } = {}) {
  const size = ids.length + 1;
  const cost = Array.from({ length: size }, (_, i) => Array.from({ length: size }, (_, j) => {
    if (i === j) return 0;
    return 72 * Math.abs(i - j) + (j === 0 ? 36 : 0);
  }));
  return reorderVisit({
    found: true,
    start: { id: 'ACCUEIL', name: 'Accueil', level: 0 },
    canReturn: true,
    chosen: ids.map((id) => byId.get(id)),
    cost
  }, { returnToStart });
}

/** A visit sheet on a fake document; `state.position` is the start. */
function createSheet({ onPlan = async (ids, options) => fakePlan(ids, options), onStart = () => {} } = {}) {
  const doc = new FakeDocument();
  const elements = doc.build({
    sheet: 'section', backdrop: 'div', closeButton: 'button', trigger: 'button', returnFocus: 'button', startLine: 'p',
    search: 'input', count: 'p', list: 'ul', returnInput: 'input', planButton: 'button', status: 'p', plan: 'ol',
    startButton: 'button'
  });
  elements.sheet.append(elements.closeButton, elements.startLine, elements.search, elements.count, elements.list,
    elements.returnInput, elements.planButton, elements.status, elements.plan, elements.startButton);
  doc.body.append(elements.sheet, elements.backdrop, elements.trigger, elements.returnFocus);
  const state = { position: ACCUEIL, plans: [], started: [] };
  const sheet = new VisitSheet({
    elements,
    places: () => PLACES,
    start: () => state.position,
    onPlan: (ids, options) => { state.plans.push([ids, options]); return onPlan(ids, options); },
    onStart: (plan) => { state.started.push(plan); onStart(plan); },
    levelShort,
    walkingSpeed: 1.2,
    document: doc
  });
  return { doc, elements, sheet, state };
}

/** The boxes listed, by place id. */
function boxes(elements) {
  return new Map(elements.list.querySelectorAll('input').map((input) => [input.value, input]));
}

/** Ticks or unticks a box as the user does. */
function tick(elements, id, on = true) {
  const input = boxes(elements).get(id);
  input.checked = on;
  fire(input, 'change');
  return input;
}

// ===========================================================================
// The places listed
// ===========================================================================

test('visitPlaces: the ticked places first, then the best matches (official first on a tie); no staircase, not the start', () => {
  const all = visitPlaces(PLACES, '', { exclude: 'ACCUEIL' });
  assert.deepEqual(all.places.map((place) => place.id), ['AMPHI_A', 'BUVETTE', 'BIBLIO', 'LABO', 'B2-05', 'B2-06', 'SALLE_C1']);
  assert.equal(all.matches, 7);
  assert.equal(all.more, 0);
  const ticked = visitPlaces(PLACES, '', { selected: ['B2-06', 'BUVETTE'], exclude: 'ACCUEIL' });
  assert.deepEqual(ticked.places.map((place) => place.id).slice(0, 3), ['B2-06', 'BUVETTE', 'AMPHI_A']);
  assert.equal(ticked.places.length, 7, 'each place once');
  // Search: the room code first, accents ignored, letters of a word
  assert.deepEqual(visitPlaces(PLACES, 'b2-05').places.map((place) => place.id), ['B2-05']);
  assert.deepEqual(visitPlaces(PLACES, 'RESEAUX').places.map((place) => place.id), ['LABO']);
  assert.deepEqual(visitPlaces(PLACES, 'biblio').places.map((place) => place.id), ['BIBLIO']);
  assert.deepEqual(visitPlaces(PLACES, 'escalier').places, [], 'a staircase is not a stop');
  // A ticked place stays listed whatever the search
  assert.deepEqual(visitPlaces(PLACES, 'biblio', { selected: ['B2-05'] }).places.map((place) => place.id), ['B2-05', 'BIBLIO']);
  // At most `limit` matches, the others counted
  const short = visitPlaces(PLACES, '', { limit: 2, selected: ['LABO'] });
  assert.deepEqual(short.places.map((place) => place.id), ['LABO', 'ACCUEIL', 'AMPHI_A']);
  assert.equal(short.matches, 7);
  assert.equal(short.more, 5);
  assert.equal(VISIT_LIST_LIMIT, 30);
  assert.equal(visitCountText(0), 'Aucun lieu choisi (2 à 6)');
  assert.equal(visitCountText(1), '1 lieu choisi : encore 1 au moins');
  assert.equal(visitCountText(3), '3 lieux choisis');
  assert.equal(visitCountText(6), '6 lieux choisis (maximum)');
});

// ===========================================================================
// The sheet
// ===========================================================================

test('VisitSheet: opens on the start and the places; 2 to 6 ticked, the list keeping its order; the others disabled at 6', () => {
  const { elements, sheet } = createSheet();
  sheet.open();
  assert.equal(sheet.isOpen, true);
  assert.equal(elements.sheet.getAttribute('aria-hidden'), 'false');
  assert.equal(elements.trigger.getAttribute('aria-expanded'), 'true');
  assert.equal(elements.startLine.textContent, 'Départ : Accueil (RDC)');
  assert.deepEqual([...boxes(elements).keys()], ['AMPHI_A', 'BUVETTE', 'BIBLIO', 'LABO', 'B2-05', 'B2-06', 'SALLE_C1']);
  assert.equal(elements.list.querySelectorAll('small')[4].textContent, 'B2-05 · E2', 'code and floor');
  assert.equal(elements.count.textContent, 'Aucun lieu choisi (2 à 6)');
  assert.equal(elements.planButton.disabled, true);
  assert.equal(elements.returnInput.disabled, false, 'the start is a place: the way back can be asked');

  tick(elements, 'B2-05');
  assert.equal(elements.planButton.disabled, true, 'one place is not a visit');
  assert.equal(elements.count.textContent, '1 lieu choisi : encore 1 au moins');
  tick(elements, 'AMPHI_A');
  assert.deepEqual(sheet.selected, ['B2-05', 'AMPHI_A']);
  assert.equal(elements.planButton.disabled, false);
  assert.deepEqual([...boxes(elements).keys()][0], 'AMPHI_A', 'the list does not jump while ticking');

  for (const id of ['BUVETTE', 'BIBLIO', 'LABO', 'B2-06']) tick(elements, id);
  assert.equal(elements.count.textContent, '6 lieux choisis (maximum)');
  const seventh = boxes(elements).get('SALLE_C1');
  assert.equal(seventh.disabled, true);
  assert.equal(sheet.toggle('SALLE_C1', true), false, 'never a 7th');
  seventh.checked = true;
  fire(seventh, 'change');
  assert.equal(seventh.checked, false, 'the box comes back unticked');
  tick(elements, 'LABO', false);
  assert.equal(boxes(elements).get('SALLE_C1').disabled, false, 'free again under 6');
  assert.equal(sheet.toggle('LABO', false), false, 'already unticked');

  // The search lists the matches, the ticked places stay at the top
  elements.search.value = 'salle';
  fire(elements.search, 'input');
  assert.deepEqual([...boxes(elements).keys()], ['B2-05', 'AMPHI_A', 'BUVETTE', 'BIBLIO', 'B2-06', 'SALLE_C1']);
  elements.search.value = 'zzz';
  fire(elements.search, 'input');
  assert.deepEqual([...boxes(elements).keys()], ['B2-05', 'AMPHI_A', 'BUVETTE', 'BIBLIO', 'B2-06'], 'the ticked places stay');
  assert.equal(elements.list.querySelector('.visit-note').textContent, 'Aucun autre lieu ne correspond à la recherche.');
  // Many matches: the first ones, the others counted
  elements.search.value = '';
  fire(elements.search, 'input');
  assert.equal(elements.list.querySelector('.visit-note'), null, 'every place fits');
});

test('VisitSheet: « Calculer l’ordre » shows its progress, then the order with the minutes of each walk; « Revenir au départ » reorders without a new search; « Démarrer la visite »', async () => {
  let progress = null;
  const { elements, sheet, state } = createSheet({
    onPlan: async (ids, options) => {
      progress = options.onProgress;
      options.onProgress(2, 3);
      return fakePlan(ids, options);
    }
  });
  sheet.open();
  tick(elements, 'B2-05');
  tick(elements, 'AMPHI_A');
  const planning = sheet.computePlan();
  assert.equal(elements.planButton.disabled, true, 'one computation at a time');
  assert.equal(elements.status.textContent, 'Calcul de l’ordre… 2/3 trajets mesurés');
  const plan = await planning;
  assert.deepEqual(state.plans[0][0], ['B2-05', 'AMPHI_A']);
  assert.equal(state.plans[0][1].returnToStart, false);
  assert.equal(plan, sheet.plan);
  assert.deepEqual(plan.stops.map((place) => place.id), ['B2-05', 'AMPHI_A']);
  assert.equal(elements.plan.hidden, false);
  assert.deepEqual(elements.plan.querySelectorAll('li').map((item) => item.textContent), ['Local B2-05E2 · ≈ 1 min', 'Amphi AverroèsRDC · ≈ 1 min']);
  assert.equal(elements.status.textContent, 'Ordre le plus court : ≈ 2 min de marche pour 2 lieux');
  assert.equal(elements.startButton.hidden, false);
  assert.equal(elements.planButton.disabled, false);
  progress(3, 3);
  assert.equal(elements.status.textContent, 'Ordre le plus court : ≈ 2 min de marche pour 2 lieux', 'a late progress changes nothing');

  // The way back: at once, from the same costs
  elements.returnInput.checked = true;
  fire(elements.returnInput, 'change');
  assert.equal(state.plans.length, 1, 'no new search');
  assert.equal(sheet.plan.returnToStart, true);
  const items = elements.plan.querySelectorAll('li');
  assert.equal(items.length, 3);
  assert.equal(items[2].textContent, '↩ Accueilretour · ≈ 3 min');
  assert.ok(items[2].classList.contains('is-back'));
  assert.match(elements.status.textContent, /, retour compris$/);

  fire(elements.startButton, 'click');
  assert.equal(state.started.length, 1);
  assert.equal(state.started[0].returnToStart, true);
  assert.equal(sheet.isOpen, false);
  assert.equal(elements.returnFocus.ownerDocument.activeElement, elements.returnFocus, 'focus back on ☰');
});

test('VisitSheet: a choice changed during the computation drops its result; the reasons and a failure are shown', async () => {
  let resolve = null;
  const pending = createSheet({ onPlan: (ids) => new Promise((done) => { resolve = () => done(fakePlan(ids)); }) });
  pending.sheet.open();
  tick(pending.elements, 'B2-05');
  tick(pending.elements, 'AMPHI_A');
  const planning = pending.sheet.computePlan();
  tick(pending.elements, 'BUVETTE');
  resolve();
  assert.equal(await planning, null);
  assert.equal(pending.sheet.plan, null);
  assert.equal(pending.elements.plan.hidden, true);
  assert.equal(pending.elements.startButton.hidden, true);
  assert.equal(pending.elements.planButton.disabled, false, 'ready for the new choice');

  // A plan refused: its reason
  const refused = createSheet({ onPlan: async () => ({ found: false, reason: 'Buvette est fermé pour le moment' }) });
  refused.sheet.open();
  tick(refused.elements, 'B2-05');
  tick(refused.elements, 'BUVETTE');
  assert.equal(await refused.sheet.computePlan(), null);
  assert.equal(refused.elements.status.textContent, '⚠️ Buvette est fermé pour le moment');
  assert.equal(refused.elements.startButton.hidden, true);
  fire(refused.elements.startButton, 'click');
  assert.equal(refused.state.started.length, 0, 'nothing to start');

  // A failure: a message, never an exception
  const failing = createSheet({ onPlan: async () => { throw new Error('boom'); } });
  failing.sheet.open();
  tick(failing.elements, 'B2-05');
  tick(failing.elements, 'BUVETTE');
  const warn = console.warn;
  console.warn = () => {};
  try {
    assert.equal(await failing.sheet.computePlan(), null);
  } finally {
    console.warn = warn;
  }
  assert.equal(failing.elements.status.textContent, '⚠️ Le calcul a échoué : réessayez');
  assert.equal(failing.elements.planButton.disabled, false);
});

test('VisitSheet: a start off the places (no way back), no start (nothing to compute), the start never a stop, Escape and ✕', async () => {
  const { doc, elements, sheet, state } = createSheet();
  state.position = { name: 'Point du plan (RDC)', level: 0, placeId: null };
  elements.returnInput.checked = true;
  sheet.open();
  assert.equal(elements.returnInput.disabled, true);
  assert.equal(elements.returnInput.checked, false);
  tick(elements, 'B2-05');
  tick(elements, 'AMPHI_A');
  assert.equal(elements.planButton.disabled, false);

  state.position = null;
  sheet.render();
  assert.equal(elements.startLine.textContent, 'Départ inconnu : scannez d’abord le QR code le plus proche');
  assert.equal(elements.planButton.disabled, true);
  assert.equal(await sheet.computePlan(), null);
  assert.equal(state.plans.length, 0);

  // Opened again from one of the places ticked: it is the start, not a stop
  state.position = { name: 'Local B2-05', level: 2, placeId: 'B2-05' };
  sheet.close();
  sheet.open();
  assert.deepEqual(sheet.selected, ['AMPHI_A']);
  assert.equal(boxes(elements).has('B2-05'), false);

  // Escape closes the sheet only: the page's own Escape (route card) is not reached
  let reached = false;
  doc.body.addEventListener('keydown', () => { reached = true; });
  fire(elements.search, 'keydown', { key: 'Escape' });
  assert.equal(sheet.isOpen, false);
  assert.equal(reached, false);
  assert.equal(elements.sheet.inert, true);
  sheet.open();
  fire(elements.closeButton, 'click');
  assert.equal(sheet.isOpen, false);
  sheet.open();
  fire(elements.backdrop, 'click');
  assert.equal(sheet.isOpen, false);
  sheet.close();
  assert.equal(sheet.isOpen, false, 'closing twice is harmless');
  await flush();
});

// ===========================================================================
// Route card
// ===========================================================================

test('RoutePanel: « Visite 2/3 · » before the name and the stops ahead below; nothing on the way out', async () => {
  const doc = new FakeDocument();
  const { panel, title, summary, steps, visitLine } = doc.build({ panel: 'section', title: 'h2', summary: 'p', steps: 'ol', visitLine: 'p' });
  visitLine.hidden = true;
  const route = { found: true, distance: 98, legs: [{}], steps: [{ kind: 'arrive', text: 'Arrivée : Local B2-05' }] };
  const trip = { destination: { id: 'B2-05', name: 'Local B2-05', level: 2, kind: 'room' }, position: { level: 0 }, route, sentence: '98 m', levelShort };
  await withGlobals({ requestAnimationFrame: () => {} }, () => {
    const routePanel = new RoutePanel({ panel, title, summary, steps, visit: visitLine, body: doc.body });
    routePanel.render({ ...trip, visit: { label: 'Visite 2/3', next: 'Ensuite : Buvette' } });
    assert.equal(title.textContent, 'Visite 2/3 · Local B2-05 · E2');
    assert.equal(visitLine.textContent, 'Ensuite : Buvette');
    assert.equal(visitLine.hidden, false);
    // The last stop: the stage, no line
    routePanel.render({ ...trip, visit: { label: 'Visite 3/3', next: '' } });
    assert.equal(title.textContent, 'Visite 3/3 · Local B2-05 · E2');
    assert.equal(visitLine.hidden, true);
    // No visit
    routePanel.render(trip);
    assert.equal(title.textContent, 'Local B2-05 · E2');
    assert.equal(visitLine.hidden, true);
    // The way out wins over a visit
    routePanel.render({ ...trip, destination: { id: 'PORTE_A_7', name: 'Porte A7', level: 0, kind: 'exit' }, visit: { label: 'Visite 1/2', next: 'Ensuite : Buvette' } });
    assert.equal(title.textContent, '🚨 Sortie : Porte A7 · RDC');
    assert.equal(visitLine.hidden, true);
    // A card without the line still works
    const bare = new RoutePanel({ panel, title, summary, steps, body: doc.body });
    assert.doesNotThrow(() => bare.render({ ...trip, visit: { label: 'Visite 1/2', next: 'Ensuite : Buvette' } }));
  });
});
