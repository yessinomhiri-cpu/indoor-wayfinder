/**
 * ==========================================================================
 * Module       : xr/phone-companion.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-10
 * Modified     : 2026-12-10
 * Version      : 4.6.0 (3D guidance arrow, floor chevrons and destination pin drawn in AR with WebGPU; steps reached; 10 poses/s)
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
 * ==========================================================================
 */

import { LinkChannel, isRoomCode, poseMessage } from '../link/phone-link.mjs';
import { Compass } from '../sensors/geo.mjs';
import { headingOfQuaternion } from '../guidance/phone-pose.mjs';
import { guideInstances } from '../guidance/ar-guide.mjs';
import { GuideRenderer } from './guide-renderer.mjs';

// 10 poses per second: measured, the public broker drops ~22 % of messages
// at 15 per second (bursts of 0.4 s without a pose), none at 10
const SEND_EVERY_MS = 100;
const STEADY_MS = 1000;            // tracking steady this long before « Je suis au départ »
const SPACE_NAME = { unbounded: 'illimité (unbounded)', 'local-floor': 'au sol (local-floor)', local: 'local' };
const EYE_TO_FLOOR = 1.35;         // floor guess under the phone until the hit test finds it
const NEXT_STEP = {
  left: (d) => `↰ Ensuite : à gauche dans ${d} m`,
  right: (d) => `↱ Ensuite : à droite dans ${d} m`,
  stairs: (d) => `⇅ Ensuite : escaliers dans ${d} m`,
  lift: (d) => `⇅ Ensuite : ascenseur dans ${d} m`,
  arrive: (d) => `◎ Destination dans ${d} m`
};
const $ = (id) => document.getElementById(id);

class PhoneCompanion {
  constructor() {
    const params = new URLSearchParams(location.search);
    this.room = params.get('room');
    this.broker = params.has('b') ? Number(params.get('b')) : null;  // the PC's relay
    this.compass = new Compass();
    this.device = null;
    this.session = null;
    this.calibrated = false;
    this.lastPose = null;
    this.sensors = { floor: false, walls: 0, depth: null, light: null };
    this.guide = null;      // route ahead in AR coordinates, steps (from the PC)
    this.floorY = null;     // floor height (hit test)
  }

  async prepare() {
    if (!isRoomCode(this.room)) {
      this.say('Ouvrez cette page en scannant le QR code affiché sur le PC (menu ☰ → « Relier un téléphone »).', 'fail');
      return;
    }
    $('phone-room').textContent = this.room;
    this.compass.start();
    // Link first: the PC answers with the start and the destination
    this.link = new LinkChannel(this.room, 'phone');
    this.link.subscribe((message) => this.onMessage(message));
    try {
      await this.link.open(this.broker);
      this.link.send({ t: 'hello', ua: navigator.userAgent });
      this.say('Relié au relais. En attente du PC…');
      this.helloTimer = setInterval(() => { if (!this.ready) this.link.send({ t: 'hello', ua: navigator.userAgent }); }, 2000);
    } catch (error) {
      this.say(`Relais injoignable : ${error.message}. Vérifiez la connexion Internet.`, 'fail');
      return;
    }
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
    if (this.problem) this.say(this.ready ? `PC relié ✓ — mais ${this.problem}` : `Relié au relais, mais ${this.problem}`, 'fail');
    this.arPossible = problems.length === 0;
    this.updateButton();
  }

