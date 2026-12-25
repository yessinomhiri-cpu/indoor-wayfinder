/**
 * ==========================================================================
 * Module       : link/phone-link.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-10
 * Modified     : 2026-12-25
 * Version      : 5.1.0 (both public relays at once instead of one, each retried until it answers: the pairing no longer hangs when one relay stops passing messages between its own servers; the trip chosen on the phone; LinkChannel extends core/observable: a failing listener no longer drops the message for the others; hello carries the device family only, malformed messages from the public relay are dropped; ping / pong and link quality on both sides; QR checkpoint and emergency messages)
 * Description  : Real-time link between the PC (3D digital twin) and the
 *                phone (WebXR AR), paired by a room code shown as a QR code.
 *                Messages go through public MQTT brokers (link/mqtt-socket)
 *                on two topics per room: one written by the phone, one by
 *                the PC. Only numbers and short texts travel: the phone's AR
 *                pose, its compass heading, the trip chosen, and the
 *                guidance shown back.
 *
 *                v5.1.0: a public relay is several servers behind one name,
 *                and those of EMQX sometimes stop talking to each other
 *                (measured 2026-12-25): a PC and a phone sent to different
 *                servers were both « connected » and never heard each other.
 *                Each side now uses every relay of BROKERS at once, sends
 *                each message on all of them, and link/message-filter.mjs
 *                keeps one copy. One working relay is enough.
 *
 *                Messages (JSON, field `t`):
 *                  phone → PC : hello {device, choose}, trip {id, start,
 *                               destination}, pose {p, q, ts, tracking},
 *                               calibrate {p, q, ts, heading, fovY},
 *                               align {p, q, ts}, ar-started {space},
 *                               ar-ended, checkpoint {code, id},
 *                               emergency {id}, bye
 *                  PC → phone : ready {start, destination, route, reason},
 *                               trip-ok {id, …the same fields} (id only when
 *                               it answers a trip), anchor {name,
 *                               levelName, bearing, resume}, status
 *                               {instruction, remaining, room, levelName,
 *                               arrived, guide, nextQr}, calibrated {source},
 *                               checkpoint-ok {id, code, name, levelName},
 *                               checkpoint-unknown {id, code},
 *                               emergency-route {id, exit, levelName,
 *                               distance, floors}, emergency-none {id, reason}
 *                               (id: the request answered, see
 *                               link/phone-requests.mjs)
 *                  both ways  : ping {n, ts} → pong {n, ts} (answered by the
 *                               channel itself; see link/link-quality.mjs)
 *                (`ts`: time of the pose on the phone, ms — never `t`, the
 *                message type). Every message also carries `v` (version of
 *                the link), `s` (the sender's session) and `m` (its number),
 *                read by link/message-filter.mjs.
 *                The relay is public: the hello says « android / ios /
 *                other », never the phone's full user agent, and a message
 *                whose pose is not made of finite numbers is dropped before
 *                it reaches the calibration.
 * ==========================================================================
 */

import { MqttSocket } from './mqtt-socket.mjs';
import { LinkQuality, PING_EVERY_MS, isPingMessage, pongFor } from './link-quality.mjs';
import { MessageFilter, createSessionId } from './message-filter.mjs';
import { Observable } from '../core/observable.mjs';

/** Public MQTT brokers (WebSocket over TLS), all used at once. */
export const BROKERS = Object.freeze([
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt'
]);

export const LINK_VERSION = 1;
const TOPIC_ROOT = 'indoor-wayfinder/v1';

/** Readable room code (no 0/O/1/I), 8 characters ≈ 40 bits. */
export function createRoomCode(random = Math.random) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 8; i++) code += alphabet[Math.floor(random() * alphabet.length)];
  return code;
}

export function isRoomCode(text) {
  return /^[A-HJ-NP-Z2-9]{8}$/.test(String(text || ''));
}

export function topicsOf(room) {
  return { phone: `${TOPIC_ROOT}/${room}/phone`, pc: `${TOPIC_ROOT}/${room}/pc` };
}

/**
 * URL the phone opens from the QR code: the room is enough, both ends use
 * every relay. A building chosen on the PC (?building=) goes along: the
 * phone lists its places.
 */
