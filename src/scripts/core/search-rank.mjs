/**
 * ==========================================================================
 * Module       : core/search-rank.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-16
 * Modified     : 2026-12-16
 * Version      : 5.0.0 (out of ui/search-results.mjs: one ranking for the search panel and the visit sheet; room codes typed without their dash; every word of a query; spelling slips)
 * Description  : How well a place matches what the user typed, without the
 *                DOM (tested in Node). Shared by the search panel
 *                (ui/search-results.mjs) and the visit sheet
 *                (ui/visit-sheet.mjs):
 *                  - normalizeSearch: lower case, accents removed, same
 *                    length as the text (the highlight relies on it);
 *                  - searchScore, from the best match down:
 *                      100 the exact name or code (« b205 » or « B2 05 »
 *                          for « B2-05 »: the dash is not needed),
 *                       90 the start of the code,
 *                       80 the start of the name,
 *                       65 the start of a word of the name,
 *                       60 every word of the query starts a word
 *                          (« amphi khal » → Amphi Ibn Khaldoun),
 *                       50 anywhere in the name, 45 in the code,
 *                       30 written as it sounds or with a slip
 *                          (« amfi », « khaldon », « adminstration »),
 *                       15 the letters in order (« kldn »), for names
 *                          only: a query with a digit is a code;
 *                  - matchRanges: the parts of the name to highlight (a
 *                    code typed without its dash marks the code);
 *                  - isMainPlace / compareMatches: on a tie, the official
 *                    (or surveyed) places first.
 * ==========================================================================
 */

