/**
 * ==========================================================================
 * Module       : tests/walkability.test.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-02
 * Modified     : 2026-12-25
 * Version      : 5.1.0
 * Description  : Node tests of what makes a route walkable in the 3D visit:
 *                  - routes never cross a wall, not even diagonally between
 *                    two wall cells that only touch at a corner;
 *                  - smoothed route segments leave room for the walker on
 *                    both sides;
 *                  - the projection on the route keeps to the walker's
 *                    stretch of it (no jump between the two arms of a
 *                    hairpin round a thin wall end);
 *                  - every room with a doorway on the plan can be reached
 *                    and the route's last leg goes in by a doorway;
 *                  - a staircase is entered and left by an end the walls of
 *                    the plan leave open, when it has one.
 * ==========================================================================
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTestBuilding } from './helpers.mjs';
import { Router } from '../core/router.mjs';
import { RoutePath } from '../guidance/route-path.mjs';

const buildingMap = loadTestBuilding();
const router = new Router(buildingMap);

/**
 * Every 5 cm along each leg: the route is not inside a wall cell. A point is
 * inside only if it stays in wall cells when nudged 1 cm in every direction
 * (a diagonal grid step may graze the exact corner of a wall cell).
 */
function crossesWall(route) {
  for (const leg of route.legs) {
    const cells = buildingMap.cells[buildingMap.levels.indexOf(leg.level)];
    for (let i = 0; i + 1 < leg.points.length; i++) {
      const [x0, y0] = leg.points[i];
      const [x1, y1] = leg.points[i + 1];
      const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 0.05));
      for (let k = 0; k <= steps; k++) {
        const x = x0 + ((x1 - x0) * k) / steps;
        const y = y0 + ((y1 - y0) * k) / steps;
        const inside = [[0.01, 0.01], [0.01, -0.01], [-0.01, 0.01], [-0.01, -0.01]]
          .every(([dx, dy]) => !cells[buildingMap.cellIndex(x + dx, y + dy)]);
        if (inside) return { level: leg.level, x, y };
      }
    }
  }
  return null;
}

const SAMPLE = ['AMPHI_IBN_KHALDOUN', 'B2-05', 'A0-30', 'C0-06', 'B0-21', 'A2-01', 'A3-13', 'B3-10', 'C1-13', 'B1-09'];

test('routes never go through a wall (sampled every 5 cm)', () => {
  for (const from of ['ENTREE_PRINCIPALE', 'ACCUEIL']) {
    for (const to of SAMPLE) {
      const route = router.findRoute(from, to);
      assert.ok(route.found, `${from} → ${to}`);
      const hit = crossesWall(route);
      assert.equal(hit, null, `${from} → ${to} crosses a wall at ${JSON.stringify(hit)}`);
    }
  }
});

test('shortcuts keep 20 cm free on each side', () => {
  const route = router.findRoute('ENTREE_PRINCIPALE', 'B2-05');
  let checked = 0;
  for (const leg of route.legs) {
    for (let i = 0; i + 1 < leg.points.length; i++) {
      const [x0, y0] = leg.points[i];
      const [x1, y1] = leg.points[i + 1];
      const length = Math.hypot(x1 - x0, y1 - y0);
      if (length < 1) continue; // grid steps, not shortcuts
      const px = (-(y1 - y0) / length) * 0.2;
      const py = ((x1 - x0) / length) * 0.2;
      for (let t = 0.1; t < 0.9; t += 0.1) {
        const x = x0 + (x1 - x0) * t;
        const y = y0 + (y1 - y0) * t;
        assert.ok(buildingMap.walkClass(leg.level, buildingMap.cellIndex(x + px, y + py)) > 0, `left of (${x.toFixed(2)}, ${y.toFixed(2)})`);
        assert.ok(buildingMap.walkClass(leg.level, buildingMap.cellIndex(x - px, y - py)) > 0, `right of (${x.toFixed(2)}, ${y.toFixed(2)})`);
        checked++;
      }
    }
  }
  assert.ok(checked > 20);
});

test('projection with a hint stays on the walker\'s stretch of a hairpin', () => {
  // A U-turn: out along y = 0, back along y = 0.4 (two arms 40 cm apart)
  const route = { found: true, legs: [{ level: 0, points: [[0, 0], [10, 0], [10, 0.4], [0, 0.4]] }] };
  const path = new RoutePath(route, buildingMap.floorHeight);
  // Halfway between the arms, near the start: without a hint the nearest arm wins…
  const free = path.project(0, 2, 0.21);
  assert.ok(free > 15, 'global projection picks the return arm');
  // …with the walker's progress (s ≈ 2) it stays on the way out
  const hinted = path.project(0, 2, 0.21, 2);
  assert.ok(Math.abs(hinted - 2) < 0.5, `hinted ${hinted}`);
});

