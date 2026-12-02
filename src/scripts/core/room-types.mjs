/**
 * ==========================================================================
 * Module       : core/room-types.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-11-28
 * Modified     : 2026-11-28
 * Version      : 4.0.0
 * Description  : What a room is used for (classroom, office, lab, library,
 *                cafeteria, amphitheatre, storage, toilets), from its name
 *                when the plan names it, otherwise from its area. Drives the
 *                furniture of the 3D interior and the icons of the search.
 *                Generic: the building profile may add name patterns
 *                ("roomTypes": { "lab": "^TP|réseau" , … }).
 * ==========================================================================
 */

export const ROOM_TYPE = Object.freeze({
  CLASSROOM: 'classroom',
  OFFICE: 'office',
  LAB: 'lab',
  LIBRARY: 'library',
  CAFETERIA: 'cafeteria',
  AMPHI: 'amphi',
  STORAGE: 'storage',
  SANITARY: 'sanitary',
  MEETING: 'meeting'
});

/** French labels for the UI. */
export const ROOM_TYPE_LABEL = Object.freeze({
  classroom: 'Salle de cours',
  office: 'Bureau',
  lab: 'Laboratoire',
  library: 'Bibliothèque',
  cafeteria: 'Restauration',
  amphi: 'Amphithéâtre',
  storage: 'Local technique',
  sanitary: 'Sanitaires',
  meeting: 'Salle de réunion'
});

/** Default name patterns (French plans), most specific first. */
const DEFAULT_PATTERNS = [
  ['amphi', /amphi/i],
  ['sanitary', /\b(wc|toilettes?|sanitaires?)\b/i],
  ['library', /biblioth|médiath|mediath|lecture/i],
  ['cafeteria', /restaurant|buvette|cafét|cafet|foyer|cantine/i],
  ['lab', /labo|\bTP\b|informatique|atelier|réseau|electronique|électronique/i],
  ['meeting', /réunion|reunion|conseil|conférence|conference/i],
  ['office', /bureau|direction|secr[ée]tariat|administration|scolarit|accueil|ordre|service|chef|doyen/i],
  ['classroom', /salle|classe|cours/i]
];

/**
 * roomTypeOf
 * ----------
 * @param {Object} place – { kind, name, area, official }
 * @param {Object} [profileTypes] – Extra patterns from the building profile.
 * @returns {string} ROOM_TYPE value.
 */
export function roomTypeOf(place, profileTypes = {}) {
  if (!place) return ROOM_TYPE.STORAGE;
  if (place.kind === 'amphi') return ROOM_TYPE.AMPHI;
  const name = place.name || '';
  for (const [type, pattern] of Object.entries(profileTypes)) {
    if (new RegExp(pattern, 'i').test(name)) return type;
  }
  // Generic names ("Local A0-07") say nothing: only real names are matched
  if (!/^local\s/i.test(name)) {
    for (const [type, pattern] of DEFAULT_PATTERNS) if (pattern.test(name)) return type;
  }
  const area = place.area || 0;
  if (area < 9) return ROOM_TYPE.STORAGE;
  if (area < 22) return ROOM_TYPE.OFFICE;
  if (area >= 120) return ROOM_TYPE.LIBRARY;
  // Mid-size unnamed rooms of a school: mostly classrooms, some labs (stable choice per room)
  if (area >= 45 && hash(place.id || name) % 4 === 0) return ROOM_TYPE.LAB;
  return area >= 30 ? ROOM_TYPE.CLASSROOM : ROOM_TYPE.MEETING;
}

/** Small stable hash (same room → same type on every load). */
export function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
