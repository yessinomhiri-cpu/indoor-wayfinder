/**
 * ==========================================================================
 * Module       : xr/phone-companion.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-10
 * Modified     : 2027-01-02
 * Version      : 5.1.1 (« Où êtes-vous ? » and « Où allez-vous ? » chosen on the phone; the link tried again by itself for as long as the page is open; QR cards of the route scanned between two AR sessions, « Sortie de secours » in two taps, link quality, screen kept on; the AR start never stalls: automatic start after 3 s, calibration resent until the PC answers, waits explained)
 * Description  : Phone side of the phone ↔ PC link (phone.html, opened by
 *                scanning the QR code shown on the PC). It joins the PC's
 *                room, then one explicit button « Démarrer la réalité
 *                augmentée » opens a WebXR immersive-ar session rendered with
 *                WebGPU (unbounded tracking, hit test, anchors, planes,
 *                depth, light, dom-overlay). At the start place the user taps
 *                « Je suis au départ » (calibration on the figure's pose); from
 *                then on the phone's 6-DoF pose is sent 10 times a second and
 *                the PC's 3D view walks with it. The PC sends back the
 *                instruction, the room and the floor, shown over the camera.
 *                v4.4.1: the PC shows a figure where to stand and the way to
 *                face (message `anchor`); the phone repeats it, with a
 *                compass hint, and sends its camera's field of view and the
 *                poses' timestamps (no lag on the PC).
 *                v4.6.0: the PC also sends the next 12 m of the route in the
 *                phone's AR coordinates; the phone draws a 3D arrow in
 *                front of the user, chevrons on the floor (height from the
 *                hit test) and a pin over the destination, with WebGPU, at
 *                its own frame rate (xr/guide-renderer.mjs), and shows (and
 *                vibrates) each step reached, as the PC does.
 *                v4.7.1: the start could stall on the « localising » card
 *                (button grey until the floor was seen; a calibration lost
 *                on the relay was never answered). Now « Je suis au départ »
 *                is offered once the tracking is steady (the floor is
 *                awaited 2.5 s at most, 6 s at most in all) and happens by
 *                itself after a 3 s countdown; the calibration is resent
 *                until the PC answers, and every wait says what it waits for.
 *                v5.0.0: between two AR sessions « Scanner une carte QR »
 *                reads the QR card posted at a place of the route (camera,
 *                BarcodeDetector or jsQR): the PC puts the walk there and
 *                the AR restarts from the card (QR codes stay the indoor
 *                reference, design notebook). « Sortie de secours », on the
 *                page and over the camera, asks the PC for the nearest exit
 *                (stairs only) after a second tap; both requests are resent
 *                until the PC answers (link/phone-requests.mjs). The next
 *                card along the route, the link quality (ping / pong) are
 *                shown, and the screen stays on while the PC is linked.
 *                v5.1.0: the start and the destination are chosen here
 *                (ui/phone-trip-panel.mjs, the PC's search); the PC computes
 *                the route and shows it. The relays are tried again until
 *                they answer, the PC greeted until it does, over fresh
 *                connections when it stays silent.
 * ==========================================================================
 */

import { LinkChannel, isRoomCode, poseMessage, helloMessage } from '../link/phone-link.mjs';
import { qualityText } from '../link/link-quality.mjs';
import {
  RequestRetry, ConfirmTap, CONFIRM_WITHIN_MS, TRIP_TRIES, checkpointMessage, checkpointReplyText, giveUpText, requestKind
} from '../link/phone-requests.mjs';
import { loadBuilding } from '../core/building-loader.mjs';
import { PhoneTripPanel } from '../ui/phone-trip-panel.mjs';
import { evacuationText } from '../core/evacuation.mjs';
import { nextQrText } from '../core/checkpoints.mjs';
import { QrScanner, describeCameraError } from '../sensors/qr-scanner.mjs';
import { ScreenWakeLock, WAKE_REASON } from '../sensors/wake-lock.mjs';
import { vibrate, HAPTIC } from '../sensors/haptics.mjs';
import { Compass } from '../sensors/geo.mjs';
import { headingOfQuaternion } from '../guidance/phone-pose.mjs';
import { guideInstances } from '../guidance/ar-guide.mjs';
import { GuideRenderer } from './guide-renderer.mjs';
import { reloadUnstartedPage } from '../app/startup-recovery.mjs';

