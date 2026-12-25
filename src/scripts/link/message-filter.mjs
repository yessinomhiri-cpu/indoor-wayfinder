/**
 * ==========================================================================
 * Module       : link/message-filter.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-25
 * Modified     : 2026-12-25
 * Version      : 5.1.0
 * Description  : The phone and the PC talk over both public relays at once
 *                (link/phone-link.mjs): every message arrives twice, and
 *                the copy of the slower relay may arrive after newer ones.
 *                Each message carries the sender's session `s` and a number
 *                `m`; this filter:
 *                - lets the first copy through and drops the other;
 *                - drops a pose, a status or an anchor that arrives after a
 *                  newer one: the walker would step back for an instant.
 *                Requests, answers and calibrations are never dropped for
 *                being late, only for being copies.
 *                A page of an older version sends no number: accepted as is.
 *                No DOM, no timer: tested in Node.
 * ==========================================================================
 */

/** Message numbers remembered per sender (25 s of poses). */
export const NUMBERS_KEPT = 256;
/** Senders remembered: a phone page reloaded is a new one. */
export const SENDERS_KEPT = 4;

/**
 * Messages that follow one another: the newest number of the group decides
 * whether another one is late (a calibration starts the poses again).
 */
const GROUP_OF = Object.freeze({ pose: 'pose', calibrate: 'pose', align: 'pose', status: 'status', anchor: 'anchor' });
/** Those that a newer one replaces: dropped when they arrive late. */
const REPLACED_BY_NEWER = new Set(['pose', 'status', 'anchor']);

/**
 * createSessionId
 * ---------------
 * @param {Function} [random=Math.random]
 * @returns {string} Six letters or digits naming one opened page.
 */
export function createSessionId(random = Math.random) {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let id = '';
  for (let i = 0; i < 6; i++) id += alphabet[Math.floor(random() * alphabet.length)];
  return id;
}

export class MessageFilter {
  /** @type {Map<string, {numbers:Set<number>, highest:number, newest:Map<string, number>}>} */
  #senders = new Map();

  /**
   * accept
   * ------
   * @param {{t:string, s?:string, m?:number}} message – A parsed message.
   * @returns {boolean} False for a copy, or a message a newer one replaced.
   */
  accept(message) {
    const { t: type, s: session, m: number } = message;
    if (session === undefined || number === undefined) return true;
    const sender = this.#senderOf(session);
    if (sender.numbers.has(number) || number <= sender.highest - NUMBERS_KEPT) return false;
    sender.numbers.add(number);
    if (sender.numbers.size > NUMBERS_KEPT) sender.numbers.delete(sender.numbers.values().next().value);
    sender.highest = Math.max(sender.highest, number);
    const group = GROUP_OF[type];
    if (!group) return true;
    const newest = sender.newest.get(group) || 0;
    if (number < newest) return !REPLACED_BY_NEWER.has(type);
    sender.newest.set(group, number);
    return true;
  }

  #senderOf(session) {
    let sender = this.#senders.get(session);
    if (!sender) {
      sender = { numbers: new Set(), highest: 0, newest: new Map() };
      this.#senders.set(session, sender);
      if (this.#senders.size > SENDERS_KEPT) this.#senders.delete(this.#senders.keys().next().value);
    }
    return sender;
  }
}
