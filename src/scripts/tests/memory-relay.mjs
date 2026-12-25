/**
 * ==========================================================================
 * Module       : tests/memory-relay.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-25
 * Modified     : 2026-12-25
 * Version      : 5.1.0
 * Description  : The public MQTT relays, in memory, for the tests of the
 *                phone ↔ PC link (link/phone-link.mjs): a socket factory
 *                for LinkChannel, messages that wait for deliver(), and the
 *                troubles met on the real ones:
 *                - down(url): the relay refuses the connections;
 *                - silent(url): it never answers the connection;
 *                - split(url): two servers behind one name that stopped
 *                  talking to each other (EMQX, 2026-12-25): connections
 *                  go to one and the other in turn, and a message only
 *                  reaches those on the sender's server;
 *                - drop(socket): a connection lost;
 *                - blocked: topics whose messages vanish.
 * ==========================================================================
 */

export class MemoryRelay {
  constructor() {
    this.sockets = new Set();
    this.queue = [];
    this.blocked = new Set();
    this.refusing = new Set();
    this.mute = new Set();
    this.cut = new Set();
    /** Connections opened so far, per relay (which server comes next). */
    this.opened = new Map();
  }

  down(url) { this.refusing.add(url); }
  up(url) { this.refusing.delete(url); }
  silent(url) { this.mute.add(url); }
  split(url) { this.cut.add(url); }

  /** LinkChannel's createSocket option. */
  createSocket = (url, clientId) => {
    const relay = this;
    const socket = {
      url,
      clientId,
      server: 0,
      handlers: new Map(),
      onclose: null,
      async connect() {
        if (relay.refusing.has(url)) throw new Error('connexion refusée');
        if (relay.mute.has(url)) await new Promise(() => {});
        const count = relay.opened.get(url) || 0;
        relay.opened.set(url, count + 1);
        socket.server = count % 2;
        relay.sockets.add(socket);
      },
      subscribe(topic, handler) { socket.handlers.set(topic, handler); },
      publish(topic, text) { relay.queue.push({ url, server: socket.server, topic, text }); },
      close() { relay.drop(socket); }
    };
    return socket;
  };

  /**
   * deliver
   * -------
   * Delivers what was published, and what the answers publish.
   * @param {string} [only] – This relay only: the other's messages wait.
   */
  deliver(only) {
    for (;;) {
      const index = this.queue.findIndex((item) => !only || item.url === only);
      if (index < 0) return;
      const [{ url, server, topic, text }] = this.queue.splice(index, 1);
      if (this.blocked.has(topic)) continue;
      for (const socket of [...this.sockets]) {
        if (socket.url !== url || (this.cut.has(url) && socket.server !== server)) continue;
        const handler = socket.handlers.get(topic);
        if (handler) handler(text);
      }
    }
  }

  /** The relay loses a connection (a Wi-Fi hiccup). */
  drop(socket) {
    if (!this.sockets.delete(socket)) return;
    if (socket.onclose) socket.onclose();
  }

  /** The relay loses every connection of one side ('pc' or 'phone'), or of both. */
  dropAll(role = '') {
    for (const socket of [...this.sockets]) if (socket.clientId.startsWith(`iw-${role}`)) this.drop(socket);
  }

  /** @returns {Object[]} Messages waiting on a topic, parsed (one copy per relay). */
  waiting(topic) {
    return this.queue.filter((item) => item.topic === topic).map((item) => JSON.parse(item.text));
  }
}

/** Lets the promises already settled run their continuations. */
export async function settle(turns = 12) {
  for (let i = 0; i < turns; i++) await Promise.resolve();
}
