/**
 * ==========================================================================
 * Module       : tests/visit-planner.test.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-16
 * Modified     : 2026-12-16
 * Version      : 5.0.0
 * Description  : Node tests of the visit of several places (Sprint 11):
 *                - Router.distancesTo on the real SUP'COM building: the
 *                  costs of distancesFrom for the places asked, a place with
 *                  no doorway on the plan measured through its nearest
 *                  corridor, the start itself 0, unknown and closed places
 *                  left out;
 *                - core/visit-planner.mjs: the stops kept, the cost matrix
 *                  (one search per point, pause and progress), every order
 *                  tried (checked against all 720 orders of 6 stops), the
 *                  way back, the reasons a visit cannot be planned, and
 *                  VisitTour (stages, the way back, the end).
 *                One plan on the real building (4 searches); the other
 *                plans use a small fake router (instant).
 * ==========================================================================
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTestBuilding } from './helpers.mjs';
import { Router } from '../core/router.mjs';
import { AccessControl } from '../core/access.mjs';
import {
  VISIT_LIMITS, isVisitable, visitStops, costMatrix, bestOrder, planVisit, reorderVisit, visitMinutes, VisitTour
} from '../core/visit-planner.mjs';

const buildingMap = loadTestBuilding();
const access = new AccessControl(buildingMap);
const router = new Router(buildingMap, undefined, access);

const sum = (values) => values.reduce((total, value) => total + value, 0);

/** Every order of 1…k (Heap’s algorithm). */
function permutations(k) {
  const items = Array.from({ length: k }, (_, i) => i + 1);
  const result = [];
  const generate = (n) => {
    if (n === 1) { result.push([...items]); return; }
    for (let i = 0; i < n; i++) {
      generate(n - 1);
      const j = n % 2 ? 0 : i;
      [items[j], items[n - 1]] = [items[n - 1], items[j]];
    }
  };
  generate(k);
  return result;
}

/** Cost of an order (1…k) in a matrix, the way back counted or not. */
function orderCost(cost, order, returnToStart = false) {
  let total = 0;
  let from = 0;
  for (const stop of order) { total += cost[from][stop]; from = stop; }
  return returnToStart ? total + cost[from][0] : total;
}

/** Counts the searches (Router.distancesTo calls) of a router. */
function countSearches(target) {
  const own = target.distancesTo.bind(target);
  const counter = { calls: 0, restore: () => { delete target.distancesTo; } };
  target.distancesTo = (...args) => { counter.calls++; return own(...args); };
  return counter;
}

/**
 * A router over the real building's places whose walking cost is the
 * straight line plus 20 m per floor; `missing` lists the [from, to] pairs
 * with no way.
 */
function fakeRouter({ missing = [], closed = [] } = {}) {
  const pointOf = (endpoint) => (typeof endpoint === 'string' ? buildingMap.getPlace(endpoint) : endpoint);
  const key = (endpoint) => (typeof endpoint === 'string' ? endpoint : 'POINT');
  return {
    buildingMap,
    access: { isPlaceClosed: (id) => closed.includes(id) },
    searches: 0,
    distancesTo(from, ids) {
      this.searches++;
      const a = pointOf(from);
      const result = new Map();
      for (const id of ids) {
        if (missing.some(([x, y]) => x === key(from) && y === id)) continue;
        const b = buildingMap.getPlace(id);
        result.set(id, Math.hypot(a.x - b.x, a.y - b.y) + 20 * Math.abs(a.level - b.level));
      }
      return result;
    }
  };
}

// ===========================================================================
// Router.distancesTo
// ===========================================================================

test('Router.distancesTo: the costs of distancesFrom for the places asked, a pocket measured through its nearest corridor, 0 on the start, unknown and closed places left out', () => {
  const full = router.distancesFrom('ACCUEIL');
  const few = router.distancesTo('ACCUEIL', ['B2-05', 'AMPHI_KHAWAREZMI', 'BUREAU_D_ORDRE', 'BUVETTE', 'NOPE', 'ACCUEIL']);
  for (const id of ['B2-05', 'AMPHI_KHAWAREZMI', 'BUREAU_D_ORDRE']) {
    assert.ok(Math.abs(few.get(id) - full.get(id)) < 1e-6, `${id}: ${few.get(id)} vs ${full.get(id)}`);
  }
  // The Buvette has no doorway on the plan: the full search never reaches
  // it, the visit measures it to its nearest connected cell plus the gap
  assert.equal(full.has('BUVETTE'), false);
  assert.ok(Number.isFinite(few.get('BUVETTE')) && few.get('BUVETTE') > 0);
  assert.equal(few.has('NOPE'), false, 'unknown place left out');
  assert.equal(few.get('ACCUEIL'), 0, 'the start itself');
  // A start in that pocket is 0 from itself (not the gap twice)
  assert.equal(router.distancesTo('BUVETTE', ['BUVETTE']).get('BUVETTE'), 0);
  // Nothing to measure: an empty result
  assert.equal(router.distancesTo('ACCUEIL', []).size, 0);
  assert.equal(router.distancesTo('NOPE', ['B2-05']).size, 0, 'unknown start');
  // A closed place is left out (findRoute refuses it too)
  access.setPlaceClosed('BUREAU_D_ORDRE', true);
  try {
    assert.equal(router.distancesTo('ACCUEIL', ['BUREAU_D_ORDRE']).size, 0);
  } finally {
    access.setPlaceClosed('BUREAU_D_ORDRE', false);
  }
});

