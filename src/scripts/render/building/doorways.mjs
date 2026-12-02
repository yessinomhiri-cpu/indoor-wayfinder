/**
 * ==========================================================================
 * Module       : render/building/doorways.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-11-28
 * Modified     : 2026-11-28
 * Version      : 4.0.0
 * Description  : Interior doors of one floor, from the doorways of the plan
 *                data (every door symbol, any building): a metal frame, a
 *                wooden leaf standing open into the room it serves, and the
 *                room's name plate above the door, on the corridor side (on
 *                both sides between two rooms). Plates share one texture
 *                atlas: three draw calls per floor.
 * ==========================================================================
 */

import * as THREE from 'three';
import { Soup } from './mesh-soup.mjs';
import { createPlateAtlas } from './interior-textures.mjs';

const DOOR_HEIGHT = 2.1;
const FRAME = 0.07;
const OPEN_ANGLE = THREE.MathUtils.degToRad(176); // folded flat against the wall, clear of the way in
const PLATE_HEIGHT = 2.32;     // centre of the plate above the door
const PLATE_W = 0.62;
const WALL_OFFSET = 0.16;      // from the wall axis to its face

const frameMaterial = new THREE.MeshStandardMaterial({ color: 0x4b5563, roughness: 0.45, metalness: 0.5, side: THREE.DoubleSide });
const leafMaterial = new THREE.MeshStandardMaterial({ color: 0x9a6b43, roughness: 0.6, side: THREE.DoubleSide });

/**
 * buildDoorways
 * -------------
 * @param {import('../../core/building.mjs').BuildingMap} buildingMap
 * @param {number} level
 * @returns {{group: THREE.Group, plates: THREE.Mesh|null}}
 */
export function buildDoorways(buildingMap, level) {
  const floor = buildingMap.getFloor(level);
  const group = new THREE.Group();
  group.name = `doorways-${level}`;
  const doorways = (floor && floor.doorways) || [];
  if (!doorways.length) return { group, plates: null };
  const base = level * buildingMap.floorHeight + 0.15;

  const frames = new Soup();
  const leaves = [];
  const plates = [];
  const nameOf = (id) => {
    const place = buildingMap.getPlace(id);
    if (!place) return null;
    return place.official || place.surveyed ? place.name : (place.code || place.name);
  };

  for (const d of doorways) {
    const ax = Math.cos(d.angle);
    const ay = Math.sin(d.angle);
    const nx = -ay;              // normal (+n side = rooms[0])
    const ny = ax;
    const half = d.width / 2;
    const a = [d.x - ax * half, d.y - ay * half];
    const b = [d.x + ax * half, d.y + ay * half];
    // Frame: two posts and the lintel
    frames.box([a[0] - ax * FRAME, a[1] - ay * FRAME], a, 0.22, base, base + DOOR_HEIGHT + FRAME);
    frames.box(b, [b[0] + ax * FRAME, b[1] + ay * FRAME], 0.22, base, base + DOOR_HEIGHT + FRAME);
    frames.box(a, b, 0.22, base + DOOR_HEIGHT, base + DOOR_HEIGHT + FRAME);

    // Leaf: hinged at `a` on the room's wall face, folded back flat against that wall
    const intoSide = d.rooms && d.rooms[0] ? 1 : d.rooms && d.rooms[1] ? -1 : 1;
    const swing = OPEN_ANGLE * intoSide;
    const dirX = ax * Math.cos(swing) + nx * Math.sin(swing);
    const dirY = ay * Math.cos(swing) + ny * Math.sin(swing);
    const leafW = d.width - 0.04;
    const hx = a[0] + nx * intoSide * (WALL_OFFSET + 0.03);
    const hy = a[1] + ny * intoSide * (WALL_OFFSET + 0.03);
    leaves.push({ x: hx + dirX * leafW / 2, y: hy + dirY * leafW / 2, angle: Math.atan2(dirY, dirX), width: leafW });

    // Plates: on the side opposite the room, naming it
    for (const [index, sign] of [[0, -1], [1, 1]]) {
      const id = d.rooms && d.rooms[index];
      const name = id && nameOf(id);
      if (!name) continue;
      plates.push({ name, x: d.x + nx * WALL_OFFSET * sign, y: d.y + ny * WALL_OFFSET * sign, faceX: nx * sign, faceY: ny * sign });
    }
  }

  const frameMesh = new THREE.Mesh(frames.geometry(), frameMaterial);
  group.add(frameMesh);

  const leafMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, DOOR_HEIGHT - 0.02, 0.045).translate(0, (DOOR_HEIGHT - 0.02) / 2, 0), leafMaterial, leaves.length);
  const matrix = new THREE.Matrix4();
  const rotation = new THREE.Quaternion();
  const axis = new THREE.Vector3(0, 1, 0);
  leaves.forEach((leaf, i) => {
    rotation.setFromAxisAngle(axis, leaf.angle); // local x along the leaf (plan angle)
    matrix.compose(new THREE.Vector3(leaf.x, base, -leaf.y), rotation, new THREE.Vector3(leaf.width, 1, 1));
    leafMesh.setMatrixAt(i, matrix);
  });
  leafMesh.instanceMatrix.needsUpdate = true;
  group.add(leafMesh);
  group.traverse((child) => { if (child.isMesh) { child.castShadow = true; child.receiveShadow = true; } });

  let plateMesh = null;
  if (plates.length) {
    const atlas = createPlateAtlas(plates.map((p) => p.name));
    const soup = new Soup();
    const h = PLATE_W / atlas.aspect;
    plates.forEach((p, i) => {
      // Quad facing (faceX, faceY): text runs to the reader's right
      const rx = -p.faceY;
      const ry = p.faceX;
      const w = PLATE_W / 2;
      const y0 = base + PLATE_HEIGHT - h / 2;
      const y1 = base + PLATE_HEIGHT + h / 2;
      const normal = [p.faceX, 0, -p.faceY];
      soup.quad(
        [p.x - rx * w, y0, -(p.y - ry * w)], [p.x + rx * w, y0, -(p.y + ry * w)],
        [p.x + rx * w, y1, -(p.y + ry * w)], [p.x - rx * w, y1, -(p.y - ry * w)],
        [normal, normal], atlas.uv(i)
      );
    });
    plateMesh = new THREE.Mesh(soup.geometry(), new THREE.MeshBasicMaterial({ map: atlas.texture, toneMapped: false, side: THREE.FrontSide }));
    plateMesh.name = 'door-plates';
    group.add(plateMesh);
  }
  return { group, plates: plateMesh };
}

