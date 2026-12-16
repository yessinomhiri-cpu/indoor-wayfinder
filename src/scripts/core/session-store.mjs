/**
 * ==========================================================================
 * Module       : core/session-store.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-15
 * Modified     : 2026-12-16
 * Version      : 5.0.0 (EXACT_SOURCES exported: the app finds the way out again from a start the user gives)
 * Description  : The last known position of the user, kept on the device
 *                (localStorage: nothing leaves the phone). The page opened
 *                again later offers « Continuer » from there and the trip's
 *                destination, or a new scan when the position is old or was
 *                only estimated (step counter, AR tracking, GPS): the QR
 *                codes stay the reference indoors (design notebook §8).
 *                « Sortie de secours » with no position yet starts from a
 *                recent exact one rather than waiting for a scan.
 *                - SessionStore: save / load / clear, one record per
 *                  device, checked on loading (another building, too old,
 *                  damaged: forgotten);
 *                - sessionAge, isSessionFresh, ageText, resumeText,
 *                  sessionStart: what the resume banner shows and does.
 *                Storage and clock are injected: tested in Node
 *                (tests/session-store.test.mjs).
 * ==========================================================================
 */

/** localStorage key of the record (versioned: a new format starts afresh). */
export const SESSION_STORAGE_KEY = 'indoor-wayfinder.session.v1';
/** Older than this the position is forgotten (12 h: the next day starts with a scan). */
export const SESSION_MAX_AGE_MS = 12 * 60 * 60 * 1000;
/** Up to this age an exact position is offered as is (15 min). */
export const SESSION_FRESH_MS = 15 * 60 * 1000;
/** A clock set a little back must not make a record « from the future » unusable (ms). */
const CLOCK_SKEW_MS = 60 * 1000;
/** Sources that name the exact place: a QR card, a door plaque, a choice in the list or on the plan. */
export const EXACT_SOURCES = Object.freeze(['qr', 'plaque', 'manual', 'map']);
/** Sources that only estimate it: the step counter, the AR tracking, the GPS. */
const ESTIMATED_SOURCES = Object.freeze(['camera', 'ar', 'gps']);
/** Source of a position taken back from the record (« Continuer »). */
export const SAVED_SOURCE = 'saved';
/** Longest text kept (names come from the building, but the storage is the user's). */
const MAX_TEXT = 120;

/** localStorage, or null where the browser refuses it (private mode, sandboxed frame). */
function browserStorage() {
  try {
    return globalThis.localStorage || null;
  } catch {
    return null;
  }
}

/** A short text, or null. */
function shortText(value) {
  return typeof value === 'string' && value !== '' && value.length <= MAX_TEXT ? value : null;
}

/**
 * readRecord
 * ----------
 * @param {*} data – What JSON.parse gave.
 * @returns {Object|null} A clean record, or null when a field is missing or wrong.
 */
function readRecord(data) {
  if (!data || typeof data !== 'object' || data.v !== 1) return null;
  const { level, x, y, at } = data;
  if (![level, x, y, at].every(Number.isFinite) || !Number.isInteger(level)) return null;
  const building = shortText(data.building);
  if (!building) return null;
  return Object.freeze({
    v: 1,
    building,
    level,
    x,
    y,
    name: shortText(data.name) || 'Position enregistrée',
    placeId: shortText(data.placeId),
    source: shortText(data.source) || 'manual',
    destinationId: shortText(data.destinationId),
    at
  });
}

export class SessionStore {
  /**
   * @param {Object} [options]
   * @param {Storage|null} [options.storage] – localStorage in the browser,
   *        a stand-in in the Node tests; null keeps nothing.
   * @param {Function} [options.now] – Clock (ms).
   */
  constructor({ storage = browserStorage(), now = () => Date.now() } = {}) {
    this.storage = storage || null;
    this.now = now;
  }

