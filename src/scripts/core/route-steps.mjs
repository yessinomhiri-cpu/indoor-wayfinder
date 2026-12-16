/**
 * ==========================================================================
 * Module       : core/route-steps.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-11-04
 * Modified     : 2026-12-13
 * Version      : 5.0.0 (doors crossed placed where they are crossed, not always first or last; arrival outside for an exit; split from navigation.js)
 * Description  : Turn-by-turn steps of a route in French, with compass
 *                directions and the floor names of the building, and the
 *                doors crossed (« Entrez par / Sortez par ») in their place.
 * ==========================================================================
 */

import { bearingOf, bearingToCardinal, angleBetween } from './geometry.mjs';

// ===========================================================================
// Turn-by-turn instructions
// ===========================================================================

const lower = (text) => text.charAt(0).toLowerCase() + text.slice(1);
const levelName = (buildingMap, level) => lower(buildingMap.levelName(level));
const toLevel = (buildingMap, level) => (level === 0 ? `au ${levelName(buildingMap, level)}` : `à l’${levelName(buildingMap, level)}`);

/**
 * buildSteps
 * ----------
 * Turns per-floor polylines into readable steps with compass bearings:
 * straight segments are merged when they change direction by < 30°.
 */
export function buildSteps(legs, start, goal, buildingMap) {
  const steps = [];
  const startName = start.place ? start.place.name : 'votre position';
  steps.push({ kind: 'start', text: `Départ : ${startName} (${levelName(buildingMap, start.level)})`, level: start.level });

  for (const leg of legs) {
    const segments = [];
    for (let i = 1; i < leg.points.length; i++) {
      const [x0, y0] = leg.points[i - 1];
      const [x1, y1] = leg.points[i];
      const length = Math.hypot(x1 - x0, y1 - y0);
      if (length < 0.5) continue;
      const bearing = bearingOf(x0, y0, x1, y1);
      const previous = segments[segments.length - 1];
      if (previous && angleBetween(previous.bearing, bearing) < 30) {
        previous.length += length;
        previous.end = [x1, y1];
        continue;
      }
      segments.push({ bearing, length, start: [x0, y0], end: [x1, y1] });
    }

    let previousBearing = null;
    for (const segment of segments) {
      const turn = previousBearing === null ? '' : `${describeTurn(previousBearing, segment.bearing)}, puis `;
      const text = `${turn ? turn[0].toUpperCase() + turn.slice(1) : 'M'}${turn ? 'm' : ''}archez ${Math.round(segment.length)} m vers le ${bearingToCardinal(segment.bearing)}`;
      steps.push({
        kind: 'walk',
        text,
        distance: segment.length,
        bearing: segment.bearing,
        level: leg.level,
        start: segment.start,
        end: segment.end
      });
      previousBearing = segment.bearing;
    }

    if (leg.exit) {
      const verb = leg.exit.kind === 'lift' ? 'Prenez l’ascenseur' : 'Prenez l’escalier';
      steps.push({
        kind: leg.exit.kind,
        text: `${verb} (${leg.exit.name}) jusqu’${toLevel(buildingMap, leg.exit.toLevel)}`,
        level: leg.level,
        toLevel: leg.exit.toLevel,
        connector: leg.exit.id
      });
    }
  }

  const goalName = goal.place ? goal.place.name : 'destination';
  const outside = goal.place && goal.place.kind === 'exit';
  steps.push({ kind: 'arrive', text: outside ? `Arrivée : à l’extérieur, ${goalName}` : `Arrivée : ${goalName}`, level: goal.level });
  return steps;
}

/**
 * placeDoorSteps
 * --------------
 * Puts « Entrez par / Sortez par » among the steps where the door is
 * crossed: before the walking step on that floor that passes nearest to
 * the threshold when the threshold is in its first half, after it
 * otherwise. Without a walking step on that floor: an entrance just after
 * the start, an exit just before the arrival.
 *
 * @param {Object[]} steps – buildSteps() result (changed in place).
 * @param {{door:Object, level:number, entering:boolean, x:number, y:number}[]} crossings – In route order.
 * @returns {Object[]} The steps.
 */
export function placeDoorSteps(steps, crossings) {
  const placed = crossings.map((crossing, order) => {
    let best = -1;
    let bestDistance = Infinity;
    let along = 0;
    steps.forEach((step, index) => {
      if (step.kind !== 'walk' || step.level !== crossing.level || !step.start || !step.end) return;
      const near = nearestOnSegment(crossing.x, crossing.y, step.start, step.end);
      if (near.distance < bestDistance) {
        bestDistance = near.distance;
        best = index;
        along = near.t;
      }
    });
    let at;
    if (best >= 0) at = along < 0.5 ? best : best + 1;
    else at = crossing.entering ? Math.min(1, steps.length) : Math.max(steps.length - 1, 0);
    const step = {
      kind: 'door',
      text: `${crossing.entering ? 'Entrez' : 'Sortez'} par : ${crossing.door.name}`,
      level: crossing.level,
      door: crossing.door.id
    };
    return { at, order, step };
  });
  // From the last place backwards, so the earlier places stay right; two
  // doors at one place keep the route order
  placed.sort((a, b) => b.at - a.at || b.order - a.order);
  for (const { at, step } of placed) steps.splice(at, 0, step);
  return steps;
}

/** @returns {{distance:number, t:number}} Distance from a point to a segment, and where along it (0…1). */
function nearestOnSegment(x, y, [x0, y0], [x1, y1]) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const span = dx * dx + dy * dy;
  const t = span ? Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / span)) : 0;
  return { distance: Math.hypot(x0 + dx * t - x, y0 + dy * t - y), t };
}

function describeTurn(from, to) {
  const delta = (((to - from) % 360) + 540) % 360 - 180; // −180…180, + = right
  const magnitude = Math.abs(delta);
  if (magnitude < 30) return 'continuez tout droit';
  if (magnitude > 150) return 'faites demi-tour';
  const side = delta > 0 ? 'droite' : 'gauche';
  return magnitude < 60 ? `légèrement à ${side}` : `tournez à ${side}`;
}