// ===========================================================================
// The stops, the matrix, the order
// ===========================================================================

test('visitStops: known places, each once, never the start nor a staircase or a lift; 2 to 6 of them', () => {
  assert.deepEqual({ ...VISIT_LIMITS }, { min: 2, max: 6 });
  const { stops, reason } = visitStops(buildingMap, ['B2-05', 'NOPE', 'B2-05', 'ACCUEIL', 'ESCALIER_A', 'ASCENSEUR_A', 'BUVETTE'], { startId: 'ACCUEIL' });
  assert.deepEqual(stops.map((place) => place.id), ['B2-05', 'BUVETTE']);
  assert.equal(reason, null);
  assert.match(visitStops(buildingMap, ['B2-05']).reason, /au moins 2 lieux/);
  assert.match(visitStops(buildingMap, ['B2-05', 'ACCUEIL'], { startId: 'ACCUEIL' }).reason, /au moins 2 lieux/, 'the start does not count');
  const seven = buildingMap.getPlaces().filter(isVisitable).slice(0, 7).map((place) => place.id);
  assert.match(visitStops(buildingMap, seven).reason, /6 lieux au plus/);
  assert.equal(isVisitable(buildingMap.getPlace('ESCALIER_A')), false);
  assert.equal(isVisitable(buildingMap.getPlace('ASCENSEUR_A')), false);
  assert.equal(isVisitable({ kind: 'exit' }), false);
  assert.equal(isVisitable(null), false);
  assert.equal(isVisitable(buildingMap.getPlace('AMPHI_KHAWAREZMI')), true);
  assert.equal(visitMinutes(30, 1.2), 1, 'at least one minute');
  assert.equal(visitMinutes(300, 1.2), 4, '250 s');
  assert.equal(visitMinutes(72 * 3, 1.2), 3);
});

test('costMatrix: one search per point, the start place measured as the way back, a pause before each search and the progress after it', async () => {
  const table = { S: { A: 5, B: 7 }, A: { S: 6, B: 3 }, B: { S: 8, A: 4 }, POINT: { A: 9, B: 11 } };
  const calls = [];
  const fake = {
    distancesTo(from, targets) {
      calls.push([from, targets]);
      const row = table[typeof from === 'string' ? from : 'POINT'];
      return new Map(targets.filter((id) => id in row).map((id) => [id, row[id]]));
    }
  };
  const events = [];
  const cost = await costMatrix(fake, 'S', ['A', 'B'], {
    pause: async () => { events.push('pause'); },
    onProgress: (done, total) => events.push(`${done}/${total}`)
  });
  assert.deepEqual(cost, [[0, 5, 7], [6, 0, 3], [8, 4, 0]]);
  assert.deepEqual(calls, [['S', ['A', 'B']], ['A', ['S', 'B']], ['B', ['S', 'A']]]);
  assert.deepEqual(events, ['pause', '1/3', 'pause', '2/3', 'pause', '3/3']);

  // From a point (a tap on the plan, a tracked position): no way back
  calls.length = 0;
  const point = { level: 0, x: 1, y: 2 };
  const fromPoint = await costMatrix(fake, point, ['A', 'B']);
  assert.equal(calls[0][0], point);
  assert.deepEqual(calls.map(([, targets]) => targets), [['A', 'B'], ['B'], ['A']]);
  assert.deepEqual(fromPoint[0], [0, 9, 11]);
  assert.ok(Number.isNaN(fromPoint[1][0]) && Number.isNaN(fromPoint[2][0]));
});