const APP_VERSION = '5.1.1';       // the same as phone.html's data-version (app/fresh-page.mjs)
// 10 poses per second: measured, the public broker drops ~22 % of messages
// at 15 per second (bursts of 0.4 s without a pose), none at 10
const SEND_EVERY_MS = 100;
const HELLO_EVERY_MS = 2000;       // until the PC answers `ready`
const HELLOS_BEFORE_RENEW = 6;     // unanswered: fresh connections (another server of the relay)
const PLAN_AFTER_MS = 2500;        // the plan of the building loads after the link, or after this
const STEADY_MS = 1000;            // tracking steady this long before « Je suis au départ »
const FLOOR_WAIT_MS = 2500;        // then the floor awaited at most this long (else the guess under the phone)
const READY_AT_MOST_MS = 6000;     // « Je suis au départ » offered after this in any case
const AUTO_START_MS = 3000;        // countdown before the automatic « Je suis au départ »
const RESEND_MS = 2500;            // calibration resent if the PC has not answered
const RESEND_TRIES = 4;
const GUIDE_WAIT_MS = 3000;        // after the calibration, the PC's guidance expected within
const SPACE_NAME = { unbounded: 'illimité (unbounded)', 'local-floor': 'au sol (local-floor)', local: 'local' };
const EYE_TO_FLOOR = 1.35;         // floor guess under the phone until the hit test finds it
const NEXT_STEP = {
  left: (d) => `↰ Ensuite : à gauche dans ${d} m`,
  right: (d) => `↱ Ensuite : à droite dans ${d} m`,
  stairs: (d) => `⇅ Ensuite : escaliers dans ${d} m`,
  lift: (d) => `⇅ Ensuite : ascenseur dans ${d} m`,
  arrive: (d) => `◎ Destination dans ${d} m`
};
/** The emergency buttons: [label, label once armed (tap again to confirm)]. */
const EMERGENCY_LABELS = {
  'btn-phone-emergency': ['🚨 Sortie de secours', '🚨 Touchez encore pour confirmer'],
  'btn-xr-emergency': ['🚨 Sortie', '🚨 Confirmer ?']
};
const NEXT_QR_DEFAULT = 'Une carte QR scannée en chemin recale votre position sur le PC.';
const $ = (id) => document.getElementById(id);

class PhoneCompanion {
  constructor() {
    const params = new URLSearchParams(location.search);
    this.room = params.get('room');
    this.compass = new Compass();
    this.trip = new PhoneTripPanel({
      elements: {
        startButton: $('btn-phone-start'),
        startName: $('phone-start'),
        destinationButton: $('btn-phone-destination'),
        destinationName: $('phone-destination'),
        route: $('phone-route'),
        picker: {
          page: document.querySelector('main'),
          panel: $('place-panel'),
          title: $('place-panel-title'),
          closeButton: $('btn-close-places'),
          searchInput: $('place-search'),
          filters: $('place-filters'),
          list: $('place-list'),
          empty: $('place-empty')
        }
      },
      loadPlan: () => loadBuilding({ id: params.get('building') }),
      onChoose: (message) => this.requests.start(message, { tries: TRIP_TRIES }),
      onChange: () => this.onTripShown()
    });
    this.device = null;
    this.session = null;
    this.calibrated = false;
    this.lastPose = null;
    this.sensors = { floor: false, walls: 0, depth: null, light: null };
    this.guide = null;      // route ahead in AR coordinates, steps (from the PC)
    this.floorY = null;     // floor height (hit test)
    this.wakeLock = new ScreenWakeLock();
    this.requests = null;   // checkpoint / emergency requests (RequestRetry), once linked
    this.emergencyTap = new ConfirmTap();
    this.scanner = null;    // QR card reader, created on the first scan
    this.scanning = false;
    this.quality = null;    // last link quality measured
    this.hellos = 0;        // sent since the last sign of life of the PC
  }

  async prepare() {
    if (!isRoomCode(this.room)) {
      this.say('Ouvrez cette page en scannant le QR code affiché sur le PC (menu ☰ → « Relier un téléphone »).', 'fail');
      return;
    }
    $('phone-room').textContent = this.room;
    this.roomOk = true;
    this.updateButton(); // « Sortie de secours » works even before the PC answers
    this.compass.start();
    // Link first: the PC answers with the start and the destination
    this.link = new LinkChannel(this.room, 'phone');
    this.link.subscribe((message) => this.onMessage(message));
    this.requests = new RequestRetry({
      send: (message) => this.link.send(message),
      onGiveUp: (request) => this.onGiveUp(request)
    });
    this.say('Connexion au PC…');
    const opened = this.link.open();
    opened.then((relay) => {
      if (!relay) return; // the page is closing
      this.hello();
      this.helloTimer = setInterval(() => this.hello(), HELLO_EVERY_MS);
    });
    // The list of places: the link first, on a slow network
    Promise.race([opened, new Promise((resolve) => setTimeout(resolve, PLAN_AFTER_MS))]).then(() => this.trip.load());
    // WebGPU device for the AR layer (created before the tap)
    try {
      const adapter = navigator.gpu && await navigator.gpu.requestAdapter({ powerPreference: 'high-performance', xrCompatible: true });
      this.device = adapter ? await adapter.requestDevice() : null;
    } catch { this.device = null; }
    const xrOk = navigator.xr && await navigator.xr.isSessionSupported('immersive-ar').catch(() => false);
    const problems = [];
    if (!this.device) problems.push('WebGPU indisponible');
    if (!xrOk) problems.push('AR (ARCore) indisponible');
    if (typeof globalThis.XRGPUBinding === 'undefined') problems.push('activez chrome://flags/#webxr-webgpu-binding');
    this.problem = problems.length ? `impossible de démarrer l’AR ici : ${problems.join(' · ')}.` : null;
    this.arPossible = problems.length === 0;
    if (this.ready) this.sayLinked();
    this.updateButton();
  }

