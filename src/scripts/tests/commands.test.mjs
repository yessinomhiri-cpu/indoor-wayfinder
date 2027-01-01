/**
 * ==========================================================================
 * Module       : tests/commands.test.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-13
 * Modified     : 2027-01-02
 * Version      : 5.1.1
 * Description  : Node tests of the Command pattern (core/commands.mjs):
 *                the history (undo, redo, limit, actions kept out), the
 *                navigation commands on the real SUP'COM building, and the
 *                Ctrl+Z / Ctrl+Y shortcuts.
 * ==========================================================================
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Command, CommandHistory, ActionCommand, HISTORY_CHANGE, HISTORY_LIMIT,
  SelectDestinationCommand, SetStartCommand, ChangeStrategyCommand, CancelRouteCommand,
  sameState, shortcutAction, isEditableTarget
} from '../core/commands.mjs';
import { NavigationService, STRATEGY, strategyLabel } from '../app/navigation-service.mjs';
import { Router } from '../core/router.mjs';
import { loadTestBuilding } from './helpers.mjs';

/** Adds `amount` to a counter; undo takes it back. */
class AddCommand extends Command {
  constructor(counter, amount) {
    super(`+${amount}`);
    this.counter = counter;
    this.amount = amount;
  }
  execute() {
    if (this.amount === 0) return false;
    this.counter.value += this.amount;
    return true;
  }
  undo() {
    this.counter.value -= this.amount;
  }
}

// ===========================================================================
// History
// ===========================================================================

test('history: undo and redo walk back and forth; a new command drops the redo list', () => {
  const counter = { value: 0 };
  const history = new CommandHistory();
  const changes = [];
  history.subscribe(({ type }) => changes.push(type));
  assert.equal(history.canUndo, false);
  assert.equal(history.undo(), null, 'nothing to undo');
  assert.equal(history.redo(), null, 'nothing to redo');

  history.execute(new AddCommand(counter, 1));
  history.execute(new AddCommand(counter, 10));
  assert.equal(counter.value, 11);
  assert.equal(history.undoLabel, '+10');
  assert.deepEqual(history.labels, ['+1', '+10']);

  assert.equal(history.undo().label, '+10');
  assert.equal(counter.value, 1);
  assert.equal(history.canRedo, true);
  assert.equal(history.redoLabel, '+10');
  assert.equal(history.redo().label, '+10');
  assert.equal(counter.value, 11);

  history.undo();
  history.execute(new AddCommand(counter, 100));
  assert.equal(counter.value, 101);
  assert.equal(history.canRedo, false, 'a new branch');
  assert.deepEqual(changes, [HISTORY_CHANGE.EXECUTE, HISTORY_CHANGE.EXECUTE, HISTORY_CHANGE.UNDO, HISTORY_CHANGE.REDO, HISTORY_CHANGE.UNDO, HISTORY_CHANGE.EXECUTE]);
});

test('history: a command that changes nothing is not a step; the oldest go beyond the limit', () => {
  const counter = { value: 0 };
  const history = new CommandHistory({ limit: 3 });
  assert.equal(history.execute(new AddCommand(counter, 0)), false);
  assert.equal(history.size, 0);
  for (let i = 1; i <= 5; i++) history.execute(new AddCommand(counter, i));
  assert.deepEqual(history.labels, ['+3', '+4', '+5']);
  while (history.undo());
  assert.equal(counter.value, 1 + 2, 'the two oldest can no longer be undone');
  assert.equal(new CommandHistory().limit, HISTORY_LIMIT);
  assert.equal(new CommandHistory({ limit: 0 }).limit, 1);
});

test('history: actions run at once and are never recorded', () => {
  const counter = { value: 0 };
  const history = new CommandHistory();
  const changes = [];
  history.subscribe(({ type, command }) => changes.push([type, command && command.label]));
  history.execute(new AddCommand(counter, 2));
  history.undo();
  let started = 0;
  assert.equal(history.execute(new ActionCommand('Démarrer le guidage', () => started++)), true);
  assert.equal(started, 1);
  assert.equal(history.canRedo, true, 'an action does not drop the redo list');
  assert.equal(history.size, 0);
  assert.deepEqual(changes.at(-1), [HISTORY_CHANGE.ACTION, 'Démarrer le guidage']);
  assert.throws(() => new ActionCommand('rien'), TypeError);
  assert.throws(() => history.execute({ execute() {} }), TypeError, 'only commands');
});

