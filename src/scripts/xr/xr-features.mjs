/**
 * ==========================================================================
 * Module       : xr/xr-features.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-10
 * Modified     : 2026-12-10
 * Version      : 4.3.2
 * Description  : Catalogue of the WebXR Device API features the project
 *                uses or plans to use, and the pure logic of the WebXR
 *                feature lab (xr-lab.html): the session request (WebGPU
 *                required, every other feature optional), the fallback
 *                requests, the verdict of each feature from what the session
 *                granted and what the frames actually delivered, and the text
 *                report. No DOM, no WebXR objects: tested in Node.
 * ==========================================================================
 */

export const LAB_VERSION = '4.3.4';

/** Chrome flags that expose features still in incubation on Android. */
export const FLAGS = Object.freeze({
  webgpuBinding: 'chrome://flags/#webxr-webgpu-binding',
  incubations: 'chrome://flags/#webxr-incubations'
});

/**
 * Every WebXR feature of the lab, in the order shown. `use` says what the
 * project does with it (the professor asked to see each one at work).
 */
export const XR_FEATURES = Object.freeze([
  { id: 'webgpu', label: 'Rendu WebGPU de la session (XRGPUBinding)', required: true, flag: 'webgpuBinding',
    use: 'Tout le rendu AR passe par WebGPU (aucun autre moteur graphique).' },
  { id: 'local-floor', label: 'Espace de référence « local-floor »',
    use: 'Positions mesurées depuis le sol : la hauteur du téléphone et les changements d’étage.' },
  { id: 'unbounded', label: 'Espace de référence « unbounded »',
    use: 'Suivi sur de grandes distances (couloirs, plusieurs dizaines de mètres).' },
  { id: 'hit-test', label: 'Hit test (rayon vers le monde réel)',
    use: 'Trouver le sol réel pour poser l’itinéraire et la flèche.' },
  { id: 'anchors', label: 'Ancres (XRAnchor)',
    use: 'Garder flèches et repères fixés au monde réel pendant la marche.' },
  { id: 'depth-sensing', label: 'Capteur de profondeur (depth sensing)',
    use: 'Distance aux obstacles réels ; occultation des objets virtuels.' },
  { id: 'plane-detection', label: 'Détection des plans (sol, murs)', flag: 'incubations',
    use: 'Murs réels détectés pour recaler la position sur le plan de SUP’COM.' },
  { id: 'mesh-detection', label: 'Maillage de la pièce (mesh detection)', flag: 'incubations',
    use: 'Géométrie réelle de la pièce (si le téléphone la fournit).' },
  { id: 'image-tracking', label: 'Suivi d’image (affiches repères)', flag: 'incubations',
    use: 'Reconnaître une affiche SUP’COM au mur pour fixer la position sans scanner.' },
  { id: 'light-estimation', label: 'Estimation de la lumière',
    use: 'Éclairer les objets virtuels comme le couloir réel.' },
  { id: 'camera-access', label: 'Accès à l’image caméra (camera access)', flag: 'incubations',
    use: 'Analyser l’image caméra pendant la session (lecture de repères).' },
  { id: 'dom-overlay', label: 'Interface HTML par-dessus la caméra (dom-overlay)',
    use: 'Carte de guidage, boutons et mini-carte au-dessus de l’AR.' }
]);

/** Optional features of the full request (everything but WebGPU). */
export const OPTIONAL_FEATURES = XR_FEATURES.filter((feature) => !feature.required).map((feature) => feature.id);

/**
 * buildSessionInits
 * -----------------
 * The session requests to try, most complete first: Chrome rejects the
 * whole request when a feature's options are not understood, so each next
 * attempt drops the riskier options.
 *
 * @param {Object} options
 * @param {Element|null} options.overlay – dom-overlay root.
 * @param {Object|null} options.trackedImage – { image: ImageBitmap, widthInMeters }.
 * @returns {{label: string, init: Object}[]}
 */
export function buildSessionInits({ overlay = null, trackedImage = null } = {}) {
  const full = {
    requiredFeatures: ['webgpu'],
    optionalFeatures: [...OPTIONAL_FEATURES],
    depthSensing: {
      usagePreference: ['cpu-optimized', 'gpu-optimized'],
      dataFormatPreference: ['luminance-alpha', 'float32', 'unsigned-short']
    }
  };
  if (overlay) full.domOverlay = { root: overlay };
  if (trackedImage) full.trackedImages = [trackedImage];
  else full.optionalFeatures = full.optionalFeatures.filter((id) => id !== 'image-tracking');

  const common = full.optionalFeatures.filter((id) => !['image-tracking', 'camera-access', 'mesh-detection'].includes(id));
  const reduced = { requiredFeatures: ['webgpu'], optionalFeatures: common, depthSensing: full.depthSensing };
  if (overlay) reduced.domOverlay = { root: overlay };

  const basic = {
    requiredFeatures: ['webgpu'],
    optionalFeatures: ['local-floor', 'hit-test', 'anchors', 'light-estimation', 'dom-overlay']
  };
  if (overlay) basic.domOverlay = { root: overlay };

  return [
    { label: 'complète', init: full },
    { label: 'sans fonctions en incubation', init: reduced },
    { label: 'de base', init: basic }
  ];
}

export const VERDICT = Object.freeze({ OK: 'ok', WARN: 'warn', FAIL: 'fail', SKIP: 'skip' });

/**
 * verdictOf
 * ---------
 * @param {Object} feature – Entry of XR_FEATURES.
 * @param {Object} evidence – { requested, granted, samples, detail, error }.
 * @returns {{status: string, text: string, fix: string}}
 */