  /**
   * « Bonjour » to the PC, every HELLO_EVERY_MS until it answers `ready`.
   * A PC that stays silent may be on a server of the relay that this
   * connection does not reach: fresh connections, then the hellos go on.
   */
  hello() {
    if (this.ready) return;
    if (this.link.send(helloMessage(navigator.userAgent))) this.hellos++;
    if (this.hellos > HELLOS_BEFORE_RENEW) {
      this.hellos = 0;
      this.link.renew();
      this.say('Le PC ne répond pas encore : gardez « Relier un téléphone » ouvert sur le PC. Nouvel essai…', 'fail');
    } else if (this.hellos === 1 && !this.silentTold) {
      this.silentTold = true;
      this.say('Relié au relais. En attente du PC…');
    }
  }

  /** The PC is linked: what to do next on this page. */
  sayLinked() {
    if (this.problem) { this.say(`PC relié ✓ — mais ${this.problem}`, 'fail'); return; }
    if (this.trip.complete) { this.say('PC relié ✓ — touchez « Démarrer la réalité augmentée ».', 'ok'); return; }
    const next = { start: 'choisissez où vous êtes, puis où vous allez.', destination: 'choisissez où vous allez.' }[this.trip.missing];
    this.say(`PC relié ✓ — ${next || 'votre trajet s’affiche ci-dessous.'}`, 'ok');
  }

  /** The trip shown changed (chosen here, answered or changed by the PC). */
  onTripShown() {
    if (!this.trip) return; // its first drawing, in the constructor
    if (this.ready && !this.session) this.sayLinked();
    this.updateButton();
  }

  onMessage(message) {
    if (message.t === 'ready') {
      this.ready = true;
      this.hellos = 0;
      clearInterval(this.helloTimer);
      // Linked: the screen stays on, and the link is measured
      this.wakeLock.acquire(WAKE_REASON.PHONE);
      if (!this.pinging) {
        this.pinging = true;
        this.link.startPinging();
      }
      this.trip.link(message); // and the places chosen before the PC answered leave now
    } else if (message.t === 'trip-ok') {
      // The answer to the last choice, or a change made on the PC (no id);
      // the repeat of an answer changes nothing
      if (message.id === undefined) this.trip.update(message);
      else if (this.requests.answered(message)) this.trip.confirm(message);
    } else if (message.t === 'anchor') {
      this.anchor = message;
      this.showAnchor();
      this.showNextQr(message.nextQr);
    } else if (message.t === 'calibrated') {
      clearTimeout(this.calibrateTimer);
      this.calibrating = null;
      this.calibratedAt = performance.now();
      this.calibrated = true;
      $('xr-calibrate').hidden = true;
      $('xr-guidance').hidden = false;
      $('xr-note').textContent = `Calé (${message.source}). Marchez : le personnage avance avec vous sur le PC.`;
    } else if (message.t === 'status') {
      if (message.arrived) this.arrived = true;
      this.walkClosed = message.closed === true; // on the PC: no route to show until it is open again
      if (this.walkClosed) {
        this.guide = null;
        $('xr-next').textContent = '';
      }
      $('xr-instruction').textContent = message.arrived ? `Arrivé : ${message.destination || ''}` : (message.instruction || '');
      const step = message.guide && message.guide.step;
      $('xr-place').textContent = [message.room, message.levelName, message.remaining != null ? `${Math.round(message.remaining)} m restants` : null, step ? `étape ${Math.min(step.done + 1, step.total)}/${step.total}` : null].filter(Boolean).join(' · ');
      if (message.guide) this.onGuide(message.guide, message);
      this.showNextQr(message.nextQr);
    } else if (message.t === 'checkpoint-ok' || message.t === 'checkpoint-unknown') {
      this.onCheckpointReply(message);
    } else if (message.t === 'emergency-route' || message.t === 'emergency-none') {
      if (!this.requests.answered(message)) return; // a repeat, or an older request
      this.showAlert(evacuationText(message));
      vibrate(HAPTIC.WARNING);
    } else if (message.t === 'link-quality') {
      this.showQuality(message);
      if (message.silentFor < HELLO_EVERY_MS) this.trip.retry(); // the PC is heard: a choice left unanswered goes again
    } else if (message.t === 'link-waiting') {
      this.say(`Pas de connexion au relais (${message.reason}) : nouvel essai toutes les 2 s. Vérifiez Internet sur le téléphone.`, 'fail');
    } else if (message.t === 'link-lost') {
      // Shown in the AR overlay too (the page behind it is hidden)
      this.say('Lien perdu avec le relais — reconnexion…', 'fail');
      $('xr-note').textContent = '⚠ Lien avec le PC perdu — reconnexion automatique…';
    } else if (message.t === 'link-back') {
      if (this.ready) this.sayLinked();
      else this.say('Relié au relais. En attente du PC…');
      $('xr-note').textContent = 'Lien avec le PC rétabli ✓';
      this.hello();
    } else if (message.t === 'bye') {
      this.say('Le PC a fermé le lien. Rescannez son QR code.', 'fail');
      $('xr-note').textContent = '⚠ Le PC a fermé le lien.';
      this.ready = false;
      this.pinging = false;
      this.link.stopPinging();
      this.requests.cancelAll();
      this.trip.unlink();
      this.wakeLock.release(WAKE_REASON.PHONE);
      this.updateButton();
    }
  }

