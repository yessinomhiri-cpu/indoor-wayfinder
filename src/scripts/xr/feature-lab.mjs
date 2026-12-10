/**
 * ==========================================================================
 * Module       : xr/feature-lab.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-10
 * Modified     : 2026-12-10
 * Version      : 4.3.2
 * Description  : WebXR feature lab (xr-lab.html). One explicit button,
 *                « Démarrer la réalité augmentée », opens an immersive-ar
 *                session rendered with WebGPU (XRGPUBinding) that asks for
 *                every WebXR Device API feature of xr/xr-features.mjs. During
 *                the session each feature is exercised and shown live over
 *                the camera (dom-overlay):
 *                  hit test → floor point and distance; anchors → anchor
 *                  created and still tracked; depth sensing → distance at
 *                  the centre of the image; plane detection → floors and
 *                  walls found; mesh detection; image tracking → the project
 *                  logo recognised; light estimation → intensity and
 *                  direction; camera access; reference spaces and the live
 *                  6-DoF pose (what will drive the PC's 3D view).
 *                The camera image is tinted with WebGPU: green when the floor
 *                is found, blue when the image is tracked, orange when an
 *                obstacle is closer than 80 cm. At the end, a verdict per
 *                feature and a report to copy.
 * ==========================================================================
 */

import {
  XR_FEATURES, FLAGS, buildSessionInits, summarizeLab, formatLabReport, headingOf, labTasks, VERDICT
} from './xr-features.mjs';
import { drawImageTarget } from './image-target.mjs';

const TARGET_WIDTH_M = 0.25;      // image repère shown full screen on a laptop (or printed on A4)
const OBSTACLE_M = 0.8;
const OVERLAY_EVERY_MS = 250;

const $ = (id) => document.getElementById(id);

/** Live values of every feature during a session. */
function freshEvidence() {
  const evidence = {};
  for (const feature of XR_FEATURES) evidence[feature.id] = { requested: false, granted: false, samples: 0, detail: '', error: '' };
  return evidence;
}

class FeatureLab {
  constructor() {
    this.device = null;
    this.trackedImage = null;
    this.running = false;
    this.evidence = freshEvidence();
    this.meta = {};
  }

  // ---------------------------------------------------------------- setup

  /** Checks done before the button can be used (no session yet). */
  async prepare() {
    const checks = [];
    const add = (label, ok, detail, fix = '') => checks.push({ label, ok, detail, fix });
    add('Contexte sécurisé (HTTPS)', window.isSecureContext, window.isSecureContext ? location.origin : 'page non sécurisée', 'Ouvrez le site en https://');
    add('WebXR Device API (navigator.xr)', Boolean(navigator.xr), navigator.xr ? 'présente' : 'absente', 'Utilisez Chrome sur Android.');
    let arSupported = false;
    if (navigator.xr) {
      try { arSupported = await navigator.xr.isSessionSupported('immersive-ar'); } catch { arSupported = false; }
    }
    add('Session immersive-ar (ARCore)', arSupported, arSupported ? 'prise en charge' : 'non prise en charge', 'Installez « Google Play Services for AR » sur un téléphone compatible.');
    add('Liaison WebXR ↔ WebGPU (XRGPUBinding)', typeof globalThis.XRGPUBinding !== 'undefined',
      typeof globalThis.XRGPUBinding !== 'undefined' ? 'disponible' : 'absente', `Activez ${FLAGS.webgpuBinding} puis relancez Chrome.`);
    let gpu = false;
    if (navigator.gpu) {
      try {
        const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance', xrCompatible: true });
        if (adapter) {
          this.device = await adapter.requestDevice();
          gpu = true;
        }
      } catch { gpu = false; }
    }
    add('Adaptateur WebGPU compatible XR', gpu, gpu ? 'device WebGPU créé' : 'indisponible', 'Mettez Chrome à jour ; vérifiez chrome://gpu.');
    // Image repère for image tracking: decoded now, so the tap goes straight to requestSession()
    try {
      // The same card as on the PC screen (drawn by code from a fixed seed)
      const bitmap = await createImageBitmap($('lab-target'));
      this.trackedImage = { image: bitmap, widthInMeters: TARGET_WIDTH_M };
    } catch {
      this.trackedImage = null;
    }
    add('Image repère pour le suivi d’image', Boolean(this.trackedImage), this.trackedImage ? 'carte repère prête (affichez-la en plein écran sur le PC)' : 'non chargée');
    this.renderChecks(checks);
    const ready = checks.slice(0, 5).every((check) => check.ok);
    $('btn-start-xr').disabled = !ready || !this.device;
    $('lab-ready').textContent = ready
      ? 'Prêt. Touchez « Démarrer la réalité augmentée », puis visez le sol et les murs.'
      : 'Corrigez les points en rouge, puis rechargez la page.';
  }

