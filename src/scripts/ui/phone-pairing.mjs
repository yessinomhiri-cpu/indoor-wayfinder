/**
 * ==========================================================================
 * Module       : ui/phone-pairing.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-10
 * Modified     : 2027-01-02
 * Version      : 5.1.1 (the QR first: no trip needed, the phone chooses the start and the destination; the QR shown at once, both relays joined meanwhile; a warning when the page's address cannot work on a phone; QR checkpoints and emergency exit asked from the phone, answered once per request; link quality measured both ways; screen kept on while a phone is linked; the next QR card in the status; status carries the AR guide, sent at once when a step is reached; ar-started, tracking loss, relay lost / back)
 * Description  : PC side of the phone ↔ PC link (« Relier un téléphone »):
 *                a sheet with a QR code (room code) that the phone scans to
 *                open phone.html; the steps (phone joined, trip chosen, AR
 *                started, calibrated) appear as they happen. When the phone
 *                calibrates at the start place, the 3D walk is in
 *                « following » mode: the phone's real pose, converted to the
 *                plan by guidance/phone-pose.mjs, moves the figure; the
 *                guidance is sent back to the phone twice a second.
 *                v4.4.1: as soon as the phone joins and the trip is known,
 *                the walk opens in third
 *                person on a figure standing where the user must stand,
 *                facing the way to face; the calibration anchors exactly on
 *                that pose. Poses are predicted (no lag) and the phone
 *                camera's field of view is used.
 *                v5.1.0: the phone may be linked before any choice: its
 *                `trip` message gives the start and the destination
 *                (link/phone-trip.mjs), the PC computes the route, answers
 *                `trip-ok` and opens the walk. A trip chosen on the PC
 *                meanwhile does the same, and shows on the phone.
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
import { addressWarning } from '../core/place-link.mjs';
import { PhoneCalibration, MotionPredictor } from '../guidance/phone-pose.mjs';

const STATUS_EVERY_MS = 500;
const STALE_MS = 1500;

/** The steps of the sheet, before they happen. */
const STEP_TEXT = Object.freeze({
  relay: 'Connexion aux relais…',
  phone: 'Scannez ce QR avec l’appareil photo du téléphone (Chrome s’ouvre)',
  trip: 'Sur le téléphone : « Où êtes-vous ? », puis « Où allez-vous ? »',
  ar: 'Sur le téléphone : « Démarrer la réalité augmentée »',
  calibrated: 'Au départ : « Je suis au départ » — le personnage avance avec vous dans la vue 3D'
});

export class PhonePairing {
  /**
   * @param {Object} options
   * @param {import('../core/building.mjs').BuildingMap} options.buildingMap
   * @param {HTMLElement} options.sheet – #pair-sheet
   * @param {HTMLElement} options.backdrop – shared sheet backdrop
   * @param {HTMLElement[]} [options.inertWhileOpen]
   * @param {Function} options.getTrip – () → tripFacts() of link/phone-trip.mjs:
   *        {start, destination, route, reason}; `route` null until there is one.
   * @param {Function} [options.onTrip] – ({start, destination}) place codes
   *        chosen on the phone (null: unchanged) → the new tripFacts().
   * @param {Function} options.onJoined – (pairing) phone linked and trip known: open the walk in preview.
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
    onTrip = () => this.getTrip(),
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
    this.onTrip = onTrip;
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
    this.phoneSession = null;   // the phone page that said hello last
    this.choosesTrip = false;   // that page can choose the places (v5.1)
    this.shownTrip = '';        // the trip as the phone knows it
    this.applyingTrip = false;
    sheet.querySelector('#btn-close-pair').addEventListener('click', () => this.close());
    sheet.addEventListener('keydown', (event) => { if (event.key === 'Escape') this.close(); });
    backdrop.addEventListener('click', () => { if (this.isOpen) this.close(); });
  }

  get isOpen() {
    return this.sheet.classList.contains('is-open');
  }

  /**
   * open
   * ----
   * Opens the sheet on a new room, with or without a trip. The QR code only
   * holds the room: it shows at once, while the relays are being joined
   * (`link-relays`), and the phone says hello until the PC answers.
   *
   * @returns {Promise<string|null>} The first relay joined (null: closed before).
   */
  open() {
    this.disconnect();
    for (const element of this.inertWhileOpen) element.inert = true;
    this.sheet.inert = false;
    this.backdrop.classList.add('is-open');
    this.sheet.classList.add('is-open');
    this.sheet.setAttribute('aria-hidden', 'false');
    this.sheet.querySelector('#btn-close-pair').focus();

    this.room = createRoomCode();
    this.sheet.querySelector('#pair-code').textContent = this.room;
    for (const [id, text] of Object.entries(STEP_TEXT)) this.step(id, 'todo', text);
    this.step('relay', 'pending');
    this.step('phone', 'pending');
    this.#showTrip(this.getTrip());
    this.#showQr(phoneUrl(this.room, location.href));

    this.link = this.createChannel(this.room);
    this.link.subscribe((message) => this.onMessage(message));
    return this.link.open();
  }

