/**
 * ==========================================================================
 * Module       : tests/navigation.test.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-11-05
 * Modified     : 2026-11-28
 * Version      : 4.0.0 (generic building loader; SUP'COM; routes through doors)
 * Description  : Node tests for the SUP'COM campus model, the multi-floor
 *                Dijkstra router, the route strategies, the turn-by-turn
 *                steps and the compass maths. Run: node --test scripts/
 * ==========================================================================
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTestBuilding, readBuildingFiles } from './helpers.mjs';
import { BuildingMap } from '../core/building.mjs';
import { Router } from '../core/router.mjs';
import { ShortestPathStrategy, AvoidStairsStrategy } from '../core/strategies.mjs';
import { bearingOf, bearingToCardinal } from '../core/geometry.mjs';
import { headingFromEuler, shortCardinal } from '../sensors/geo.mjs';

const { data } = readBuildingFiles();
const buildingMap = loadTestBuilding();
const router = new Router(buildingMap);

const OFFICIAL = [
  'ENTREE_PRINCIPALE', 'ACCUEIL', 'BUREAU_D_ORDRE', 'BUVETTE',
  'AMPHI_KHAWAREZMI', 'AMPHI_IBN_EL_HAITHEM', 'AMPHI_IBN_KHALDOUN', 'AMPHI_IBN_ROCHD'
];

test('campus data: four floors, grid, connectors, official SUP\'COM places', () => {
  assert.deepEqual(buildingMap.levels, [0, 1, 2, 3]);
  assert.equal(buildingMap.cells.length, 4);
  for (const cells of buildingMap.cells) assert.equal(cells.length, buildingMap.width * buildingMap.height);
  assert.ok(buildingMap.connectors.some((c) => c.kind === 'lift' && c.levels.length === 4), 'a lift serves all floors');
  assert.ok(buildingMap.connectors.some((c) => c.kind === 'stairs' && c.levels.includes(3)), 'stairs reach the 3rd floor');
  for (const id of OFFICIAL) assert.ok(buildingMap.getPlace(id), `${id} exists`);
  for (const level of buildingMap.levels) {
    assert.ok(buildingMap.getPlaces().filter((p) => p.level === level && p.kind === 'room').length >= 20, `rooms on level ${level}`);
  }
});

test('amphitheatres are detected as large rooms (≈ 300 m²)', () => {
  for (const id of OFFICIAL.filter((id) => id.startsWith('AMPHI_'))) {
    const amphi = buildingMap.getPlace(id);
    assert.equal(amphi.kind, 'amphi');
    assert.ok(amphi.area > 250 && amphi.area < 400, `${id} area ${amphi.area}`);
  }
});

test('QR aliases and room codes resolve to places', () => {
  assert.equal(buildingMap.getPlace('ENTREE').id, 'ENTREE_PRINCIPALE');
  assert.equal(buildingMap.getPlace('hall').id, 'ACCUEIL');
  const room = buildingMap.getPlaces().find((p) => p.code && p.code !== p.id);
  assert.equal(buildingMap.getPlace(room.code).id, room.id);
  assert.equal(buildingMap.getPlace('UNKNOWN_PLACE'), null);
});

test('GPS conversions round-trip and the entrance is the origin', () => {
  const entrance = buildingMap.getPlace('ENTREE_PRINCIPALE');
  assert.ok(Math.hypot(entrance.x, entrance.y) < 3);
  const { lat, lon } = buildingMap.toLatLon(25, -40);
  const [x, y] = buildingMap.toLocal(lat, lon);
  assert.ok(Math.abs(x - 25) < 1e-6 && Math.abs(y + 40) < 1e-6);
});

test('every official place is reachable from every other one', () => {
  for (const from of OFFICIAL) {
    for (const to of OFFICIAL) {
      if (from === to) continue;
      const route = router.findRoute(from, to);
      assert.ok(route.found, `${from} → ${to}`);
    }
  }
});

test('every place gets a route from the entrance (missing doorways are flagged)', () => {
  let approximate = 0;
  for (const place of buildingMap.getPlaces()) {
    if (place.id === 'ENTREE_PRINCIPALE') continue;
    const route = router.findRoute('ENTREE_PRINCIPALE', place.id);
    assert.ok(route.found, place.id);
    if (route.approximate) {
      approximate++;
      assert.ok(route.steps.some((s) => s.kind === 'warning'), `${place.id} warns about the missing doorway`);
    }
  }
  assert.ok(approximate < buildingMap.getPlaces().length * 0.15, `few approximate routes (${approximate})`);
});

test('a route to the 3rd floor uses a stair or lift and ends on level 3', () => {
  const target = buildingMap.getPlaces().find((p) => p.level === 3 && p.kind === 'room');
  const route = router.findRoute('ENTREE_PRINCIPALE', target.id);
  assert.ok(route.found);
  assert.equal(route.legs[0].level, 0);
  assert.equal(route.legs[route.legs.length - 1].level, 3);
  assert.ok(route.steps.some((s) => s.kind === 'stairs' || s.kind === 'lift'));
  assert.ok(route.distance > 10 && route.distance < 400);
});

test('AvoidStairsStrategy never uses stairs', () => {
  const avoid = new Router(buildingMap, new AvoidStairsStrategy());
  const target = buildingMap.getPlaces().find((p) => p.level === 3 && p.kind === 'room');
  const route = avoid.findRoute('ENTREE_PRINCIPALE', target.id);
  assert.ok(route.found);
  assert.ok(route.steps.some((s) => s.kind === 'lift'));
  assert.ok(!route.steps.some((s) => s.kind === 'stairs'));
  assert.equal(new ShortestPathStrategy().connectorCost({ kind: 'stairs' }, 1), 7);
});

test('routes are symmetric enough and steps read in French with compass bearings', () => {
  const a = router.findRoute('AMPHI_KHAWAREZMI', 'AMPHI_IBN_KHALDOUN');
  const b = router.findRoute('AMPHI_IBN_KHALDOUN', 'AMPHI_KHAWAREZMI');
  assert.ok(Math.abs(a.distance - b.distance) / a.distance < 0.1);
  assert.match(a.steps[0].text, /^Départ : /);
  assert.match(a.steps[a.steps.length - 1].text, /^Arrivée : /);
  const walk = a.steps.find((s) => s.kind === 'walk');
  assert.match(walk.text, /archez \d+ m vers le (Nord|Sud|Est|Ouest)/);
});

test('single-source distances match point-to-point routes', () => {
  const distances = router.distancesFrom('ENTREE_PRINCIPALE');
  const route = router.findRoute('ENTREE_PRINCIPALE', 'AMPHI_KHAWAREZMI');
  assert.ok(Math.abs(distances.get('AMPHI_KHAWAREZMI') - route.cost) < 0.5);
});

/** Rooms (other than the endpoints' rooms) that a route's line goes through. */
function roomsCrossed(route, allowed) {
  const crossed = new Set();
  for (const leg of route.legs) {
    for (let i = 1; i < leg.points.length; i++) {
      const [x0, y0] = leg.points[i - 1];
      const [x1, y1] = leg.points[i];
      const samples = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 0.25);
      for (let s = 0; s <= samples; s++) {
        const t = s / samples;
        const id = buildingMap.roomAt(leg.level, buildingMap.cellIndex(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t));
        if (id && !allowed.includes(id)) crossed.add(id);
      }
    }
  }
  return crossed;
}

