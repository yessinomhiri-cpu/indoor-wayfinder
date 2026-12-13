/**
 * ==========================================================================
 * Module       : core/evacuation.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-13
 * Modified     : 2026-12-13
 * Version      : 5.0.0
 * Description  : The way out in an emergency (« Sortie de secours », asked
 *                from the phone linked to the PC):
 *                - exitPlaces: the exits of the building, the `exits` list
 *                  of building.json when there is one, else its main
 *                  entrance (`entrance`);
 *                - evacuationRoute: route to the nearest exit by walking
 *                  cost (Router.findNearest), stairs only
 *                  (EvacuationStrategy: never the lift);
 *                - evacuationText: the line shown on the phone and the PC.
 *                Pure functions on the BuildingMap and the Router: tested in
 *                Node on the real building.
 * ==========================================================================
 */

import { EvacuationStrategy } from './strategies.mjs';

/** Name of an entrance when the building data names none. */
const ENTRANCE_NAME = /^entr[ée]e/i;

/**
 * exitPlaces
 * ----------
 * @param {import('./building.mjs').BuildingMap} buildingMap
 * @returns {string[]} Ids of the places that lead outside (known places only).
 */
export function exitPlaces(buildingMap) {
  if (!buildingMap) return [];
  const profile = buildingMap.profile || {};
  const listed = Array.isArray(profile.exits) && profile.exits.length ? profile.exits : [profile.entrance];
  const ids = [];
  const add = (place) => {
    if (place && !ids.includes(place.id)) ids.push(place.id);
  };
  for (const id of listed) add(id ? buildingMap.getPlace(id) : null);
  if (!ids.length) {
    // Data without an entrance: its entrance places, by kind or by name
    for (const place of buildingMap.getPlaces()) {
      if (place.kind === 'entrance' || (place.kind === 'place' && ENTRANCE_NAME.test(place.name || ''))) add(place);
    }
  }
  return ids;
}

/**
 * evacuationRoute
 * ---------------
 * @param {import('./router.mjs').Router} router
 * @param {Object|string} from – Where the user is: place id or {level, x, y}.
 * @returns {Object} Route to the nearest exit (`target` = the exit), stairs
 *          only, or { found: false, reason }.
 */
export function evacuationRoute(router, from) {
  const exits = exitPlaces(router.buildingMap);
  if (!exits.length) return { found: false, reason: 'aucune sortie connue pour ce bâtiment' };
  if (!from) return { found: false, reason: 'position inconnue' };
  return router.findNearest(from, exits, { strategy: new EvacuationStrategy() });
}

/**
 * evacuationFacts
 * ---------------
 * What travels to the phone (numbers and short names only).
 *
 * @param {Object} result – evacuationRoute() result.
 * @param {Function} levelName – level → « Rez-de-chaussée »…
 * @returns {{t:string, exit?:string, exitId?:string, levelName?:string, distance?:number, floors?:number, reason?:string}}
 *          floors: floors to go down (or up) by the stairs.
 */
export function evacuationFacts(result, levelName) {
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
  const stairs = facts.floors > 0 ? ` par les escaliers (${facts.floors} étage${facts.floors > 1 ? 's' : ''})` : '';
  return `🚨 Évacuation : ${facts.exit} (${facts.levelName}), ${facts.distance} m${stairs}. Jamais l’ascenseur.`;
}