  renderChecks(checks) {
    $('lab-checks').replaceChildren(...checks.map((check) => {
      const row = document.createElement('div');
      row.className = `lab-row is-${check.ok ? 'ok' : 'fail'}`;
      row.innerHTML = '<span class="lab-icon"></span><div class="lab-body"><div class="lab-label"></div><div class="lab-detail"></div></div>';
      row.querySelector('.lab-icon').textContent = check.ok ? '✓' : '✕';
      row.querySelector('.lab-label').textContent = check.label;
      row.querySelector('.lab-detail').textContent = check.ok || !check.fix ? check.detail : `${check.detail} → ${check.fix}`;
      return row;
    }));
  }

  // -------------------------------------------------------------- session

  /**
   * start
   * -----
   * requestSession() must be the first asynchronous call of the tap.
   */
  async start() {
    if (this.running || !this.device || !navigator.xr) return;
    // One request per tap (Chrome spends the tap on it): if the complete
    // request is refused, the next tap tries a smaller one
    const attempts = buildSessionInits({ overlay: $('xr-overlay'), trackedImage: this.trackedImage });
    const attempt = attempts[Math.min(this.attemptIndex || 0, attempts.length - 1)];
    const requestedAt = performance.now();
    let session = null;
    try {
      session = await navigator.xr.requestSession('immersive-ar', attempt.init);
    } catch (error) {
      this.attemptIndex = Math.min((this.attemptIndex || 0) + 1, attempts.length - 1);
      const next = attempts[this.attemptIndex];
      $('lab-ready').textContent = `Requête ${attempt.label} refusée (${error.name} : ${error.message}). Touchez encore le bouton pour essayer la requête ${next.label}.`;
      return;
    }
    this.evidence = freshEvidence();
    const requested = new Set([...attempt.init.requiredFeatures, ...attempt.init.optionalFeatures]);
    const enabled = new Set(session.enabledFeatures || []);
    for (const feature of XR_FEATURES) {
      const ev = this.evidence[feature.id];
      ev.requested = requested.has(feature.id);
      // enabledFeatures is missing on old versions: then assume granted and let the frames tell
      ev.granted = ev.requested && (session.enabledFeatures ? enabled.has(feature.id) : true);
    }
    this.meta = {
      userAgent: navigator.userAgent,
      date: new Date().toLocaleString('fr-FR'),
      attempt: attempt.label,
      startMs: Math.round(performance.now() - requestedAt),
      referenceSpaces: []
    };
    this.running = true;
    document.body.classList.add('is-xr');
    $('xr-overlay').classList.add('is-active');
    await this.run(session);
  }

