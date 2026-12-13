/**
 * ==========================================================================
 * Module       : ui/survey-panel.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-13
 * Modified     : 2026-12-13
 * Version      : 5.0.0 (split from app/app.mjs; an erased room name gives back the plan's name at once)
 * Description  : Survey mode panel (« Mode relevé » of the design notebook):
 *                touch a room on the plan to type the name read on its
 *                door, or touch both sides of a doorway missing from the
 *                CAD plan; « Annuler » takes back the last entry and
 *                « Exporter » downloads corrections.json
 *                (core/survey-store.mjs keeps the entries in localStorage).
 * ==========================================================================
 */

/** Help line of the panel. */
export const SURVEY_HELP = Object.freeze({
  DEFAULT: 'Touchez une salle sur le plan pour lui donner le nom affiché sur sa porte.',
  PASSAGE: 'Passage manquant : touchez un côté de la porte absente du plan, puis l’autre côté.',
  PASSAGE_SECOND: 'Passage : touchez maintenant l’autre côté de la porte manquante.',
  PASSAGE_SAVED: 'Passage enregistré. Touchez deux points pour un autre passage.',
  NO_ROOM: 'Aucune salle détectée ici — touchez l’intérieur d’une salle.'
});

/**
 * roomDetails
 * -----------
 * @returns {string} « A1-07 · Bloc A · 1er étage · 42 m² » for the help line.
 */
export function roomDetails(place, { blockName, levelName }) {
  return `${place.code || place.id} · ${blockName(place.block)} · ${levelName(place.level)}${place.area ? ` · ${place.area} m²` : ''}`;
}

/**
 * applySurveyNames
 * ----------------
 * Gives the rooms the names saved on this device.
 *
 * @param {import('../core/building.mjs').BuildingMap} buildingMap
 * @param {{names:Object<string,string>}} survey
 */
export function applySurveyNames(buildingMap, survey) {
  for (const [code, name] of Object.entries(survey.names)) buildingMap.renamePlace(code, name);
}

export class SurveyPanel {
  /**
   * @param {Object} options
   * @param {Object} options.elements – toggle, panel, help, nameInput,
   *        saveButton, passageButton, undoButton, exportButton, count.
   * @param {import('../core/survey-store.mjs').SurveyStore} options.survey
   * @param {import('../app/navigation-service.mjs').NavigationService} options.navigation
   * @param {Function} options.toast – (text, ms)
   * @param {Function} options.onNamesChanged – Room names changed (redraw the lists).
   * @param {Function} options.onHintChange – The map hint must be redrawn.
   * @param {Function} [options.focusPlace] – Shows a room on the 3D plan.
   */
  constructor({ elements, survey, navigation, toast, onNamesChanged, onHintChange, focusPlace = () => {} }) {
    this.elements = elements;
    this.survey = survey;
    this.navigation = navigation;
    this.toast = toast;
    this.onNamesChanged = onNamesChanged;
    this.onHintChange = onHintChange;
    this.focusPlace = focusPlace;
    this.active = false;
    this.selection = null;
    this.passageStart = null;
    this.#bind();
    this.updateCount();
  }

  /** @returns {boolean} True when the passage tool is on. */
  get passageMode() {
    return this.elements.passageButton.getAttribute('aria-pressed') === 'true';
  }

  /** @returns {boolean} True when the first side of a passage is set. */
  get passageStarted() {
    return Boolean(this.passageStart);
  }

  /** Survey mode on or off (the panel starts empty each time). */
  setActive(enabled) {
    const { toggle, panel, passageButton, nameInput, saveButton } = this.elements;
    this.active = Boolean(enabled);
    toggle.setAttribute('aria-pressed', String(this.active));
    panel.hidden = !this.active;
    this.selection = null;
    this.passageStart = null;
    passageButton.setAttribute('aria-pressed', 'false');
    nameInput.value = '';
    nameInput.disabled = true;
    saveButton.disabled = true;
    this.#help(SURVEY_HELP.DEFAULT);
    this.updateCount();
    this.onHintChange();
  }