test('bestOrder: the cheapest of every order, directed costs, the way back counted, ties keep the order chosen, missing legs avoided', () => {
  const cost = [
    [0, 50, 10, 20],
    [50, 0, 15, 5],
    [10, 40, 0, 10],
    [20, 10, 30, 0]
  ];
  assert.deepEqual(bestOrder(cost), { order: [2, 3, 1], legs: [10, 10, 10], total: 30 });
  // Back to the start: 3 → 1 → 2 → start (20 + 10 + 15 + 10)
  assert.deepEqual(bestOrder(cost, { returnToStart: true }), { order: [3, 1, 2], legs: [20, 10, 15, 10], total: 55 });
  // No way from 2 to 3: the next best order
  const blocked = cost.map((row) => [...row]);
  blocked[2][3] = NaN;
  assert.deepEqual(bestOrder(blocked).order, [3, 1, 2]);
  // Every order costs the same: the order chosen stays
  const flat = [[0, 10, 10, 10], [10, 0, 10, 10], [10, 10, 0, 10], [10, 10, 10, 0]];
  assert.deepEqual(bestOrder(flat).order, [1, 2, 3]);
  // Two stops that cannot be joined
  assert.equal(bestOrder([[0, 5, 5], [5, 0, NaN], [5, NaN, 0]]), null);
  assert.equal(bestOrder([[0]]), null, 'no stop');
});

test('bestOrder: the same total as all 720 orders of 6 stops, with and without the way back', () => {
  // Deterministic pseudo-random directed costs
  let seed = 7;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const cost = Array.from({ length: 7 }, (_, i) => Array.from({ length: 7 }, (_, j) => (i === j ? 0 : 5 + Math.round(random() * 200))));
  const orders = permutations(6);
  assert.equal(orders.length, 720);
  for (const returnToStart of [false, true]) {
    const best = bestOrder(cost, { returnToStart });
    const minimum = Math.min(...orders.map((order) => orderCost(cost, order, returnToStart)));
    assert.equal(best.total, minimum);
    assert.equal(orderCost(cost, best.order, returnToStart), best.total);
    assert.equal(sum(best.legs), best.total);
    assert.equal(best.legs.length, returnToStart ? 7 : 6);
    assert.deepEqual([...best.order].sort(), [1, 2, 3, 4, 5, 6]);
  }
});

// ===========================================================================
// The plan
// ===========================================================================

test('planVisit on the building: the shortest order from a QR card, no longer than the order chosen; « Revenir au départ » reorders without a new search', async () => {
  const counter = countSearches(router);
  try {
    const chosen = ['B2-05', 'BUREAU_D_ORDRE', 'AMPHI_KHAWAREZMI'];
    const plan = await planVisit(router, { start: 'ACCUEIL', stops: chosen });
    assert.equal(plan.found, true);
    assert.equal(counter.calls, 4, 'one search from the start and from each stop');
    const accueil = buildingMap.getPlace('ACCUEIL');
    assert.deepEqual(plan.start, { id: 'ACCUEIL', name: accueil.name, level: accueil.level });
    assert.equal(plan.canReturn, true);
    assert.equal(plan.returnToStart, false);
    assert.deepEqual(plan.chosen.map((place) => place.id), chosen);
    assert.deepEqual(plan.stops.map((place) => place.id).sort(), [...chosen].sort());
    // Directed costs: B2-05 → Accueil is not Accueil → B2-05
    assert.ok(Math.abs(plan.cost[0][1] - plan.cost[1][0]) > 10, `${plan.cost[0][1]} / ${plan.cost[1][0]}`);
    assert.ok(Math.abs(sum(plan.legs) - plan.total) < 1e-6);
    for (const order of permutations(3)) {
      assert.ok(plan.total <= orderCost(plan.cost, order) + 1e-9, `order ${order} is shorter`);
    }
    assert.ok(Object.isFrozen(plan) && Object.isFrozen(plan.stops));

    const back = reorderVisit(plan, { returnToStart: true });
    assert.equal(counter.calls, 4, 'no new search');
    assert.equal(back.returnToStart, true);
    assert.equal(back.legs.length, 4);
    const last = plan.chosen.indexOf(back.stops[2]) + 1;
    assert.equal(back.legs[3], plan.cost[last][0], 'the way back from the last stop');
    assert.ok(Math.abs(sum(back.legs) - back.total) < 1e-6);
    for (const order of permutations(3)) assert.ok(back.total <= orderCost(plan.cost, order, true) + 1e-9);
    const again = reorderVisit(back, { returnToStart: false });
    assert.deepEqual(again.stops, plan.stops);
    assert.equal(again.total, plan.total);
  } finally {
    counter.restore();
  }
});

