/**
 * ==========================================================================
 * Module       : ui/phone-pairing.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-10
 * Modified     : 2026-12-13
 * Version      : 5.0.0 (QR checkpoints and emergency exit asked from the phone, answered once per request; link quality measured both ways; screen kept on while a phone is linked; the next QR card in the status; status carries the AR guide, sent at once when a step is reached; QR with the broker, ar-started, tracking loss, relay lost / back)
 * Description  : PC side of the phone ↔ PC link (« Relier un téléphone »):
 *                a sheet with a QR code (room code) that the phone scans to
 *                open phone.html; the steps (phone joined, AR started,
 *                calibrated) appear as they happen. When the phone calibrates
 *                at the start place, the 3D walk opens in « following » mode:
 *                the phone's real pose, converted to the plan by
 *                guidance/phone-pose.mjs, drives the first-person view; the
 *                guidance is sent back to the phone twice a second.
 *                v4.4.1: as soon as the phone joins, the walk opens in third
 *                person on a figure standing where the user must stand,
 *                facing the way to face; the calibration anchors exactly on
 *                that pose. Poses are predicted (no lag) and the phone
 *                camera's field of view is used.
 *                v5.0.0: between two AR sessions the phone may scan a QR
 *                card of the route (checkpoint): the walk goes on from that
 *                place and the phone calibrates again there. The phone's
 *                « Sortie de secours » turns the walk toward the nearest exit
 *                (stairs only). Both requests may arrive twice (the phone
 *                resends until answered): the answer is sent again, the work
 *                is not done twice (link/phone-requests.mjs).
 * ==========================================================================
 */

import qrcode from 'qrcode-generator';
import { LinkChannel, createRoomCode, phoneUrl, deviceLabel } from '../link/phone-link.mjs';
import { RepeatReplies } from '../link/phone-requests.mjs';
import { QUALITY } from '../link/link-quality.mjs';
import { PhoneCalibration, MotionPredictor } from '../guidance/phone-pose.mjs';

const STATUS_EVERY_MS = 500;
const STALE_MS = 1500;

export class PhonePairing {
  /**
   * @param {Object} options
   * @param {import('../core/building.mjs').BuildingMap} options.buildingMap
   * @param {HTMLElement} options.sheet – #pair-sheet
   * @param {HTMLElement} options.backdrop – shared sheet backdrop
   * @param {HTMLElement[]} [options.inertWhileOpen]
   * @param {Function} options.getTrip – () → { route, start, destination } or null.
   * @param {Function} options.onJoined – (pairing) the phone joined: open the walk in preview.
   * @param {Function} options.onFollow – (pairing) the phone is calibrated: it drives the walk.
   * @param {Function} options.getAnchor – () → {x, y, level, bearing, name}: where to stand, way to face.
   * @param {Function} options.getAlignBearing – () → bearing of the route where the walker is.
   * @param {Function} [options.onNotice] – (text) short message for the user.
   * @param {Function} [options.onLost] – (kind) 'ar': the phone left the AR; 'link': it is gone.
   * @param {Function} [options.onCheckpoint] – (place) a QR card was scanned
   *        on the phone: the walk goes on from that place.
   * @param {Function} [options.onEmergency] – () → evacuation facts
   *        (core/evacuation.mjs evacuationFacts): the walk turns to the exit.
   * @param {Function} [options.onQuality] – (state) link quality measured
   *        ({level, rtt, loss, silentFor}, link/link-quality.mjs).
   * @param {Function} [options.onLinked] – (linked) a phone joined (true) or
   *        left (false): the screen stays on meanwhile.
   * @param {Function} [options.getNextQr] – () → {name, ahead} | null: the
   *        next QR card along the route (core/checkpoints.mjs).
   * @param {Function} [options.createChannel] – (room) → LinkChannel (tests).
   */
  constructor({
    buildingMap, sheet, backdrop, inertWhileOpen = [], getTrip, onJoined, onFollow, getAnchor, getAlignBearing,
    onNotice = () => {}, onLost = () => {},
    onCheckpoint = () => false,
    onEmergency = () => ({ t: 'emergency-none', reason: 'évacuation indisponible' }),
    onQuality = () => {},
    onLinked = () => {},
    getNextQr = () => null,
    createChannel = (room) => new LinkChannel(room, 'pc')
  }) {
    this.buildingMap = buildingMap;
    this.sheet = sheet;
    this.backdrop = backdrop;
    this.inertWhileOpen = inertWhileOpen;
    this.getTrip = getTrip;
    this.onJoined = onJoined;
    this.onFollow = onFollow;
    this.getAnchor = getAnchor;
    this.getAlignBearing = getAlignBearing;
    this.onNotice = onNotice;
    this.onLost = onLost;
    this.onCheckpoint = onCheckpoint;
    this.onEmergency = onEmergency;
    this.onQuality = onQuality;
    this.onLinked = onLinked;
    this.getNextQr = getNextQr;
    this.createChannel = createChannel;
    this.replies = new RepeatReplies();
    this.quality = null;
    this.motion = new MotionPredictor();
    this.link = null;
    this.latest = null;
    this.calibration = null;
    this.lastStatus = 0;
    sheet.querySelector('#btn-close-pair').addEventListener('click', () => this.close());
    sheet.addEventListener('keydown', (event) => { if (event.key === 'Escape') this.close(); });
  }

