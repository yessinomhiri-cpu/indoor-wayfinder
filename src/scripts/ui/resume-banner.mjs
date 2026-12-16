/**
 * ==========================================================================
 * Module       : ui/resume-banner.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-15
 * Modified     : 2026-12-15
 * Version      : 5.0.0
 * Description  : Banner of the dock when the page opens again without a
 *                start (core/session-store.mjs keeps the last position on
 *                the device): « Dernière position : Accueil (RDC), il y a
 *                5 min », then
 *                - a recent exact position: « Continuer » first (the trip's
 *                  destination comes back too), « Rescanner » beside it;
 *                - an old or estimated one: « Scanner le QR » first, and
 *                  « Utiliser quand même ».
 *                It goes as soon as a start is known, whatever gave it.
 *                The texts come from resumeText(); this module draws them
 *                and forwards the two choices.
 * ==========================================================================
 */

export class ResumeBanner {
  /**
   * @param {Object} options
   * @param {Object} options.elements – banner, title, detail,
   *        continueButton, scanButton, closeButton.
   * @param {Function} options.onContinue – (record) « Continuer ».
   * @param {Function} options.onScan – () « Rescanner » / « Scanner le QR ».
   */
  constructor({ elements, onContinue, onScan }) {
    this.elements = elements;
    this.onContinue = onContinue;
    this.onScan = onScan;
    /** @type {Object|null} the record shown */
    this.record = null;
    const { continueButton, scanButton, closeButton } = elements;
    if (continueButton) continueButton.addEventListener('click', () => this.#choose(this.onContinue, true));
    if (scanButton) scanButton.addEventListener('click', () => this.#choose(this.onScan, false));
    if (closeButton) closeButton.addEventListener('click', () => this.hide());
  }

  /** @returns {boolean} True while the banner is shown. */
  get isShown() {
    return Boolean(this.elements.banner) && !this.elements.banner.hidden;
  }

  /**
   * show
   * ----
   * @param {Object} record – SessionStore.load().
   * @param {{title:string, detail:string, fresh:boolean}} text – resumeText().
   */
  show(record, text) {
    const { banner, title, detail, continueButton, scanButton } = this.elements;
    if (!banner || !record) return;
    this.record = record;
    title.textContent = text.title;
    detail.textContent = text.detail;
    // The choice that fits comes first and looks like it
    continueButton.textContent = text.fresh ? 'Continuer' : 'Utiliser quand même';
    scanButton.textContent = text.fresh ? 'Rescanner' : 'Scanner le QR';
    setLook(continueButton, text.fresh);
    setLook(scanButton, !text.fresh);
    banner.classList.toggle('is-uncertain', !text.fresh);
    banner.hidden = false;
  }

  /** Hides the banner (the record stays on the device). */
  hide() {
    if (this.elements.banner) this.elements.banner.hidden = true;
    this.record = null;
  }

  #choose(action, withRecord) {
    const record = this.record;
    this.hide();
    if (withRecord ? record : true) action(record);
  }
}

/** Primary or secondary look of a dock button. */
function setLook(button, primary) {
  button.classList.toggle('btn-action-primary', primary);
  button.classList.toggle('btn-action-secondary', !primary);
}