  /** The QR code, its address, and a warning when a phone cannot use that address. */
  #showQr(url) {
    const qr = qrcode(0, 'M');
    qr.addData(url);
    qr.make();
    this.sheet.querySelector('#pair-qr').innerHTML = qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
    this.sheet.querySelector('#pair-url').textContent = url;
    const warning = this.sheet.querySelector('#pair-warning');
    warning.textContent = addressWarning(location.href);
    warning.hidden = !warning.textContent;
  }

  /** The trip on the sheet: its two places, or where to choose them. */
  #showTrip({ start, destination, route, reason }) {
    this.sheet.querySelector('#pair-trip').textContent = start || destination
      ? `${start ? start.name : '?'} → ${destination ? destination.name : '?'}`
      : '';
    if (route) this.step('trip', 'done', `Trajet : ${start.name} → ${destination.name} (${route.text})`);
    else if (reason) this.step('trip', 'fail', `${start.name} → ${destination.name} : ${reason.replace(/[.\s]+$/, '')}. Choisissez un autre lieu sur le téléphone.`);
    else if (start) this.step('trip', this.joined ? 'pending' : 'todo', `Départ : ${start.name}. Sur le téléphone : « Où allez-vous ? »`);
    else this.step('trip', this.joined ? 'pending' : 'todo', STEP_TEXT.trip);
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
    this.phoneSession = null;
    this.shownTrip = '';
    this.replies.clear();
    this.motion.reset();
  }

  /** The PC's trip, told to the phone (`trip-ok`; `ready` for a page of an older version). */
  #sendTrip(facts) {
    this.shownTrip = JSON.stringify(facts);
    this.link.send({ t: this.choosesTrip ? 'trip-ok' : 'ready', ...facts });
  }

  /**
   * Phone linked and trip known: the sheet gives way to the walk, the figure
   * shows where to stand. A phone still calibrated (the walk was closed on
   * the PC, or its trip changed there) drives it at once: its place is known.
   */
  #enterWalk() {
    if (this.isOpen) this.close();
    this.onJoined(this);
    if (this.calibration) this.onFollow(this);
    else this.sendAnchor();
  }

  /**
   * « Visite 3D » while a phone is linked: the walk it drives, not another one.
   * @returns {boolean} False when there is none (no phone, no route, already open).
   */
  resume() {
    if (!this.joined || this.getAnchor() || !this.getTrip().route) return false;
    this.#enterWalk();
    return true;
  }

  /**
   * walkClosed
   * ----------
   * The walk was closed on the PC: the phone stays linked, and is told so.
   * « Visite 3D » (resume()) or another trip opens it again.
   *
   * @param {Object} [options]
   * @param {boolean} [options.arrived=false] – At the destination: the phone already shows it.
   */
  walkClosed({ arrived = false } = {}) {
    if (!this.joined || this.applyingTrip) return;
    this.onNotice('📱 Téléphone toujours relié : choisissez un autre trajet, ou « Visite 3D » pour revoir le personnage');
    if (!this.calibration || arrived) return;
    this.link.send({
      t: 'status', closed: true, arrived: false, guide: null, nextQr: null,
      instruction: 'Marche fermée sur le PC : « Visite 3D » la reprend'
    });
  }

  /** The walk opens as soon as there is a route to walk (never over a walk already open). */
  #walkIfReady(facts) {
    if (this.joined && facts.route && !this.getAnchor()) this.#enterWalk();
  }

  /** The places chosen on the phone: the app computes the route. */
  #tripChosen({ start = null, destination = null }) {
    // Another trip: the walk starts again from its figure
    this.calibration = null;
    this.followed = false;
    this.motion.reset();
    this.applyingTrip = true; // the app's own notifications say nothing more
    let facts;
    try {
      facts = this.onTrip({ start, destination });
    } finally {
      this.applyingTrip = false;
    }
    this.shownTrip = JSON.stringify(facts);
    this.#showTrip(facts);
    return { t: 'trip-ok', ...facts };
  }

  /**
   * tripChanged
   * -----------
   * The trip changed on the PC (search, « Annuler », doors, evacuation): the
   * phone shows it too, and the walk opens when it was waiting for it.
   *
   * @param {Object} [options]
   * @param {boolean} [options.enter=true] – False: tell the phone, but leave the map on the screen.
   */
  tripChanged({ enter = true } = {}) {
    if (!this.link || this.applyingTrip) return;
    const facts = this.getTrip();
    this.#showTrip(facts);
    if (!this.joined || JSON.stringify(facts) === this.shownTrip) return;
    const before = JSON.parse(this.shownTrip || '{}');
    this.#sendTrip(facts);
    // The same trip with other figures (a door closed) does not reopen a walk the user closed
    const places = ({ start, destination }) => JSON.stringify([start && [start.id, start.name], destination && destination.id]);
    if (enter && places(facts) !== places(before)) this.#walkIfReady(facts);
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

  /** A phone page says hello (again until it hears `ready`): what the PC has, then the walk. */
  #hello(message) {
    const session = message.s ?? null;
    const repeated = this.joined && session === this.phoneSession;
    if (!repeated && this.calibration) this.#leftAr(); // the page was reloaded: its AR frame is gone
    // Another page numbers its requests from 1 again: no old answer for them
    if (session !== this.phoneSession) this.replies.clear();
    this.phoneSession = session;
    this.choosesTrip = message.choose === true;
    const facts = this.getTrip();
    this.shownTrip = JSON.stringify(facts);
    this.link.send({ t: 'ready', ...facts });
    this.step('phone', 'done', `Téléphone relié (${deviceLabel(message)})`);
    this.step('ar', 'pending');
    this.#setJoined(true);
    this.#showTrip(facts);
    if (!facts.route && !this.choosesTrip) {
      this.step('trip', 'fail', 'Ce téléphone a gardé une ancienne page : rechargez-la sur le téléphone, ou choisissez le trajet ici.');
    }
    if (repeated) this.sendAnchor();
    // A walk already open on the PC: the figure appears in it
    else if (facts.route || this.getAnchor()) this.#enterWalk();
  }

  /** The AR stopped on the phone, the link stays: the figure shows where to resume. */
  #leftAr() {
    this.calibration = null;
    this.motion.reset();
    this.onLost('ar');
    this.sendAnchor();
  }

  onMessage(message) {
    // Another page of the phone (an old tab in the same room): only the last that said hello counts
    if (message.s !== undefined && message.t !== 'hello' && this.phoneSession && message.s !== this.phoneSession) return;
    switch (message.t) {
      case 'hello':
        this.#hello(message);
        break;
      case 'trip':
        this.#answer(message, () => this.#tripChosen(message));
        this.#walkIfReady(this.getTrip());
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
        // The walk was closed on the PC meanwhile: it opens again
        if (!this.getAnchor()) this.#walkIfReady(this.getTrip());
        // Anchored on the figure: its place, and the way it faces. The user
        // stands like it, so its direction is more reliable than a compass
        // indoors (steel and cables turn it by tens of degrees).
        const anchor = this.getAnchor();
        if (!anchor) break; // no trip any more: nothing to stand on
        this.calibratedTs = message.ts;
        this.step('ar', 'done', 'Réalité augmentée démarrée sur le téléphone');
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
        if (this.calibration) this.onNotice('Le téléphone a quitté la réalité augmentée');
        this.#leftAr();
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
      case 'link-relays':
        if (message.connected) {
          this.step('relay', 'done', `Relais prêt${message.connected > 1 ? 's' : ''} : ${message.names.join(' et ')}`);
        }
        break;
      case 'link-waiting':
        this.step('relay', 'fail', `Relais injoignables (${message.reason}) : nouvel essai toutes les 2 s. Vérifiez la connexion Internet du PC.`);
        break;
      case 'link-lost':
        this.step('relay', 'pending', STEP_TEXT.relay);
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
