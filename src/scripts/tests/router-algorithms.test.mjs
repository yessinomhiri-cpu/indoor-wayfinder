/**
 * ==========================================================================
 * Module       : tests/router-algorithms.test.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-13
 * Modified     : 2026-12-13
 * Version      : 5.0.0
 * Description  : Node tests of the search algorithm of core/router.mjs:
 *                Dijkstra by default (design notebook), the optional A*
 *                returns routes of the same cost while exploring fewer
 *                cells, and its straight-line heuristic stays consistent
 *                across the vertical edges (stairs and lifts).
 * ==========================================================================
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTestBuilding } from './helpers.mjs';
import { Router } from '../core/router.mjs';
import { AvoidStairsStrategy, ShortestPathStrategy } from '../core/strategies.mjs';

const buildingMap = loadTestBuilding();
const router = new Router(buildingMap);

/** Same floor change, start and end for two routes. */
function assertSameTrip(a, b) {
  assert.equal(a.found, true);
  assert.equal(b.found, true);
  assert.equal(a.legs[0].level, b.legs[0].level);
  assert.equal(a.legs.at(-1).level, b.legs.at(-1).level);
  // Equal costs; smoothing may pick another of two equal paths (≤ 1 m apart)
  assert.ok(Math.abs(a.cost - b.cost) < 0.01, `${a.cost} vs ${b.cost}`);
  assert.ok(Math.abs(a.distance - b.distance) < 1, `${a.distance} vs ${b.distance}`);
}

test('router: Dijkstra by default, as chosen in the design notebook', () => {
  assert.equal(new Router(buildingMap).useHeuristic, false);
  assert.equal(router.algorithm, 'Dijkstra');
  const route = router.findRoute('A2-05', 'A2-20');
  assert.equal(route.algorithm, 'Dijkstra');
  assert.ok(Number.isInteger(route.explored) && route.explored > 0);
});

test('router: the optional A* gives routes of the same cost and explores fewer cells', () => {
  const pairs = [['A2-05', 'A2-20'], ['ENTREE_PRINCIPALE', 'AMPHI_IBN_KHALDOUN'], ['ENTREE_PRINCIPALE', 'A2-05']];
  try {
    for (const [from, to] of pairs) {
      router.useHeuristic = false;
      const dijkstra = router.findRoute(from, to);
      router.useHeuristic = true;
      const astar = router.findRoute(from, to);
      assert.equal(astar.algorithm, 'A*');
      assertSameTrip(dijkstra, astar);
      assert.ok(astar.explored < dijkstra.explored, `${from} → ${to}: ${astar.explored} ≥ ${dijkstra.explored}`);
    }
  } finally {
    router.useHeuristic = false;
  }
});

test('router: A* stays exact with the accessible strategy (lifts only)', () => {
  const accessible = new Router(buildingMap, new AvoidStairsStrategy());
  const dijkstra = accessible.findRoute('ENTREE_PRINCIPALE', 'A2-05');
  accessible.useHeuristic = true;
  const astar = accessible.findRoute('ENTREE_PRINCIPALE', 'A2-05');
  assertSameTrip(dijkstra, astar);
  const exits = astar.legs.filter((leg) => leg.exit).map((leg) => leg.exit.kind);
  assert.ok(exits.length > 0, 'the route changes floors');
  assert.ok(!exits.includes('stairs'), exits.join(', '));
});

test('router: the A* heuristic is consistent on the vertical edges (no edge moves farther than it costs)', () => {
  const n = buildingMap.cellsPerFloor;
  let links = 0;
  for (const strategy of [new ShortestPathStrategy(), new AvoidStairsStrategy()]) {
    for (const [node, edges] of router.verticalLinks) {
      for (const link of edges) {
        const price = strategy.connectorCost(link.connector, link.levels);
        if (!Number.isFinite(price)) continue;
        const [x0, y0] = buildingMap.cellCentre(node % n);
        const [x1, y1] = buildingMap.cellCentre(link.to % n);
        assert.ok(Math.hypot(x1 - x0, y1 - y0) <= price, `${link.connector.id}: moves more than its cost`);
        links++;
      }
    }
  }
  assert.ok(links > 10);
});
