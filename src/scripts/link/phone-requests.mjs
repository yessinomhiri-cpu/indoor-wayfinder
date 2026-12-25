/**
 * ==========================================================================
 * Module       : link/phone-requests.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-13
 * Modified     : 2026-12-25
 * Version      : 5.1.0
 * Description  : The requests the phone makes to the PC that must not be
 *                lost on the public relay, and the PC's side of them:
 *                - trip {start, destination, id}: the places chosen on the
 *                  phone (link/phone-trip.mjs); the PC answers trip-ok;
 *                - checkpoint {code, id}: a place QR card scanned on the way
 *                  (core/checkpoints.mjs); the PC answers checkpoint-ok or
 *                  checkpoint-unknown;
 *                - emergency {id}: « Sortie de secours »; the PC answers
 *                  emergency-route or emergency-none (core/evacuation.mjs).
 *                MQTT QoS 0 may drop a message: RequestRetry sends again
 *                until the answer (same id) arrives, three tries at most
 *                (more for a trip: nothing works without it),
 *                and RepeatReplies lets the PC answer a repeat without doing
 *                the work twice. ConfirmTap: the emergency button acts on a
 *                second tap within 4 s, never on a tap in a pocket.
 *                No DOM, timers and clock injected: tested in Node.
 * ==========================================================================
 */

import { readPlaceQr } from '../core/place-link.mjs';

/** Interval between two tries of the same request (ms). */
export const RETRY_EVERY_MS = 2500;
/** Tries of a request before giving up (the first one included). */
export const RETRY_TRIES = 3;
/** Tries of a trip chosen on the phone: 25 s, time for a relay to come back. */
export const TRIP_TRIES = 10;
/** The second tap of the emergency button must come within this (ms). */
export const CONFIRM_WITHIN_MS = 4000;
/** How long the PC keeps an answer for the repeats of a request (ms). */
export const REPLY_KEPT_MS = 30000;
/** Longest place code a checkpoint carries (same limit as the link). */
const MAX_CODE_LENGTH = 64;

/**
 * checkpointMessage
 * -----------------
 * What the phone sends for a scanned QR card: the place id of a printed
 * card, or the `depart` of a place link.
 *
 * @param {string} qrText – What the camera read.
 * @returns {{t:'checkpoint', code:string}|null} null for a QR that names no
 *          place (a web link, the pairing QR, an empty code).
 */
export function checkpointMessage(qrText) {
  const { placeId } = readPlaceQr(qrText);
  const code = String(placeId || '').trim();
  if (!code || code.length > MAX_CODE_LENGTH || /^[a-z][a-z0-9+.-]*:\/\//i.test(code) || /\s/.test(code)) return null;
  return { t: 'checkpoint', code };
}

/**
 * requestKind
 * -----------
 * @param {Object} message – A request or its answer.
 * @returns {string|null} 'trip', 'checkpoint' or 'emergency' (the request
 *          kind the message belongs to), null for other messages.
 */
export function requestKind(message) {
  const type = message && message.t;
  if (type === 'trip' || type === 'trip-ok') return 'trip';
  if (type === 'checkpoint' || type === 'checkpoint-ok' || type === 'checkpoint-unknown') return 'checkpoint';
  if (type === 'emergency' || type === 'emergency-route' || type === 'emergency-none') return 'emergency';
  return null;
}

/**
 * RequestRetry  (phone)
 * ------------
 * Sends a request now and again every `everyMs` until its answer arrives
 * (answered()), or `tries` sends went unanswered (onGiveUp). A new request
 * of the same kind replaces the one before: only the last scan matters. An
 * answer that comes after the give-up is still taken (a late evacuation
 * route is better than none); an answer to a replaced request is not.
 */
export class RequestRetry {
  /**
   * @param {Object} options
   * @param {Function} options.send – (message) → boolean (LinkChannel.send).
   * @param {Function} [options.onGiveUp] – (message) after the last try.
   * @param {number} [options.everyMs=RETRY_EVERY_MS]
   * @param {number} [options.tries=RETRY_TRIES]
   * @param {Function} [options.setTimer] – (fn, ms) → id. Wrapped, never the
   *        bare setTimeout: browsers refuse it called on another object.
   * @param {Function} [options.clearTimer] – (id).
   */
  constructor({
    send,
    onGiveUp = () => {},
    everyMs = RETRY_EVERY_MS,
    tries = RETRY_TRIES,
    setTimer = (fn, ms) => setTimeout(fn, ms),
    clearTimer = (id) => clearTimeout(id)
  }) {
    this.send = send;
    this.onGiveUp = onGiveUp;
    this.everyMs = everyMs;
    this.tries = Math.max(1, tries);
    this.setTimer = setTimer;
    this.clearTimer = clearTimer;
    /** @type {Map<string, {kind:string, message:Object, sent:number, timer:*, state:string}>} kind → last request */
    this.latest = new Map();
    this.nextId = 1;
  }

  /**
   * start
   * -----
   * @param {Object} message – checkpointMessage(), {t:'emergency'} or a trip.
   * @param {Object} [options]
   * @param {number} [options.tries] – Tries of this request (default: the constructor's).
   * @returns {Object} The message sent, with its id.
   */
  start(message, { tries = this.tries } = {}) {
    const kind = requestKind(message) || message.t;
    const before = this.latest.get(kind);
    if (before) this.#stop(before, 'replaced');
    const request = { kind, message: { ...message, id: this.nextId++ }, tries, sent: 0, timer: null, state: 'pending' };
    this.latest.set(kind, request);
    this.#try(request);
    return request.message;
  }

  /**
   * answered
   * --------
   * @param {Object} reply – The PC's answer (carries the request's id).
   * @returns {Object|null} The request it answers (the first time), null
   *          for a repeat of the answer or an answer to a replaced request.
   */
  answered(reply) {
    const kind = requestKind(reply);
    const request = kind ? this.latest.get(kind) : null;
    if (!request || request.state === 'answered' || request.state === 'cancelled' || reply.id !== request.message.id) return null;
    this.#stop(request, 'answered');
    return request.message;
  }

  /** @returns {boolean} True while a request of that kind is being sent. */
  isPending(kind) {
    const request = this.latest.get(kind);
    return Boolean(request && request.state === 'pending');
  }

  /** Stops every request (page closed, link closed): no give-up either. */
  cancelAll() {
    for (const request of this.latest.values()) {
      if (request.state === 'pending') this.#stop(request, 'cancelled');
    }
  }

  #try(request) {
    if (request.state !== 'pending') return;
    if (request.sent >= request.tries) {
      request.timer = null;
      request.state = 'given-up';
      this.onGiveUp(request.message);
      return;
    }
    request.sent += 1;
    this.send(request.message);
    request.timer = this.setTimer(() => this.#try(request), this.everyMs);
  }

  #stop(request, state) {
    if (request.timer !== null) this.clearTimer(request.timer);
    request.timer = null;
    if (request.state === 'pending' || state === 'answered') request.state = state;
  }
}

