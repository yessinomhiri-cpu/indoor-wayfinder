/**
 * ==========================================================================
 * Module       : core/evacuation.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-13
 * Modified     : 2026-12-13
 * Version      : 5.0.0 (every doorway onto the open air is an exit, open from inside at any time; already outside: move away)
 * Description  : The way out in an emergency (« Sortie de secours », on the
 *                main page, in the guidance modes and on the linked phone):
 *                - exitPlaces: the exits of the building: the `exits` list
 *                  of building.json when there is one (places or doors),
 *                  else every doorway of an outside door that leads to the
 *                  open air (BuildingMap.exits), else its main entrance;
 *                - evacuationRoute: route to the nearest exit by walking
 *                  cost, in one Dijkstra (Router.findNearest), stairs only
 *                  (EvacuationStrategy: never the lift, the doors open from
 *                  inside); already in the open air: no route, move away;
 *                - evacuationText: the line shown on the phone and the PC.
 *                Pure functions on the BuildingMap and the Router: tested in
 *                Node on the real building.
 * ==========================================================================
 */

import { EvacuationStrategy } from './strategies.mjs';

/** Name of an entrance when the building data names none. */
const ENTRANCE_NAME = /^entr[ée]e/i;

/** Shown when the user is already outside. */
export const OUTSIDE_TEXT = 'Vous êtes déjà dehors : éloignez-vous du bâtiment et ne rentrez pas.';

/**
 * exitPlaces
 * ----------
 * @param {import('./building.mjs').BuildingMap} buildingMap
 * @returns {string[]} Ids of the places that lead outside (known ones only,
 *          once each): the building's `exits` list (a door there stands for
 *          all its doorways), else the exits found on the plan, else the
 *          main entrance, else the places called « Entrée … ».
 */
export function exitPlaces(buildingMap) {
  if (!buildingMap) return [];
  const profile = buildingMap.profile || {};
  const exits = buildingMap.exits || [];
  const ids = [];
  const add = (place) => {
    if (place && !ids.includes(place.id)) ids.push(place.id);
  };
  if (Array.isArray(profile.exits)) {
    for (const id of profile.exits) {
      const ways = exits.filter((exit) => exit.door === id);
      if (ways.length) ways.forEach(add);
      else add(id ? buildingMap.getPlace(id) : null);
    }
  }
  if (!ids.length) exits.forEach(add);
  if (!ids.length && profile.entrance) add(buildingMap.getPlace(profile.entrance));
  if (!ids.length) {
    // Data without an entrance: its entrance places, by kind or by name
    for (const place of buildingMap.getPlaces()) {
      if (place.kind === 'entrance' || (place.kind === 'place' && ENTRANCE_NAME.test(place.name || ''))) add(place);
    }
  }
  return ids;
}

/**
 * isOutside
 * ---------
 * @param {import('./building.mjs').BuildingMap} buildingMap
 * @param {Object|string} from – Place id or {level, x, y}.
 * @returns {boolean} True when that point is in the open air around the
 *          building (not in a courtyard closed by it).
 */
export function isOutside(buildingMap, from) {
  if (!buildingMap || !from || typeof buildingMap.isOpenAir !== 'function') return false;
  const point = typeof from === 'string' ? buildingMap.getPlace(from) : from;
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return false;
  return buildingMap.isOpenAir(point.level ?? 0, point.x, point.y);
}

/**
 * evacuationRoute
 * ---------------
 * @param {import('./router.mjs').Router} router
 * @param {Object|string} from – Where the user is: place id or {level, x, y}.
 * @returns {Object} Route to the nearest exit (`target` = the exit), stairs
 *          only; { found: true, outside: true, target: null } when the user
 *          is already outside; or { found: false, reason }.
 */
