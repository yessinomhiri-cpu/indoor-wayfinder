/**
 * ==========================================================================
 * Module       : core/survey-store.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-11-12
 * Modified     : 2026-12-13
 * Version      : 5.0.0 (Observer base class, storage injected for the Node tests; survey mode)
 * Description  : On-site survey store. The SUP'COM CAD plans give the walls,
 *                doors and rooms but not the room names, and a few doorways
 *                are missing. While walking the building, the team names
 *                rooms and records missing passages; entries are kept in
 *                localStorage and exported in the assets/campus/
 *                corrections.json format consumed by scripts/build-campus.mjs
 *                (Command pattern: each edit is an undoable entry;
 *                Observer pattern: subscribe(() => …) after every change).
 * ==========================================================================
 */

import { Observable } from './observable.mjs';

const STORAGE_KEY = 'indoor-wayfinder.survey.v1';

export { STORAGE_KEY as SURVEY_STORAGE_KEY };

/** localStorage, or null where the browser refuses it (private mode, sandboxed frame). */
function browserStorage() {
  try {
    return globalThis.localStorage || null;
  } catch {
    return null;
  }
}

export class SurveyStore extends Observable {
  /**
   * @param {Object} [options]
   * @param {Storage|null} [options.storage] – Where the entries are kept
   *        (localStorage in the browser, a stand-in in the Node tests).
   */
  constructor({ storage = browserStorage() } = {}) {
    super('survey');
    this.storage = storage || null;
    this.names = {};
    this.passages = [];
    this.history = [];
    this.#load();
  }

  /** @returns {number} Number of surveyed entries. */
  get count() {
    return Object.keys(this.names).length + this.passages.length;
  }

  /**
   * nameRoom
   * --------
   * @param {string} code – Room code (e.g. A1-07) or place id.
   * @param {string} name – Name read on the door plate.
   */
  nameRoom(code, name) {
    const trimmed = (name || '').trim();
    const previous = this.names[code];
    if (trimmed) this.names[code] = trimmed;
    else delete this.names[code];
    this.history.push({ undo: () => { if (previous) this.names[code] = previous; else delete this.names[code]; } });
    this.#save();
  }

  /**
   * addPassage
   * ----------
   * @param {{level:number, from:[number,number], to:[number,number], width?:number, note?:string}} passage
   */
  addPassage(passage) {
    const entry = {
      level: passage.level,
      from: passage.from.map(round),
      to: passage.to.map(round),
      width: passage.width || 1,
      note: passage.note || ''
    };
    this.passages.push(entry);
    this.history.push({ undo: () => { this.passages = this.passages.filter((p) => p !== entry); } });
    this.#save();
  }

  /** Undoes the last edit. */
  undo() {
    const last = this.history.pop();
    if (!last) return false;
    last.undo();
    this.#save();
    return true;
  }

  /** @returns {Object} corrections.json content. */
  toCorrections() {
    return {
      about: "Corrections relevées sur place (mode relevé d'Indoor Wayfinder). Relancer `node scripts/build-campus.mjs` après fusion.",
      exported: new Date().toISOString(),
      passages: this.passages,
      names: this.names
    };
  }

  /**
   * download
   * --------
   * Hands the viewer a corrections.json file to save.
   */
  download() {
    const blob = new Blob([JSON.stringify(this.toCorrections(), null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'corrections.json';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  #load() {
    try {
      const data = JSON.parse((this.storage && this.storage.getItem(STORAGE_KEY)) || '{}');
      this.names = data.names && typeof data.names === 'object' ? data.names : {};
      this.passages = Array.isArray(data.passages) ? data.passages : [];
    } catch (error) {
      this.names = {};
      this.passages = [];
    }
  }

  #save() {
    try {
      if (this.storage) this.storage.setItem(STORAGE_KEY, JSON.stringify({ names: this.names, passages: this.passages }));
    } catch (error) {
      // Private mode / storage full: keep the in-memory copy
    }
    this.notify();
  }
}

const round = (value) => Math.round(value * 100) / 100;