  async run(session) {
    const device = this.device;
    const ev = this.evidence;
    let ended = false;
    const timestamps = [];
    let trackedFrames = 0;
    session.addEventListener('end', () => {
      ended = true;
      this.finish(timestamps, trackedFrames);
    });
    $('btn-stop-xr').onclick = () => session.end().catch(() => {});

    // WebGPU projection layer
    let binding;
    let layer;
    try {
      binding = new globalThis.XRGPUBinding(session, device);
      layer = binding.createProjectionLayer({ colorFormat: binding.getPreferredColorFormat() });
      session.updateRenderState({ layers: [layer] });
      ev.webgpu.samples = 1;
      ev.webgpu.detail = `couche ${layer.textureWidth}×${layer.textureHeight} ${binding.getPreferredColorFormat()}`;
    } catch (error) {
      ev.webgpu.granted = false;
      ev.webgpu.error = `${error.name} ${error.message}`;
      session.end().catch(() => {});
      return;
    }

    // Reference spaces: unbounded (long corridors) → local-floor → local
    let space = null;
    for (const type of ['unbounded', 'local-floor', 'local']) {
      try {
        const candidate = await session.requestReferenceSpace(type);
        this.meta.referenceSpaces.push(type);
        if (!space) space = candidate;
        if (ev[type]) { ev[type].granted = true; ev[type].samples = 1; ev[type].detail = 'obtenu'; }
      } catch (error) {
        if (ev[type] && ev[type].requested) { ev[type].granted = false; ev[type].error = error.name; }
      }
    }
    if (!space) { session.end().catch(() => {}); return; }

    // Hit test, light probe, image scores
    let hitSource = null;
    if (ev['hit-test'].granted) {
      try {
        hitSource = await session.requestHitTestSource({ space: await session.requestReferenceSpace('viewer') });
      } catch (error) { ev['hit-test'].granted = false; ev['hit-test'].error = error.name; }
    }
    let lightProbe = null;
    if (ev['light-estimation'].granted && session.requestLightProbe) {
      try { lightProbe = await session.requestLightProbe(); } catch (error) { ev['light-estimation'].error = error.name; }
    }
    if (ev['image-tracking'].granted && session.getTrackedImageScores) {
      session.getTrackedImageScores().then((scores) => {
        ev['image-tracking'].scores = scores.join(', ');
      }).catch(() => {});
    }
    if (ev['depth-sensing'].granted) {
      ev['depth-sensing'].usage = session.depthUsage || '?';
      ev['depth-sensing'].format = session.depthDataFormat || '?';
    }
    if (ev['dom-overlay'].granted && session.domOverlayState) {
      ev['dom-overlay'].samples = 1;
      ev['dom-overlay'].detail = `affichée (${session.domOverlayState.type})`;
    }

    let anchor = null;
    let anchorRequested = false;
    let lastOverlay = 0;
    const start = performance.now();

    const onFrame = (time, frame) => {
      if (ended) return;
      session.requestAnimationFrame(onFrame);
      timestamps.push(time);
      const pose = frame.getViewerPose(space);
      const state = { floor: false, image: false, obstacle: false };
      if (pose) {
        trackedFrames++;
        this.pose = pose.transform;

        // Hit test → floor point; first hit → anchor
        if (hitSource) {
          const hits = frame.getHitTestResults(hitSource);
          if (hits.length) {
            const hitPose = hits[0].getPose(space);
            if (hitPose) {
              state.floor = true;
              const p = hitPose.transform.position;
              const v = pose.transform.position;
              ev['hit-test'].samples++;
              ev['hit-test'].detail = `sol à ${Math.hypot(p.x - v.x, p.y - v.y, p.z - v.z).toFixed(2)} m (point ${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`;
            }
            if (!anchorRequested && ev.anchors.granted && typeof hits[0].createAnchor === 'function') {
              anchorRequested = true;
              ev.anchors.detail = 'création…';
              hits[0].createAnchor().then((a) => { anchor = a; }).catch((error) => { ev.anchors.error = error.message; ev.anchors.detail = `échec : ${error.message}`; });
            }
          }
        }
        // Anchor still tracked by the world
        if (anchor && frame.trackedAnchors && frame.trackedAnchors.has(anchor)) {
          const anchorPose = frame.getPose(anchor.anchorSpace, space);
          if (anchorPose) {
            const a = anchorPose.transform.position;
            const v = pose.transform.position;
            ev.anchors.samples++;
            ev.anchors.detail = `ancre suivie à ${Math.hypot(a.x - v.x, a.z - v.z).toFixed(2)} m (${frame.trackedAnchors.size} ancre)`;
          }
        }
        // Depth at the centre of the image (only valid readings count)
        if (ev['depth-sensing'].granted) {
          try {
            const view = pose.views[0];
            const info = session.depthUsage === 'gpu-optimized' && binding.getDepthInformation
              ? binding.getDepthInformation(view)
              : frame.getDepthInformation(view);
            if (info) {
              let centre = null;
              if (typeof info.getDepthInMeters === 'function') centre = info.getDepthInMeters(0.5, 0.5);
              if (centre === null || centre > 0) ev['depth-sensing'].samples++;
              ev['depth-sensing'].detail = centre !== null
                ? `${centre.toFixed(2)} m au centre · carte ${info.width}×${info.height} (${ev['depth-sensing'].usage}, ${ev['depth-sensing'].format})`
                : `carte de profondeur GPU ${info.width || '?'}×${info.height || '?'} (${ev['depth-sensing'].usage})`;
              if (centre !== null && centre > 0 && centre < OBSTACLE_M) { state.obstacle = true; ev['depth-sensing'].near = true; }
            }
          } catch (error) {
            ev['depth-sensing'].detail = `pas encore de données (${error.name})`;
          }
        }
        // Planes and meshes
        if (frame.detectedPlanes && ev['plane-detection'].granted) {
          let horizontal = 0;
          let vertical = 0;
          frame.detectedPlanes.forEach((plane) => { if (plane.orientation === 'vertical') vertical++; else horizontal++; });
          if (vertical) ev['plane-detection'].walls = true;
          if (horizontal + vertical) {
            ev['plane-detection'].samples++;
            ev['plane-detection'].detail = `${horizontal} plan(s) horizontal(aux) (sol), ${vertical} vertical(aux) (murs)`;
          }
        }
        if (frame.detectedMeshes && ev['mesh-detection'].granted && frame.detectedMeshes.size) {
          ev['mesh-detection'].samples++;
          ev['mesh-detection'].detail = `${frame.detectedMeshes.size} maillage(s)`;
        }
        // Image tracking
        if (ev['image-tracking'].granted && frame.getImageTrackingResults) {
          const results = frame.getImageTrackingResults();
          const tracked = results.find((r) => r.trackingState === 'tracked');
          if (tracked) {
            state.image = true;
            const imagePose = frame.getPose(tracked.imageSpace, space);
            const v = pose.transform.position;
            const distance = imagePose ? Math.hypot(imagePose.transform.position.x - v.x, imagePose.transform.position.y - v.y, imagePose.transform.position.z - v.z) : 0;
            ev['image-tracking'].samples++;
            ev['image-tracking'].detail = `image reconnue à ${distance.toFixed(2)} m (largeur mesurée ${(tracked.measuredWidthInMeters * 100).toFixed(0)} cm)`;
          } else if (ev['image-tracking'].scores) {
            ev['image-tracking'].detail = `image ${ev['image-tracking'].scores}, en attente`;
          }
        }
        // Light
        if (lightProbe && frame.getLightEstimate) {
          const estimate = frame.getLightEstimate(lightProbe);
          if (estimate) {
            const i = estimate.primaryLightIntensity;
            const d = estimate.primaryLightDirection;
            ev['light-estimation'].samples++;
            ev['light-estimation'].detail = `intensité ${((i.x + i.y + i.z) / 3).toFixed(2)} · direction (${d.x.toFixed(2)}, ${d.y.toFixed(2)}, ${d.z.toFixed(2)})`;
          }
        }
        // Camera image exposed by the view
        if (ev['camera-access'].granted && pose.views[0].camera) {
          ev['camera-access'].samples++;
          ev['camera-access'].detail = `image caméra ${pose.views[0].camera.width}×${pose.views[0].camera.height}`;
        }
        this.draw(binding, layer, pose, state);
      }

      if (time - lastOverlay > OVERLAY_EVERY_MS) {
        lastOverlay = time;
        this.renderLive(pose, (performance.now() - start) / 1000);
      }
    };
    session.requestAnimationFrame(onFrame);
  }

