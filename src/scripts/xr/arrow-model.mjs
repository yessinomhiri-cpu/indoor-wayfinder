/**
 * ==========================================================================
 * Module       : xr/arrow-model.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-15
 * Modified     : 2026-12-15
 * Version      : 5.0.0
 * Description  : The shape of the big guide arrow (AR and camera modes) as a
 *                3D model: assets/models/arrow.gltf (glTF 2.0, written by
 *                tools/make-arrow-model.mjs; Blender or any glTF tool can
 *                redraw it), loaded once with the three.js GLTFLoader
 *                (three/addons, pinned on jsDelivr by the import map).
 *                The arrow keeps its own materials and animation (colour of
 *                each guidance state, white rim, drawn over the walls): the
 *                model only gives the shape. Whatever fails — no network
 *                before the first visit, a model too small or too big, the
 *                tip the wrong way — the built-in arrow stays.
 *                The loader module itself is imported only when the model
 *                is asked for: a failure there never stops the app.
 * ==========================================================================
 */

/** The model file, next to the app (precached by the service worker). */
export const ARROW_MODEL_URL = new URL('../../assets/models/arrow.gltf', import.meta.url).href;

/** Name of the mesh to take (else the first mesh of the model). */
export const ARROW_MESH_NAME = 'guide-arrow';

/** Size of a usable arrow (m): about 64 cm long here. */
export const ARROW_SIZE = Object.freeze({ minLength: 0.2, maxLength: 2 });

/**
 * checkArrowBox
 * -------------
 * @param {number[]} min – Bounding box corner [x, y, z] (m).
 * @param {number[]} max – Opposite corner.
 * @returns {boolean} True for an arrow of a sensible size, lying flat
 *          (thinner than long), its tip along +Z (more of it ahead of the
 *          centre than behind).
 */
export function checkArrowBox(min, max) {
  if (!Array.isArray(min) || !Array.isArray(max) || ![...min, ...max].every(Number.isFinite)) return false;
  const [width, height, length] = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  return length >= ARROW_SIZE.minLength && length <= ARROW_SIZE.maxLength &&
    width > 0 && width <= ARROW_SIZE.maxLength &&
    height > 0 && height < length &&
    max[2] > -min[2];
}

/**
 * arrowShapeOf
 * ------------
 * @param {Object} root – The model's scene (THREE.Object3D).
 * @returns {Object|null} The arrow's geometry (THREE.BufferGeometry, the
 *          mesh's own placement applied), or null when the model has no
 *          usable arrow.
 */
export function arrowShapeOf(root) {
  if (!root || typeof root.traverse !== 'function') return null;
  let named = null;
  let first = null;
  root.traverse((child) => {
    if (!child.isMesh || !child.geometry) return;
    if (!first) first = child;
    if (!named && child.name === ARROW_MESH_NAME) named = child;
  });
  const mesh = named || first;
  if (!mesh || !mesh.geometry.getAttribute || !mesh.geometry.getAttribute('position')) return null;
  const geometry = mesh.geometry.clone();
  if (typeof mesh.updateWorldMatrix === 'function') {
    mesh.updateWorldMatrix(true, false);
    geometry.applyMatrix4(mesh.matrixWorld);
  }
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  if (!checkArrowBox([min.x, min.y, min.z], [max.x, max.y, max.z])) {
    geometry.dispose();
    return null;
  }
  if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();
  return geometry;
}

/** Loads a glTF file with the three.js GLTFLoader (imported on first use). */
async function loadGltf(url) {
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  return new GLTFLoader().loadAsync(url);
}

export class ArrowShapeLoader {
  /**
   * @param {Object} [options]
   * @param {string} [options.url=ARROW_MODEL_URL]
   * @param {Function} [options.load] – url → Promise<{scene}> (GLTFLoader;
   *        a stand-in in the Node tests).
   */
  constructor({ url = ARROW_MODEL_URL, load = loadGltf } = {}) {
    this.url = url;
    this.loadModel = load;
    /** @type {Promise<Object|null>|null} */
    this.pending = null;
  }

  /**
   * load
   * ----
   * @returns {Promise<Object|null>} The arrow's geometry, loaded once and
   *          shared (give each arrow a clone); null when the built-in arrow
   *          must stay. Never rejects.
   */
  load() {
    if (!this.pending) {
      this.pending = Promise.resolve()
        .then(() => this.loadModel(this.url))
        .then((gltf) => {
          const shape = arrowShapeOf(gltf && gltf.scene);
          if (!shape) console.warn('[arrow] model without a usable arrow: built-in arrow kept');
          return shape;
        })
        .catch((error) => {
          console.warn('[arrow] model not loaded, built-in arrow kept:', error && error.message ? error.message : error);
          return null;
        });
    }
    return this.pending;
  }

  /**
   * applyTo
   * -------
   * Gives an arrow (createGuideArrow) the model's shape once it is loaded,
   * if that arrow is still in use then.
   *
   * @param {Object} arrow – The arrow group (userData.setShape).
   * @param {Function} [stillUsed] – () → false when the arrow was dropped meanwhile.
   * @returns {Promise<boolean>} True when the arrow took the model's shape.
   */
  async applyTo(arrow, stillUsed = () => true) {
    const shape = await this.load();
    if (!shape || !arrow || !arrow.userData || typeof arrow.userData.setShape !== 'function' || !stillUsed()) return false;
    return arrow.userData.setShape(shape.clone());
  }
}

/** The loader shared by the AR and the camera modes. */
export const arrowShapes = new ArrowShapeLoader();