  // ------------------------------------------------- QR cards of the route

  /**
   * « Scanner une carte QR » (between two AR sessions: the camera belongs to
   * the AR session while it runs).
   */
  async startScan() {
    if (this.session || this.scanning || !this.ready) return;
    this.scanner ||= new QrScanner();
    this.scanning = true;
    $('phone-scanner').hidden = false;
    this.updateButton();
    this.scanResult('Visez la carte QR posée au lieu, à 20–40 cm.');
    this.scanner.onDetect((text) => this.onScanned(text));
    try {
      await this.scanner.start($('phone-scan-video'), $('phone-scan-canvas'));
    } catch (error) {
      const why = describeCameraError(error && error.name);
      this.stopScan();
      this.scanResult(`${why.title} — ${why.text}`, 'fail');
    }
  }

  stopScan() {
    if (this.scanner) this.scanner.stop();
    this.scanning = false;
    $('phone-scanner').hidden = true;
    this.updateButton();
  }

  /** A QR code read: a place card goes to the PC (resent until answered). */
  onScanned(text) {
    const message = checkpointMessage(text);
    if (!message) {
      this.scanResult('Ce QR n’est pas une carte de lieu (lien web, QR du PC…) : visez la carte du lieu.', 'fail');
      return; // the camera keeps reading
    }
    this.stopScan();
    vibrate(HAPTIC.SCAN);
    this.requests.start(message);
    this.scanResult(`Carte « ${message.code} » lue — envoi au PC…`);
  }

  /** The PC placed the walk at the card (or does not know it). */
  onCheckpointReply(reply) {
    if (!this.requests.answered(reply)) return; // a repeat, or an older scan
    const ok = reply.t === 'checkpoint-ok';
    this.scanResult(checkpointReplyText(reply), ok ? 'ok' : 'fail');
    if (!ok) return;
    vibrate(HAPTIC.CHECKPOINT);
    this.say(this.trip.complete
      ? `Position recalée : ${reply.name}. Touchez « Démarrer la réalité augmentée » et placez-vous comme le personnage, à la carte.`
      : `Vous êtes ici : ${reply.name}. Choisissez où vous allez.`, 'ok');
  }

  /** No answer from the PC after the last try. */
  onGiveUp(request) {
    const text = giveUpText(request);
    if (requestKind(request) === 'trip') {
      this.trip.unanswered();
      this.say(text, 'fail');
    } else if (requestKind(request) === 'emergency') {
      this.showAlert(text);
      vibrate(HAPTIC.WARNING);
    } else {
      this.scanResult(text, 'fail');
    }
  }

  scanResult(text, kind = '') {
    const line = $('phone-scan-result');
    line.textContent = text;
    line.className = `scan-result ${kind ? `is-${kind}` : ''}`;
  }

  /** « Prochain QR : … » on the page and over the camera. */
  showNextQr(facts) {
    const text = nextQrText(facts);
    $('xr-next-qr').textContent = text;
    $('phone-next-qr').textContent = text || NEXT_QR_DEFAULT;
  }

