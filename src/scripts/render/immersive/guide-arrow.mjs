/**
 * ==========================================================================
 * Module       : render/immersive/guide-arrow.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-10
 * Modified     : 2026-12-10
 * Version      : 4.6.0
 * Description  : The PC's copy of the phone's AR guidance arrow, in the 3D
 *                walk that follows the phone: same shape (ARROW_MESH), same
 *                place (1.4 m in front of the eyes, 0.45 m below them) and
 *                same aim (2.5 m further along the route), computed with
 *                the same functions (guidance/ar-guide.mjs). Cyan toward
 *                the route, orange when the route is behind; hidden on
 *                arrival. Drawn over the walls, as on the phone.
 * ==========================================================================
 */

import * as THREE from 'three';
import { ARROW_MESH, COLORS, GUIDE, arrowPose, lookAhead, routeAhead } from '../../guidance/ar-guide.mjs';

export class GuideArrow {
  constructor() {
    const { vertices, indices } = ARROW_MESH;
    const count = vertices.length / 4;
    const positions = new Float32Array(count * 3);
    const shades = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions.set(vertices.subarray(i * 4, i * 4 + 3), i * 3);
      shades.fill(vertices[i * 4 + 3], i * 3, i * 3 + 3);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(shades, 3));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    this.material = new THREE.MeshBasicMaterial({
      color: new THREE.Color().setRGB(...COLORS.route),
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false
    });
    this.object = new THREE.Mesh(geometry, this.material);
    this.object.name = 'guide-arrow';
    this.object.renderOrder = 20;
    this.object.frustumCulled = false;
    this.object.visible = false;
    this.turn = 0;
  }

  /**
   * @param {Object} options
   * @param {boolean} options.visible – Following a calibrated phone.
   * @param {{x:number, y:number}} options.player – Walker on the plan.
   * @param {number} options.eyeHeight – Scene height of the eyes.
   * @param {number} options.yaw – Walk camera yaw (0 = north, left positive).
   * @param {import('../../guidance/route-path.mjs').RoutePath} options.path
   * @param {number} options.s – Walked distance along the path.
   */
  update({ visible, player, eyeHeight, yaw, path, s }) {
    this.object.visible = Boolean(visible && path && path.valid);
    if (!this.object.visible) return;
    const here = [player.x, player.y];
    const heading = -THREE.MathUtils.radToDeg(yaw);
    const pose = arrowPose(here, heading, lookAhead(routeAhead(path, s), here));
    this.turn = pose.turn;
    this.object.position.set(pose.at[0], eyeHeight - GUIDE.ARROW_DROP, -pose.at[1]);
    this.object.rotation.set(0, -THREE.MathUtils.degToRad(pose.bearing), 0);
    this.material.color.setRGB(...(Math.abs(pose.turn) > GUIDE.BACK_TURN ? COLORS.back : COLORS.route));
  }

  dispose() {
    this.object.geometry.dispose();
    this.material.dispose();
  }
}