test('room regions: each room of the plan is found at its own place', () => {
  const rooms = buildingMap.getPlaces().filter((p) => p.kind === 'room' || p.kind === 'amphi');
  const inside = rooms.filter((p) => buildingMap.roomAt(p.level, buildingMap.cellIndex(p.x, p.y)) === p.id);
  assert.ok(inside.length / rooms.length > 0.95, `${inside.length}/${rooms.length} rooms`);
  const entrance = buildingMap.getPlace('ENTREE_PRINCIPALE');
  assert.equal(buildingMap.roomAt(0, buildingMap.cellIndex(entrance.x, entrance.y)), null, 'the entrance is not in a room');
});

test('routes go round other rooms and use the doors (no shortcut through a room)', () => {
  // Each of these used to cut through the listed rooms
  const cases = [
    ['A0-36', ['AMPHI_IBN_EL_HAITHEM', 'A0-38']],
    ['C0-04', ['C0-13', 'C0-14', 'C0-05']],
    ['B0-21', ['B0-31']],
    ['A0-15', ['A0-14']]
  ];
  for (const [to, avoided] of cases) {
    const route = router.findRoute('ENTREE_PRINCIPALE', to);
    assert.ok(route.found, to);
    const crossed = roomsCrossed(route, [to]);
    for (const id of avoided) assert.ok(!crossed.has(id), `route to ${to} crosses ${id}`);
  }
  // From a room: leave by its door, never through a neighbouring room
  const fromRoom = router.findRoute('A0-36', 'AMPHI_IBN_KHALDOUN');
  assert.equal(roomsCrossed(fromRoom, ['A0-36', 'AMPHI_IBN_KHALDOUN']).size, 0);
});

test('same start and destination', () => {
  const route = router.findRoute('ACCUEIL', 'ACCUEIL');
  assert.ok(route.found);
  assert.equal(route.distance, 0);
});

test('bearings and cardinal names', () => {
  assert.equal(bearingOf(0, 0, 0, 10), 0);
  assert.equal(bearingOf(0, 0, 10, 0), 90);
  assert.equal(bearingToCardinal(225), 'Sud-Ouest');
  assert.equal(shortCardinal(359), 'N');
});

test('compass: heading of the back camera from DeviceOrientation angles', () => {
  // Phone upright (beta 90°), screen facing the user, camera facing north
  assert.ok(Math.abs(headingFromEuler(0, 90, 0)) < 1e-6 || Math.abs(headingFromEuler(0, 90, 0) - 360) < 1e-6);
  // Turning the phone so the camera faces east: alpha = 270°
  assert.ok(Math.abs(headingFromEuler(270, 90, 0) - 90) < 1e-6);
  // Flat phone: heading of the top edge of the screen
  assert.ok(Math.abs(headingFromEuler(90, 0, 0) - 270) < 1e-6);
});
