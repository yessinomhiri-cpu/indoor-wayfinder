/**
 * ==========================================================================
 * Module       : core/place-link.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-10
 * Modified     : 2026-12-25
 * Version      : 5.1.0
 * Description  : What a place QR code holds: a link that opens the app at a
 *                place (`?depart=ID[&destination=ID]`), or a plain place id
 *                (printed QR codes). addressWarning(): why a phone could not
 *                use a QR code made from this page's address (« localhost »,
 *                no https). No DOM: tested in Node.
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
 * What a phone will meet with the QR codes made from this page's address.
 * They carry the address the PC is on: « localhost » means « this device »,
 * so on the phone it leads nowhere; without https, Chrome refuses the
 * camera, WebGPU and WebXR.
 * @param {string} base – Current page address.
 * @returns {string} The warning to show next to the QR code ('' : none).
 */
export function addressWarning(base) {
  const { protocol, hostname } = new URL(base);
  if (hostname === 'localhost' || hostname.endsWith('.localhost') || hostname === '127.0.0.1' || hostname === '[::1]') {
    return '⚠ Cette page est ouverte sur « localhost » : ce nom désigne le PC, le téléphone ne pourra pas ouvrir le QR. Ouvrez sur le PC l’adresse https de l’application, puis scannez.';
  }
  if (protocol !== 'https:') {
    return '⚠ Cette page n’est pas en https : le téléphone l’ouvrira, mais Chrome y refuse la caméra et la réalité augmentée. Ouvrez sur le PC l’adresse https de l’application.';
  }
  return '';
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
