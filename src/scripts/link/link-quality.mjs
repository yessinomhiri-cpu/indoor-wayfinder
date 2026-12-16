/**
 * ==========================================================================
 * Module       : link/link-quality.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-13
 * Modified     : 2026-12-13
 * Version      : 5.0.0
 * Description  : Quality of the phone ↔ PC link, measured by each side.
 *                Every 3 s a side sends `ping {n, ts}`; the other side
 *                answers `pong` with the same n and ts (its own clock is never
 *                used, so the two clocks need not agree). From the answers:
 *                - the round-trip time through the public relay (smoothed);
 *                - the share of pings left unanswered (last 10);
 *                - the silence: nothing at all heard from the other side for
 *                  8 s (PC asleep, phone in a pocket, relay gone).
 *                One word for the user: bonne / moyenne / faible / muette.
 *                No timers and no DOM here: the clock is injected, the
 *                LinkChannel sends and receives (tested in Node).
 * ==========================================================================
 */

/** Interval between two pings (ms). */
export const PING_EVERY_MS = 3000;
/** A ping still unanswered after this is counted as lost (ms). */
export const PONG_TIMEOUT_MS = 6000;
/** Nothing heard from the other side for this long: the link is « muette » (ms). */
export const SILENT_AFTER_MS = 8000;
/** Number of recent pings for the loss share. */
export const LOSS_WINDOW = 10;
/** Weight of a new round-trip sample in the smoothed value. */
const RTT_WEIGHT = 0.3;

/** Quality levels, from the measurements. */
export const QUALITY = Object.freeze({
  UNKNOWN: 'unknown', // no answer yet
  GOOD: 'good',       // < 400 ms, < 10 % lost
  FAIR: 'fair',       // < 1000 ms, < 30 % lost
  POOR: 'poor',       // slower or lossier
  SILENT: 'silent'    // nothing heard for SILENT_AFTER_MS
});

/** @returns {boolean} True for a ping / pong: finite n and ts. */
export function isPingMessage(message) {
  return Boolean(message) && (message.t === 'ping' || message.t === 'pong') &&
    Number.isFinite(message.n) && Number.isFinite(message.ts);
}

/**
 * pongFor
 * -------
 * @param {{n:number, ts:number}} ping
 * @returns {{t:'pong', n:number, ts:number}} The answer: the same n and ts.
 */
export function pongFor(ping) {
  return { t: 'pong', n: ping.n, ts: ping.ts };
}

export class LinkQuality {
  /**
   * @param {Object} [options]
   * @param {Function} [options.now] – Clock (ms).
   */
  constructor({ now = () => Date.now() } = {}) {
    this.now = now;
    this.reset();
  }

  /** @type {Map<number, number>} ping number → time sent */
  #pending = new Map();
  /** @type {boolean[]} recent pings: true answered, false lost */
  #outcomes = [];
  #next = 1;

  /** Forgets every measurement (new connection). */
  reset() {
    this.#pending = new Map();
    this.#outcomes = [];
    this.rtt = null;
    this.lastHeardAt = null;
    this.since = this.now();
  }

  /**
   * ping
   * ----
   * @returns {{t:'ping', n:number, ts:number}} The next ping to send.
   */
  ping() {
    const now = this.now();
    this.#expire(now);
    const message = { t: 'ping', n: this.#next++, ts: now };
    this.#pending.set(message.n, now);
    return message;
  }

  /** Something arrived from the other side (any message). */
  heard() {
    this.lastHeardAt = this.now();
  }

  /**
   * pong
   * ----
   * @param {{n:number, ts:number}} message – The other side's answer.
   * @returns {number|null} This round trip (ms), or null for an unknown
   *          or late answer (already counted as lost).
   */
  pong(message) {
    const now = this.now();
    this.heard();
    if (!isPingMessage(message) || !this.#pending.has(message.n)) return null;
    this.#pending.delete(message.n);
    const sample = Math.max(0, now - message.ts);
    this.rtt = this.rtt === null ? sample : this.rtt + (sample - this.rtt) * RTT_WEIGHT;
    this.#record(true);
    return sample;
  }

  /** @returns {number} Share of the recent pings left unanswered, 0 to 1. */
  get loss() {
    this.#expire(this.now());
    if (!this.#outcomes.length) return 0;
    return this.#outcomes.filter((answered) => !answered).length / this.#outcomes.length;
  }

  /**
   * state
   * -----
   * @returns {{level:string, rtt:number|null, loss:number, silentFor:number}}
   *          silentFor: ms since the other side was last heard (or since
   *          the start when never).
   */
  state() {
    const now = this.now();
    const loss = this.loss;
    const silentFor = now - (this.lastHeardAt ?? this.since);
    const rtt = this.rtt === null ? null : Math.round(this.rtt);
    let level;
    if (silentFor > SILENT_AFTER_MS) level = QUALITY.SILENT;
    else if (rtt === null) level = QUALITY.UNKNOWN;
    else if (rtt < 400 && loss < 0.1) level = QUALITY.GOOD;
    else if (rtt < 1000 && loss < 0.3) level = QUALITY.FAIR;
    else level = QUALITY.POOR;
    return { level, rtt, loss, silentFor };
  }

  #record(answered) {
    this.#outcomes.push(answered);
    if (this.#outcomes.length > LOSS_WINDOW) this.#outcomes.splice(0, this.#outcomes.length - LOSS_WINDOW);
  }

  /** Pings unanswered for too long are lost. */
  #expire(now) {
    for (const [n, sentAt] of this.#pending) {
      if (now - sentAt <= PONG_TIMEOUT_MS) continue;
      this.#pending.delete(n);
      this.#record(false);
    }
  }
}

/**
 * qualityText
 * -----------
 * @param {{level:string, rtt:number|null, loss:number, silentFor:number}} state
 * @returns {string} The line shown on the phone and on the PC.
 */
export function qualityText(state) {
  if (!state) return '';
  const lost = state.loss > 0 ? `, ${Math.round(state.loss * 100)} % perdus` : '';
  switch (state.level) {
    case QUALITY.GOOD: return `Liaison bonne (${state.rtt} ms)`;
    case QUALITY.FAIR: return `Liaison moyenne (${state.rtt} ms${lost})`;
    case QUALITY.POOR: return `Liaison faible (${state.rtt} ms${lost})`;
    case QUALITY.SILENT: return `Liaison muette depuis ${Math.round(state.silentFor / 1000)} s`;
    default: return 'Liaison : mesure…';
  }
}