export function phoneUrl(room, base) {
  const url = new URL(`phone.html?room=${room}`, base);
  const building = new URL(base).searchParams.get('building');
  if (building) url.searchParams.set('building', building);
  return url.toString();
}

/**
 * Compact pose message (millimetres / 4 decimals keep it small).
 * @param {number} [time] – XR frame time (ms) on the phone, for the PC's prediction.
 */
export function poseMessage(transform, tracking = true, time = undefined) {
  const p = transform.position;
  const q = transform.orientation;
  const r = (v, k) => Math.round(v * k) / k;
  return {
    t: 'pose',
    p: [r(p.x, 1000), r(p.y, 1000), r(p.z, 1000)],
    q: [r(q.x, 10000), r(q.y, 10000), r(q.z, 10000), r(q.w, 10000)],
    ...(Number.isFinite(time) ? { ts: Math.round(time) } : {}),
    tracking
  };
}

/**
 * Device family from a user agent: the only thing about the phone that
 * travels on the public relay.
 * @param {string} [userAgent]
 * @returns {'android'|'ios'|'other'}
 */
export function deviceFamily(userAgent = '') {
  const text = String(userAgent || '');
  if (/Android/i.test(text)) return 'android';
  if (/iPhone|iPad|iPod/i.test(text)) return 'ios';
  return 'other';
}

/**
 * First message of the phone (repeated until the PC answers `ready`).
 * `choose`: this page can choose the start and the destination (the pages
 * before v5.1 only show them).
 * @param {string} [userAgent] – navigator.userAgent, read on the phone only.
 * @returns {{t:'hello', device:string, choose:boolean}}
 */
export function helloMessage(userAgent) {
  return { t: 'hello', device: deviceFamily(userAgent), choose: true };
}

/**
 * How the PC names the phone of a hello (phones of v4.x sent `ua`).
 * @param {Object} message
 * @returns {string}
 */
export function deviceLabel(message) {
  const family = message && message.device ? message.device : deviceFamily(message && message.ua);
  if (family === 'android') return 'Android';
  if (family === 'ios') return 'iPhone / iPad';
  return 'navigateur mobile';
}

/** Messages that carry a pose: p = [x, y, z] metres, q = [x, y, z, w]. */
const POSE_MESSAGES = new Set(['pose', 'calibrate', 'align', 'checkpoint']);

/** @returns {boolean} True for an array of `length` finite numbers. */
const isNumbers = (value, length) => Array.isArray(value) && value.length === length && value.every(Number.isFinite);

/** Longest place code a checkpoint or a trip may carry (the PC looks it up). */
const MAX_CODE_LENGTH = 64;
/** Longest session name (link/message-filter.mjs makes six characters). */
const MAX_SESSION_LENGTH = 16;

/** @returns {boolean} True for a place code of a sensible length. */
const isPlaceCode = (value) => typeof value === 'string' && value.trim().length > 0 && value.length <= MAX_CODE_LENGTH;

/** @returns {boolean} True for a place shown on the phone: null, or an object with a name. */
const isPlaceShown = (value) => value === null || value === undefined || (typeof value === 'object' && typeof value.name === 'string');

/**
 * Checks the fields the receiver computes with: a pose made of finite
 * numbers, a finite time stamp, a short text type, a short place code,
 * the numbers of a ping or of an evacuation route, the sender's number.
 * @param {Object} message
 * @returns {boolean}
 */
export function isWellFormed(message) {
  if (!message || typeof message !== 'object' || typeof message.t !== 'string' || message.t.length > 32) return false;
  if (message.ts !== undefined && !Number.isFinite(message.ts)) return false;
  if (message.id !== undefined && !Number.isInteger(message.id)) return false; // request number (link/phone-requests)
  if (message.s !== undefined && (typeof message.s !== 'string' || message.s.length > MAX_SESSION_LENGTH)) return false;
  if (message.m !== undefined && (!Number.isInteger(message.m) || message.m < 1)) return false;
  if (POSE_MESSAGES.has(message.t) && message.p !== undefined) {
    if (!isNumbers(message.p, 3) || !isNumbers(message.q, 4)) return false;
  } else if (message.t === 'pose' || message.t === 'calibrate' || message.t === 'align') {
    return false; // these always carry a pose
  }
  if (message.t === 'ping' || message.t === 'pong') return isPingMessage(message);
  if (message.t === 'checkpoint') return isPlaceCode(message.code);
  if (message.t === 'trip') {
    // At least one of the two, each a place code
    const given = [message.start, message.destination].filter((code) => code !== undefined && code !== null);
    return given.length > 0 && given.every(isPlaceCode);
  }
  if (message.t === 'ready' || message.t === 'trip-ok') return isPlaceShown(message.start) && isPlaceShown(message.destination);
  if (message.t === 'emergency-route') return typeof message.exit === 'string' && Number.isFinite(message.distance);
  return true;
}