  // ------------------------------------------------------------ emergency

  /**
   * « Sortie de secours »: the first tap arms the button, a second tap
   * within 4 s asks the PC (never a tap in a pocket). Without the PC, the
   * standing instructions at once.
   */
  emergencyTapped() {
    if (this.emergencyTap.tap() === 'armed') {
      this.armEmergency(true);
      clearTimeout(this.emergencyTimer);
      this.emergencyTimer = setTimeout(() => this.armEmergency(false), CONFIRM_WITHIN_MS);
      return;
    }
    clearTimeout(this.emergencyTimer);
    this.armEmergency(false);
    if (!this.ready || !this.requests) {
      this.showAlert(giveUpText({ t: 'emergency' }));
      vibrate(HAPTIC.WARNING);
      return;
    }
    this.requests.start({ t: 'emergency' });
    this.showAlert('🚨 Sortie de secours demandée au PC…');
    vibrate(HAPTIC.TICK);
  }

  armEmergency(armed) {
    if (!armed) this.emergencyTap.reset();
    for (const [id, [label, confirm]] of Object.entries(EMERGENCY_LABELS)) {
      const button = $(id);
      button.classList.toggle('is-armed', armed);
      button.textContent = armed ? confirm : label;
    }
  }

  /** The red banner, on the page and over the camera. */
  showAlert(text) {
    for (const id of ['phone-alert', 'xr-alert']) {
      const box = $(id);
      box.textContent = text;
      box.hidden = !text;
    }
  }

  // ---------------------------------------------------------- link quality

  showQuality(state) {
    this.quality = state;
    const line = $('phone-quality');
    line.textContent = qualityText(state);
    line.dataset.level = state.level;
  }

  /** The route ahead and the steps: a step just reached is shown and felt. */
  onGuide(guide, status) {
    const before = this.guide && this.guide.step;
    this.guide = guide;
    const step = guide.step;
    $('xr-next').textContent = guide.arrived || !step || !step.next ? '' : NEXT_STEP[step.next](step.toNext);
    if (before && step && step.done > before.done) {
      const text = guide.arrived
        ? `✓ Vous êtes arrivé : ${status.destination || 'destination'}`
        : `✓ Étape ${step.done}/${step.total} atteinte`;
      this.flash(text, guide.arrived);
    }
  }

  /** Banner over the camera for a moment, with a vibration. */
  flash(text, arrived = false) {
    const banner = $('xr-step');
    banner.textContent = text;
    banner.classList.toggle('is-arrived', arrived);
    banner.hidden = false;
    clearTimeout(this.flashTimer);
    this.flashTimer = setTimeout(() => { banner.hidden = true; }, arrived ? 5000 : 2200);
    vibrate(arrived ? HAPTIC.ARRIVED_SHORT : HAPTIC.STEP);
  }

  say(text, kind = '') {
    const status = $('phone-status');
    status.textContent = text;
    status.className = `status ${kind ? `is-${kind}` : ''}`;
  }

  /** Where to stand and which way to face, as the figure on the PC. */
  showAnchor() {
    const anchor = this.anchor;
    if (!anchor) return;
    $('xr-calibrate-title').textContent = anchor.resume
      ? `Reprenez ici : ${anchor.name}`
      : `Placez-vous au départ : ${anchor.name} (${anchor.levelName})`;
    $('xr-calibrate-text').textContent = 'Mettez-vous exactement à la place du personnage affiché sur le PC et regardez dans le sens de sa flèche, téléphone tenu droit devant vous.';
    this.calibrateLabel = anchor.resume ? 'Je suis en place' : 'Je suis au départ';
    if (!$('btn-xr-calibrate').disabled) $('btn-xr-calibrate').textContent = this.calibrateLabel;
  }

  /** Compass hint toward the figure's direction (indoors a compass is only approximate). */
  facingHint() {
    const anchor = this.anchor;
    if (!anchor || !this.compass.absolute || this.compass.heading == null) return '';
    const diff = ((anchor.bearing - this.compass.heading + 540) % 360) - 180;
    if (Math.abs(diff) < 12) return '✓ Bonne direction (boussole, approximative)';
    return `Boussole : tournez d’environ ${Math.round(Math.abs(diff))}° vers la ${diff > 0 ? 'droite' : 'gauche'} (approximatif)`;
  }

  updateButton() {
    $('btn-phone-ar').disabled = !(this.arPossible && this.ready && this.trip.complete);
    $('btn-phone-scan').disabled = !this.ready || Boolean(this.session) || this.scanning;
    $('btn-phone-emergency').disabled = !this.roomOk;
  }