  /**
   * pick
   * ----
   * A tap on the plan in survey mode: a room to name, or a side of a passage.
   */
  pick(level, x, y) {
    if (this.passageMode) {
      this.#pickPassage(level, x, y);
      return;
    }
    const place = this.navigation.placeAt(level, x, y);
    if (!place) {
      this.#help(SURVEY_HELP.NO_ROOM);
      return;
    }
    const { nameInput, saveButton } = this.elements;
    this.selection = place;
    nameInput.disabled = false;
    saveButton.disabled = false;
    nameInput.value = this.survey.names[place.code || place.id] || (place.official || place.surveyed ? place.name : '');
    this.#help(roomDetails(place, {
      blockName: (block) => this.navigation.blockName(block),
      levelName: (value) => this.navigation.levelName(value)
    }));
    nameInput.focus();
    this.focusPlace(place);
  }

  /** Saves the typed name of the selected room (empty = name erased). */
  save() {
    if (!this.selection) return;
    const buildingMap = this.navigation.buildingMap;
    const code = this.selection.code || this.selection.id;
    const name = this.elements.nameInput.value.trim();
    this.survey.nameRoom(code, name);
    if (name) {
      buildingMap.renamePlace(this.selection.id, name);
    } else {
      // Erased: the room gets its name from the plan back now, not after a reload
      buildingMap.resetSurveyNames();
      applySurveyNames(buildingMap, this.survey);
    }
    this.toast(name ? `Salle ${code} : « ${name} » enregistrée` : `Nom de ${code} effacé`, 3500);
    this.onNamesChanged();
  }

  /** Takes back the last survey entry. */
  undo() {
    const undone = this.survey.undo();
    if (undone) {
      const buildingMap = this.navigation.buildingMap;
      buildingMap.resetSurveyNames();
      applySurveyNames(buildingMap, this.survey);
      this.onNamesChanged();
    }
    this.toast(undone ? 'Dernière saisie annulée' : 'Rien à annuler', 2500);
  }

  /** Downloads corrections.json. */
  exportCorrections() {
    if (!this.survey.count) {
      this.toast('Aucune saisie à exporter', 2500);
      return;
    }
    this.survey.download();
    this.toast('corrections.json exporté : à fusionner dans assets/buildings/supcom/', 4500);
  }

  updateCount() {
    if (this.elements.count) this.elements.count.textContent = String(this.survey.count);
  }

  // ---------------------------------------------------------------- private

  #help(text) {
    this.elements.help.textContent = text;
  }

  #pickPassage(level, x, y) {
    if (!this.passageStart) {
      this.passageStart = { level, x, y };
      this.#help(SURVEY_HELP.PASSAGE_SECOND);
    } else {
      if (this.passageStart.level !== level) {
        this.toast('Les deux points du passage doivent être au même étage', 3500);
        return;
      }
      this.survey.addPassage({ level, from: [this.passageStart.x, this.passageStart.y], to: [x, y], note: 'Passage relevé sur place' });
      this.toast('Passage enregistré (pris en compte après export + import)', 4000);
      this.passageStart = null;
      this.#help(SURVEY_HELP.PASSAGE_SAVED);
    }
    this.onHintChange();
  }

  #bind() {
    const { toggle, saveButton, nameInput, passageButton, undoButton, exportButton } = this.elements;
    toggle.addEventListener('click', () => this.setActive(!this.active));
    saveButton.addEventListener('click', () => this.save());
    nameInput.addEventListener('keydown', (event) => { if (event.key === 'Enter') this.save(); });
    passageButton.addEventListener('click', () => {
      const on = !this.passageMode;
      passageButton.setAttribute('aria-pressed', String(on));
      this.passageStart = null;
      this.#help(on ? SURVEY_HELP.PASSAGE : SURVEY_HELP.DEFAULT);
      this.onHintChange();
    });
    undoButton.addEventListener('click', () => this.undo());
    exportButton.addEventListener('click', () => this.exportCorrections());
    this.survey.subscribe(() => this.updateCount());
  }
}
