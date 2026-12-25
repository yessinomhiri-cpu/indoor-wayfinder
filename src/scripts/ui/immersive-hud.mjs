/**
 * ==========================================================================
 * Module       : ui/immersive-hud.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-11-28
 * Modified     : 2026-12-25
 * Version      : 5.1.0 (phone link: the figure seen walking, or « Voir par ses yeux »; relocate at a QR card and change of destination during the walk; arrival pop-up, stairs fade; mini-map, waypoint, stairs prompt)
 * Description  : Screen of the first-person walk ("Visite 3D"): the next
 *                instruction and the distance left, a waypoint arrow toward
 *                the route, a mini-map of the floor that turns with the
 *                walker, the stairs / lift prompt with the floors (the
 *                route's next floor highlighted), messages (arrival, new
 *                route), the key help and the animation-loop statistics.
 *                Drives render/immersive/immersive-view.mjs.
 * ==========================================================================
 */

import { formatInstruction, formatRemaining, TURN_ICONS } from '../guidance/nav-format.mjs';
import { WALK_SPEED } from '../render/immersive/immersive-view.mjs';
import { vibrate, HAPTIC } from '../sensors/haptics.mjs';

const MINIMAP_RANGE = 22;          // metres from the centre to the edge
const VIEW_LABEL = Object.freeze({ figure: '👁 Voir par ses yeux', eyes: '🧍 Voir le personnage' }); // what the button does next

export class ImmersiveHud {
  /**
   * @param {Object} options
   * @param {import('../render/immersive/immersive-view.mjs').ImmersiveView} options.view
   * @param {import('../core/building.mjs').BuildingMap} options.buildingMap
   * @param {Function} [options.onClose]
   * @param {Function} [options.onReroute] – (route) the walk found a new route.
   */
  constructor({ view, buildingMap, onClose = () => {}, onReroute = () => {} }) {
    this.view = view;
    this.buildingMap = buildingMap;
    this.onClose = onClose;
    this.onReroute = onReroute;
    const $ = (id) => document.getElementById(id);
    this.hud = $('walk-hud');
    this.icon = $('walk-turn-icon');
    this.instruction = $('walk-instruction');
    this.sub = $('walk-sub');
    this.bar = $('walk-progress-bar');
    this.waypoint = $('walk-waypoint');
    this.notice = $('walk-notice');
    this.connector = $('walk-connector');
    this.connectorTitle = $('walk-connector-title');
    this.connectorLevels = $('walk-connector-levels');
    this.help = $('walk-help');
    this.stats = $('walk-stats');
    this.minimap = $('walk-minimap');
    this.minimapContext = this.minimap.getContext('2d');
    this.floorImages = new Map();
    this.lastConnector = null;
    // Short fade while climbing the stairs / riding the lift
    this.fade = document.createElement('div');
    this.fade.className = 'walk-fade';
    this.fade.setAttribute('aria-hidden', 'true');
    this.hud.append(this.fade);
    this.#buildArrival();

    this.viewButton = $('btn-walk-view');
    this.viewButton.addEventListener('click', () => this.setEyes(!this.view.eyes));
    $('btn-walk-close').addEventListener('click', () => this.close());
    document.addEventListener('keydown', (event) => {
      if (this.view.active && event.key === 'Escape' && !this.view.controls?.locked) this.close();
    });
  }

  /** A phone starts (or stops, null) driving the walk already open. */
  setRemote(remote) {
    this.remote = remote;
    this.hud.classList.toggle('is-following', Boolean(remote));
    this.view.setRemote(remote);
  }

  /**
   * Phone link: the walk through the eyes of the figure (true), or the figure
   * seen walking with the phone (false). Kept for the next walks.
   */
  setEyes(on) {
    this.view.setEyes(on);
    this.viewButton.textContent = on ? VIEW_LABEL.eyes : VIEW_LABEL.figure;
  }