  onMessage(message) {
    if (message.t === 'ready') {
      this.ready = true;
      clearInterval(this.helloTimer);
      this.start = message.start;
      $('phone-start').textContent = message.start ? `${message.start.name} (${message.start.levelName})` : '—';
      $('phone-destination').textContent = message.destination ? message.destination.name : '—';
      if (this.problem) this.say(`PC relié ✓ — mais ${this.problem}`, 'fail');
      else this.say('PC relié ✓ — touchez « Démarrer la réalité augmentée ».', 'ok');
      this.updateButton();
    } else if (message.t === 'anchor') {
      this.anchor = message;
      this.showAnchor();
    } else if (message.t === 'calibrated') {
      this.calibrated = true;
      $('xr-calibrate').hidden = true;
      $('xr-guidance').hidden = false;
      $('xr-note').textContent = `Calé (${message.source}). Marchez : la vue 3D du PC vous suit.`;
    } else if (message.t === 'status') {
      $('xr-instruction').textContent = message.arrived ? `Arrivé : ${message.destination || ''}` : (message.instruction || '');
      const step = message.guide && message.guide.step;
      $('xr-place').textContent = [message.room, message.levelName, message.remaining != null ? `${Math.round(message.remaining)} m restants` : null, step ? `étape ${Math.min(step.done + 1, step.total)}/${step.total}` : null].filter(Boolean).join(' · ');
      if (message.guide) this.onGuide(message.guide, message);
    } else if (message.t === 'link-lost') {
      // Shown in the AR overlay too (the page behind it is hidden)
      this.say('Lien perdu avec le relais — reconnexion…', 'fail');
      $('xr-note').textContent = '⚠ Lien avec le PC perdu — reconnexion automatique…';
    } else if (message.t === 'link-back') {
      this.say(this.ready ? 'PC relié ✓ (lien rétabli)' : 'Relié au relais. En attente du PC…', 'ok');
      $('xr-note').textContent = 'Lien avec le PC rétabli ✓';
      if (!this.ready) this.link.send({ t: 'hello', ua: navigator.userAgent });
    } else if (message.t === 'bye') {
      this.say('Le PC a fermé le lien. Rescannez son QR code.', 'fail');
      $('xr-note').textContent = '⚠ Le PC a fermé le lien.';
    }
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
    if (navigator.vibrate) navigator.vibrate(arrived ? [120, 80, 120, 80, 260] : 90);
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
    $('btn-phone-ar').disabled = !(this.arPossible && this.ready);
  }

  // ------------------------------------------------------------ AR session

  /** requestSession() is the first asynchronous call of the tap. */
  async startAr() {
    if (this.session || !this.device) return;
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
    document.body.classList.add('is-xr');
    $('xr-overlay').classList.add('is-active');
    if (this.anchor) this.showAnchor();
    else $('xr-calibrate-title').textContent = `Placez-vous au départ : ${this.start ? this.start.name : 'le point de départ'}`;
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
    this.updateCalibrate(false, 'Bougez doucement le téléphone…');

    let lastSent = 0;
    let lastPanel = 0;
    const onFrame = (time, frame) => {
      if (!this.session) return;
      session.requestAnimationFrame(onFrame);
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
        if (!this.calibrated) {
          $('xr-facing').textContent = this.facingHint();
          // « Je suis au départ » only once the tracking is steady and the
          // floor found: calibrating while ARCore starts up shifts the walk
          const steady = this.steadySince != null && time - this.steadySince > STEADY_MS;
          const floor = this.sensors.floor || !hitSource;
          this.updateCalibrate(steady && floor, !steady ? 'Bougez doucement le téléphone…' : 'Visez le sol un instant…');
        }
        const s = this.sensors;
        $('xr-sensors').textContent = [
          s.floor ? 'sol détecté ✓' : 'cherche le sol…',
          `murs : ${s.walls}`,
          s.depth ? `devant : ${s.depth.toFixed(1)} m` : null,
          s.light != null ? 'lumière estimée ✓' : null,
          this.compass.heading != null ? `boussole : ${Math.round(this.compass.heading)}°` : null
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

  /** Enables « Je suis au départ » (or says what it waits for). */
  updateCalibrate(ready, waiting) {
    const button = $('btn-xr-calibrate');
    button.disabled = !ready;
    button.textContent = ready ? (this.calibrateLabel || 'Je suis au départ') : waiting;
  }

  /** « Je suis au départ » : the PC fixes the start and the heading. */
  calibrate() {
    if (!this.lastPose || $('btn-xr-calibrate').disabled) return;
    const heading = this.compass.absolute && this.compass.heading != null ? this.compass.heading : null;
    this.link.send({ t: 'calibrate', p: this.lastPose.p, q: this.lastPose.q, ts: this.lastPose.ts, heading, fovY: this.fovY ? Math.round(this.fovY * 10) / 10 : null });
    $('xr-note').textContent = 'Calage envoyé au PC…';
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
    document.body.classList.remove('is-xr');
    $('xr-overlay').classList.remove('is-active');
    $('xr-calibrate').hidden = false;
    $('xr-guidance').hidden = true;
    $('xr-step').hidden = true;
    this.guide = null;
    this.link.send({ t: 'ar-ended' });
    this.say('Session AR terminée. Touchez le bouton pour recommencer.');
  }

  bind() {
    // No await before requestSession(): it stays inside the tap
    $('btn-phone-ar').addEventListener('click', () => { this.startAr(); });
    $('xr-overlay').addEventListener('beforexrselect', (event) => event.preventDefault());
    window.addEventListener('pagehide', () => this.link && this.link.close());
  }
}

export function init() {
  const companion = new PhoneCompanion();
  companion.bind();
  companion.prepare();
  if (new URLSearchParams(location.search).has('debug')) window.__iwPhone = companion;
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
}
