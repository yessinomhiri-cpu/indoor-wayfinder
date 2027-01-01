/**
 * ==========================================================================
 * Module       : core/commands.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-13
 * Modified     : 2027-01-02
 * Version      : 5.1.1 (EvacuateCommand: the way out, one step to undo)
 * Description  : Command pattern of the specification. Every choice of the
 *                user that changes the trip is an object with execute() and
 *                undo(): choosing a destination, setting the start (QR code,
 *                door plaque, list, tap on the plan, QR checkpoint scanned on
 *                the linked phone), switching to the route without stairs,
 *                clearing the route, the evacuation. A CommandHistory
 *                (the invoker) keeps them, so « ↶ Annuler » / « ↷ Rétablir »
 *                (and Ctrl+Z / Ctrl+Y) walk back and forth through the
 *                choices. Navigation commands undo by restoring the
 *                NavigationService snapshot taken before them, so an undo
 *                always gives back exactly the previous trip.
 *                Actions that cannot be undone (start the guidance, rescan)
 *                are ActionCommands: run through the same invoker, never
 *                recorded. No DOM: tested in Node.
 * ==========================================================================
 */

import { Observable } from './observable.mjs';

/** Number of choices kept for « Annuler ». */
export const HISTORY_LIMIT = 30;

/** Type of the change sent to the observers of a CommandHistory. */
export const HISTORY_CHANGE = Object.freeze({
  EXECUTE: 'execute', UNDO: 'undo', REDO: 'redo', ACTION: 'action', CLEAR: 'clear'
});

// ===========================================================================
// Commands
// ===========================================================================

/**
 * Command (abstract)
 * ------------------
 * execute() returns false when nothing changed: such a command is not
 * recorded (choosing the destination already chosen is not a step).
 */
export class Command {
  /** @param {string} label – Shown in « Annuler : … ». */
  constructor(label) {
    this.label = label;
  }

  /** @returns {boolean} True when something changed. */
  execute() {
    throw new Error(`${this.constructor.name}.execute() must be overridden`);
  }

  undo() {
    throw new Error(`${this.constructor.name}.undo() must be overridden`);
  }

  /** Runs again after an undo (default: execute()). */
  redo() {
    return this.execute();
  }

  /** @returns {boolean} False for actions kept out of the history. */
  get undoable() {
    return true;
  }
}

/**
 * NavigationCommand (abstract)
 * ----------------------------
 * A change of the NavigationService (the receiver). The snapshots taken
 * before and after make undo and redo exact; only the part of the trip the
 * command changes is put back (`fields`), so a later move of the user
 * (AR tracking, GPS) is not undone with an older choice.
 */
export class NavigationCommand extends Command {
  /**
   * @param {import('../app/navigation-service.mjs').NavigationService} navigation
   * @param {string} label
   * @param {string[]} fields – Snapshot parts this command changes:
   *        'position', 'destinationId', 'strategyId'.
   */
  constructor(navigation, label, fields) {
    super(label);
    this.navigation = navigation;
    this.fields = fields;
    this.before = null;
    this.after = null;
  }

  /** The change itself. @returns {boolean} False when it could not be done. */
  apply() {
    throw new Error(`${this.constructor.name}.apply() must be overridden`);
  }

  execute() {
    this.before = this.navigation.snapshot();
    const done = this.apply();
    this.after = this.navigation.snapshot();
    return done !== false && !sameState(this.before, this.after);
  }

  undo() {
    this.navigation.restore(this.before, { fields: this.fields });
  }

  redo() {
    this.navigation.restore(this.after, { fields: this.fields });
    return true;
  }
}

/**
 * sameState
 * ---------
 * @returns {boolean} True when two navigation snapshots hold the same
 *          position (where it came from aside), destination and strategy.
 */
export function sameState(a, b) {
  if (!a || !b) return a === b;
  const p = a.position;
  const q = b.position;
  const samePosition = p === q || Boolean(p && q &&
    p.level === q.level && p.x === q.x && p.y === q.y && p.placeId === q.placeId && p.name === q.name);
  return samePosition && a.destinationId === b.destinationId && a.strategyId === b.strategyId;
}

/** Name of a place for the labels (falls back to its id). */
function placeName(navigation, placeId) {
  const place = navigation.buildingMap && navigation.buildingMap.getPlace(placeId);
  return place ? place.name : String(placeId);
}

/**
 * SelectDestinationCommand
 * ------------------------
 * « Où allez-vous ? »: the destination chosen in the list or by a link.
 */
export class SelectDestinationCommand extends NavigationCommand {
  /**
   * @param {NavigationService} navigation
   * @param {string} placeId
   * @param {Object} [options]
   * @param {string|null} [options.strategyId] – Strategy to go back to with
   *        it (an ordinary trip chosen after an evacuation): one step of the
   *        history.
   */
  constructor(navigation, placeId, { strategyId = null } = {}) {
    super(navigation, `Destination : ${placeName(navigation, placeId)}`, strategyId ? ['destinationId', 'strategyId'] : ['destinationId']);
    this.placeId = placeId;
    this.strategyId = strategyId;
  }