test('planVisit from a point of the plan: no way back; and why a visit cannot be planned', async () => {
  const accueil = buildingMap.getPlace('ACCUEIL');
  const point = { level: accueil.level, x: accueil.x + 1, y: accueil.y };
  const fake = fakeRouter();
  const plan = await planVisit(fake, { start: point, stops: ['BUREAU_D_ORDRE', 'AMPHI_KHAWAREZMI'], returnToStart: true });
  assert.equal(plan.found, true);
  assert.equal(plan.start, null);
  assert.equal(plan.canReturn, false);
  assert.equal(plan.returnToStart, false, 'no way back measured from a point');
  assert.equal(plan.legs.length, 2);
  assert.equal(fake.searches, 3);
  assert.equal(reorderVisit(plan, { returnToStart: true }).returnToStart, false);

  // Reasons, before any search
  const quiet = fakeRouter();
  assert.match((await planVisit(quiet, { start: null, stops: ['B2-05', 'BUVETTE'] })).reason, /^Départ inconnu/);
  assert.match((await planVisit(quiet, { start: 'NOPE', stops: ['B2-05', 'BUVETTE'] })).reason, /^Départ inconnu/);
  assert.match((await planVisit(quiet, { start: 'ACCUEIL', stops: ['B2-05'] })).reason, /au moins 2 lieux/);
  const buvette = buildingMap.getPlace('BUVETTE').name;
  const closed = await planVisit(fakeRouter({ closed: ['BUVETTE'] }), { start: 'ACCUEIL', stops: ['B2-05', 'BUVETTE'] });
  assert.equal(closed.reason, `${buvette} est fermé pour le moment`);
  const both = await planVisit(fakeRouter({ closed: ['BUVETTE', 'B2-05'] }), { start: 'ACCUEIL', stops: ['B2-05', 'BUVETTE'] });
  assert.match(both.reason, / et .* sont fermés pour le moment$/);
  assert.equal(quiet.searches, 0);

  // A stop out of reach from the start, then two stops that cannot be joined
  const far = await planVisit(fakeRouter({ missing: [['ACCUEIL', 'BUVETTE']] }), { start: 'ACCUEIL', stops: ['B2-05', 'BUVETTE'] });
  assert.equal(far.found, false);
  assert.equal(far.reason, `${buvette} : aucun chemin depuis votre départ avec ces réglages`);
  const apart = await planVisit(fakeRouter({ missing: [['B2-05', 'BUVETTE'], ['BUVETTE', 'B2-05']] }), { start: 'ACCUEIL', stops: ['B2-05', 'BUVETTE'] });
  assert.equal(apart.found, false);
  assert.match(apart.reason, /^Aucun ordre ne relie tous ces lieux/);
});

// ===========================================================================
// Walking the visit
// ===========================================================================

test('VisitTour: the stops one after the other, then the way back; the stage and the stops ahead', () => {
  const plan = {
    found: true,
    start: { id: 'ACCUEIL', name: 'Accueil', level: 0 },
    returnToStart: true,
    stops: [{ id: 'A', name: 'Amphi', level: 0, x: 1 }, { id: 'B', name: 'Bureau', level: 1, x: 2 }]
  };
  const tour = new VisitTour(plan);
  assert.equal(tour.placeCount, 2);
  assert.equal(tour.stops.length, 3);
  assert.deepEqual(tour.current, { id: 'A', name: 'Amphi', level: 0, back: false });
  assert.equal(tour.label, 'Visite 1/2');
  assert.equal(tour.nextText, 'Ensuite : Bureau → retour (Accueil)');
  assert.equal(tour.isCurrent('A'), true);
  assert.equal(tour.isCurrent('B'), false);
  assert.equal(tour.isCurrent(null), false);
  assert.equal(tour.advance().id, 'B');
  assert.equal(tour.label, 'Visite 2/2');
  assert.equal(tour.nextText, 'Ensuite : retour (Accueil)');
  const back = tour.advance();
  assert.deepEqual(back, { id: 'ACCUEIL', name: 'Accueil', level: 0, back: true });
  assert.equal(tour.label, 'Visite · retour');
  assert.equal(tour.nextText, '');
  assert.equal(tour.done, false);
  assert.equal(tour.advance(), null);
  assert.equal(tour.done, true);
  assert.equal(tour.label, 'Visite terminée');
  assert.equal(tour.isCurrent('ACCUEIL'), false);
  assert.equal(tour.advance(), null, 'stays over');

  const oneWay = new VisitTour({ ...plan, returnToStart: false });
  assert.equal(oneWay.stops.length, 2);
  assert.equal(oneWay.nextText, 'Ensuite : Bureau');
  assert.ok(Object.isFrozen(oneWay.stops) && Object.isFrozen(oneWay.stops[0]));
  assert.throws(() => new VisitTour({ found: false }), TypeError);
  assert.throws(() => new VisitTour(null), TypeError);
});