test('history: a failing undo empties the history and the error goes on', () => {
  class Broken extends Command {
    execute() { return true; }
    undo() { throw new Error('cannot undo'); }
  }
  const history = new CommandHistory();
  const changes = [];
  history.subscribe(({ type }) => changes.push(type));
  history.execute(new AddCommand({ value: 0 }, 1));
  history.execute(new Broken('broken'));
  assert.throws(() => history.undo(), /cannot undo/);
  assert.equal(history.canUndo, false);
  assert.equal(history.canRedo, false);
  assert.equal(changes.at(-1), HISTORY_CHANGE.CLEAR);
  history.clear(); // already empty: no notification
  assert.equal(changes.filter((type) => type === HISTORY_CHANGE.CLEAR).length, 1);
});

test('abstract commands must be completed', () => {
  const bare = new Command('bare');
  assert.throws(() => bare.execute(), /must be overridden/);
  assert.throws(() => bare.undo(), /must be overridden/);
  assert.equal(bare.undoable, true);
});

// ===========================================================================
// Navigation commands on the SUP'COM building
// ===========================================================================

const buildingMap = loadTestBuilding();
const router = new Router(buildingMap);
router.useHeuristic = true;

test('navigation: start, destination and no stairs are undone one by one, then redone', () => {
  const navigation = new NavigationService({ buildingMap, router });
  const history = new CommandHistory();
  const initial = navigation.snapshot();

  history.execute(new SetStartCommand(navigation, 'ACCUEIL', 'qr'));
  history.execute(new SelectDestinationCommand(navigation, 'B2-05'));
  const shortest = navigation.describe();
  assert.equal(shortest, '98 m · ≈ 2 min · 2 changements d’étage');
  history.execute(new ChangeStrategyCommand(navigation, STRATEGY.AVOID_STAIRS, strategyLabel(STRATEGY.AVOID_STAIRS)));
  assert.deepEqual(history.labels, ['Départ : Accueil', 'Destination : Local B2-05', 'Itinéraire : Sans escaliers (ascenseurs)']);
  assert.ok(navigation.route.steps.some((step) => step.kind === 'lift'));

  assert.equal(history.undo().label, 'Itinéraire : Sans escaliers (ascenseurs)');
  assert.equal(navigation.strategyId, STRATEGY.SHORTEST);
  assert.equal(navigation.describe(), shortest);
  history.undo();
  assert.equal(navigation.destinationId, null);
  history.undo();
  assert.equal(sameState(navigation.snapshot(), initial), true, 'back to the empty trip');
  assert.equal(navigation.position, null);

  history.redo();
  history.redo();
  assert.equal(navigation.position.placeId, 'ACCUEIL');
  assert.equal(navigation.position.source, 'qr', 'redo restores the source too');
  assert.equal(navigation.describe(), shortest);
  history.redo();
  assert.equal(navigation.strategyId, STRATEGY.AVOID_STAIRS);
  assert.equal(history.canRedo, false);
});

test('navigation: the same choice twice is one step; an unknown place is none', () => {
  const navigation = new NavigationService({ buildingMap, router });
  const history = new CommandHistory();
  history.execute(new SelectDestinationCommand(navigation, 'ACCUEIL'));
  assert.equal(history.execute(new SelectDestinationCommand(navigation, 'ACCUEIL')), false);
  assert.equal(history.execute(new SelectDestinationCommand(navigation, 'NOWHERE')), false);
  assert.equal(history.execute(new ChangeStrategyCommand(navigation, STRATEGY.SHORTEST)), false);
  assert.equal(history.size, 1);
});

test('navigation: a point of the plan as start, then clearing the route, both undone', () => {
  const navigation = new NavigationService({ buildingMap, router });
  const history = new CommandHistory();
  const accueil = buildingMap.getPlace('ACCUEIL');
  const point = { level: 0, x: accueil.x, y: accueil.y, name: 'Point du plan (RDC)' };
  history.execute(new SetStartCommand(navigation, point, 'map'));
  assert.equal(history.undoLabel, 'Départ : Point du plan (RDC)');
  assert.equal(navigation.position.source, 'map');
  history.execute(new SelectDestinationCommand(navigation, 'B2-05'));
  history.execute(new CancelRouteCommand(navigation));
  assert.equal(navigation.destinationId, null);
  assert.equal(history.execute(new CancelRouteCommand(navigation)), false, 'nothing left to clear');
  history.undo();
  assert.equal(navigation.destinationId, 'B2-05');
  assert.equal(navigation.hasRoute, true);
});

