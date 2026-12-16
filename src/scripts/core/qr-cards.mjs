/**
 * ==========================================================================
 * Module       : core/qr-cards.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-16
 * Modified     : 2026-12-16
 * Version      : 5.0.0
 * Description  : What the printed QR cards of a building say (qr-cards.html):
 *                the building's cards (`qrCodes` of building.json, else its
 *                official places) or the places asked, floor by floor; each
 *                card's link `…/?depart=ID` (the same as « QR du départ »:
 *                the phone's camera opens the app placed there, the app's
 *                scanner reads it too); and the A4 pages they fill, 6 cards
 *                per page. No DOM: tested in Node.
 * ==========================================================================
 */

import { checkpointPlaces } from './checkpoints.mjs';
import { placeLink } from './place-link.mjs';

/** Cards per A4 page: 2 columns × 3 rows of about 9 × 9 cm. */
export const CARDS_PER_PAGE = 6;

/** What the card asks the visitor to do. */
export const QR_CARD_HINT = 'Scannez ce QR : l’application vous place ici, puis choisissez votre destination.';

/**
 * qrCards
 * -------
 * @param {import('./building.mjs').BuildingMap} buildingMap
 * @param {Object} options
 * @param {string} options.base – Address of a page of the app (the link
 *        opens the app next to it).
 * @param {string[]|null} [options.ids] – Places to print instead of the
 *        building's cards (any place: a room, a staircase…).
 * @returns {{cards:Object[], unknown:string[]}} The cards ({id, name, level,
 *          levelName, link}) floor by floor then by name, and the ids asked
 *          that are no place of the building.
 */
export function qrCards(buildingMap, { base, ids = null }) {
  const unknown = [];
  let places;
  if (ids && ids.length) {
    places = [];
    for (const id of ids) {
      const place = buildingMap.getPlace(String(id).trim());
      if (!place) unknown.push(String(id).trim());
      else if (!places.includes(place)) places.push(place);
    }
  } else {
    places = checkpointPlaces(buildingMap);
  }
  const floorOrder = (level) => {
    const index = buildingMap.levels.indexOf(level);
    return index < 0 ? Number.MAX_SAFE_INTEGER : index;
  };
  const cards = places
    .map((place) => ({
      id: place.id,
      name: place.name,
      level: place.level,
      levelName: buildingMap.levelName(place.level),
      link: placeLink(place.id, base)
    }))
    .sort((a, b) => floorOrder(a.level) - floorOrder(b.level) || a.name.localeCompare(b.name, 'fr', { numeric: true }));
  return { cards, unknown };
}

/**
 * cardPages
 * ---------
 * @param {Object[]} cards
 * @param {number} [perPage=CARDS_PER_PAGE]
 * @returns {Object[][]} The cards of each printed page.
 */
export function cardPages(cards, perPage = CARDS_PER_PAGE) {
  const size = Math.max(1, Math.floor(perPage));
  const pages = [];
  for (let i = 0; i < cards.length; i += size) pages.push(cards.slice(i, i + size));
  return pages;
}

/**
 * cardsSummary
 * ------------
 * @param {number} count – Cards.
 * @param {number} pages – A4 pages.
 * @param {string} buildingName
 * @returns {string} « 15 cartes QR · SUP'COM · 3 pages A4 ».
 */
export function cardsSummary(count, pages, buildingName) {
  if (!count) return `Aucune carte QR à imprimer · ${buildingName}`;
  return `${count} carte${count > 1 ? 's' : ''} QR · ${buildingName} · ${pages} page${pages > 1 ? 's' : ''} A4`;
}
