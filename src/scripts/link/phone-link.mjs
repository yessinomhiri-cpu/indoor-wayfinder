/**
 * ==========================================================================
 * Module       : link/phone-link.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-10
 * Modified     : 2026-12-13
 * Version      : 5.0.0 (LinkChannel extends core/observable: a failing listener no longer drops the message for the others; hello carries the device family only, malformed messages from the public relay are dropped; the PC's broker in the QR, automatic reconnection)
 * Description  : Real-time link between the PC (3D digital twin) and the
 *                phone (WebXR AR), paired by a room code shown as a QR code.
 *                Messages go through a public MQTT broker (link/mqtt-socket)
 *                on two topics per room: one written by the phone, one by
 *                the PC. Only numbers and short texts travel: the phone's AR
 *                pose, its compass heading, and the guidance shown back.
 *
 *                Messages (JSON, field `t`):
 *                  phone → PC : hello {device}, pose {p, q, ts, tracking},
 *                               calibrate {p, q, ts, heading, fovY},
 *                               align {p, q, ts}, ar-ended, bye
 *                  PC → phone : ready {start, destination}, anchor {name,
 *                               levelName, bearing, resume}, status
 *                               {instruction, remaining, room, levelName,
 *                               arrived}, calibrated {source}
 *                (`ts`: time of the pose on the phone, ms — never `t`, the
 *                message type)
 *                The relay is public: the hello says « android / ios /
 *                other », never the phone's full user agent, and a message
 *                whose pose is not made of finite numbers is dropped before
 *                it reaches the calibration.
 * ==========================================================================
 */

import { MqttSocket } from './mqtt-socket.mjs';
import { Observable } from '../core/observable.mjs';

/** Public MQTT brokers (WebSocket over TLS), tried in order. */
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

/** URL the phone opens from the QR code. */
export function phoneUrl(room, base, broker = null) {
  // The broker the PC is on travels in the QR: both ends must use the same relay
  const index = BROKERS.indexOf(broker);
  return new URL(`phone.html?room=${room}${index >= 0 ? `&b=${index}` : ''}`, base).toString();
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
 * @param {string} [userAgent] – navigator.userAgent, read on the phone only.
 * @returns {{t:'hello', device:string}}
 */
export function helloMessage(userAgent) {
  return { t: 'hello', device: deviceFamily(userAgent) };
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

/**
 * Checks the fields the receiver computes with: a pose made of finite
 * numbers, a finite time stamp, a short text type.
 * @param {Object} message
 * @returns {boolean}
 */
export function isWellFormed(message) {
  if (!message || typeof message !== 'object' || typeof message.t !== 'string' || message.t.length > 32) return false;
  if (message.ts !== undefined && !Number.isFinite(message.ts)) return false;
  if (POSE_MESSAGES.has(message.t) && message.p !== undefined) {
    if (!isNumbers(message.p, 3) || !isNumbers(message.q, 4)) return false;
  } else if (message.t === 'pose' || message.t === 'calibrate' || message.t === 'align') {
    return false; // these always carry a pose
  }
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

const RETRY_MS = 2000;

/**
 * LinkChannel
 * -----------
 * One side of the link. `role` is 'pc' or 'phone': each side listens to the
 * other's topic and writes its own. Observer subject: subscribe((message)
 * => …) for every message of the other side, plus the local `link-lost` /
 * `link-back` notices.
 */
export class LinkChannel extends Observable {
  constructor(room, role) {
    super(`link-${role}`);
    this.room = room;
    this.role = role;
    this.topics = topicsOf(room);
    this.connected = false;
    this.broker = null;
  }

  /**
   * Connects to the preferred broker (the one in the phone's QR), else the
   * first that answers. @param {number|null} [preferred] – Index in BROKERS.
   * @returns {Promise<string>} broker URL
   */
  async open(preferred = null) {
    this.closing = false;
    const first = BROKERS[preferred];
    const order = first ? [first, ...BROKERS.filter((url) => url !== first)] : BROKERS;
    let lastError = null;
    for (const url of order) {
      try {
        await this.#connect(url);
        return url;
      } catch (error) {
        lastError = error;
      }
    }
    throw new Error(`aucun relais joignable (${lastError ? lastError.message : '?'})`);
  }

  async #connect(url) {
    const socket = new MqttSocket(url, `iw-${this.role}-${this.room}-${Math.random().toString(36).slice(2, 8)}`);
    await socket.connect();
    this.socket = socket;
    this.broker = url;
    this.connected = true;
    // A dropped relay (Wi-Fi hiccup, broker restart) is not the end of the
    // walk: same broker, same room, retried every 2 s until it is back
    socket.onclose = () => {
      if (this.closing || this.socket !== socket) return;
      this.connected = false;
      this.#emit({ t: 'link-lost' });
      this.#reconnect();
    };
    socket.subscribe(this.role === 'pc' ? this.topics.phone : this.topics.pc, (text) => {
      const message = parseMessage(text);
      if (message) this.#emit(message);
    });
  }

  #reconnect() {
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(async () => {
      if (this.closing) return;
      try {
        await this.#connect(this.broker);
        this.#emit({ t: 'link-back' });
      } catch {
        this.#reconnect();
      }
    }, RETRY_MS);
  }

  send(message) {
    if (!this.socket || !this.connected) return false;
    this.socket.publish(this.role === 'pc' ? this.topics.pc : this.topics.phone, JSON.stringify({ v: LINK_VERSION, ...message }));
    return true;
  }

  close() {
    this.closing = true;
    clearTimeout(this.retryTimer);
    if (this.socket) {
      this.send({ t: 'bye' });
      this.socket.close();
    }
    this.connected = false;
  }

  #emit(message) {
    this.notify(message);
  }
}
