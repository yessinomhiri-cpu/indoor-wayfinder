/**
 * ==========================================================================
 * Module       : guidance/phone-pose.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-10
 * Modified     : 2026-12-25
 * Version      : 5.1.0 (the height on the stairs, and a floor that does not flicker on a landing; prediction holds during pose gaps: no judder)
 * Description  : From the phone's WebXR pose (metres in its AR space) to a
 *                position on the building's plan, for the PC's 3D view.
 *                Calibration: the user stands at the start place (known on
 *                the plan) and taps « Je suis au départ »; the phone's
 *                compass heading then (or, without a compass, the route's
 *                first direction the user was asked to face) gives the turn
 *                between the AR space and the plan. After that every step and
 *                turn of the phone moves the walker on the plan; the floor
 *                follows the height change (± one floor every 3.6 m).
 *                « Recaler » re-aligns the heading on the route without
 *                moving the walker. Plan: x east, y north; AR space: x right,
 *                y up, −z ahead at the start. Pure maths, tested in Node.
 * ==========================================================================
 */

const DEG = Math.PI / 180;

/** Heading (degrees, clockwise) of an orientation quaternion in its AR space. */
export function headingOfQuaternion([x, y, z, w]) {
  const fx = -2 * (x * z + w * y);
  const fz = -(1 - 2 * (x * x + y * y));
  return ((Math.atan2(fx, -fz) / DEG) + 360) % 360;
}

/** Pitch (radians, positive = looking up) of an orientation quaternion. */
export function pitchOfQuaternion([x, y, z, w]) {
  return Math.asin(Math.max(-1, Math.min(1, 2 * (w * x - y * z))));
}

/** Rotates the AR ground vector (x, −z) clockwise by `degrees` onto the plan. */
function toPlan(dx, dz, degrees) {
  const a = degrees * DEG;
  const X = dx;
  const Y = -dz;
  return [X * Math.cos(a) + Y * Math.sin(a), -X * Math.sin(a) + Y * Math.cos(a)];
}

/** A climbing walker changes floor this far (m) past half-way: a landing lies exactly half-way. */
export const FLOOR_MARGIN = 0.25;

/**
 * The floor of a walker at `height` (level × floorHeight on a floor), who
 * was on `level`: no flicker between two floors on a landing.
 */
export function floorOf(height, level, floorHeight) {
  return Math.abs(height - level * floorHeight) > floorHeight / 2 + FLOOR_MARGIN ? Math.round(height / floorHeight) : level;
}

export class PhoneCalibration {
  /**
   * @param {Object} start – { x, y, level } on the plan, and `height` when
   *        the place is on a staircase (level × floorHeight otherwise).
   * @param {number} floorHeight – metres between floors.
   */
  constructor(start, floorHeight) {
    this.start = { ...start, height: Number.isFinite(start.height) ? start.height : start.level * floorHeight };
    this.floorHeight = floorHeight;
    this.level = start.level; // the floor of the last pose
    this.ready = false;
  }

  /**
   * calibrate
   * ---------
   * @param {{p: number[], q: number[]}} pose – Phone pose at the start place.
   * @param {number|null} compassHeading – True-north heading of the phone (deg), or null.
   * @param {number} fallbackBearing – Bearing the user was asked to face (deg).
   */
  calibrate(pose, compassHeading, fallbackBearing = 0) {
    this.origin = [...pose.p];
    const heading = typeof compassHeading === 'number' && Number.isFinite(compassHeading) ? compassHeading : fallbackBearing;
    this.offset = heading - headingOfQuaternion(pose.q);
    this.source = heading === compassHeading ? 'boussole' : 'direction du trajet';
    this.ready = true;
  }

  /**
   * Re-aligns the heading on `bearing` (the direction the user faces now),
   * keeping the walker where it is on the plan.
   */
  align(pose, bearing) {
    if (!this.ready) return;
    const here = this.toBuilding(pose);
    this.start = { x: here.x, y: here.y, level: here.level, height: here.height };
    this.origin = [...pose.p];
    this.offset = bearing - headingOfQuaternion(pose.q);
    this.source = 'recalé sur le trajet';
  }

  /**
   * toArGround (v4.6.0)
   * -------------------
   * The inverse of toBuilding on the ground: a plan point → the phone's AR
   * ground frame [x, −z] (so the phone draws the route where it is).
   * @returns {number[]} [x, y] with y = −z of the AR space.
   */
  toArGround(x, y) {
    const a = this.offset * DEG;
    const px = x - this.start.x;
    const py = y - this.start.y;
    // toPlan rotated (dx, −dz) clockwise by the offset: rotate back
    const X = px * Math.cos(a) - py * Math.sin(a);
    const Y = px * Math.sin(a) + py * Math.cos(a);
    return [this.origin[0] + X, -this.origin[2] + Y];
  }

