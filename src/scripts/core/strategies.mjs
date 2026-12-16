/**
 * ==========================================================================
 * Module       : core/strategies.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-11-04
 * Modified     : 2026-12-13
 * Version      : 5.0.0 (EvacuationStrategy: stairs only, never the lift, the exits open from inside at any time)
 * Description  : Route strategies (Strategy pattern): how a route may use the
 *                vertical connectors of the building (stairs, lifts).
 * ==========================================================================
 */

// ===========================================================================
// Strategy Pattern – which vertical connectors a route may use
// ===========================================================================

/**
 * RouteStrategy (base class)
 * --------------------------
 * A strategy prices the vertical edges (stairs, lifts) of the graph.
 * Returning Infinity removes the edge.
 */
export class RouteStrategy {
  /** @returns {string} Human-readable name. */
  get label() { return 'Itinéraire'; }

  /**
   * @returns {boolean} True when the doors on the opening hours count as
   *          open whatever the time (an evacuation: they open from inside).
   */
  get opensExits() { return false; }

  /**
   * connectorCost
   * -------------
   * @param {{kind:string}} connector – Stair or lift.
   * @param {number} levels – Number of floors climbed or descended.
   * @returns {number} Cost in metres-equivalent.
   */
  connectorCost(connector, levels) {
    throw new Error('RouteStrategy.connectorCost() must be overridden');
  }
}

/**
 * ShortestPathStrategy
 * --------------------
 * Shortest walk: stairs ≈ 7 m per floor, lifts ≈ 15 m wait + 3 m per floor.
 */
export class ShortestPathStrategy extends RouteStrategy {
  get label() { return 'Plus court chemin'; }
  connectorCost(connector, levels) {
    return connector.kind === 'stairs' ? 7 * levels : 15 + 3 * levels;
  }
}

/**
 * AvoidStairsStrategy
 * -------------------
 * Accessible route: lifts only (wheelchair, luggage, injury).
 */
export class AvoidStairsStrategy extends RouteStrategy {
  get label() { return 'Sans escaliers (ascenseurs)'; }
  connectorCost(connector, levels) {
    return connector.kind === 'stairs' ? Infinity : 15 + 3 * levels;
  }
}

/**
 * EvacuationStrategy
 * ------------------
 * Way out in an emergency: stairs only. A lift is never part of an
 * evacuation route (it can stop between floors, its shaft draws the smoke).
 * The outside doors open from inside at any time (panic bars): out of the
 * opening hours they are still a way out, unless set closed.
 */
export class EvacuationStrategy extends RouteStrategy {
  get label() { return 'Évacuation (escaliers, jamais l’ascenseur)'; }
  get opensExits() { return true; }
  connectorCost(connector, levels) {
    return connector.kind === 'lift' ? Infinity : 7 * levels;
  }
}
