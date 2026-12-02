/**
 * ==========================================================================
 * Module       : core/route-steps.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-11-04
 * Modified     : 2026-11-28
 * Version      : 4.0.0 (split from navigation.js)
 * Description  : Turn-by-turn steps of a route in French, with compass
 *                directions and the floor names of the building.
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
  steps.push({ kind: 'arrive', text: `Arrivée : ${goalName}`, level: goal.level });
  return steps;
}

function describeTurn(from, to) {
  const delta = (((to - from) % 360) + 540) % 360 - 180; // −180…180, + = right
  const magnitude = Math.abs(delta);
  if (magnitude < 30) return 'continuez tout droit';
  if (magnitude > 150) return 'faites demi-tour';
  const side = delta > 0 ? 'droite' : 'gauche';
  return magnitude < 60 ? `légèrement à ${side}` : `tournez à ${side}`;
}
