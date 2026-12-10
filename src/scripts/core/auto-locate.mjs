/**
 * ==========================================================================
 * Module       : core/auto-locate.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-10
 * Modified     : 2026-12-10
 * Version      : 4.7.0
 * Description  : Finding where the user is without a QR code, from the
 *                text read on a door plaque (« A2-05 », « Salle A 2.05 »,
 *                « Amphi Ibn Khaldoun »…): plaqueIndex / matchPlaque give
 *                the place of the building, tolerant of the usual reading
 *                mistakes (O/0, I/1, S/5…). Works from any building's data
 *                (room codes « letter, floor, number » and place names).
 *                Pure logic, tested in Node.
 * ==========================================================================
 */

const CODE_ID = /^([A-Z])(\d)-?(\d{2})$/;
// Letter, floor digit, then two digits, with or without separators
const CODE_IN_TEXT = /(?:^|[^A-Z0-9])([A-Z])\s*[-.]?\s*([0-9OIL|])\s*[-–._/ ]?\s*([0-9OILSZBD|]{2})(?![0-9])/g;
const DIGIT = { O: '0', D: '0', I: '1', L: '1', '|': '1', S: '5', Z: '2', B: '8' };
const GENERIC = /^(AMPHITHEATRE|AMPHI|LOCAL|SALLE|BUREAU|LABORATOIRE|LABO)/;

/** Upper case, no accents. */
function plain(text) {
  return String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
}

/** Upper case letters and digits only. */
function squeeze(text) {
  return plain(text).replace(/[^A-Z0-9]/g, '');
}

/**
 * plaqueIndex
 * -----------
 * @param {Iterable<{id:string, name:string, level:number}>} places
 * @returns {{codes: Map<string, string>, names: {key:string, id:string}[]}}
 *   Room codes (« A205 » → 'A2-05') and distinctive names (« IBNKHALDOUN »).
 */
export function plaqueIndex(places) {
  const codes = new Map();
  const names = [];
  for (const place of places) {
    const code = CODE_ID.exec(place.id);
    if (code) codes.set(`${code[1]}${code[2]}${code[3]}`, place.id);
    const key = squeeze(place.name).replace(GENERIC, '');
    if (!code && key.length >= 6) names.push({ key, id: place.id });
  }
  names.sort((a, b) => b.key.length - a.key.length);   // the longest name first
  return { codes, names };
}

/**
 * matchPlaque
 * -----------
 * @param {string|string[]} text – Text read on the plaque (one or more lines).
 * @param {ReturnType<typeof plaqueIndex>} index
 * @returns {{placeId:string, read:string}|null} The place, and what was read.
 */
export function matchPlaque(text, index) {
  const raw = plain(Array.isArray(text) ? text.join(' ') : text);
  for (const match of raw.matchAll(CODE_IN_TEXT)) {
    const floor = DIGIT[match[2]] || match[2];
    const number = [...match[3]].map((c) => DIGIT[c] || c).join('');
    const id = index.codes.get(`${match[1]}${floor}${number}`);
    if (id) return { placeId: id, read: `${match[1]}${floor}-${number}` };
  }
  const squeezed = squeeze(raw);
  for (const { key, id } of index.names) {
    if (squeezed.includes(key)) return { placeId: id, read: key };
  }
  return null;
}