  get isOpen() {
    return this.sheet.classList.contains('is-open');
  }

  /** Opens the sheet and a new room. */
  async open() {
    const trip = this.getTrip();
    if (!trip) { this.onNotice('Choisissez d’abord un départ et une destination.'); return; }
    this.trip = trip;
    this.disconnect();
    for (const element of this.inertWhileOpen) element.inert = true;
    this.sheet.inert = false;
    this.backdrop.classList.add('is-open');
    this.sheet.classList.add('is-open');
    this.sheet.setAttribute('aria-hidden', 'false');

    this.room = createRoomCode();
    this.sheet.querySelector('#pair-code').textContent = this.room;
    this.sheet.querySelector('#pair-trip').textContent = `${trip.start.name} → ${trip.destination.name}`;
    this.sheet.querySelector('#pair-qr').innerHTML = '';
    this.sheet.querySelector('#pair-url').textContent = '';
    this.step('relay', 'pending', 'Connexion au relais…');
    this.step('phone', 'todo');
    this.step('ar', 'todo');
    this.step('calibrated', 'todo');

    this.link = this.createChannel(this.room);
    this.link.subscribe((message) => this.onMessage(message));
    try {
      const broker = await this.link.open();
      this.step('relay', 'done', `Relais prêt (${new URL(broker).hostname})`);
      this.step('phone', 'pending');
      // The QR carries the room and this broker (the phone must join the same relay)
      const url = phoneUrl(this.room, location.href, broker);
      this.sheet.querySelector('#pair-url').textContent = url;
      const qr = qrcode(0, 'M');
      qr.addData(url);
      qr.make();
      this.sheet.querySelector('#pair-qr').innerHTML = qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
    } catch (error) {
      this.step('relay', 'fail', `Relais injoignable : ${error.message}`);
    }
  }

  close() {
    for (const element of this.inertWhileOpen) element.inert = false;
    this.sheet.inert = true;
    this.backdrop.classList.remove('is-open');
    this.sheet.classList.remove('is-open');
    this.sheet.setAttribute('aria-hidden', 'true');
    // The link stays open once the phone has joined
    if (!this.joined) this.disconnect();
  }

  disconnect() {
    if (this.link) this.link.close();
    this.link = null;
    this.latest = null;
    this.calibration = null;
    this.#setJoined(false);
    this.followed = false;
    this.fov = null;
    this.quality = null;
    this.replies.clear();
    this.motion.reset();
  }