/** Characters between the words of a name or a query. */
const WORD_SPLIT = /[\s'’\-_./()]+/;
/** One word (the complement of WORD_SPLIT). */
const WORD = /[^\s'’\-_./()]+/g;

/** Scores of searchScore(), from the best match down. */
export const SEARCH_SCORE = Object.freeze({
  EXACT: 100,
  CODE_START: 90,
  NAME_START: 80,
  WORD_START: 65,
  ALL_WORDS: 60,
  IN_NAME: 50,
  IN_CODE: 45,
  SLIP: 30,
  LETTERS: 15,
  NONE: 0
});

/**
 * normalizeSearch
 * ---------------
 * Lower case, accents removed: « Électronique » → « electronique ». Each
 * character stays one character, so an index in the result is an index in
 * the text (the highlight of the matched part relies on it).
 *
 * @param {*} text
 * @returns {string}
 */
export function normalizeSearch(text) {
  return (text === null || text === undefined ? '' : String(text))
    .toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}

/**
 * searchWords
 * -----------
 * @param {string} text – As typed or as named.
 * @returns {string[]} Its normalised words (« Amphi Ibn-Khaldoun » →
 *          amphi, ibn, khaldoun).
 */
export function searchWords(text) {
  return normalizeSearch(text).split(WORD_SPLIT).filter(Boolean);
}

/** Letters and digits only: « b2-05 » → « b205 ». */
const compact = (text) => text.replace(/[^a-z0-9]/g, '');

/**
 * soundKey
 * --------
 * A word as it sounds, roughly, in French spelling: « ph » → f, « th » → t,
 * y → i, doubled letters once. « amphi » and « amfi », « salle » and
 * « sale » meet.
 *
 * @param {string} word – Normalised.
 * @returns {string}
 */
export function soundKey(word) {
  return word.replace(/ph/g, 'f').replace(/th/g, 't').replace(/y/g, 'i').replace(/(.)\1+/g, '$1');
}

/**
 * typoDistance
 * ------------
 * Fewest slips (a letter missing, added, changed, or two letters swapped)
 * between a typed word and the START of a word: « adminstr » is 1 slip
 * from « administration », still being typed. Gives up above `max`.
 *
 * @param {string} typed
 * @param {string} word
 * @param {number} [max=2]
 * @returns {number} 0…max, or max + 1 when further.
 */
export function typoDistance(typed, word, max = 2) {
  const n = typed.length;
  const m = word.length;
  if (!n) return 0;
  // Optimal string alignment, one row per typed letter; the answer is the
  // best cell of the last row (the closest start of the word)
  let before = null;
  let previous = Array.from({ length: m + 1 }, (_, j) => j);
  for (let i = 1; i <= n; i++) {
    const row = new Array(m + 1);
    row[0] = i;
    let best = i;
    for (let j = 1; j <= m; j++) {
      const change = typed[i - 1] === word[j - 1] ? 0 : 1;
      let value = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + change);
      if (i > 1 && j > 1 && typed[i - 1] === word[j - 2] && typed[i - 2] === word[j - 1]) {
        value = Math.min(value, before[j - 2] + 1);
      }
      row[j] = value;
      if (value < best) best = value;
    }
    if (best > max) return max + 1;
    before = previous;
    previous = row;
  }
  return Math.min(max + 1, ...previous);
}

/**
 * allowedSlips
 * ------------
 * @param {number} length – Letters of a typed word, as it sounds (soundKey()).
 * @returns {number} Slips forgiven: none under 5 letters (too many words
 *          would match), 1 up to 7, 2 from 8.
 */
export function allowedSlips(length) {
  if (length >= 8) return 2;
  if (length >= 5) return 1;
  return 0;
}

/**
 * slipMatch
 * ---------
 * Counted on the sound keys, 3 letters at least: « zzzzz » sounds as « z »
 * and matches nothing (one slip from one letter would match every word).
 *
 * @param {string} typed – A normalised word of the query.
 * @param {string} word – A normalised word of the name or the code.
 * @returns {boolean} The word starts with what was typed, as it sounds, or
 *          within the slips allowed.
 */
export function slipMatch(typed, word) {
  const a = soundKey(typed);
  if (a.length < 3) return false;
  const b = soundKey(word);
  if (b.startsWith(a)) return true;
  const allowed = allowedSlips(a.length);
  return allowed > 0 && typoDistance(a, b, allowed) <= allowed;
}

/**
 * searchScore
 * -----------
 * @param {Object} place – { name, code?, id }.
 * @param {string} query – Already normalised (normalizeSearch()), trimmed.
 * @returns {number} Relevance of the place for the query (SEARCH_SCORE;
 *          0 = no match, 1 without a query: every place).
 */
export function searchScore(place, query) {
  if (!query) return 1;
  const name = normalizeSearch(place.name);
  const code = normalizeSearch(place.code || place.id);
  if (code === query || name === query) return SEARCH_SCORE.EXACT;
  const typed = compact(query);
  const codeLetters = compact(code);
  if (typed && codeLetters === typed) return SEARCH_SCORE.EXACT;
  if (code.startsWith(query) || (typed.length >= 2 && codeLetters.startsWith(typed))) return SEARCH_SCORE.CODE_START;
  if (name.startsWith(query)) return SEARCH_SCORE.NAME_START;
  const words = name.split(WORD_SPLIT).filter(Boolean);
  if (words.some((word) => word.startsWith(query))) return SEARCH_SCORE.WORD_START;
  const queryWords = query.split(WORD_SPLIT).filter(Boolean);
  const known = [...words, ...code.split(WORD_SPLIT).filter(Boolean)];
  const starts = (q) => known.some((word) => word.startsWith(q));
  if (queryWords.length > 1 && queryWords.every(starts)) return SEARCH_SCORE.ALL_WORDS;
  if (name.includes(query)) return SEARCH_SCORE.IN_NAME;
  if (code.includes(query)) return SEARCH_SCORE.IN_CODE;
  if (queryWords.length && queryWords.every((q) => starts(q) || known.some((word) => slipMatch(q, word)))) {
    return SEARCH_SCORE.SLIP;
  }
  // Letters in order: « kldn » → « ibn khaldoun ». Not for a code (« a2-0 »
  // would find « Local B2-08 » through « local »)
  if (/\d/.test(query)) return SEARCH_SCORE.NONE;
  let i = 0;
  for (const ch of name) if (ch === query[i]) i++;
  return i === query.length && query.length >= 3 ? SEARCH_SCORE.LETTERS : SEARCH_SCORE.NONE;
}

/**
 * matchRanges
 * -----------
 * The parts of a name to highlight for a query: the query itself when the
 * name holds it, else a code typed without its dash, else the start of
 * each word the query's words begin.
 *
 * @param {string} text – The name as shown.
 * @param {string} query – Normalised (normalizeSearch()), trimmed.
 * @returns {Array<[number, number]>} [start, end) in the text, sorted,
 *          never overlapping; [] when nothing is to be marked.
 */
export function matchRanges(text, query) {
  if (!query || !text) return [];
  const normal = normalizeSearch(text);
  const whole = normal.indexOf(query);
  if (whole >= 0) return [[whole, whole + query.length]];
  // A code typed without its dash (« b205 », « b2 05 »): the code in the
  // name, dash included
  const typed = compact(query);
  if (/\d/.test(typed) && typed.length >= 2) {
    const kept = [];
    for (let i = 0; i < normal.length; i++) if (/[a-z0-9]/.test(normal[i])) kept.push(i);
    const at = kept.map((i) => normal[i]).join('').indexOf(typed);
    if (at >= 0) return [[kept[at], kept[at + typed.length - 1] + 1]];
  }
  const words = [...normal.matchAll(WORD)];
  const used = new Set();
  const ranges = [];
  for (const q of query.split(WORD_SPLIT).filter(Boolean)) {
    const hit = words.find((word) => !used.has(word.index) && word[0].startsWith(q));
    if (!hit) continue;
    used.add(hit.index);
    ranges.push([hit.index, hit.index + q.length]);
  }
  return ranges.sort((a, b) => a[0] - b[0]);
}

/**
 * isMainPlace
 * -----------
 * @param {Object} place
 * @returns {boolean} An official place of the building, or one named in
 *          the survey mode: listed before the others on a tie.
 */
export function isMainPlace(place) {
  return Boolean(place && (place.official || place.surveyed));
}

/**
 * compareMatches
 * --------------
 * Sort order of the matches: the best score first, then the main places.
 * Callers add their own last criteria (distance, name…).
 *
 * @param {{place:Object, relevance:number}} a
 * @param {{place:Object, relevance:number}} b
 * @returns {number}
 */
export function compareMatches(a, b) {
  return b.relevance - a.relevance || Number(isMainPlace(b.place)) - Number(isMainPlace(a.place));
}
