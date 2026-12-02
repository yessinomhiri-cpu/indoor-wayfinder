/**
 * ==========================================================================
 * Module       : tests/helpers.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-11-28
 * Modified     : 2026-11-28
 * Version      : 4.0.0
 * Description  : Shared test fixtures: loads a building (profile + plan)
 *                from src/assets/buildings without a browser.
 * ==========================================================================
 */

import { readFileSync } from 'node:fs';
import { BuildingMap } from '../core/building.mjs';

const readJson = (url) => JSON.parse(readFileSync(url, 'utf8'));

/** @returns {{profile: Object, data: Object}} Raw profile and plan data. */
export function readBuildingFiles(id = 'supcom') {
  const folder = new URL(`../../assets/buildings/${id}/`, import.meta.url);
  const profile = readJson(new URL('building.json', folder));
  const data = readJson(new URL(profile.map || 'map.json', folder));
  return { profile, data };
}

/** @returns {BuildingMap} The building, as loaded by the app. */
export function loadTestBuilding(id = 'supcom') {
  const { profile, data } = readBuildingFiles(id);
  return new BuildingMap(data, profile);
}