/** @returns {Object|null} A parsed message, or null when it is not one of ours. */
export function parseMessage(text) {
  try {
    const message = JSON.parse(text);
    return isWellFormed(message) ? message : null;
  } catch {
    return null;
  }
}

/** A relay that failed or dropped is tried again after this (ms). */
export const RETRY_MS = 2000;

/** @returns {string} Name of a relay for the user: its host. */
export function relayName(url) {
  return new URL(url).hostname;
}

/**
 * LinkChannel
 * -----------
 * One side of the link. `role` is 'pc' or 'phone': each side listens to the
 * other's topic and writes its own, on every relay of BROKERS at once. A
 * relay that does not answer, or drops, is tried again every RETRY_MS until
 * close(): one that comes back late still joins.
 *
 * Observer subject: subscribe((message) => …) for every message of the
 * other side (one copy, whatever the number of relays), plus the local
 * notices:
 *  - `link-relays` {connected, total, names}: a relay joined or left;
 *  - `link-waiting` {reason}: every relay failed, the tries go on;
 *  - `link-lost` / `link-back`: the last relay dropped / one is back;
 *  - `link-quality` {level, rtt, loss, silentFor}: after each ping and each
 *    answer, once startPinging() runs.
 * Pings of the other side are answered here and never reach the observers.
 */
export class LinkChannel extends Observable {
  /** Resolves open() with the first relay that answers. */
  #opened = null;

  /**
   * @param {string} room – Room code.
   * @param {'pc'|'phone'} role
   * @param {Object} [options]
   * @param {Function} [options.createSocket] – (url, clientId) → MqttSocket
   *        (an in-memory relay in the tests).
   * @param {Function} [options.now] – Clock of the quality measurements (ms).
   */
  constructor(room, role, { createSocket = (url, clientId) => new MqttSocket(url, clientId), now = () => Date.now() } = {}) {
    super(`link-${role}`);
    this.room = room;
    this.role = role;
    this.topics = topicsOf(room);
    this.createSocket = createSocket;
    this.quality = new LinkQuality({ now });
    this.pingTimer = null;
    /** Names this page in its messages; their number (link/message-filter.mjs). */
    this.session = createSessionId();
    this.count = 0;
    this.filter = new MessageFilter();
    /** One connection per relay. */
    this.paths = BROKERS.map((url) => ({ url, socket: null, connected: false, failed: false, timer: null }));
    this.closing = true;    // until open()
    this.lost = false;      // `link-lost` told, `link-back` not yet
  }

  /** @returns {boolean} True while at least one relay is connected. */
  get connected() {
    return this.paths.some((path) => path.connected);
  }

  /** @returns {{connected:number, total:number, names:string[]}} The relays in use. */
  get relays() {
    const ready = this.paths.filter((path) => path.connected);
    return { connected: ready.length, total: this.paths.length, names: ready.map((path) => relayName(path.url)) };
  }

  /**
   * open
   * ----
   * Connects to every relay at once. The first that answers opens the link,
   * the others join when they can. Without the Internet it stays pending:
   * `link-waiting` says why, the tries go on until close().
   *
   * @returns {Promise<string|null>} URL of the first relay (null: closed before).
   */
  open() {
    this.closing = false;
    return new Promise((resolve) => {
      this.#opened = resolve;
      for (const path of this.paths) this.#connect(path);
    });
  }