  /**
   * save
   * ----
   * @param {Object} options
   * @param {string} options.building – Building id (the record is for it only).
   * @param {Object|null} options.position – NavigationService position.
   * @param {string|null} [options.destinationId=null] – The trip's destination.
   * @returns {Object|null} The record kept; null without a position or a
   *          storage (private mode), or when the storage is full.
   */
  save({ building, position, destinationId = null }) {
    if (!this.storage || !position) return null;
    let at = this.now();
    let source = position.source;
    if (source === SAVED_SOURCE) {
      // Taken back from the record: it keeps its time and how it was known,
      // or an old position would look new on the next visit
      const previous = this.#read();
      if (previous && previous.building === building && previous.level === position.level &&
          previous.x === position.x && previous.y === position.y) {
        at = previous.at;
        source = previous.source;
      }
    }
    const record = readRecord({
      v: 1,
      building,
      level: position.level,
      x: position.x,
      y: position.y,
      name: position.name,
      placeId: position.placeId || null,
      source,
      destinationId,
      at
    });
    if (!record) return null;
    try {
      this.storage.setItem(SESSION_STORAGE_KEY, JSON.stringify(record));
      return record;
    } catch {
      return null; // quota, private mode
    }
  }

  /**
   * load
   * ----
   * @param {string} building – The building open now.
   * @returns {Object|null} The last position in this building, when it is
   *          younger than SESSION_MAX_AGE_MS. A record of another building
   *          is left for it; a damaged or old one is forgotten.
   */
  load(building) {
    const record = this.#read();
    if (record === undefined) return null; // nothing kept
    const age = record ? this.now() - record.at : NaN;
    if (!record || !(age >= -CLOCK_SKEW_MS && age <= SESSION_MAX_AGE_MS)) {
      this.clear();
      return null;
    }
    return record.building === building ? record : null;
  }

  /** Forgets the last position. */
  clear() {
    if (!this.storage) return;
    try {
      this.storage.removeItem(SESSION_STORAGE_KEY);
    } catch { /* private mode */ }
  }

  /** @returns {Object|null|undefined} The record, null when damaged, undefined when none. */
  #read() {
    let text = null;
    try {
      text = this.storage ? this.storage.getItem(SESSION_STORAGE_KEY) : null;
    } catch {
      text = null;
    }
    if (!text) return undefined;
    try {
      return readRecord(JSON.parse(text));
    } catch {
      return null;
    }
  }
}

// ===========================================================================
// What the resume banner shows
// ===========================================================================

/**
 * sessionAge
 * ----------
 * @param {{at:number}} record
 * @param {number} now – ms.
 * @returns {number} Age of the record (ms, never below 0).
 */
export function sessionAge(record, now) {
  return Math.max(0, now - record.at);
}

/**
 * isSessionFresh
 * --------------
 * @returns {boolean} True when the position named the exact place (QR card,
 *          plaque, choice) less than SESSION_FRESH_MS ago: offered as is.
 *          An estimated one (step counter, AR, GPS) or an older one asks
 *          for a scan first.
 */
export function isSessionFresh(record, now) {
  return Boolean(record) && EXACT_SOURCES.includes(record.source) && sessionAge(record, now) <= SESSION_FRESH_MS;
}

/**
 * ageText
 * -------
 * @param {number} ms – An age.
 * @returns {string} « à l’instant », « il y a 5 min », « il y a 2 h ».
 */
export function ageText(ms) {
  const minutes = Math.floor(Math.max(0, ms) / 60000);
  if (minutes < 1) return 'à l’instant';
  if (minutes < 60) return `il y a ${minutes} min`;
  return `il y a ${Math.floor(minutes / 60)} h`;
}

/**
 * resumeText
 * ----------
 * @param {Object} record – SessionStore.load().
 * @param {Object} options
 * @param {number} options.now – ms.
 * @param {Function} options.levelShort – level → « RDC », « E2 »…
 * @returns {{title:string, detail:string, fresh:boolean}} The banner: where
 *          and when, then what to do.
 */
export function resumeText(record, { now, levelShort }) {
  const fresh = isSessionFresh(record, now);
  const title = `Dernière position : ${record.name} (${levelShort(record.level)}), ${ageText(sessionAge(record, now))}`;
  const detail = fresh
    ? 'Continuez d’ici, ou rescannez si vous avez bougé.'
    : ESTIMATED_SOURCES.includes(record.source)
      ? 'Position estimée (guidage ou GPS) : scannez le prochain QR pour repartir juste.'
      : 'Vous avez pu bouger depuis : scannez le prochain QR pour repartir juste.';
  return { title, detail, fresh };
}

/**
 * sessionStart
 * ------------
 * @param {Object} record – SessionStore.load().
 * @returns {string|{level:number, x:number, y:number, name:string, placeId:null}}
 *          What SetStartCommand takes: the place id, else the point.
 */
export function sessionStart(record) {
  if (record.placeId) return record.placeId;
  return { level: record.level, x: record.x, y: record.y, name: record.name, placeId: null };
}