/**
 * RepeatReplies  (PC)
 * -------------
 * The answer given to each request id, kept REPLY_KEPT_MS: a repeat (the
 * phone did not get the answer in time) is answered again without moving
 * the walk or recomputing the evacuation a second time.
 */
export class RepeatReplies {
  /**
   * @param {Object} [options]
   * @param {number} [options.keepMs=REPLY_KEPT_MS]
   * @param {Function} [options.now] – Clock (ms).
   */
  constructor({ keepMs = REPLY_KEPT_MS, now = () => Date.now() } = {}) {
    this.keepMs = keepMs;
    this.now = now;
    /** @type {Map<string, {at:number, reply:Object}>} */
    this.replies = new Map();
  }

  /** @returns {string|null} Key of a request: its kind and id (null without an id). */
  static keyOf(message) {
    const kind = requestKind(message);
    return kind && Number.isFinite(message.id) ? `${kind}:${message.id}` : null;
  }

  /**
   * @param {Object} request – checkpoint / emergency message.
   * @returns {Object|null} The answer already given to it, if still kept.
   */
  get(request) {
    this.#expire();
    const key = RepeatReplies.keyOf(request);
    const entry = key ? this.replies.get(key) : null;
    return entry ? entry.reply : null;
  }

  /**
   * @param {Object} request
   * @param {Object} reply – The answer sent (its id is the request's).
   * @returns {Object} reply
   */
  put(request, reply) {
    const key = RepeatReplies.keyOf(request);
    if (key) this.replies.set(key, { at: this.now(), reply });
    return reply;
  }

  clear() {
    this.replies.clear();
  }

  #expire() {
    const now = this.now();
    for (const [key, entry] of this.replies) {
      if (now - entry.at > this.keepMs) this.replies.delete(key);
    }
  }
}

/**
 * ConfirmTap
 * ----------
 * Two-step button: the first tap arms it, a second tap within `withinMs`
 * confirms. A late second tap arms it again.
 */
export class ConfirmTap {
  /**
   * @param {Object} [options]
   * @param {number} [options.withinMs=CONFIRM_WITHIN_MS]
   * @param {Function} [options.now] – Clock (ms).
   */
  constructor({ withinMs = CONFIRM_WITHIN_MS, now = () => Date.now() } = {}) {
    this.withinMs = withinMs;
    this.now = now;
    this.armedAt = null;
  }

  /** @returns {boolean} True while a second tap would confirm. */
  get armed() {
    return this.armedAt !== null && this.now() - this.armedAt <= this.withinMs;
  }

  /** @returns {'armed'|'confirmed'} */
  tap() {
    if (this.armed) {
      this.armedAt = null;
      return 'confirmed';
    }
    this.armedAt = this.now();
    return 'armed';
  }

  reset() {
    this.armedAt = null;
  }
}

/**
 * checkpointReplyText
 * -------------------
 * @param {Object} reply – checkpoint-ok / checkpoint-unknown from the PC.
 * @returns {string} The line shown on the phone.
 */
export function checkpointReplyText(reply) {
  if (reply && reply.t === 'checkpoint-ok') {
    const level = reply.levelName ? ` (${reply.levelName})` : '';
    return `✅ Position recalée : ${reply.name || reply.code}${level}`;
  }
  if (reply && reply.t === 'checkpoint-unknown') {
    return `Ce QR (« ${reply.code} ») n’est pas un lieu de ce bâtiment : scannez une carte du parcours.`;
  }
  return '';
}

/**
 * giveUpText
 * ----------
 * @param {Object} request – The request left unanswered.
 * @returns {string} What the phone says when the PC never answered.
 */
export function giveUpText(request) {
  if (requestKind(request) === 'emergency') {
    return '🚨 Le PC ne répond pas : suivez les panneaux « Sortie » et les consignes du personnel. Jamais l’ascenseur.';
  }
  if (requestKind(request) === 'trip') {
    return 'Le PC n’a pas répondu : gardez sa page ouverte et visible. Votre choix repart dès qu’il répond.';
  }
  return 'Le PC n’a pas répondu : vérifiez la liaison, puis scannez la carte à nouveau.';
}