  /** One try on one relay; a failure plans the next one. */
  async #connect(path) {
    const socket = this.createSocket(path.url, `iw-${this.role}-${this.room}-${createSessionId()}`);
    path.timer = null;
    path.socket = socket;
    try {
      await socket.connect();
    } catch (error) {
      if (this.closing || path.socket !== socket) return;
      path.failed = true;
      // Told once every relay failed: the other one may just be slower
      if (this.paths.every((one) => !one.connected && one.failed)) this.notify({ t: 'link-waiting', reason: error.message });
      this.#retry(path);
      return;
    }
    if (this.closing || path.socket !== socket) { // closed or renewed meanwhile
      socket.close();
      return;
    }
    path.connected = true;
    path.failed = false;
    // A dropped relay (Wi-Fi hiccup, broker restart) is not the end of the
    // walk: the other one goes on, and this one is tried again
    socket.onclose = () => this.#dropped(path, socket);
    socket.subscribe(this.role === 'pc' ? this.topics.phone : this.topics.pc, (text) => this.#receive(text));
    this.notify({ t: 'link-relays', ...this.relays });
    if (this.lost) {
      this.lost = false;
      this.quality.reset(); // measurements of the old connection say nothing of the new one
      this.notify({ t: 'link-back' });
    }
    if (this.#opened) {
      this.#opened(path.url);
      this.#opened = null;
    }
  }

  #dropped(path, socket) {
    if (this.closing || path.socket !== socket) return;
    path.connected = false;
    this.notify({ t: 'link-relays', ...this.relays });
    if (!this.connected && !this.lost) {
      this.lost = true;
      this.notify({ t: 'link-lost' });
    }
    this.#retry(path);
  }

  #retry(path) {
    clearTimeout(path.timer);
    path.timer = setTimeout(() => { if (!this.closing) this.#connect(path); }, RETRY_MS);
  }

  /**
   * renew
   * -----
   * Fresh connections instead of the present ones, when the other side stays
   * unheard: a relay may then give another of its servers. Relays not
   * connected are already being tried.
   */
  renew() {
    if (this.closing) return;
    for (const path of this.paths) {
      if (!path.connected) continue;
      const old = path.socket;
      path.connected = false;
      path.socket = null;   // its close event is no longer ours
      old.close();
      this.#connect(path);
    }
  }

  /** A message of the other side: pings answered here, the rest to the observers. */
  #receive(text) {
    const message = parseMessage(text);
    if (!message) return;
    this.quality.heard();
    if (!this.filter.accept(message)) return; // the other relay's copy, or late
    if (message.t === 'ping') {
      this.send(pongFor(message));
      return;
    }
    if (message.t === 'pong') {
      this.quality.pong(message);
      this.#emitQuality();
      return;
    }
    this.notify(message);
  }

  /**
   * startPinging
   * ------------
   * Measures the link: a ping now and every `everyMs`, a `link-quality`
   * notice after each ping and each answer.
   * @param {number} [everyMs=PING_EVERY_MS]
   */
  startPinging(everyMs = PING_EVERY_MS) {
    this.stopPinging();
    this.quality.reset();
    const tick = () => {
      if (this.connected) this.send(this.quality.ping());
      this.#emitQuality();
    };
    this.pingTimer = setInterval(tick, everyMs);
    tick();
  }

  stopPinging() {
    clearInterval(this.pingTimer);
    this.pingTimer = null;
  }

  #emitQuality() {
    this.notify({ t: 'link-quality', ...this.quality.state() });
  }

  /**
   * send
   * ----
   * @param {Object} message – {t, …}
   * @returns {boolean} True when it left on at least one relay.
   */
  send(message) {
    const ready = this.paths.filter((path) => path.connected);
    if (!ready.length) return false;
    const text = JSON.stringify({ ...message, v: LINK_VERSION, s: this.session, m: ++this.count });
    for (const path of ready) path.socket.publish(this.role === 'pc' ? this.topics.pc : this.topics.phone, text);
    return true;
  }

  close() {
    this.closing = true;
    this.stopPinging();
    this.send({ t: 'bye' });
    for (const path of this.paths) {
      clearTimeout(path.timer);
      path.connected = false;
      if (path.socket) path.socket.close();
      path.socket = null;
    }
    if (this.#opened) this.#opened(null);
    this.#opened = null;
  }
}