  // ------------------------------------------------------------ AR session

  /** requestSession() is the first asynchronous call of the tap. */
  async startAr() {
    if (this.session || !this.device) return;
    if (this.scanning) this.stopScan(); // the camera goes to the AR session (synchronous: still inside the tap)
    let session;
    try {
      session = await navigator.xr.requestSession('immersive-ar', {
        requiredFeatures: ['webgpu'],
        optionalFeatures: ['unbounded', 'local-floor', 'hit-test', 'anchors', 'plane-detection', 'depth-sensing', 'light-estimation', 'dom-overlay'],
        depthSensing: { usagePreference: ['cpu-optimized'], dataFormatPreference: ['luminance-alpha', 'float32'] },
        domOverlay: { root: $('xr-overlay') }
      });
    } catch (error) {
      this.say(`Session AR refusée : ${error.name} ${error.message}`, 'fail');
      return;
    }
    this.session = session;
    this.updateButton();
    document.body.classList.add('is-xr');
    $('xr-overlay').classList.add('is-active');
    if (this.anchor) this.showAnchor();
    else $('xr-calibrate-title').textContent = 'Placez-vous au départ';
    this.arrived = false;
    session.addEventListener('end', () => this.onEnd());
    $('btn-xr-end').onclick = () => session.end().catch(() => {});
    $('btn-xr-calibrate').onclick = () => this.calibrate();
    $('btn-xr-align').onclick = () => this.align();

    const binding = new globalThis.XRGPUBinding(session, this.device);
    const colorFormat = binding.getPreferredColorFormat();
    const layer = binding.createProjectionLayer({ colorFormat });
    session.updateRenderState({ layers: [layer] });
    // The guidance drawn over the camera (WebGPU); without it, the camera alone
    try { this.guideRenderer = new GuideRenderer(this.device, colorFormat); } catch (error) {
      this.guideRenderer = null;
      console.warn('[phone] guide renderer:', error);
    }
    let space = null;
    for (const type of ['unbounded', 'local-floor', 'local']) {
      try { space = await session.requestReferenceSpace(type); this.spaceType = type; break; } catch { /* next */ }
    }
    let hitSource = null;
    try { hitSource = await session.requestHitTestSource({ space: await session.requestReferenceSpace('viewer') }); } catch { hitSource = null; }
    let probe = null;
    try { probe = session.requestLightProbe ? await session.requestLightProbe() : null; } catch { probe = null; }
    $('xr-note').textContent = `Suivi ${SPACE_NAME[this.spaceType] || this.spaceType}. Placez-vous au départ.`;
    this.link.send({ t: 'ar-started', space: this.spaceType });
    this.steadySince = null;
    this.firstFrame = null;
    this.offered = false;      // « Je suis au départ » offered (stays so)
    this.autoAt = null;        // time of the automatic start
    this.autoOff = false;      // after a failed calibration: by hand only
    this.calibrating = null;
    this.updateCalibrate(false, 'Bougez doucement le téléphone…');

    let lastSent = 0;
    let lastPanel = 0;
    const onFrame = (time, frame) => {
      if (!this.session) return;
      session.requestAnimationFrame(onFrame);
      if (this.firstFrame == null) this.firstFrame = time;
      const pose = frame.getViewerPose(space);
      if (pose) {
        this.lastPose = poseMessage(pose.transform, !pose.emulatedPosition, time);
        // Real 6-DoF tracking (not an estimated position) since when
        if (pose.emulatedPosition) this.steadySince = null;
        else if (this.steadySince == null) this.steadySince = time;
        // Vertical field of view of the camera image (the PC uses the same)
        const projection = pose.views[0] && pose.views[0].projectionMatrix;
        if (projection && projection[5] > 0) this.fovY = (2 * Math.atan(1 / projection[5]) * 180) / Math.PI;
        if (this.calibrated && time - lastSent > SEND_EVERY_MS) {
          lastSent = time;
          this.link.send(this.lastPose);
        }
        // The sensors at work (shown to the user)
        if (hitSource) {
          const hits = frame.getHitTestResults(hitSource);
          this.sensors.floor = hits.length > 0;
          this.trackFloor(hits, space, pose.transform.position.y);
        }
        if (frame.detectedPlanes) {
          let walls = 0;
          frame.detectedPlanes.forEach((plane) => { if (plane.orientation === 'vertical') walls++; });
          this.sensors.walls = walls;
        }
        try {
          const info = frame.getDepthInformation && frame.getDepthInformation(pose.views[0]);
          if (info) this.sensors.depth = info.getDepthInMeters(0.5, 0.5);
        } catch { /* no depth yet */ }
        if (probe && frame.getLightEstimate) {
          const estimate = frame.getLightEstimate(probe);
          if (estimate) this.sensors.light = (estimate.primaryLightIntensity.x + estimate.primaryLightIntensity.y + estimate.primaryLightIntensity.z) / 3;
        }
        // The guidance (arrow, floor chevrons, destination pin) over the
        // camera image, in the room's coordinates: it stays in place as the
        // phone moves, at the camera's frame rate
        const eye = pose.transform.position;
        const items = this.calibrated && this.guide
          ? guideInstances({ eye: [eye.x, eye.y, eye.z], heading: headingOfQuaternion(this.lastPose.q), floorY: this.floorAt(eye.y), guide: this.guide, time: time / 1000 })
          : [];
        this.drawn = items.length;
        const ranges = this.guideRenderer ? this.guideRenderer.prepare(items) : [];
        const encoder = this.device.createCommandEncoder();
        pose.views.forEach((view, index) => {
          const sub = binding.getViewSubImage(layer, view);
          const descriptor = typeof sub.getViewDescriptor === 'function' ? sub.getViewDescriptor() : { dimension: '2d', baseArrayLayer: sub.imageIndex || 0, arrayLayerCount: 1 };
          const colorView = sub.colorTexture.createView(descriptor);
          if (this.guideRenderer) this.guideRenderer.draw(encoder, colorView, view, index, sub.colorTexture, sub.viewport, ranges);
          else encoder.beginRenderPass({ colorAttachments: [{ view: colorView, loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 0 } }] }).end();
        });
        this.device.queue.submit([encoder.finish()]);
      }
      if (time - lastPanel > 300) {
        lastPanel = time;
        if (!this.calibrated && !this.calibrating) {
          $('xr-facing').textContent = this.facingHint();
          this.startPanel(time, Boolean(this.sensors.floor || !hitSource));
        } else if (this.calibrated && !this.guide && !this.walkClosed && performance.now() - this.calibratedAt > GUIDE_WAIT_MS) {
          $('xr-note').textContent = '⏳ En attente du guidage du PC… La page du PC doit rester ouverte et visible (pas en veille, pas réduite).';
        }
        const s = this.sensors;
        $('xr-sensors').textContent = [
          s.floor ? 'sol détecté ✓' : 'cherche le sol…',
          `murs : ${s.walls}`,
          s.depth ? `devant : ${s.depth.toFixed(1)} m` : null,
          s.light != null ? 'lumière estimée ✓' : null,
          this.compass.heading != null ? `boussole : ${Math.round(this.compass.heading)}°` : null,
          this.quality ? qualityText(this.quality) : null
        ].filter(Boolean).join(' · ');
      }
    };
    session.requestAnimationFrame(onFrame);
  }

  /** Floor height from the hit test (only hits well below the phone: not a table). */
  trackFloor(hits, space, eyeY) {
    const hit = hits[0] && hits[0].getPose(space);
    if (!hit) return;
    const y = hit.transform.position.y;
    if (y > eyeY - 0.7) return;
    // A new floor (stairs, lift): take it at once; otherwise smooth the noise
    this.floorY = this.floorY == null || Math.abs(y - this.floorY) > 1 ? y : this.floorY + (y - this.floorY) * 0.1;
  }

  floorAt(eyeY) {
    const guess = eyeY - EYE_TO_FLOOR;
    return this.floorY != null && Math.abs(this.floorY - guess) < 0.9 ? this.floorY : guess;
  }

  /**
   * Before the calibration: « Je suis au départ » is offered once the
   * tracking is steady (calibrating while ARCore starts up shifts the walk)
   * and the floor seen — but never waits for ever: the floor at most
   * FLOOR_WAIT_MS more (the guess under the phone is used), READY_AT_MOST_MS
   * in all. Then it happens by itself after AUTO_START_MS.
   */
  startPanel(time, floor) {
    const steadyFor = this.steadySince != null ? time - this.steadySince : 0;
    const elapsed = time - (this.firstFrame ?? time);
    if (!this.offered) {
      const steady = steadyFor > STEADY_MS;
      this.offered = (steady && (floor || steadyFor > STEADY_MS + FLOOR_WAIT_MS)) || elapsed > READY_AT_MOST_MS;
      if (!this.offered) {
        this.updateCalibrate(false, !steady ? 'Bougez doucement le téléphone…' : 'Visez le sol un instant…');
        return;
      }
      if (this.steadySince == null) $('xr-note').textContent = '⚠ Suivi AR encore instable (visez une zone éclairée et texturée) — départ possible quand même.';
    }
    const label = this.calibrateLabel || 'Je suis au départ';
    if (this.autoOff) { this.updateCalibrate(true, label); return; }
    if (this.autoAt == null) this.autoAt = time + AUTO_START_MS;
    const left = Math.ceil((this.autoAt - time) / 1000);
    if (left <= 0) { this.calibrate(); return; }
    this.updateCalibrate(true, `${label} — auto dans ${left} s`);
  }

  /** Enables « Je suis au départ » (or says what it waits for). */
  updateCalibrate(ready, text) {
    const button = $('btn-xr-calibrate');
    button.disabled = !ready;
    button.textContent = text;
  }

  /** « Je suis au départ » (tapped or automatic): the PC fixes the start and the heading. */
  calibrate() {
    if (!this.lastPose || this.calibrated || this.calibrating || !this.offered) return;
    const heading = this.compass.absolute && this.compass.heading != null ? this.compass.heading : null;
    this.calibrating = { t: 'calibrate', p: this.lastPose.p, q: this.lastPose.q, ts: this.lastPose.ts, heading, fovY: this.fovY ? Math.round(this.fovY * 10) / 10 : null };
    this.calibrateTries = 0;
    this.updateCalibrate(false, 'Calage…');
    this.sendCalibrate();
  }

  /** The same calibration again until the PC answers (a relay message can be lost). */
  sendCalibrate() {
    clearTimeout(this.calibrateTimer);
    if (!this.calibrating || this.calibrated || !this.session) return;
    if (this.calibrateTries >= RESEND_TRIES) {
      this.calibrating = null;
      this.autoOff = true;
      const label = this.calibrateLabel || 'Je suis au départ';
      this.updateCalibrate(true, label);
      $('xr-note').textContent = `⚠ Le PC ne répond pas : la page du PC doit rester ouverte et visible, Internet des deux côtés. Touchez « ${label} » pour réessayer.`;
      return;
    }
    this.calibrateTries++;
    this.link.send(this.calibrating);
    $('xr-note').textContent = this.calibrateTries === 1 ? 'Calage envoyé au PC…' : `Le PC n’a pas encore répondu… nouvel essai (${this.calibrateTries}/${RESEND_TRIES})`;
    this.calibrateTimer = setTimeout(() => this.sendCalibrate(), RESEND_MS);
  }

  /** « Recaler » : the user faces the way the route goes. */
  align() {
    if (!this.lastPose) return;
    this.link.send({ t: 'align', p: this.lastPose.p, q: this.lastPose.q, ts: this.lastPose.ts });
    $('xr-note').textContent = 'Recalé sur le trajet.';
  }

  onEnd() {
    this.session = null;
    this.calibrated = false;
    this.calibrating = null;
    clearTimeout(this.calibrateTimer);
    document.body.classList.remove('is-xr');
    $('xr-overlay').classList.remove('is-active');
    $('xr-calibrate').hidden = false;
    $('xr-guidance').hidden = true;
    $('xr-step').hidden = true;
    this.guide = null;
    this.link.send({ t: 'ar-ended' });
    if (this.arrived) {
      this.trip.arrived(); // the next trip leaves from here
      this.say('Vous êtes arrivé. Pour un autre trajet, choisissez où vous allez.', 'ok');
    } else {
      this.say('Session AR terminée. Touchez le bouton pour recommencer, ou scannez la carte QR du lieu où vous êtes.');
    }
    this.updateButton();
  }

  bind() {
    // No await before requestSession(): it stays inside the tap
    $('btn-phone-ar').addEventListener('click', () => { this.startAr(); });
    $('btn-phone-scan').addEventListener('click', () => { this.startScan(); });
    $('btn-phone-scan-cancel').addEventListener('click', () => {
      this.stopScan();
      this.scanResult('');
    });
    $('btn-phone-emergency').addEventListener('click', () => this.emergencyTapped());
    $('btn-xr-emergency').addEventListener('click', () => this.emergencyTapped());
    $('xr-overlay').addEventListener('beforexrselect', (event) => event.preventDefault());
    window.addEventListener('pagehide', () => {
      if (this.scanning) this.stopScan();
      if (this.requests) this.requests.cancelAll();
      this.wakeLock.releaseAll();
      if (this.link) this.link.close();
    });
    // Back on a page the browser had kept asleep: its link is closed, start again
    window.addEventListener('pageshow', (event) => { if (event.persisted) location.reload(); });
  }
}

export function init() {
  document.documentElement.dataset.running = APP_VERSION; // read by app/fresh-page.mjs
  let started = false;
  reloadUnstartedPage({ isStarted: () => started });
  const companion = new PhoneCompanion();
  companion.bind();
  companion.prepare();
  started = true;
  if (new URLSearchParams(location.search).has('debug')) window.__iwPhone = companion;
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
}
