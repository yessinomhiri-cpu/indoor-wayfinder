/**
 * ==========================================================================
 * Module       : core/building-loader.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-11-28
 * Modified     : 2026-11-28
 * Version      : 4.0.0
 * Description  : Loads a building from assets/buildings/:
 *                  index.json            list of buildings + default
 *                  <id>/building.json    profile (name, entrance, aliases,
 *                                        exterior look, access rules, import)
 *                  <id>/map.json         plan data (floors, grid, places…)
 *                The app is not tied to SUP'COM: adding a building is adding
 *                a folder; ?building=<id> selects it.
 * ==========================================================================
 */

import { BuildingMap } from './building.mjs';

/** Default location of the building catalogue (relative to the page). */
export const BUILDINGS_URL = 'assets/buildings/index.json';

async function fetchJson(url, what) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${what} introuvable (${response.status})`);
  return response.json();
}

/**
 * loadBuilding
 * ------------
 * @param {Object} [options]
 * @param {string} [options.id] – Building id (default: the catalogue's default).
 * @param {string} [options.catalogue] – URL of index.json.
 * @returns {Promise<BuildingMap>} Building with its profile.
 */
export async function loadBuilding({ id = null, catalogue = BUILDINGS_URL } = {}) {
  const catalogueUrl = new URL(catalogue, document.baseURI);
  const index = await fetchJson(catalogueUrl, 'Liste des bâtiments');
  const entry = index.buildings.find((building) => building.id === (id || index.default)) || index.buildings[0];
  if (!entry) throw new Error('Aucun bâtiment déclaré');
  const profileUrl = new URL(entry.profile, catalogueUrl);
  const profile = await fetchJson(profileUrl, `Profil du bâtiment ${entry.id}`);
  const data = await fetchJson(new URL(profile.map || 'map.json', profileUrl), `Plan du bâtiment ${entry.id}`);
  return new BuildingMap(data, { ...profile, id: profile.id || entry.id, url: profileUrl.href });
}
