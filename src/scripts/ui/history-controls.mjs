/**
 * ==========================================================================
 * Module       : ui/history-controls.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-13
 * Modified     : 2026-12-13
 * Version      : 5.0.0
 * Description  : « ↶ Annuler » / « ↷ Rétablir » of the top bar, observer of
 *                the CommandHistory (core/commands.mjs). Each button shows
 *                only when it can act and names the choice it would undo or
 *                redo (« Annuler : Destination : Local B2-05 »). Ctrl+Z and
 *                Ctrl+Y (Ctrl+Maj+Z, ⌘Z on a Mac) do the same, except in a
 *                text field and while the guidance, the 3D visit or a
 *                dialog is on screen.
 * ==========================================================================
 */

import { shortcutAction } from '../core/commands.mjs';

/**
 * historyButtonState
 * ------------------
 * @param {{canUndo:boolean, canRedo:boolean, undoLabel:string|null, redoLabel:string|null}} history
 * @returns {{undo:{hidden:boolean, label:string}, redo:{hidden:boolean, label:string}, groupHidden:boolean}}
 */
export function historyButtonState(history) {
  return {
    undo: { hidden: !history.canUndo, label: history.canUndo ? `Annuler : ${history.undoLabel}` : 'Annuler' },
    redo: { hidden: !history.canRedo, label: history.canRedo ? `Rétablir : ${history.redoLabel}` : 'Rétablir' },
    groupHidden: !history.canUndo && !history.canRedo
  };
}

export class HistoryControls {
  /**
   * @param {Object} options
   * @param {import('../core/commands.mjs').CommandHistory} options.history
   * @param {Object} options.elements – group, undoButton, redoButton.
   * @param {Function} [options.onDone] – ('undo'|'redo', command) after a step (toast).
   * @param {Function} [options.canUseShortcuts] – () → false while the keys belong to another screen.
   * @param {Document} [options.document=document]
   */
  constructor({ history, elements, onDone = () => {}, canUseShortcuts = () => true, document: doc = globalThis.document }) {
    this.history = history;
    this.elements = elements;
    this.onDone = onDone;
    this.canUseShortcuts = canUseShortcuts;
    this.document = doc;
    this.#bind();
    this.render();
  }

  /** Follows the history (buttons shown, labels). */
  render() {
    const state = historyButtonState(this.history);
    const { group, undoButton, redoButton } = this.elements;
    if (group) group.hidden = state.groupHidden;
    for (const [button, look, keys] of [[undoButton, state.undo, 'Ctrl+Z'], [redoButton, state.redo, 'Ctrl+Y']]) {
      if (!button) continue;
      button.hidden = look.hidden;
      button.setAttribute('aria-label', look.label);
      button.title = `${look.label} (${keys})`;
    }
  }

  /**
   * step
   * ----
   * @param {'undo'|'redo'} action
   * @returns {Object|null} The command undone / redone.
   */
  step(action) {
    const command = action === 'undo' ? this.history.undo() : this.history.redo();
    if (command) this.onDone(action, command);
    return command;
  }

  #bind() {
    const { undoButton, redoButton } = this.elements;
    if (undoButton) undoButton.addEventListener('click', () => this.step('undo'));
    if (redoButton) redoButton.addEventListener('click', () => this.step('redo'));
    this.history.subscribe(() => this.render());
    if (this.document) {
      this.document.addEventListener('keydown', (event) => {
        const action = shortcutAction(event);
        if (!action || !this.canUseShortcuts()) return;
        event.preventDefault();
        this.step(action);
      });
    }
  }
}