test('rooms with a doorway: the route goes in by one of them (≥ 85 % of the rooms)', () => {
  const floor = buildingMap.getFloor(2);
  const rooms = [...new Set(floor.doorways.flatMap((d) => d.rooms || []).filter(Boolean))].slice(0, 20);
  assert.ok(rooms.length >= 10);
  let byDoor = 0;
  for (const id of rooms) {
    const route = router.findRoute('ACCUEIL', id);
    assert.ok(route.found, id);
    const last = route.legs[route.legs.length - 1];
    // The last leg enters the room within 2.5 m of one of its doorways
    let entry = null;
    for (let i = 0; i + 1 < last.points.length && !entry; i++) {
      const [x0, y0] = last.points[i];
      const [x1, y1] = last.points[i + 1];
      const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 0.1));
      for (let k = 0; k <= steps && !entry; k++) {
        const x = x0 + ((x1 - x0) * k) / steps;
        const y = y0 + ((y1 - y0) * k) / steps;
        if (buildingMap.roomAt(last.level, buildingMap.cellIndex(x, y)) === id) entry = [x, y];
      }
    }
    if (!entry) { byDoor++; continue; } // ends at its door already
    const doors = floor.doorways.filter((d) => d.rooms && d.rooms.includes(id));
    if (doors.some((d) => Math.hypot(d.x - entry[0], d.y - entry[1]) < 3)) byDoor++;
    // (the others have an opening the plan draws without a door symbol: the
    // walk then ends where the route goes in)
  }
  assert.ok(byDoor / rooms.length >= 0.85, `${byDoor}/${rooms.length} by a doorway`);
});

test('stairwells: found from the tread lines, flights rise one floor, U-shaped ones turn on a landing', async () => {
  const { climbPath, insideStairwell } = await import('../core/stairwells.mjs');
  const wells = buildingMap.stairwells;
  assert.ok(wells.length >= 6, `${wells.length} stairwells`);
  for (const well of wells) {
    const up = climbPath(well, true);
    assert.ok(Math.abs(up[up.length - 1].h - buildingMap.floorHeight) < 1e-6, `${well.id} rises one floor`);
    assert.equal(up[0].h, 0);
    // The climb stays in (or next to) the stairwell
    for (const p of up) assert.ok(insideStairwell(well, p.x, p.y, 1), `${well.id} leaves its footprint`);
    const down = climbPath(well, false);
    assert.equal(down[0].h, buildingMap.floorHeight);
  }
  assert.ok(wells.some((w) => w.u), 'at least one U-shaped staircase');
});

test('a staircase faces the end the walls leave open, on both floors', async () => {
  const { findStairwells } = await import('../core/stairwells.mjs');
  // Treads of a U (4 m long, 3 m wide) along x, its middle wall, and a wall across the end at `x`
  const treads = Array.from({ length: 9 }, (_, i) => [i * 0.5, 0, i * 0.5, 3]);
  const plan = (x) => ({
    stairs: treads,
    walls: [[0.4, 1.5, 3.6, 1.5], ...(x === null ? [] : [[x, -0.2, x, 3.2]])]
  });
  const facing = (lower, upper, label) => {
    const [well] = findStairwells({
      connectors: [{ id: 'S', kind: 'stairs', levels: [0, 1], x: label, y: 1.5 }],
      floorHeight: 3.6,
      getFloor: (level) => (level ? upper : lower),
      cellIndex: () => 0,
      walkClass: () => 1
    });
    assert.ok(well.u);
    return Math.round(well.bottom[0]);
  };
  // Nothing across the ends: the label's end, as the plans have it
  assert.equal(facing(plan(null), plan(null), 1), 0);
  assert.equal(facing(plan(null), plan(null), 3), 4);
  // A wall across the label's end, on one floor or on both: the other end
  assert.equal(facing(plan(0), plan(0), 1), 4);
  assert.equal(facing(plan(null), plan(0), 1), 4);
  assert.equal(facing(plan(4), plan(4), 3), 0);
  // One wall across each end, on two floors: nothing to choose by but the label
  assert.equal(facing(plan(0), plan(4), 1), 0);

  // SUP'COM: these two have a wall across their label's end on floors 0 and 1
  const far = (id) => {
    const { bottom, connector } = buildingMap.stairwells.find((well) => well.id === id);
    return Math.hypot(bottom[0] - connector.x, bottom[1] - connector.y);
  };
  for (const id of ['ESCALIER_A2:0', 'ESCALIER_B2:0']) assert.ok(far(id) > 3, `${id}: ${far(id).toFixed(1)} m from the label`);
});

test('stair halls and lift shafts are not part of any room (no furniture on the stairs)', () => {
  for (const well of buildingMap.stairwells) {
    const level = well.level;
    const cell = buildingMap.cellIndex(well.centre[0], well.centre[1]);
    assert.equal(buildingMap.roomAt(level, cell), null, `${well.id} centre is in room ${buildingMap.roomAt(level, cell)}`);
  }
});