  apply() {
    const chosen = Boolean(this.navigation.selectDestination(this.placeId));
    const changed = this.strategyId ? this.navigation.setStrategy(this.strategyId) : false;
    return chosen || changed;
  }
}

/**
 * SetStartCommand
 * ---------------
 * The start: a place (QR code, door plaque, list) or a point of the plan.
 */
export class SetStartCommand extends NavigationCommand {
  /**
   * @param {NavigationService} navigation
   * @param {string|Object} target – Place id, or {level, x, y, name}.
   * @param {string} [source='manual'] – qr, plaque, manual, map…
   */
  constructor(navigation, target, source = 'manual') {
    const name = typeof target === 'string' ? placeName(navigation, target) : (target && target.name) || 'point du plan';
    super(navigation, `Départ : ${name}`, ['position']);
    this.target = target;
    this.source = source;
  }

  apply() {
    if (typeof this.target === 'string') return Boolean(this.navigation.setPlace(this.target, this.source));
    this.navigation.setPosition({ ...this.target, source: this.source });
    return true;
  }
}

/**
 * ChangeStrategyCommand
 * ---------------------
 * « Sans escaliers (ascenseurs) » on or off.
 */
export class ChangeStrategyCommand extends NavigationCommand {
  /**
   * @param {NavigationService} navigation
   * @param {string} strategyId – STRATEGY value of the navigation service.
   * @param {string} [label] – Name of the strategy.
   */
  constructor(navigation, strategyId, label = strategyId) {
    super(navigation, `Itinéraire : ${label}`, ['strategyId']);
    this.strategyId = strategyId;
  }

  apply() {
    return this.navigation.setStrategy(this.strategyId);
  }
}

/**
 * CancelRouteCommand
 * ------------------
 * The destination is cleared (the start is kept).
 */
export class CancelRouteCommand extends NavigationCommand {
  /**
   * @param {NavigationService} navigation
   * @param {Object} [options]
   * @param {string|null} [options.strategyId] – Strategy to go back to (end
   *        of an evacuation).
   */
  constructor(navigation, { strategyId = null } = {}) {
    super(navigation, 'Itinéraire effacé', strategyId ? ['destinationId', 'strategyId'] : ['destinationId']);
    this.strategyId = strategyId;
  }

  apply() {
    const cleared = this.navigation.clearDestination();
    const changed = this.strategyId ? this.navigation.setStrategy(this.strategyId) : false;
    return cleared || changed;
  }
}

/**
 * EvacuateCommand
 * ---------------
 * « Sortie de secours » on the linked phone: the nearest exit becomes the
 * destination with the evacuation strategy (stairs only), from where the
 * user is now. Start, destination and strategy change together (one route
 * computed, one step of the history): « Annuler » gives back the trip of
 * before once the alert is over.
 */
export class EvacuateCommand extends NavigationCommand {
  /**
   * @param {import('../app/navigation-service.mjs').NavigationService} navigation
   * @param {Object} options
   * @param {{id:string, name:string}} options.exit – Chosen by Router.findNearest.
   * @param {string} options.strategyId – The evacuation strategy id.
   * @param {Object|null} [options.from] – Where the user is now ({level, x, y,
   *        name, placeId}), or null to keep the start.
   * @param {string} [options.source='ar'] – How that position is known.
   */
  constructor(navigation, { exit, strategyId, from = null, source = 'ar' }) {
    super(navigation, `Évacuation : ${exit.name}`, from ? ['position', 'destinationId', 'strategyId'] : ['destinationId', 'strategyId']);
    this.exit = exit;
    this.strategyId = strategyId;
    this.from = from;
    this.source = source;
  }

  apply() {
    const navigation = this.navigation;
    const now = navigation.snapshot();
    navigation.restore({
      position: this.from ? { ...this.from, source: this.source } : now.position,
      destinationId: this.exit.id,
      strategyId: this.strategyId
    }, { fields: this.fields });
    return navigation.destinationId === this.exit.id;
  }
}

/**
 * ActionCommand
 * -------------
 * An action that cannot be undone (start the guidance, rescan, recompute).
 * It runs synchronously: the AR session request must stay inside the tap.
 */
export class ActionCommand extends Command {
  /**
   * @param {string} label
   * @param {Function} action – Called by execute().
   */
  constructor(label, action) {
    super(label);
    if (typeof action !== 'function') throw new TypeError('ActionCommand: action must be a function');
    this.action = action;
  }

  get undoable() {
    return false;
  }

  execute() {
    this.action();
    return true;
  }

  undo() {
    // Nothing to undo: actions are never recorded
  }
}

// ===========================================================================
// Invoker
// ===========================================================================