  /** Raw WebGPU: tint the camera image according to what the features see. */
  draw(binding, layer, pose, state) {
    const colour = state.obstacle ? { r: 0.35, g: 0.18, b: 0, a: 0.32 }
      : state.image ? { r: 0, g: 0.12, b: 0.35, a: 0.32 }
        : state.floor ? { r: 0, g: 0.22, b: 0.1, a: 0.26 }
          : { r: 0, g: 0, b: 0, a: 0 };
    try {
      const encoder = this.device.createCommandEncoder();
      for (const view of pose.views) {
        const sub = binding.getViewSubImage(layer, view);
        const descriptor = typeof sub.getViewDescriptor === 'function' ? sub.getViewDescriptor() : { dimension: '2d', baseArrayLayer: sub.imageIndex || 0, arrayLayerCount: 1 };
        const pass = encoder.beginRenderPass({ colorAttachments: [{ view: sub.colorTexture.createView(descriptor), loadOp: 'clear', storeOp: 'store', clearValue: colour }] });
        pass.end();
      }
      this.device.queue.submit([encoder.finish()]);
    } catch (error) {
      this.evidence.webgpu.detail = `erreur de rendu : ${error.message}`;
    }
  }

  /** Live panel over the camera: what to do (ticked as it happens), then each feature. */
  renderLive(pose, seconds) {
    const tasks = labTasks(this.evidence);
    const available = tasks.filter((task) => task.available);
    const done = available.filter((task) => task.done).length;
    $('xr-tasks').replaceChildren(...tasks.map((task) => {
      const item = document.createElement('li');
      item.className = !task.available ? 'is-na' : task.done ? 'is-done' : '';
      item.textContent = `${!task.available ? '–' : task.done ? '✓' : '○'} ${task.text}${task.available ? '' : ' (non disponible sur ce téléphone)'}`;
      return item;
    }));
    $('xr-tasks-status').textContent = available.length && done === available.length
      ? 'Tout est testé ✓ — touchez « Terminer et voir le bilan ».'
      : `${done} / ${available.length} fait · pas de limite de temps, prenez votre temps.`;
    const position = pose ? pose.transform.position : null;
    const heading = pose ? headingOf(pose.transform.orientation) : 0;
    $('xr-pose').textContent = position
      ? `Pose 6-DoF : x ${position.x.toFixed(2)} · y ${position.y.toFixed(2)} · z ${position.z.toFixed(2)} m · cap ${heading.toFixed(0)}° · ${seconds.toFixed(0)} s`
      : `Suivi perdu : bougez lentement, plus de lumière · ${seconds.toFixed(0)} s`;
    const { rows } = summarizeLab(this.evidence);
    $('xr-live').replaceChildren(...rows.filter((row) => row.evidence.requested).map((row) => {
      const line = document.createElement('div');
      line.className = `xr-line is-${row.status}`;
      line.textContent = `${row.status === VERDICT.OK ? '✓' : row.status === VERDICT.FAIL ? '✕' : '…'} ${row.label} — ${row.text}`;
      return line;
    }));
  }

