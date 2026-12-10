/**
 * ==========================================================================
 * Module       : core/place-link.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-10
 * Modified     : 2026-12-10
 * Version      : 4.5.0
 * Description  : What a place QR code holds: a link that opens the app at a
 *                place (`?depart=ID[&destination=ID]`), or a plain place id
 *                (printed QR codes). No DOM: tested in Node.
 * ==========================================================================
 */

/**
 * Link of a place's QR code: the app, started at that place.
 * @param {string} placeId
 * @param {string} base – Current page address (its query is dropped).
 * @param {string|null} [destinationId] – Destination to carry along.
 * @returns {string}
 */
export function placeLink(placeId, base, destinationId = null) {
  const url = new URL('./', base);
  url.search = '';
  url.hash = '';
  url.searchParams.set('depart', placeId);
  if (destinationId) url.searchParams.set('destination', destinationId);
  return url.toString();
}

/**
 * What a scanned QR code says: a plain place id (printed QR codes) or a
 * place link (`?depart=ID[&destination=ID]`).
 * @param {string} text
 * @returns {{placeId: string, destinationId: string|null}}
 */
export function readPlaceQr(text) {
  const value = String(text || '').trim();
  if (/^https?:\/\//i.test(value)) {
    try {
      const params = new URL(value).searchParams;
      if (params.get('depart')) return { placeId: params.get('depart'), destinationId: params.get('destination') || null };
    } catch { /* not a URL after all */ }
  }
  return { placeId: value, destinationId: null };
}