  /**
   * @param {{p: number[], q: number[]}} pose
   * @returns {{x: number, y: number, level: number, height: number, bearing: number, yaw: number, pitch: number}}
   *          `height`: level × floorHeight on a floor, in between on the stairs.
   */
  toBuilding(pose) {
    const [dx, dy, dz] = [pose.p[0] - this.origin[0], pose.p[1] - this.origin[1], pose.p[2] - this.origin[2]];
    const [px, py] = toPlan(dx, dz, this.offset);
    const bearing = (((headingOfQuaternion(pose.q) + this.offset) % 360) + 360) % 360;
    const height = this.start.height + dy;
    this.level = floorOf(height, this.level, this.floorHeight);
    return {
      x: this.start.x + px,
      y: this.start.y + py,
      level: this.level,
      height,
      bearing,
      yaw: -bearing * DEG,        // the walk camera's yaw (0 = north, turning left is positive)
      pitch: pitchOfQuaternion(pose.q)
    };
  }
}

/**
 * MotionPredictor
 * ---------------
 * The phone's poses reach the PC ~15 times a second, each already some tens
 * of milliseconds old. Drawing the last one as is leaves the 3D walker about
 * 0.3 m behind a walking user (measured). The predictor estimates the
 * phone's speed and turn rate from the poses' own timestamps (phone clock)
 * and draws the walker where the phone is now: last pose + speed × (time
 * since it arrived + network delay). It never predicts more than maxLead ahead.
 */
export class MotionPredictor {
  /**
   * @param {Object} [options]
   * @param {number} [options.networkLead] – Seconds the poses are assumed old on arrival.
   * @param {number} [options.maxLead] – Seconds of prediction at most.
   * @param {number} [options.smoothing] – Weight of a new speed sample (0–1).
   */
  constructor({ networkLead = 0.08, maxLead = 0.3, smoothing = 0.6 } = {}) {
    this.networkLead = networkLead;
    this.maxLead = maxLead;
    this.smoothing = smoothing;
    this.reset();
  }

  reset() {
    this.last = null;
    this.vx = 0;
    this.vy = 0;
    this.vyaw = 0;
  }

  /**
   * @param {{x: number, y: number, level: number, yaw: number}} sample – Pose on the plan.
   * @param {number|undefined} phoneMs – Timestamp of the pose on the phone (ms), if sent.
   * @param {number} nowMs – Arrival time on the PC (ms).
   */
  push(sample, phoneMs, nowMs) {
    const previous = this.last;
    const stamp = Number.isFinite(phoneMs) ? phoneMs : nowMs;
    if (previous && sample.level === previous.sample.level) {
      const dt = (stamp - previous.stamp) / 1000;
      if (dt > 0.015 && dt < 0.5) {
        const clamp = (v, max) => Math.max(-max, Math.min(max, v));
        const vx = clamp((sample.x - previous.sample.x) / dt, 3);
        const vy = clamp((sample.y - previous.sample.y) / dt, 3);
        // Slowing down is taken at once (no overshoot when the user stops), speeding up smoothly
        const k = Math.hypot(vx, vy) < Math.hypot(this.vx, this.vy) ? 0.9 : this.smoothing;
        this.vx += (vx - this.vx) * k;
        this.vy += (vy - this.vy) * k;
        const turn = Math.atan2(Math.sin(sample.yaw - previous.sample.yaw), Math.cos(sample.yaw - previous.sample.yaw));
        this.vyaw += (clamp(turn / dt, 6) - this.vyaw) * (Math.abs(turn / dt) < Math.abs(this.vyaw) ? 0.9 : this.smoothing);
      }
    } else {
      this.vx = 0;
      this.vy = 0;
      this.vyaw = 0;
    }
    this.last = { sample, stamp, arrived: nowMs };
  }

  /** @returns {Object|null} The pose expected now (same fields as the samples). */
  predict(nowMs) {
    if (!this.last) return null;
    const since = (nowMs - this.last.arrived) / 1000;
    // A pause in the poses (Wi-Fi hiccup, phone busy): the prediction goes at
    // most maxLead ahead and holds there — snapping back to the last pose and
    // jumping forward at the next one made the walker judder (measured: a
    // 21.7 m walk drawn as 38.6 m of back-and-forth).
    const lead = Math.min(this.maxLead, since + this.networkLead);
    const s = this.last.sample;
    return { ...s, x: s.x + this.vx * lead, y: s.y + this.vy * lead, yaw: s.yaw + this.vyaw * lead };
  }
}

/** Rate (1/s) at which the walker eases toward the predicted pose (smooths the 15 Hz steps). */
export const FOLLOW_RATE = 20;