export function evacuationRoute(router, from) {
  const strategy = new EvacuationStrategy();
  const exits = exitPlaces(router.buildingMap);
  if (!exits.length) return { found: false, reason: 'aucune sortie connue pour ce bâtiment' };
  if (!from) return { found: false, reason: 'position inconnue' };
  if (isOutside(router.buildingMap, from)) return outsideResult(strategy, 0);
  const route = router.findNearest(from, exits, { strategy });
  // A room with no doorway on the plan whose nearest connected point is
  // already outside (a kiosk in the yard): out of it, not round the building
  if (route.found && startsOutside(router.buildingMap, route)) return outsideResult(strategy, route.gap || 0);
  return route;
}

/** Result for a user already outside (gap: metres to the open air from a room missing its door on the plan). */
function outsideResult(strategy, gap) {
  return {
    found: true, outside: true, target: null, distance: 0, gap, legs: [],
    steps: [{ kind: 'arrive', text: OUTSIDE_TEXT }], strategy: strategy.label
  };
}

/** @returns {boolean} True when a route starts in the open air (its start cell, after leaving a pocket of the plan). */
function startsOutside(buildingMap, route) {
  const from = route.from;
  if (!from || !Number.isInteger(from.cell) || typeof buildingMap.openAir !== 'function') return false;
  const open = buildingMap.openAir(from.level);
  return Boolean(open && open[from.cell]);
}

/**
 * evacuationFacts
 * ---------------
 * What travels to the phone (numbers and short names only).
 *
 * @param {Object} result – evacuationRoute() result.
 * @param {Function} levelName – level → « Rez-de-chaussée »…
 * @returns {{t:string, exit?:string, exitId?:string|null, levelName?:string, distance?:number, floors?:number, outside?:boolean, reason?:string}}
 *          floors: floors to go down (or up) by the stairs; outside: the
 *          user is already out of the building (distance: to the open air
 *          from a room whose door is missing on the plan, else 0).
 */
export function evacuationFacts(result, levelName) {
  if (result && result.found && result.outside) {
    return { t: 'emergency-route', exit: '', exitId: null, levelName: '', distance: Math.round(result.gap || 0), floors: 0, outside: true };
  }
  if (!result || !result.found || !result.target) {
    return { t: 'emergency-none', reason: (result && result.reason) || 'aucun itinéraire' };
  }
  return {
    t: 'emergency-route',
    exit: result.target.name,
    exitId: result.target.id,
    levelName: levelName(result.target.level),
    distance: Math.round(result.distance),
    floors: floorsChanged(result)
  };
}

/**
 * floorsChanged
 * -------------
 * @param {Object} route – Router result.
 * @returns {number} Floors gone up or down along the route (from Local
 *          B2-05 on the 2nd floor to the entrance: 2).
 */
export function floorsChanged(route) {
  const legs = (route && route.legs) || [];
  let floors = 0;
  for (let i = 1; i < legs.length; i++) floors += Math.abs(legs[i].level - legs[i - 1].level);
  return floors;
}

/**
 * evacuationText
 * --------------
 * @param {Object} facts – evacuationFacts() (or the message the phone got).
 * @returns {string} The line shown on the screens.
 */
export function evacuationText(facts) {
  if (!facts || facts.t !== 'emergency-route') {
    const reason = facts && facts.reason ? ` (${facts.reason})` : '';
    return `🚨 Aucune sortie trouvée d’ici${reason} : suivez les panneaux « Sortie » et les consignes du personnel.`;
  }
  if (facts.outside) {
    return facts.distance > 0
      ? `🚨 Sortez à l’air libre (≈ ${facts.distance} m, porte absente du plan), puis éloignez-vous du bâtiment et ne rentrez pas.`
      : `🚨 ${OUTSIDE_TEXT}`;
  }
  const stairs = facts.floors > 0 ? ` par les escaliers (${facts.floors} étage${facts.floors > 1 ? 's' : ''})` : '';
  return `🚨 Évacuation : sortez par ${facts.exit} (${facts.levelName}), ${facts.distance} m${stairs}. Jamais l’ascenseur.`;
}