export function verdictOf(feature, evidence = {}) {
  const flagHint = feature.flag ? ` Activez ${FLAGS[feature.flag]} puis relancez Chrome.` : '';
  if (!evidence.requested) return { status: VERDICT.SKIP, text: 'non demandée', fix: '' };
  if (!evidence.granted) {
    return {
      status: VERDICT.FAIL,
      text: evidence.error ? `refusée : ${evidence.error}` : 'refusée par le navigateur',
      fix: `Fonction non disponible sur ce téléphone / cette version de Chrome.${flagHint}`
    };
  }
  if (evidence.samples > 0) return { status: VERDICT.OK, text: evidence.detail || 'fonctionne', fix: '' };
  return {
    status: VERDICT.WARN,
    text: evidence.detail || 'accordée, mais aucun résultat reçu',
    fix: hintFor(feature.id)
  };
}

/** What to do when a granted feature gave nothing during the session. */
function hintFor(id) {
  switch (id) {
    case 'hit-test': return 'Visez un sol texturé et bien éclairé, bougez lentement.';
    case 'anchors': return 'Il faut d’abord un point du sol (hit test) pour poser l’ancre.';
    case 'depth-sensing': return 'Visez un objet à 1–2 m ; certaines versions ne donnent la profondeur qu’au GPU.';
    case 'plane-detection': return 'Visez un mur avec des détails (porte, affiche) à 1–2 m et bougez doucement de gauche à droite.';
    case 'image-tracking': return 'Affichez la carte repère en plein écran sur le PC et visez-la à 50 cm–1 m, sans bouger.';
    case 'light-estimation': return 'Attendez quelques secondes, l’estimation arrive après le démarrage.';
    case 'camera-access': return 'L’image caméra n’est pas exposée avec le rendu WebGPU sur cette version.';
    default: return '';
  }
}

/**
 * summarizeLab
 * ------------
 * @param {Object<string, Object>} evidence – feature id → evidence.
 * @returns {{rows: Object[], working: number, granted: number, requested: number}}
 */
export function summarizeLab(evidence) {
  const rows = XR_FEATURES.map((feature) => ({ ...feature, evidence: evidence[feature.id] || {}, ...verdictOf(feature, evidence[feature.id]) }));
  return {
    rows,
    working: rows.filter((row) => row.status === VERDICT.OK).length,
    granted: rows.filter((row) => row.evidence.granted).length,
    requested: rows.filter((row) => row.evidence.requested).length
  };
}

/**
 * formatLabReport
 * ---------------
 * Plain-text report to copy and send to the team.
 *
 * @param {Object} meta – { userAgent, date, attempt, startMs, fps, trackedPercent, referenceSpaces }.
 * @param {Object<string, Object>} evidence
 * @returns {string}
 */
export function formatLabReport(meta, evidence) {
  const icons = { ok: '[OK]', warn: '[!!]', fail: '[NON]', skip: '[--]' };
  const { rows, working, granted, requested } = summarizeLab(evidence);
  const lines = [
    `Indoor Wayfinder — Laboratoire WebXR v${LAB_VERSION}`,
    `Date : ${meta.date || ''}`,
    `Navigateur : ${meta.userAgent || ''}`,
    `Requête de session : ${meta.attempt || '—'} · démarrage ${meta.startMs ?? '—'} ms · ${meta.fps ?? 0} img/s · suivi ${meta.trackedPercent ?? 0} %`,
    `Espaces de référence : ${(meta.referenceSpaces || []).join(', ') || '—'}`,
    `Bilan : ${working} fonctionnent sur ${requested} demandées (${granted} accordées)`,
    ''
  ];
  for (const row of rows) {
    lines.push(`${icons[row.status]} ${row.label} — ${row.text}`);
    if (row.fix) lines.push(`      → ${row.fix}`);
  }
  return lines.join('\n');
}

/**
 * labTasks
 * --------
 * What the tester does during the session, in order, each ticked as soon as
 * the feature delivers it; a task is unavailable when its feature was not
 * granted.
 *
 * @param {Object<string, Object>} evidence
 * @returns {{id: string, text: string, available: boolean, done: boolean}[]}
 */
export function labTasks(evidence) {
  const ev = (id) => evidence[id] || {};
  const task = (id, feature, text, done) => ({ id, text, available: Boolean(ev(feature).granted), done: Boolean(ev(feature).granted && done) });
  return [
    task('floor', 'hit-test', 'Visez le sol à 1–2 m devant vous et bougez lentement', ev('hit-test').samples > 0),
    task('anchor', 'anchors', 'Gardez le sol visé : une ancre s’y pose toute seule', ev('anchors').samples > 0),
    task('wall', 'plane-detection', 'Mur : visez un mur à 1–2 m (une porte, une affiche aident ; un mur tout blanc est difficile) et bougez doucement le téléphone de gauche à droite pendant 5 s', Boolean(ev('plane-detection').walls)),
    task('depth', 'depth-sensing', 'Profondeur : visez un meuble, une porte ou une personne à 1–2 m (pas de près : la caméra AR ne fait pas la mise au point en dessous de 50 cm)', ev('depth-sensing').samples > 0),
    task('image', 'image-tracking', 'Image : sur le PC, touchez « Afficher en plein écran », puis visez l’écran à 50 cm–1 m, sans bouger, 2–3 s', ev('image-tracking').samples > 0),
    task('light', 'light-estimation', 'Rien à faire : la lumière est mesurée toute seule', ev('light-estimation').samples > 0)
  ];
}

/** Heading (degrees, 0 = initial forward, clockwise) of an XR orientation quaternion. */
export function headingOf({ x, y, z, w }) {
  // Forward vector −Z rotated by q, projected on the floor plane (x, −z)
  const fx = -2 * (x * z + w * y);
  const fz = -(1 - 2 * (x * x + y * y));
  return ((Math.atan2(fx, -fz) * 180) / Math.PI + 360) % 360;
}
