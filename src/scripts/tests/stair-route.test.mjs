/**
 * ==========================================================================
 * Module       : tests/stair-route.test.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-25
 * Modified     : 2026-12-25
 * Version      : 5.1.0
 * Description  : Node tests of guidance/stair-route.mjs on SUP'COM's plan:
 *                - up and down, each leg ends on the first step of the
 *                  flights and the next one starts on their last step, on
 *                  walkable floor in between, to the same destination;
 *                - several floors by the same staircase: the floors crossed
 *                  are legs of their own, and the instruction names the
 *                  floor reached, not those;
 *                - the ways go round the steps and their opening, and the
 *                  router's other routes are not changed by that;
 *                - the first leg starts where the figure stands;
 *                - no stairs, or a lift: the same route, without a search.
 * ==========================================================================
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTestBuilding } from './helpers.mjs';
import { Router } from '../core/router.mjs';
import { RoutePath } from '../guidance/route-path.mjs';
import { RouteFollower } from '../guidance/route-follower.mjs';
import { flightsBetween, joinStairs, stairCells } from '../guidance/stair-route.mjs';

const buildingMap = loadTestBuilding();
const router = new Router(buildingMap);
const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Runs the generator to its end: the route and the number of searches. */
function join(route, destinationId, from) {
  const steps = joinStairs(route, { buildingMap, router, destinationId, from });
  let searches = 0;
  for (;;) {
    const { done, value } = steps.next();
    if (done) return { route: value, searches };
    searches++;
  }
}

/** Metres of a polyline on cells nobody can walk on. */
function offFloor(level, points) {
  let metres = 0;
  for (let i = 1; i < points.length; i++) {
    const steps = Math.max(1, Math.ceil(apart(points[i - 1], points[i]) / 0.1));
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      const cell = buildingMap.cellIndex(points[i - 1][0] + (points[i][0] - points[i - 1][0]) * t, points[i - 1][1] + (points[i][1] - points[i - 1][1]) * t);
      if (cell < 0 || !buildingMap.walkClass(level, cell)) metres += apart(points[i - 1], points[i]) / steps;
    }
  }
  return metres;
}

test('up and down: each leg ends on the first step, the next one starts on the last step', () => {
  for (const [start, goal] of [['ACCUEIL', 'B1-05'], ['B1-05', 'ACCUEIL'], ['ACCUEIL', 'B2-05'], ['ACCUEIL', 'C1-03']]) {
    const name = `${start} → ${goal}`;
    const plain = router.findRoute(start, goal);
    const { route, searches } = join(plain, goal);
    const levels = plain.legs.map((leg) => leg.level);
    assert.ok(plain.legs.length > 1 && plain.legs.every((leg) => !leg.exit || leg.exit.kind === 'stairs'), `${name} takes the stairs`);
    assert.deepEqual(route.legs.map((leg) => leg.level), levels, `${name}: the same floors`);
    assert.ok(searches <= 4 * (levels.length - 1), `${name}: ${searches} searches`);
    route.legs.forEach((leg, i) => {
      const next = route.legs[i + 1];
      assert.ok(offFloor(leg.level, leg.points) < 5, `${name}, floor ${leg.level}: ${offFloor(leg.level, leg.points).toFixed(1)} m outside the walkable floor`);
      if (!next) return;
      const flights = flightsBetween(buildingMap.stairwells, leg.exit.id, leg.level, next.level);
      assert.deepEqual(leg.points.at(-1), flights[0].first, `${name}: leg ${i} ends on the first step`);
      assert.deepEqual(next.points[0], flights.at(-1).last, `${name}: leg ${i + 1} starts on the last step`);
    });
    assert.ok(apart(route.legs.at(-1).points.at(-1), plain.legs.at(-1).points.at(-1)) < 0.5, `${name}: the same destination`);
    const sum = route.legs.reduce((total, leg) => total + leg.length, 0);
    assert.ok(Math.abs(route.distance - sum) < 1e-9 && route.distance < plain.distance + 30, `${name}: ${plain.distance.toFixed(1)} m, then ${route.distance.toFixed(1)} m`);
    assert.equal(plain.legs[0].points.length > 1 && plain !== route, true);
  }
});