  // --------------------------------------------------------------- report

  finish(timestamps, trackedFrames) {
    this.running = false;
    document.body.classList.remove('is-xr');
    $('xr-overlay').classList.remove('is-active');
    const seconds = timestamps.length > 1 ? (timestamps[timestamps.length - 1] - timestamps[0]) / 1000 : 0;
    this.meta.fps = seconds ? Math.round((timestamps.length - 1) / seconds) : 0;
    this.meta.trackedPercent = timestamps.length ? Math.round((trackedFrames * 100) / timestamps.length) : 0;
    this.report = formatLabReport(this.meta, this.evidence);
    try { localStorage.setItem('iw.xrLab.lastReport', this.report); } catch { /* private mode */ }
    this.renderResults();
  }

  renderResults() {
    const { rows, working, requested } = summarizeLab(this.evidence);
    $('lab-results-title').textContent = `Résultat : ${working} fonctions WebXR fonctionnent sur ${requested} demandées (${this.meta.attempt}, ${this.meta.fps} img/s, suivi ${this.meta.trackedPercent} %)`;
    $('lab-results').replaceChildren(...rows.map((row) => {
      const item = document.createElement('div');
      item.className = `lab-row is-${row.status}`;
      item.innerHTML = '<span class="lab-icon"></span><div class="lab-body"><div class="lab-label"></div><div class="lab-detail"></div><div class="lab-use"></div><div class="lab-fix"></div></div>';
      item.querySelector('.lab-icon').textContent = { ok: '✓', warn: '!', fail: '✕', skip: '–' }[row.status];
      item.querySelector('.lab-label').textContent = row.label;
      item.querySelector('.lab-detail').textContent = row.text;
      item.querySelector('.lab-use').textContent = `Usage prévu : ${row.use}`;
      item.querySelector('.lab-fix').textContent = row.fix ? `→ ${row.fix}` : '';
      return item;
    }));
    $('lab-results-card').hidden = false;
    $('btn-copy-lab').disabled = false;
    $('lab-report').value = this.report;
    $('lab-report-card').hidden = false;
    $('btn-share-lab').hidden = !navigator.share;
    $('lab-report-card').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async shareReport() {
    const text = this.report || $('lab-report').value;
    if (!text || !navigator.share) return;
    try { await navigator.share({ title: 'Rapport du laboratoire WebXR', text }); } catch { /* cancelled */ }
  }

  async copyReport(button) {
    const text = this.report || (() => { try { return localStorage.getItem('iw.xrLab.lastReport'); } catch { return ''; } })();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      button.textContent = 'Copié ✓';
    } catch {
      window.prompt('Copiez ce rapport :', text);
    }
    setTimeout(() => { button.textContent = 'Copier le rapport'; }, 1800);
  }

