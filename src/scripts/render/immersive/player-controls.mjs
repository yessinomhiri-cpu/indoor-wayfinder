/**
 * ==========================================================================
 * Module       : render/immersive/player-controls.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-11-28
 * Modified     : 2026-11-28
 * Version      : 4.0.0
 * Description  : Input of the first-person walk, like a game:
 *                  keyboard  Z/W ↑ forward, S ↓ back, Q/A ← left, D → right
 *                            (AZERTY and QWERTY), Shift to run, E / Entrée to
 *                            take the stairs or lift in front of you
 *                  mouse     click the view to capture the mouse (pointer
 *                            lock) and look around; Échap releases it;
 *                            without capture, drag to look
 *                  touch     joystick on the left half to walk, drag on the
 *                            right half to look
 *                The walk reads the state each frame (move, look, run).
 * ==========================================================================
 */

const KEYS = {
  forward: ['KeyW', 'KeyZ', 'ArrowUp'],          // physical codes: Z on AZERTY is KeyW
  back: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'KeyQ', 'ArrowLeft'],           // Q on AZERTY is KeyA
  right: ['KeyD', 'ArrowRight'],
  run: ['ShiftLeft', 'ShiftRight'],
  use: ['KeyE', 'Enter', 'NumpadEnter']
};
const MOUSE_SENSITIVITY = 0.0022;
const DRAG_SENSITIVITY = 0.005;
const TOUCH_LOOK = 0.006;
const JOYSTICK_RADIUS = 56;

export class PlayerControls {
  /**
   * @param {HTMLElement} surface – Element receiving pointer input (the canvas).
   * @param {Object} [options]
   * @param {HTMLElement} [options.joystick] – Joystick base (touch).
   * @param {Function} [options.onUse] – E / Entrée pressed.
   * @param {Function} [options.onLockChange] – (locked) pointer lock changed.
   */
  constructor(surface, { joystick = null, onUse = () => {}, onLockChange = () => {} } = {}) {
    this.surface = surface;
    this.joystick = joystick;
    this.knob = joystick ? joystick.querySelector('.walk-joystick-knob') : null;
    this.onUse = onUse;
    this.onLockChange = onLockChange;
    this.enabled = false;
    this.pressed = new Set();
    this.look = { x: 0, y: 0 };            // accumulated look deltas (rad), consumed each frame
    this.stick = { x: 0, y: 0, id: null, ox: 0, oy: 0 };
    this.drag = null;
    this.touches = new Map();
    this.#bind();
  }

  enable() {
    this.enabled = true;
  }

  disable() {
    this.enabled = false;
    this.pressed.clear();
    this.stick = { x: 0, y: 0, id: null, ox: 0, oy: 0 };
    this.#drawKnob();
    if (document.pointerLockElement === this.surface) document.exitPointerLock?.();
  }

  get locked() {
    return document.pointerLockElement === this.surface;
  }

  /** @returns {{forward:number, strafe:number, run:boolean}} −1…1 each axis. */
  get move() {
    const has = (list) => list.some((code) => this.pressed.has(code));
    let forward = (has(KEYS.forward) ? 1 : 0) - (has(KEYS.back) ? 1 : 0);
    let strafe = (has(KEYS.right) ? 1 : 0) - (has(KEYS.left) ? 1 : 0);
    if (this.stick.id !== null) {
      forward = -this.stick.y;
      strafe = this.stick.x;
    }
    return { forward, strafe, run: has(KEYS.run) };
  }

  /** Look deltas since the last frame (radians), then reset. */
  consumeLook() {
    const delta = { ...this.look };
    this.look.x = 0;
    this.look.y = 0;
    return delta;
  }

  // ---------------------------------------------------------------- events

  #bind() {
    window.addEventListener('keydown', (event) => {
      if (!this.enabled || event.target.closest?.('input, textarea, select')) return;
      if (Object.values(KEYS).flat().includes(event.code)) event.preventDefault();
      if (KEYS.use.includes(event.code) && !event.repeat) this.onUse();
      this.pressed.add(event.code);
    });
    window.addEventListener('keyup', (event) => this.pressed.delete(event.code));
    window.addEventListener('blur', () => this.pressed.clear());

    // Mouse: pointer lock on click (desktop), drag as a fallback
    this.surface.addEventListener('click', () => {
      if (!this.enabled || this.locked || matchMedia('(pointer: coarse)').matches) return;
      this.surface.requestPointerLock?.()?.catch?.(() => {});
    });
    document.addEventListener('pointerlockchange', () => this.onLockChange(this.locked));
    document.addEventListener('mousemove', (event) => {
      if (!this.enabled || !this.locked) return;
      this.look.x += event.movementX * MOUSE_SENSITIVITY;
      this.look.y += event.movementY * MOUSE_SENSITIVITY;
    });
    this.surface.addEventListener('pointerdown', (event) => {
      if (!this.enabled || this.locked) return;
      if (event.pointerType === 'touch') return this.#touchStart(event);
      this.drag = { x: event.clientX, y: event.clientY };
    });
    window.addEventListener('pointermove', (event) => {
      if (!this.enabled) return;
      if (event.pointerType === 'touch') return this.#touchMove(event);
      if (!this.drag || this.locked) return;
      this.look.x += (event.clientX - this.drag.x) * DRAG_SENSITIVITY;
      this.look.y += (event.clientY - this.drag.y) * DRAG_SENSITIVITY;
      this.drag = { x: event.clientX, y: event.clientY };
    });
    const end = (event) => {
      if (event.pointerType === 'touch') return this.#touchEnd(event);
      this.drag = null;
    };
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  }

  /** Left half: joystick; right half: look. */
  #touchStart(event) {
    const rect = this.surface.getBoundingClientRect();
    const left = event.clientX - rect.left < rect.width / 2;
    if (left && this.stick.id === null) {
      this.stick = { x: 0, y: 0, id: event.pointerId, ox: event.clientX, oy: event.clientY };
      if (this.joystick) {
        this.joystick.style.left = `${event.clientX - rect.left}px`;
        this.joystick.style.top = `${event.clientY - rect.top}px`;
        this.joystick.classList.add('is-active');
      }
    } else {
      this.touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
    }
  }

  #touchMove(event) {
    if (event.pointerId === this.stick.id) {
      let dx = event.clientX - this.stick.ox;
      let dy = event.clientY - this.stick.oy;
      const length = Math.hypot(dx, dy);
      if (length > JOYSTICK_RADIUS) { dx *= JOYSTICK_RADIUS / length; dy *= JOYSTICK_RADIUS / length; }
      this.stick.x = dx / JOYSTICK_RADIUS;
      this.stick.y = dy / JOYSTICK_RADIUS;
      this.#drawKnob(dx, dy);
      return;
    }
    const last = this.touches.get(event.pointerId);
    if (!last) return;
    this.look.x += (event.clientX - last.x) * TOUCH_LOOK;
    this.look.y += (event.clientY - last.y) * TOUCH_LOOK;
    this.touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
  }

  #touchEnd(event) {
    if (event.pointerId === this.stick.id) {
      this.stick = { x: 0, y: 0, id: null, ox: 0, oy: 0 };
      if (this.joystick) {
        this.joystick.classList.remove('is-active');
        this.joystick.style.left = '';
        this.joystick.style.top = ''; // back to its resting place (CSS)
      }
      this.#drawKnob();
    }
    this.touches.delete(event.pointerId);
  }

  #drawKnob(dx = 0, dy = 0) {
    if (this.knob) this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
  }
}