test('several floors by the same staircase: the floors crossed are legs, the instruction names the one reached', () => {
  const goal = 'A2-05';
  const plain = router.findRoute('ACCUEIL', goal);
  assert.deepEqual(plain.legs.map((leg) => leg.level), [0, 2]);
  const { route } = join(plain, goal);
  assert.deepEqual(route.legs.map((leg) => [leg.level, Boolean(leg.landing)]), [[0, false], [1, true], [2, false]]);
  const [up, on] = flightsBetween(buildingMap.stairwells, plain.legs[0].exit.id, 0, 2);
  assert.deepEqual(route.legs[1].points[0], up.last);
  assert.deepEqual(route.legs[1].points.at(-1), on.first);
  // The plan leaves this stair hall solid on floor 2: straight from the last step to the router's own leg
  assert.deepEqual(route.legs[2].points, [on.last, ...plain.legs[1].points]);

  const path = new RoutePath(route, buildingMap.floorHeight);
  assert.ok(path.valid);
  const follower = new RouteFollower(route);
  for (const index of [0, 1]) {
    follower.legIndex = index;
    follower.s = follower.legLength;
    assert.equal(follower.state(null).instruction.text, 'Prenez l’escalier jusqu’à l’étage 2');
    assert.equal(follower.state(null).nextLevel, 2);
  }
});

test('back down from a hall the plan leaves solid: the router\'s leg, then straight to the first step', () => {
  const plain = router.findRoute('A2-05', 'ACCUEIL');
  assert.deepEqual(plain.legs.map((leg) => leg.level), [2, 0]);
  const { route } = join(plain, 'ACCUEIL');
  const [down, on] = flightsBetween(buildingMap.stairwells, plain.legs[0].exit.id, 2, 0);
  assert.deepEqual(route.legs[0].points, [...plain.legs[0].points, down.first]);
  assert.deepEqual(route.legs[1].points[0], down.last);
  assert.deepEqual(route.legs[2].points[0], on.last);
});

test('the ways found have no kink beside the steps: the first turn announced is a real one', () => {
  for (const [start, goal] of [['ACCUEIL', 'B1-05'], ['B1-05', 'ACCUEIL'], ['ACCUEIL', 'C1-03']]) {
    const { route } = join(router.findRoute(start, goal), goal);
    for (const leg of route.legs) {
      leg.points.forEach((point, i) => assert.ok(!i || apart(leg.points[i - 1], point) > 0.02, `${start} → ${goal}: a point twice on floor ${leg.level}`));
    }
    const after = route.legs[1].points;
    assert.ok(apart(after[0], after[1]) > 0.5, `${start} → ${goal}: ${apart(after[0], after[1]).toFixed(2)} m to the first turn`);
  }
});

test('off the stairs, the way goes round their opening; ordinary routes do not change', () => {
  const goal = 'A1-07';
  const plain = router.findRoute('ACCUEIL', goal);
  const { route } = join(plain, goal);
  const { exit } = plain.legs[0];
  const { cells } = stairCells(buildingMap, exit.id, 1);
  assert.ok(cells.some(Boolean), 'the staircase has cells on floor 1');
  const across = (points) => {
    let metres = 0;
    for (let i = 1; i < points.length; i++) {
      for (let k = 0; k < 40; k++) {
        const t = k / 40;
        const cell = buildingMap.cellIndex(points[i - 1][0] + (points[i][0] - points[i - 1][0]) * t, points[i - 1][1] + (points[i][1] - points[i - 1][1]) * t);
        if (cells[cell]) metres += apart(points[i - 1], points[i]) / 40;
      }
    }
    return metres;
  };
  assert.ok(across(route.legs[1].points) < 1.2, `${across(route.legs[1].points).toFixed(1)} m over the opening`);
  assert.deepEqual(router.findRoute('ACCUEIL', goal), plain);
});

test('the first leg starts where the figure stands', () => {
  const goal = 'B1-05';
  const plain = router.findRoute('ACCUEIL', goal);
  const [x, y] = plain.legs[0].points[1];
  const { route } = join(plain, goal, () => ({ level: 0, x, y }));
  assert.ok(apart(route.legs[0].points[0], [x, y]) < 0.5);
  // On another floor than the first leg (AR started again upstairs): the leg keeps its start
  const again = join(plain, goal, () => ({ level: 1, x, y })).route;
  assert.ok(apart(again.legs[0].points[0], plain.legs[0].points[0]) < 0.5);
});

test('no stairs, or a lift: the same route, without a search', () => {
  const flat = router.findRoute('ACCUEIL', 'AMPHI_IBN_ROCHD');
  const onFloor = flat.found ? flat : router.findRoute('ACCUEIL', 'B0-18');
  assert.equal(onFloor.legs.length, 1);
  assert.deepEqual(join(onFloor, 'B0-18'), { route: onFloor, searches: 0 });
  const lift = { found: true, distance: 4, legs: [
    { level: 0, points: [[0, 0], [2, 0]], length: 2, exit: { id: 'ASCENSEUR_A', kind: 'lift' } },
    { level: 2, points: [[2, 0], [4, 0]], length: 2, exit: null }
  ] };
  assert.deepEqual(join(lift, 'A2-05'), { route: lift, searches: 0 });
  const none = { found: false, reason: 'fermé' };
  assert.equal(join(none, 'A2-05').route, none);
});
