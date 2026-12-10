/**
 * ==========================================================================
 * Module       : ui/phone-pairing.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-10
 * Modified     : 2026-12-10
 * Version      : 4.4.0
 * Description  : PC side of the phone ↔ PC link (« Relier un téléphone »):
 *                a sheet with a QR code (room code) that the phone scans to
 *                open phone.html; the steps (phone joined, AR started,
 *                calibrated) appear as they happen. When the phone calibrates
 *                at the start place, the 3D walk opens in « following » mode:
 *                the phone's real pose, converted to the plan by
 *                guidance/phone-pose.mjs, drives the first-person view; the
 *                guidance is sent back to the phone twice a second.
 * ==========================================================================
 */

import qrcode from 'qrcode-generator';
import { LinkChannel, createRoomCode, phoneUrl } from '../link/phone-link.mjs';
import { PhoneCalibration } from '../guidance/phone-pose.mjs';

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
   * @param {Function} options.onFollow – (pairing) the phone is calibrated: open the walk.
   * @param {Function} options.getAlignBearing – () → bearing of the route where the walker is.
   * @param {Function} [options.onNotice] – (text) short message for the user.
   * @param {Function} [options.onLost] – () the phone stopped driving the walk.
   * @param {Function} [options.getResumePoint] – () → walker's {x, y, level} if a walk is open.
   */
  constructor({ buildingMap, sheet, backdrop, inertWhileOpen = [], getTrip, onFollow, getAlignBearing, onNotice = () => {}, onLost = () => {}, getResumePoint = () => null }) {
    this.buildingMap = buildingMap;
    this.sheet = sheet;
    this.backdrop = backdrop;
    this.inertWhileOpen = inertWhileOpen;
    this.getTrip = getTrip;
    this.onFollow = onFollow;
    this.getAlignBearing = getAlignBearing;
    this.onNotice = onNotice;
    this.onLost = onLost;
    this.getResumePoint = getResumePoint;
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
    const url = phoneUrl(this.room, location.href);
    this.sheet.querySelector('#pair-code').textContent = this.room;
    this.sheet.querySelector('#pair-url').textContent = url;
    this.sheet.querySelector('#pair-trip').textContent = `${trip.start.name} → ${trip.destination.name}`;
    const qr = qrcode(0, 'M');
    qr.addData(url);
    qr.make();
    this.sheet.querySelector('#pair-qr').innerHTML = qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
    this.step('relay', 'pending', 'Connexion au relais…');
    this.step('phone', 'todo');
    this.step('ar', 'todo');
    this.step('calibrated', 'todo');

    this.link = new LinkChannel(this.room, 'pc');
    this.link.subscribe((message) => this.onMessage(message));
    try {
      const broker = await this.link.open();
      this.step('relay', 'done', `Relais prêt (${new URL(broker).hostname})`);
      this.step('phone', 'pending');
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
    // The link stays open while the walk follows the phone
    if (!this.calibration) this.disconnect();
  }

  disconnect() {
    if (this.link) this.link.close();
    this.link = null;
    this.latest = null;
    this.calibration = null;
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
        this.step('phone', 'done', `Téléphone relié (${/Android/.test(message.ua || '') ? 'Android' : 'navigateur mobile'})`);
        this.step('ar', 'pending');
        break;
      case 'pose':
        this.latest = message;
        this.latestAt = performance.now();
        if (!this.calibration) this.step('ar', 'done', 'Réalité augmentée démarrée sur le téléphone');
        break;
      case 'calibrate': {
        this.step('ar', 'done', 'Réalité augmentée démarrée sur le téléphone');
        // AR restarted during the walk: resume where the 3D view is, facing the route
        const resume = this.getResumePoint();
        this.calibration = new PhoneCalibration(resume || trip.start, this.buildingMap.floorHeight);
        this.calibration.calibrate({ p: message.p, q: message.q }, message.heading, resume ? this.getAlignBearing() : firstBearing(trip.route));
        if (resume) this.calibration.source += ', reprise sur place';
        this.latest = { p: message.p, q: message.q };
        this.latestAt = performance.now();
        this.link.send({ t: 'calibrated', source: this.calibration.source });
        this.step('calibrated', 'done', `Calé au départ (${this.calibration.source})`);
        this.close();
        this.onFollow(this);
        break;
      }
      case 'align':
        if (this.calibration) {
          this.calibration.align({ p: message.p, q: message.q }, this.getAlignBearing());
          this.onNotice('Téléphone recalé sur le trajet');
        }
        break;
      case 'ar-ended':
        // The link stays: the phone may start the AR again and re-calibrate
        if (this.calibration) this.onNotice('Le téléphone a quitté la réalité augmentée — clavier réactivé');
        this.calibration = null;
        this.onLost();
        break;
      case 'bye':
      case 'link-closed':
        if (this.calibration) this.onNotice('Le téléphone s’est déconnecté — clavier réactivé');
        this.calibration = null;
        this.onLost();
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
    const pose = this.calibration.toBuilding(this.latest);
    pose.stale = performance.now() - (this.latestAt || 0) > STALE_MS;
    return pose;
  }

  get following() {
    return Boolean(this.calibration);
  }

  /** Guidance back to the phone (from the walk's HUD), at most twice a second. */
  sendStatus(status) {
    if (!this.link || !this.calibration) return;
    const now = performance.now();
    if (now - this.lastStatus < STATUS_EVERY_MS && !status.arrived) return;
    this.lastStatus = now;
    this.link.send({ t: 'status', ...status });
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