/**
 * CommandHistory
 * --------------
 * Runs the commands and keeps the undoable ones. Observer subject:
 * subscribe(({type, command, history}) => …) after every change, so the
 * « Annuler » / « Rétablir » buttons follow.
 */
export class CommandHistory extends Observable {
  /**
   * @param {Object} [options]
   * @param {number} [options.limit=HISTORY_LIMIT] – Oldest commands dropped beyond it.
   */
  constructor({ limit = HISTORY_LIMIT } = {}) {
    super('history');
    this.limit = Math.max(1, limit);
  }

  /** @type {Command[]} */
  #done = [];
  /** @type {Command[]} */
  #undone = [];

  /** @returns {boolean} */
  get canUndo() { return this.#done.length > 0; }

  /** @returns {boolean} */
  get canRedo() { return this.#undone.length > 0; }

  /** @returns {string|null} Label of the command « Annuler » would undo. */
  get undoLabel() { return this.canUndo ? this.#done[this.#done.length - 1].label : null; }

  /** @returns {string|null} Label of the command « Rétablir » would redo. */
  get redoLabel() { return this.canRedo ? this.#undone[this.#undone.length - 1].label : null; }

  /** @returns {number} Number of commands that can be undone. */
  get size() { return this.#done.length; }

  /** @returns {string[]} Labels, oldest first (diagnostic). */
  get labels() { return this.#done.map((command) => command.label); }

  /**
   * execute
   * -------
   * Runs a command; an undoable one that changed something is recorded and
   * the « Rétablir » list is emptied (a new branch starts).
   *
   * @param {Command} command
   * @returns {boolean} What command.execute() returned.
   */
  execute(command) {
    if (!(command instanceof Command)) throw new TypeError('CommandHistory.execute: a Command is required');
    const changed = command.execute();
    if (!command.undoable) {
      this.notify({ type: HISTORY_CHANGE.ACTION, command, history: this });
      return changed;
    }
    if (changed === false) return false;
    this.#done.push(command);
    if (this.#done.length > this.limit) this.#done.splice(0, this.#done.length - this.limit);
    this.#undone.length = 0;
    this.notify({ type: HISTORY_CHANGE.EXECUTE, command, history: this });
    return changed;
  }

  /**
   * undo
   * ----
   * @returns {Command|null} The command undone, or null when there is none.
   */
  undo() {
    const command = this.#done.pop();
    if (!command) return null;
    this.#guard(() => command.undo());
    this.#undone.push(command);
    this.notify({ type: HISTORY_CHANGE.UNDO, command, history: this });
    return command;
  }

  /**
   * redo
   * ----
   * @returns {Command|null} The command run again, or null when there is none.
   */
  redo() {
    const command = this.#undone.pop();
    if (!command) return null;
    this.#guard(() => command.redo());
    this.#done.push(command);
    this.notify({ type: HISTORY_CHANGE.REDO, command, history: this });
    return command;
  }

  /** Forgets every command. */
  clear() {
    if (!this.#done.length && !this.#undone.length) return;
    this.#done.length = 0;
    this.#undone.length = 0;
    this.notify({ type: HISTORY_CHANGE.CLEAR, command: null, history: this });
  }

  /**
   * A failing undo / redo leaves an unknown state: the history is emptied
   * (it would replay on a broken state) and the error goes on.
   */
  #guard(step) {
    try {
      step();
    } catch (error) {
      this.#done.length = 0;
      this.#undone.length = 0;
      this.notify({ type: HISTORY_CHANGE.CLEAR, command: null, history: this, error });
      throw error;
    }
  }
}

// ===========================================================================
// Keyboard shortcuts
// ===========================================================================

/**
 * isEditableTarget
 * ----------------
 * @param {*} target – event.target
 * @returns {boolean} True for a text field, where Ctrl+Z undoes the typing.
 */
export function isEditableTarget(target) {
  if (!target) return false;
  if (target.isContentEditable) return true;
  const tag = String(target.tagName || '').toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

/**
 * shortcutAction
 * --------------
 * Ctrl+Z (⌘Z) → 'undo'; Ctrl+Y, Ctrl+Maj+Z (⌘⇧Z) → 'redo'; else null.
 * Nothing in a text field, nothing with Alt (AltGr on French keyboards).
 *
 * @param {{key:string, ctrlKey?:boolean, metaKey?:boolean, shiftKey?:boolean, altKey?:boolean, target?:*}} event
 * @returns {'undo'|'redo'|null}
 */
export function shortcutAction(event) {
  if (!event || !(event.ctrlKey || event.metaKey) || event.altKey) return null;
  if (isEditableTarget(event.target)) return null;
  const key = String(event.key || '').toLowerCase();
  if (key === 'z') return event.shiftKey ? 'redo' : 'undo';
  if (key === 'y' && !event.shiftKey) return 'redo';
  return null;
}