  /** Phone link: third-person « stand like me » view (true) or the phone drives the walk (false). */
  setPreview(on) {
    this.view.setPreview(on);
  }

  /**
   * relocate
   * --------
   * A QR card read on the way (phone link): the walk goes on from where the
   * card is posted (ImmersiveView.relocate); an arrival pop-up goes away.
   *
   * @param {{x:number, y:number, level:number}} place
   * @param {string} [notice]
   * @returns {boolean} True when the walk goes on from there.
   */
  relocate(place, notice) {
    const done = this.view.relocate(place, notice);
    if (done) this.#resetArrival();
    return done;
  }

  /**
   * changeDestination
   * -----------------
   * Another destination during the walk (the emergency exit): see
   * ImmersiveView.changeDestination.
   *
   * @param {string} destinationId
   * @param {Object} [options] – { route, notice }.
   * @returns {boolean}
   */
  changeDestination(destinationId, options) {
    const done = this.view.changeDestination(destinationId, options);
    if (done) this.#resetArrival();
    return done;
  }

  /** The walk leads somewhere again: the arrival pop-up can come back later. */
  #resetArrival() {
    this.arrival.hidden = true;
    this.arrivalShown = false;
  }

  /**
   * open
   * ----
   * @param {Object} route – Router result.
   * @param {import('../core/router.mjs').Router} router
   * @param {string} destinationId
   * @param {Object} [options] – { remote, onState, preview } (phone link).
   * @returns {boolean} True when the walk started.
   */
  open(route, router, destinationId, { remote = null, onState = null, preview = false } = {}) {
    this.remote = remote;
    this.onState = onState;
    this.hud.classList.toggle('is-following', Boolean(remote));
    document.body.classList.add('is-immersive');
    this.hud.hidden = false;
    this.arrival.hidden = true;
    this.arrivalShown = false;
    this.startedAt = performance.now();
    this.help.classList.remove('is-faded');
    this.movedOnce = false;
    const started = this.view.start(route, {
      router,
      destinationId,
      onUpdate: (state) => this.#render(state),
      onEnd: () => this.#closed(),
      onReroute: (newRoute) => this.onReroute(newRoute),
      remote,
      preview
    });
    if (!started) this.#closed();
    else window.dispatchEvent(new Event('resize'));
    return started;
  }

  close() {
    if (this.view.active) this.view.stop();
    else this.#closed();
  }

  #closed() {
    document.body.classList.remove('is-immersive');
    this.hud.hidden = true;
    window.dispatchEvent(new Event('resize'));
    this.onClose();
  }

  // ------------------------------------------------------------- render

  #render(state) {
    if (this.onState) this.onState(state);
    this.hud.classList.toggle('is-preview', Boolean(state.preview));
    if (state.transition) {
      this.fade.classList.remove('is-on');
      void this.fade.offsetWidth; // restart the animation
      this.fade.classList.add('is-on');
    }
    // Instruction
    const card = formatInstruction(state.instruction, { arrived: state.arrived, offRoute: state.offRoute });
    this.instruction.textContent = state.arrived
      ? `${this.view.unlinked ? 'Fin de l’itinéraire' : 'Arrivé'} : ${this.view.destination ? this.view.destination.name : 'destination'}`
      : [card.distance, card.text].filter(Boolean).join(' · ');
    this.icon.setAttribute('d', TURN_ICONS[state.arrived ? 'arrive' : card.icon] || TURN_ICONS.straight);
    this.sub.textContent = state.arrived
      ? (this.view.unlinked ? 'Accès non relié sur le plan. Échap / ✕ pour revenir au plan.' : 'Vous êtes dans la salle. Échap / ✕ pour revenir au plan.')
      : [formatRemaining(state.remaining, WALK_SPEED), this.buildingMap.levelName(state.level), state.offRoute ? 'hors itinéraire' : null].filter(Boolean).join(' · ');
    this.bar.style.width = `${Math.round(Math.min(1, state.progress) * 100)}%`;

    // Waypoint arrow (hidden on arrival)
    this.waypoint.style.opacity = state.arrived ? '0' : '1';
    this.waypoint.style.transform = `rotate(${state.waypoint}deg)`;
    this.waypoint.classList.toggle('is-off', Boolean(state.offRoute));

    // Arrival pop-up (once), the notice is then not needed
    if (state.arrived && !this.arrivalShown) this.#showArrival(state);

    // Messages
    if (this.arrivalShown) state.notice = null;
    this.notice.hidden = !state.notice;
    if (state.notice) this.notice.textContent = state.notice;

    // Stairs / lift prompt
    this.#renderConnector(state.connector);

    // The key help fades once the user has moved
    if (!this.movedOnce && state.progress > 0.02) {
      this.movedOnce = true;
      setTimeout(() => this.help.classList.add('is-faded'), 2500);
    }

    const s = state.stats || {};
    this.stats.textContent = `Boucle d'animation · ${s.fps || 0} i/s · ${s.frameMs || 0} ms · ${s.calls || 0} appels`;
    this.#drawMinimap(state);
  }

  #renderConnector(connector) {
    const key = connector ? `${connector.id}:${connector.suggested}` : null;
    if (key === this.lastConnector) return;
    this.lastConnector = key;
    this.connector.hidden = !connector;
    if (!connector) return;
    this.connectorTitle.textContent = `${connector.name} — ${connector.kind === 'lift' ? 'choisissez l’étage' : 'monter / descendre'} (E)`;
    this.connectorLevels.replaceChildren(...connector.levels.map((level) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = this.buildingMap.levelShort(level);
      button.title = this.buildingMap.levelName(level);
      if (level === connector.suggested) button.classList.add('is-suggested');
      button.addEventListener('click', () => this.view.useConnector(level));
      return button;
    }));
  }

  // ------------------------------------------------------------ arrival

  #buildArrival() {
    const box = document.createElement('section');
    box.className = 'walk-arrival';
    box.hidden = true;
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-labelledby', 'walk-arrival-title');
    box.innerHTML = `
      <div class="walk-arrival-badge" aria-hidden="true">✓</div>
      <h2 id="walk-arrival-title" class="walk-arrival-title">Vous êtes arrivé</h2>
      <p class="walk-arrival-name"></p>
      <p class="walk-arrival-sub"></p>
      <div class="walk-arrival-actions">
        <button type="button" class="btn-action-secondary walk-arrival-stay">Visiter la salle</button>
        <button type="button" class="btn-action-primary walk-arrival-close">Revenir au plan</button>
      </div>`;
    this.hud.append(box);
    this.arrival = box;
    box.querySelector('.walk-arrival-close').addEventListener('click', () => this.close());
    box.querySelector('.walk-arrival-stay').addEventListener('click', () => { box.hidden = true; });
  }

  #showArrival(state) {
    this.arrivalShown = true;
    const goal = this.view.destination;
    const seconds = Math.round(this.view.clock || 0);
    const time = seconds >= 60 ? `${Math.floor(seconds / 60)} min ${String(seconds % 60).padStart(2, '0')} s` : `${seconds} s`;
    const unlinked = this.view.unlinked;
    this.arrival.classList.toggle('is-unlinked', Boolean(unlinked));
    this.arrival.querySelector('.walk-arrival-badge').textContent = unlinked ? '!' : '✓';
    this.arrival.querySelector('.walk-arrival-title').textContent = unlinked ? 'Fin de l’itinéraire' : 'Vous êtes arrivé';
    this.arrival.querySelector('.walk-arrival-name').textContent = goal ? goal.name : 'Destination';
    this.arrival.querySelector('.walk-arrival-sub').textContent = unlinked || [
      goal ? this.buildingMap.levelName(goal.level) : null,
      `${Math.round(this.view.walked || 0)} m parcourus en ${time}`
    ].filter(Boolean).join(' · ');
    this.arrival.hidden = false;
    if (document.pointerLockElement) document.exitPointerLock(); // free the mouse for the buttons
    vibrate(HAPTIC.WALK_END);
    this.arrival.querySelector('.walk-arrival-close').focus({ preventScroll: true });
  }

  // ------------------------------------------------------------ minimap

  /** Walls of a floor drawn once into an image (1 px = 0.25 m). */
  #floorImage(level) {
    if (this.floorImages.has(level)) return this.floorImages.get(level);
    const map = this.buildingMap;
    const floor = map.getFloor(level);
    const scale = 4;
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(map.width * map.res * scale);
    canvas.height = Math.ceil(map.height * map.res * scale);
    const ctx = canvas.getContext('2d');
    // Walkable cells (light), walls (white lines)
    const cells = map.cells[map.levels.indexOf(level)];
    ctx.fillStyle = 'rgba(148, 163, 184, 0.28)';
    for (let cy = 0; cy < map.height; cy++) {
      let cx = 0;
      while (cx < map.width) {
        const value = cells[cy * map.width + cx];
        if (!value || value > 4) { cx++; continue; }
        const start = cx;
        while (cx < map.width && cells[cy * map.width + cx] > 0 && cells[cy * map.width + cx] <= 4) cx++;
        ctx.fillRect(start * map.res * scale, canvas.height - (cy + 1) * map.res * scale, (cx - start) * map.res * scale, map.res * scale + 0.5);
      }
    }
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 1.5;
    for (const part of [...(floor.walls || []), ...(floor.facade || [])]) {
      ctx.beginPath();
      for (let i = 0; i + 1 < part.length; i += 2) {
        const x = (part[i] - map.minX) * scale;
        const y = canvas.height - (part[i + 1] - map.minY) * scale;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    const image = { canvas, scale };
    this.floorImages.set(level, image);
    return image;
  }

  /** Mini-map centred on the walker, turning with the view (heading up). */
  #drawMinimap(state) {
    const ctx = this.minimapContext;
    const size = this.minimap.width;
    const map = this.buildingMap;
    const { canvas, scale } = this.#floorImage(state.level);
    const pixelsPerMetre = size / 2 / MINIMAP_RANGE;
    const toLocal = (x, y) => [(x - map.minX) * scale, canvas.height - (y - map.minY) * scale];
    const [px, py] = toLocal(state.player.x, state.player.y);
    ctx.save();
    ctx.clearRect(0, 0, size, size);
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = 'rgba(8, 13, 28, 0.75)';
    ctx.fillRect(0, 0, size, size);
    ctx.translate(size / 2, size / 2);
    ctx.rotate((-state.player.heading * Math.PI) / 180);
    const k = pixelsPerMetre / scale;
    ctx.scale(k, k);
    ctx.translate(-px, -py);
    ctx.drawImage(canvas, 0, 0);
    // Route on this floor
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = 3 / k;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const leg of state.route.legs) {
      if (leg.level !== state.level) continue;
      ctx.beginPath();
      leg.points.forEach(([x, y], i) => {
        const [lx, ly] = toLocal(x, y);
        if (i === 0) ctx.moveTo(lx, ly); else ctx.lineTo(lx, ly);
      });
      ctx.stroke();
    }
    // Destination
    const goal = this.view.destination;
    if (goal && goal.level === state.level) {
      const [gx, gy] = toLocal(goal.x, goal.y);
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.arc(gx, gy, 6 / k, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    // The walker (always pointing up)
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(size / 2, size / 2 - 12);
    ctx.lineTo(size / 2 + 8, size / 2 + 9);
    ctx.lineTo(size / 2, size / 2 + 4);
    ctx.lineTo(size / 2 - 8, size / 2 + 9);
    ctx.closePath();
    ctx.fill();
  }
}