test('navigation: undoing a destination keeps the position the AR tracking gave since', () => {
  const navigation = new NavigationService({ buildingMap, router });
  const history = new CommandHistory();
  history.execute(new SetStartCommand(navigation, 'ACCUEIL', 'qr'));
  history.execute(new SelectDestinationCommand(navigation, 'B2-05'));
  const accueil = buildingMap.getPlace('ACCUEIL');
  // End of an AR session: the tracked position, not a choice (no command)
  navigation.setPosition({ level: 0, x: accueil.x + 2, y: accueil.y + 3, name: 'Position AR', source: 'ar' });
  history.undo();
  assert.equal(navigation.destinationId, null, 'the destination is undone');
  assert.equal(navigation.position.name, 'Position AR', 'the tracked position stays');
  history.undo();
  assert.equal(navigation.position, null, 'then the start itself');
  history.redo();
  assert.equal(navigation.position.placeId, 'ACCUEIL');
});

test('sameState compares position, destination and strategy', () => {
  const position = { level: 0, x: 1, y: 2, placeId: 'A', name: 'A', source: 'qr' };
  const a = { position, destinationId: 'B', strategyId: 'shortest' };
  assert.equal(sameState(a, { ...a, position: { ...position, source: 'manual' } }), true, 'the source alone is no change');
  assert.equal(sameState(a, { ...a, destinationId: 'C' }), false);
  assert.equal(sameState(a, { ...a, position: null }), false);
  assert.equal(sameState(a, { ...a, strategyId: 'avoid-stairs' }), false);
  assert.equal(sameState(null, null), true);
});

// ===========================================================================
// Keyboard
// ===========================================================================

test('shortcuts: Ctrl+Z undo, Ctrl+Y and Ctrl+Shift+Z redo, never in a text field', () => {
  const page = { tagName: 'BODY' };
  assert.equal(shortcutAction({ key: 'z', ctrlKey: true, target: page }), 'undo');
  assert.equal(shortcutAction({ key: 'Z', metaKey: true, target: page }), 'undo', '⌘Z on a Mac');
  assert.equal(shortcutAction({ key: 'y', ctrlKey: true, target: page }), 'redo');
  assert.equal(shortcutAction({ key: 'Z', ctrlKey: true, shiftKey: true, target: page }), 'redo');
  assert.equal(shortcutAction({ key: 'z', target: page }), null, 'Z alone walks in the 3D visit');
  assert.equal(shortcutAction({ key: 'z', ctrlKey: true, altKey: true, target: page }), null, 'AltGr');
  assert.equal(shortcutAction({ key: 'y', ctrlKey: true, shiftKey: true, target: page }), null);
  assert.equal(shortcutAction({ key: 'z', ctrlKey: true, target: { tagName: 'input' } }), null, 'typing undo stays native');
  assert.equal(shortcutAction(null), null);
  assert.equal(isEditableTarget({ tagName: 'TEXTAREA' }), true);
  assert.equal(isEditableTarget({ tagName: 'SELECT' }), true);
  assert.equal(isEditableTarget({ tagName: 'DIV', isContentEditable: true }), true);
  assert.equal(isEditableTarget({ tagName: 'BUTTON' }), false);
  assert.equal(isEditableTarget(null), false);
});

test('navigation: another destination, or none, ends an evacuation in one step, undone in one', () => {
  for (const command of [
    (navigation) => new SelectDestinationCommand(navigation, 'B2-05', { strategyId: STRATEGY.SHORTEST }),
    (navigation) => new CancelRouteCommand(navigation, { strategyId: STRATEGY.SHORTEST })
  ]) {
    const navigation = new NavigationService({ buildingMap, router });
    const history = new CommandHistory();
    history.execute(new SetStartCommand(navigation, 'A2-05', 'qr'));
    navigation.selectDestination('ACCUEIL');
    navigation.setStrategy(STRATEGY.EVACUATION);
    assert.equal(history.execute(command(navigation)), true);
    assert.equal(navigation.strategyId, STRATEGY.SHORTEST);
    history.undo();
    assert.equal(navigation.strategyId, STRATEGY.EVACUATION);
    assert.equal(navigation.destinationId, 'ACCUEIL');
    history.redo();
    assert.equal(navigation.strategyId, STRATEGY.SHORTEST);
  }
});