  /**
   * A phone joined (first hello) or left (bye, disconnect): the link is
   * measured and the screen kept on only meanwhile.
   */
  #setJoined(joined) {
    const was = Boolean(this.joined);
    this.joined = joined;
    if (joined === was) return;
    if (this.link) {
      if (joined) this.link.startPinging();
      else this.link.stopPinging();
    }
    this.onLinked(joined);
  }

  /** Tells the phone where to stand and which way to face (the figure on the PC). */
  sendAnchor() {
    const anchor = this.getAnchor();
    if (!anchor || !this.link) return;
    this.link.send({
      t: 'anchor',
      name: anchor.name,
      levelName: this.buildingMap.levelName(anchor.level),
      bearing: Math.round(anchor.bearing),
      resume: this.followed,
      nextQr: this.getNextQr()
    });
  }

  /**
   * Answers a request of the phone (checkpoint, emergency) once: a repeat of
   * the same request (same id) gets the same answer, the work is not done
   * again.
   * @param {Object} request – The phone's message.
   * @param {Function} handle – () → the answer (without the id).
   */
  #answer(request, handle) {
    const again = this.replies.get(request);
    if (again) {
      this.link.send(again);
      return;
    }
    const reply = Number.isInteger(request.id) ? { ...handle(), id: request.id } : handle();
    this.replies.put(request, reply);
    this.link.send(reply);
  }

  /** A QR card scanned on the phone: the walk goes on from that place. */
  #checkpoint(message) {
    const place = this.buildingMap.getPlace(message.code);
    if (!place) return { t: 'checkpoint-unknown', code: message.code };
    // The phone's AR frame knows nothing of the new place: it calibrates
    // again there (the figure stands at the card)
    this.calibration = null;
    this.trackingLost = false;
    this.motion.reset();
    this.onCheckpoint(place);
    this.sendAnchor();
    return { t: 'checkpoint-ok', code: message.code, name: place.name, levelName: this.buildingMap.levelName(place.level) };
  }

  /**
   * « Sortie de secours » on the phone: the walk turns to the nearest exit
   * (the app tells the user on the PC).
   */
  #emergency() {
    const facts = this.onEmergency();
    return facts && (facts.t === 'emergency-route' || facts.t === 'emergency-none')
      ? facts
      : { t: 'emergency-none', reason: 'aucun itinéraire' };
  }

  /** Link quality measured by the channel (pings): kept for the walk's line. */
  #measured(state) {
    const before = this.quality ? this.quality.level : null;
    this.quality = state;
    if (this.joined && state.level === QUALITY.SILENT && before !== QUALITY.SILENT) {
      this.onNotice('Le téléphone ne répond plus (page fermée, écran éteint ou réseau perdu ?)');
    }
    this.onQuality(state);
  }

  /** New calibrated pose: the prediction starts again from it. */
  #restart(message) {
    this.latest = { p: message.p, q: message.q };
    this.latestAt = performance.now();
    this.motion.reset();
    this.motion.push(this.calibration.toBuilding(this.latest), message.ts, this.latestAt);
  }

  /** Marks one step of the sheet: todo / pending / done / fail. */
  step(id, state, text) {
    const item = this.sheet.querySelector(`[data-step="${id}"]`);
    if (!item) return;
    item.dataset.state = state;
    if (text) item.querySelector('.pair-step-text').textContent = text;
  }

  onMessage(message) {
    const trip = this.trip;
    switch (message.t) {
      case 'hello':
        this.link.send({
          t: 'ready',
          start: { name: trip.start.name, level: trip.start.level, levelName: this.buildingMap.levelName(trip.start.level) },
          destination: { name: trip.destination.name }
        });
        this.step('phone', 'done', `Téléphone relié (${deviceLabel(message)})`);
        this.step('ar', 'pending');
        if (!this.joined) {
          // The sheet gives way to the walk: the figure shows where to stand
          this.#setJoined(true);
          this.close();
          this.onJoined(this);
        }
        this.sendAnchor();
        break;
      case 'ar-started':
        this.step('ar', 'done', 'Réalité augmentée démarrée sur le téléphone');
        this.onNotice(`Réalité augmentée démarrée sur le téléphone (suivi ${message.space || '?'})`);
        this.sendAnchor();
        break;
      case 'pose': {
        // Tracking lost on the phone (position only estimated): the walker
        // holds where it is rather than drifting with a guessed position
        const lost = message.tracking === false;
        if (lost !== Boolean(this.trackingLost) && this.calibration) {
          this.onNotice(lost ? 'Suivi perdu sur le téléphone — le marcheur attend' : 'Suivi du téléphone retrouvé');
        }
        this.trackingLost = lost;
        if (lost) break;
        this.latest = message;
        this.latestAt = performance.now();
        if (this.calibration) this.motion.push(this.calibration.toBuilding(message), message.ts, this.latestAt);
        else this.step('ar', 'done', 'Réalité augmentée démarrée sur le téléphone');
        break;
      }
      case 'calibrate': {
        // The same calibration resent (our answer was lost): answer again only
        if (this.calibration && message.ts === this.calibratedTs) {
          this.link.send({ t: 'calibrated', source: this.calibration.source });
          break;
        }
        this.calibratedTs = message.ts;
        this.step('ar', 'done', 'Réalité augmentée démarrée sur le téléphone');
        // Anchored on the figure: its place, and the way it faces. The user
        // stands like it, so its direction is more reliable than a compass
        // indoors (steel and cables turn it by tens of degrees).
        const anchor = this.getAnchor() || { ...trip.start, bearing: firstBearing(trip.route) };
        this.calibration = new PhoneCalibration(anchor, this.buildingMap.floorHeight);
        this.calibration.calibrate({ p: message.p, q: message.q }, null, anchor.bearing);
        this.calibration.source = this.followed ? 'repris sur place' : 'placé comme le personnage';
        if (Number.isFinite(message.fovY)) this.fov = message.fovY;
        this.#restart(message);
        this.link.send({ t: 'calibrated', source: this.calibration.source });
        this.step('calibrated', 'done', `Calé (${this.calibration.source})`);
        this.followed = true;
        this.onFollow(this);
        break;
      }
      case 'align':
        if (this.calibration) {
          this.calibration.align({ p: message.p, q: message.q }, this.getAlignBearing());
          this.#restart(message);
          this.onNotice('Téléphone recalé sur le trajet');
        }
        break;
      case 'ar-ended':
        // The link stays: the figure shows where to resume, the phone re-calibrates there
        if (this.calibration) this.onNotice('Le téléphone a quitté la réalité augmentée');
        this.calibration = null;
        this.motion.reset();
        this.onLost('ar');
        this.sendAnchor();
        break;
      case 'checkpoint':
        this.#answer(message, () => this.#checkpoint(message));
        break;
      case 'emergency':
        this.#answer(message, () => this.#emergency());
        break;
      case 'link-quality':
        this.#measured(message);
        break;
      case 'link-lost':
        this.onNotice('Relais perdu — reconnexion automatique…');
        break;
      case 'link-back':
        this.onNotice('Relais retrouvé');
        break;
      case 'bye':
        if (this.joined) this.onNotice('Le téléphone s’est déconnecté — clavier réactivé');
        this.calibration = null;
        this.#setJoined(false);
        this.motion.reset();
        this.onLost('link');
        break;
      default:
        break;
    }
  }

  /**
   * Pose of the phone on the plan for the walk (null before calibration).
   * `stale` when no pose arrived for a while (phone paused or tracking lost).
   */
  current() {
    if (!this.calibration || !this.latest) return null;
    const now = performance.now();
    const pose = this.motion.predict(now) || this.calibration.toBuilding(this.latest);
    pose.stale = now - (this.latestAt || 0) > STALE_MS;
    return pose;
  }

  get following() {
    return Boolean(this.calibration);
  }

  /** Guidance back to the phone (from the walk's HUD), at most twice a second. */
  sendStatus(status) {
    if (!this.link || !this.calibration) return;
    const now = performance.now();
    // A step just reached goes at once (the phone shows it as the PC does)
    const done = status.guide && status.guide.step ? status.guide.step.done : null;
    if (now - this.lastStatus < STATUS_EVERY_MS && !status.arrived && done === this.lastStepDone) return;
    this.lastStatus = now;
    this.lastStepDone = done;
    this.link.send({ t: 'status', ...status, nextQr: this.getNextQr() });
  }
}

/** Bearing (deg) of the route's first metres. */
export function firstBearing(route) {
  const points = route && route.legs && route.legs[0] ? route.legs[0].points : [];
  const [a] = points;
  const b = points.find((p) => Math.hypot(p[0] - a[0], p[1] - a[1]) > 1) || points[1];
  if (!a || !b) return 0;
  return ((Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI + 360) % 360;
}
