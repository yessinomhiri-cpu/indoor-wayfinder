/**
 * ==========================================================================
 * Module       : link/mqtt-socket.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-10
 * Modified     : 2026-12-25
 * Version      : 5.1.0 (15 s to connect instead of 6: a busy public broker is slow, not down; watchdog: a connection the broker no longer answers is closed, so the link reconnects; a socket closed before CONNACK fails at once; a failing handler keeps the other packets of the frame)
 * Description  : Minimal MQTT 3.1.1 client over a WebSocket (QoS 0 only),
 *                written for the phone ↔ PC link: CONNECT, SUBSCRIBE,
 *                PUBLISH, PING. A public broker relays the messages, so the
 *                phone and the PC need no server of ours and may be on
 *                different networks (4G / Wi-Fi). Packet encoding and
 *                decoding are pure functions (tested in Node); MqttSocket
 *                wraps the browser WebSocket.
 *                A connection can die without any close event (Wi-Fi handed
 *                over to 4G, a router that forgets it): the PINGREQ sent
 *                every 20 s then gets no PINGRESP. After 50 s without a
 *                single byte from the broker the socket is closed here and
 *                `onclose` runs once, as for any drop.
 * ==========================================================================
 */

/** Keep-alive ping to the broker (ms); the CONNECT announces 30 s. */
export const KEEP_ALIVE_PING_MS = 20000;
/** Nothing at all from the broker for this long: the connection is dead (ms). */
export const DEAD_AFTER_MS = 50000;
/** Time a broker has to answer the CONNECT (ms): 13 s were measured on a busy public one. */
export const CONNECT_TIMEOUT_MS = 15000;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export const PACKET = Object.freeze({
  CONNECT: 1, CONNACK: 2, PUBLISH: 3, SUBSCRIBE: 8, SUBACK: 9, PINGREQ: 12, PINGRESP: 13, DISCONNECT: 14
});

/** MQTT "remaining length": 1–4 bytes, 7 bits each. */
export function encodeLength(length) {
  const bytes = [];
  do {
    let byte = length % 128;
    length = Math.floor(length / 128);
    if (length > 0) byte |= 0x80;
    bytes.push(byte);
  } while (length > 0);
  return bytes;
}

/** Length-prefixed UTF-8 string. */
function utf8(text) {
  const bytes = encoder.encode(text);
  return [bytes.length >> 8, bytes.length & 0xff, ...bytes];
}

function packet(firstByte, body) {
  return new Uint8Array([firstByte, ...encodeLength(body.length), ...body]);
}

export function connectPacket(clientId, keepAlive = 30) {
  // Protocol "MQTT" level 4, clean session
  const header = [...utf8('MQTT'), 4, 0x02, keepAlive >> 8, keepAlive & 0xff];
  return packet(PACKET.CONNECT << 4, [...header, ...utf8(clientId)]);
}

export function subscribePacket(packetId, topic) {
  return packet((PACKET.SUBSCRIBE << 4) | 0x02, [packetId >> 8, packetId & 0xff, ...utf8(topic), 0]);
}

export function publishPacket(topic, payload) {
  const body = typeof payload === 'string' ? encoder.encode(payload) : payload;
  return packet(PACKET.PUBLISH << 4, [...utf8(topic), ...body]);
}

export const pingPacket = () => new Uint8Array([PACKET.PINGREQ << 4, 0]);
export const disconnectPacket = () => new Uint8Array([PACKET.DISCONNECT << 4, 0]);

/**
 * Splits a byte stream into complete packets.
 * @param {Uint8Array} buffer
 * @returns {{packets: {type: number, flags: number, body: Uint8Array}[], rest: Uint8Array}}
 */
export function readPackets(buffer) {
  const packets = [];
  let offset = 0;
  while (offset < buffer.length) {
    const start = offset;
    const first = buffer[offset++];
    let length = 0;
    let multiplier = 1;
    let byte;
    do {
      if (offset >= buffer.length) return { packets, rest: buffer.slice(start) };
      byte = buffer[offset++];
      length += (byte & 0x7f) * multiplier;
      multiplier *= 128;
    } while (byte & 0x80);
    if (offset + length > buffer.length) return { packets, rest: buffer.slice(start) };
    packets.push({ type: first >> 4, flags: first & 0x0f, body: buffer.slice(offset, offset + length) });
    offset += length;
  }
  return { packets, rest: new Uint8Array(0) };
}

