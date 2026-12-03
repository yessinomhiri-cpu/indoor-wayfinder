/**
 * ==========================================================================
 * Module       : render/building/stairs.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-03
 * Modified     : 2026-12-03
 * Version      : 4.3.0
 * Description  : 3D staircases between a floor and the next one, from the
 *                stairwells of core/stairwells.mjs (any building): steps of
 *                17 cm with a lighter nosing, the half-landing and the middle
 *                wall of a U-shaped staircase, handrails following the slope.
 *                One merged mesh per floor; the first-person walk climbs
 *                these flights (render/immersive/immersive-view.mjs).
 * ==========================================================================
 */

import * as THREE from 'three';
import { Soup } from './mesh-soup.mjs';
import { flightsOf } from '../../core/stairwells.mjs';

const STEP = 0.17;              // riser height (m)
const SLAB = 0.15;              // floor slab thickness (as in interior.mjs)
const STONE = new THREE.Color(0xd9d4cc).toArray();
const NOSING = new THREE.Color(0xb8b0a4).toArray();
const WALL = new THREE.Color(0xe7e2d8).toArray();
const RAIL = new THREE.Color(0x6b7280).toArray();

const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, side: THREE.DoubleSide });

/**
 * buildStairs
 * -----------
 * @param {import('../../core/building.mjs').BuildingMap} buildingMap
 * @param {number} level – Floor at the foot of the staircases.
 * @returns {THREE.Mesh|null}
 */
export function buildStairs(buildingMap, level) {
  const soup = new Soup();
  const base = level * buildingMap.floorHeight + SLAB;
  for (const stairwell of buildingMap.stairwells.filter((s) => s.level === level)) {
    const { flights, landing } = flightsOf(stairwell);
    for (const flight of flights) addFlight(soup, flight, base);
    if (landing) {
      soup.box(landing.from, landing.to, landing.width, base, base + landing.h, STONE);
      // Middle wall between the two flights, up to the handrail of the upper flight
      const a = flights[0].from;
      const b = flights[0].to;
      const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
      soup.box(mid(a, flights[1].to), mid(b, flights[1].from), 0.12, base, base + stairwell.rise + 1, WALL);
    }
  }
  if (soup.empty) return null;
  const mesh = new THREE.Mesh(soup.geometry(), material);
  mesh.name = `stairs-${level}`;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** One flight: solid steps (riser and tread) from h0 to h1 and two handrails. */
function addFlight(soup, { from, to, width, h0, h1 }, base) {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  if (length < 0.5) return;
  const ux = (to[0] - from[0]) / length;
  const uy = (to[1] - from[1]) / length;
  const vx = -uy;
  const vy = ux;
  const steps = Math.max(2, Math.round((h1 - h0) / STEP));
  const depth = length / steps;
  const rise = (h1 - h0) / steps;
  const half = width / 2;
  const at = (a, c) => [from[0] + ux * a + vx * c, from[1] + uy * a + vy * c];
  for (let k = 0; k < steps; k++) {
    const top = base + h0 + (k + 1) * rise;
    // Step mass, then a lighter nosing strip at its front edge
    soup.box(at((k + 0.5) * depth, -half), at((k + 0.5) * depth, half), depth, base, top, STONE);
    soup.box(at(k * depth + 0.03, -half), at(k * depth + 0.03, half), 0.05, top - 0.02, top + 0.005, NOSING);
  }
  // Handrails: posts and a rail stepping up with the flight (90 cm above the treads)
  for (const side of [-half + 0.05, half - 0.05]) {
    for (let k = 0; k < steps; k += 2) {
      const top = base + h0 + (k + 1) * rise;
      soup.box(at((k + 0.5) * depth - 0.02, side), at((k + 0.5) * depth + 0.02, side), 0.04, top, top + 0.9, RAIL);
      soup.box(at(k * depth, side), at(Math.min(length, (k + 2) * depth), side), 0.05, top + 0.88, top + 0.93, RAIL);
    }
  }
}
