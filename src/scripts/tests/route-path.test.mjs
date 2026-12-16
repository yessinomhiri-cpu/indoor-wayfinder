/**
 * ==========================================================================
 * Module       : tests/route-path.test.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-11-28
 * Modified     : 2026-12-15
 * Version      : 5.0.0 (walking metres as the route's distance counts them)
 * Description  : Node tests of guidance/route-path.mjs: one continuous 3D
 *                path over the floors for the first-person walk and the
 *                guide runner; its walking metres match the router's.
 * ==========================================================================
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTestBuilding } from './helpers.mjs';
import { Router } from '../core/router.mjs';
import { RoutePath, WALK_SURFACE } from '../guidance/route-path.mjs';

const buildingMap = loadTestBuilding();
const router = new Router(buildingMap);

test('one floor: starts at the start, ends at the destination, length ≈ route distance', () => {
  const route = router.findRoute('ENTREE_PRINCIPALE', 'AMPHI_IBN_KHALDOUN');
  const path = new RoutePath(route, buildingMap.floorHeight);
  assert.ok(path.valid);
  assert.ok(Math.abs(path.length - route.distance) < 0.5);
  const start = path.at(0);
  const end = path.at(path.length);
  const first = route.legs[0].points[0];
  const last = route.legs[0].points[route.legs[0].points.length - 1];
  assert.ok(Math.hypot(start.x - first[0], start.y - first[1]) < 1e-6);
  assert.ok(Math.hypot(end.x - last[0], end.y - last[1]) < 1e-6);
  assert.equal(start.h, WALK_SURFACE);
  assert.equal(start.connector, null);
});

test('several floors: height rises on the stairs and the floor changes on the way', () => {
  const route = router.findRoute('ACCUEIL', 'B2-05');
  assert.ok(route.legs.length >= 2);
  const path = new RoutePath(route, buildingMap.floorHeight);
  let sawConnector = false;
  let previousH = -Infinity;
  const levels = new Set();
  for (let s = 0; s <= path.length; s += 0.5) {
    const p = path.at(s);
    levels.add(p.level);
    if (p.connector) sawConnector = true;
    assert.ok(p.h >= previousH - 1e-9 || route.legs.some((leg) => leg.level < route.legs[0].level), 'height never drops when climbing');
    previousH = p.h;
  }
  assert.ok(sawConnector);
  assert.deepEqual([...levels].sort(), [...new Set(route.legs.map((leg) => leg.level))].sort());
  const top = path.at(path.length);
  assert.equal(top.level, route.legs[route.legs.length - 1].level);
  assert.ok(Math.abs(top.h - (top.level * buildingMap.floorHeight + WALK_SURFACE)) < 1e-6);
});

test('bearing follows the walking direction; projection finds the distance back', () => {
  const route = router.findRoute('ENTREE_PRINCIPALE', 'AMPHI_IBN_KHALDOUN');
  const path = new RoutePath(route, buildingMap.floorHeight);
  const [a, b] = route.legs[0].points;
  const expected = ((Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI + 360) % 360;
  const diff = Math.abs(((path.bearingAt(0, 0.2) - expected + 540) % 360) - 180);
  assert.ok(diff < 1, `bearing ${path.bearingAt(0, 0.2)} vs ${expected}`);
  const s = path.length * 0.6;
  const p = path.at(s);
  assert.ok(Math.abs(path.project(p.level, p.x, p.y) - s) < 0.05);
});

test('walking metres: the floor legs only, as the route\'s distance counts them (stairs not counted)', () => {
  const route = router.findRoute('ACCUEIL', 'B2-05');
  const path = new RoutePath(route, buildingMap.floorHeight);
  assert.ok(path.length > route.distance + 10, 'the path paces the climb: two flights of 7.2 m');
  assert.ok(Math.abs(path.walked(path.length) - route.distance) < 1e-6, 'the whole path: the route\'s distance');
  assert.equal(path.walked(0), 0);
  assert.equal(path.walked(-5), 0, 'clamped before the start');
  assert.ok(Math.abs(path.walked(path.length + 10) - route.distance) < 1e-6, 'clamped past the end');

  // On the stairs the walking metres stand still, then go on
  const firstLeg = route.legs[0].length;
  const foot = path.cumulative[path.points.findIndex((point) => point.connector)];
  assert.ok(Math.abs(path.walked(foot) - firstLeg) < 1e-6, 'the foot of the stairs: the first leg walked');
  assert.ok(Math.abs(path.walked(foot + 3) - path.walked(foot)) < 0.1, 'climbing: almost no walking metre');
  for (let s = 0, last = 0; s <= path.length; s += 1) {
    const walked = path.walked(s);
    assert.ok(walked >= last - 1e-9, 'never goes back');
    last = walked;
  }

  // One floor: walking metres and path metres are the same
  const flat = new RoutePath(router.findRoute('ENTREE_PRINCIPALE', 'AMPHI_IBN_KHALDOUN'), buildingMap.floorHeight);
  assert.ok(Math.abs(flat.walked(flat.length * 0.4) - flat.length * 0.4) < 1e-6);
  assert.equal(new RoutePath(null, buildingMap.floorHeight).walked(3), 0, 'no route: nothing walked');
});
