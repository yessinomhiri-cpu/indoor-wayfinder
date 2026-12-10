/**
 * ==========================================================================
 * Module       : link/phone-link.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-10
 * Modified     : 2026-12-10
 * Version      : 4.4.0
 * Description  : Real-time link between the PC (3D digital twin) and the
 *                phone (WebXR AR), paired by a room code shown as a QR code.
 *                Messages go through a public MQTT broker (link/mqtt-socket)
 *                on two topics per room: one written by the phone, one by
 *                the PC. Only numbers and short texts travel: the phone's AR
 *                pose, its compass heading, and the guidance shown back.
 *
 *                Messages (JSON, field `t`):
 *                  phone → PC : hello, pose {p, q, ts, tracking},
 *                               calibrate {p, q, ts, heading, fovY},
 *                               align {p, q, ts}, ar-ended, bye
 *                  PC → phone : ready {start, destination}, anchor {name,
 *                               levelName, bearing, resume}, status
 *                               {instruction, remaining, room, levelName,
 *                               arrived}, calibrated {source}
 *                (`ts`: time of the pose on the phone, ms — never `t`, the
 *                message type)
 * ==========================================================================
 */

import { MqttSocket } from './mqtt-socket.mjs';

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
export function phoneUrl(room, base) {
  return new URL(`phone.html?room=${room}`, base).toString();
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

/** @returns {Object|null} A parsed message, or null when it is not one of ours. */
export function parseMessage(text) {
  try {
    const message = JSON.parse(text);
    return message && typeof message.t === 'string' ? message : null;
  } catch {
    return null;
  }
}

/**
 * LinkChannel
 * -----------
 * One side of the link. `role` is 'pc' or 'phone': each side listens to the
 * other's topic and writes its own.
 */
export class LinkChannel {
  constructor(room, role) {
    this.room = room;
    this.role = role;
    this.topics = topicsOf(room);
    this.listeners = new Set();
    this.connected = false;
    this.broker = null;
  }

  /** Connects to the first broker that answers. @returns {Promise<string>} broker URL */
  async open() {
    let lastError = null;
    for (const url of BROKERS) {
      const socket = new MqttSocket(url, `iw-${this.role}-${this.room}-${Math.random().toString(36).slice(2, 8)}`);
      try {
        await socket.connect();
        this.socket = socket;
        this.broker = url;
        this.connected = true;
        socket.onclose = () => { this.connected = false; this.#emit({ t: 'link-closed' }); };
        socket.subscribe(this.role === 'pc' ? this.topics.phone : this.topics.pc, (text) => {
          const message = parseMessage(text);
          if (message) this.#emit(message);
        });
        return url;
      } catch (error) {
        lastError = error;
      }
    }
    throw new Error(`aucun relais joignable (${lastError ? lastError.message : '?'})`);
  }

  send(message) {
    if (!this.socket || !this.connected) return false;
    this.socket.publish(this.role === 'pc' ? this.topics.pc : this.topics.phone, JSON.stringify({ v: LINK_VERSION, ...message }));
    return true;
  }

  /** @param {Function} listener – (message) for every message of the other side. */
  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  close() {
    if (this.socket) {
      this.send({ t: 'bye' });
      this.socket.close();
    }
    this.connected = false;
  }

  #emit(message) {
    for (const listener of this.listeners) listener(message);
  }
}