  bind() {
    // No await before requestSession(): the call stays inside the tap
    $('btn-start-xr').addEventListener('click', () => { this.start(); });
    $('btn-copy-lab').addEventListener('click', (event) => this.copyReport(event.currentTarget));
    $('btn-copy-lab-2').addEventListener('click', (event) => this.copyReport(event.currentTarget));
    $('btn-share-lab').addEventListener('click', () => this.shareReport());
    $('xr-overlay').addEventListener('beforexrselect', (event) => event.preventDefault());
    drawImageTarget($('lab-target'));
    $('btn-target-full').addEventListener('click', () => {
      // Fill the page at once, and the whole screen when the browser allows it
      const box = $('lab-target-box');
      box.classList.add('is-full');
      if (box.requestFullscreen) box.requestFullscreen().catch(() => {});
    });
    $('lab-target-box').addEventListener('click', (event) => {
      if (event.target.id === 'btn-target-full') return;
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      $('lab-target-box').classList.remove('is-full');
    });
    try {
      const last = localStorage.getItem('iw.xrLab.lastReport');
      if (last) {
        // The last report stays available after a reload
        this.report = last;
        $('btn-copy-lab').disabled = false;
        $('lab-report').value = last;
        $('lab-report-card').hidden = false;
        $('btn-share-lab').hidden = !navigator.share;
      }
    } catch { /* private mode */ }
  }
}

/** Entry point of xr-lab.html. */
export function init() {
  const lab = new FeatureLab();
  lab.bind();
  lab.prepare();
  if (new URLSearchParams(location.search).has('debug')) window.__iwXrLab = lab;
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
}