/** Topic and text payload of a QoS 0 PUBLISH body. */
export function parsePublish(body) {
  const topicLength = (body[0] << 8) | body[1];
  const topic = decoder.decode(body.slice(2, 2 + topicLength));
  return { topic, payload: decoder.decode(body.slice(2 + topicLength)) };
}

/**
 * MqttSocket
 * ----------
 * One connection to a broker; subscribe(topic, handler), publish(topic, text).
 */
export class MqttSocket {
  /**
   * @param {string} url – wss://… broker endpoint.
   * @param {string} clientId
   */
  constructor(url, clientId) {
    this.url = url;
    this.clientId = clientId;
    this.handlers = new Map();
    this.buffer = new Uint8Array(0);
    this.packetId = 1;
    this.connected = false;
    /** Time (Date.now) of the last bytes from the broker. */
    this.lastHeardAt = 0;
  }

  /** True once `onclose` has run for this connection. */
  #ended = false;

  /** @returns {number} Milliseconds since the broker last sent anything. */
  get silentFor() {
    return Date.now() - this.lastHeardAt;
  }

  /** @returns {Promise<void>} Resolves on CONNACK, rejects after `timeout` ms. */
  connect(timeout = CONNECT_TIMEOUT_MS) {
    this.#ended = false;
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(this.url, ['mqtt']);
      socket.binaryType = 'arraybuffer';
      this.socket = socket;
      const timer = setTimeout(() => { reject(new Error('délai dépassé')); try { socket.close(); } catch { /* closed */ } }, timeout);
      socket.onopen = () => socket.send(connectPacket(this.clientId));
      socket.onerror = () => { clearTimeout(timer); reject(new Error('connexion refusée')); };
      socket.onclose = () => {
        // Closed before the CONNACK: fail now, not after the time-out (no effect once connected)
        clearTimeout(timer);
        reject(new Error('connexion fermée par le relais'));
        this.#end();
      };
      socket.onmessage = (event) => {
        this.lastHeardAt = Date.now();
        const incoming = new Uint8Array(event.data);
        const joined = new Uint8Array(this.buffer.length + incoming.length);
        joined.set(this.buffer);
        joined.set(incoming, this.buffer.length);
        const { packets, rest } = readPackets(joined);
        this.buffer = rest;
        for (const p of packets) {
          if (p.type === PACKET.CONNACK) {
            clearTimeout(timer);
            if (p.body[1] !== 0) {
              // Refused (bad protocol, client id…): free the socket too
              reject(new Error(`refus du broker (${p.body[1]})`));
              try { socket.close(); } catch { /* closed */ }
              return;
            }
            this.connected = true;
            this.pinger = setInterval(() => this.#keepAlive(), KEEP_ALIVE_PING_MS);
            resolve();
          } else if (p.type === PACKET.PUBLISH) {
            const { topic, payload } = parsePublish(p.body);
            const handler = this.handlers.get(topic);
            // A failing handler must not drop the other packets of this frame
            if (handler) {
              try {
                handler(payload);
              } catch (error) {
                console.warn('[mqtt] message handler failed:', error);
              }
            }
          }
        }
      };
    });
  }

  subscribe(topic, handler) {
    this.handlers.set(topic, handler);
    this.#send(subscribePacket(this.packetId++, topic));
  }

  publish(topic, text) {
    this.#send(publishPacket(topic, text));
  }

  close() {
    this.#send(disconnectPacket());
    try { this.socket.close(); } catch { /* closed */ }
  }

  /** Every 20 s: a ping, or the end of a connection the broker stopped answering. */
  #keepAlive() {
    if (this.silentFor > DEAD_AFTER_MS) {
      console.warn(`[mqtt] relais muet depuis ${Math.round(this.silentFor / 1000)} s : connexion fermée`);
      try { this.socket.close(); } catch { /* closed */ }
      this.#end(); // a dead connection may never deliver its close event
      return;
    }
    this.#send(pingPacket());
  }

  /** The connection is over: once, whatever ended it. */
  #end() {
    if (this.#ended) return;
    this.#ended = true;
    this.connected = false;
    clearInterval(this.pinger);
    if (this.onclose) this.onclose();
  }

  #send(bytes) {
    if (this.socket && this.socket.readyState === 1) this.socket.send(bytes);
  }
}
