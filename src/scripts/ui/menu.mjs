/**
 * ==========================================================================
 * Module       : ui/menu.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-13
 * Modified     : 2026-12-16
 * Version      : 5.0.0 (split from app/app.mjs; ↑ ↓ Début Fin move in the menu; hidden entries skipped)
 * Description  : The ☰ menu of the top bar (visit of several places,
 *                building state, GPS, survey mode, QR cards to print,
 *                install, WebXR lab, AR diagnostic). Opens on the button,
 *                closes on a choice, a click outside or Échap (focus back
 *                on the button). As an ARIA menu, the arrow keys move from
 *                one entry to the next, Début / Fin to the first / last;
 *                a hidden entry (« Installer l’application » before the
 *                browser offers it) is never focused.
 * ==========================================================================
 */

/**
 * nextMenuIndex
 * -------------
 * @param {string} key – ArrowDown, ArrowUp, Home or End.
 * @param {number} index – Entry with the focus (-1 when none).
 * @param {number} count – Number of entries.
 * @returns {number|null} Entry to focus, or null for another key.
 */
export function nextMenuIndex(key, index, count) {
  if (count <= 0) return null;
  switch (key) {
    case 'ArrowDown': return index < 0 ? 0 : (index + 1) % count;
    case 'ArrowUp': return index < 0 ? count - 1 : (index - 1 + count) % count;
    case 'Home': return 0;
    case 'End': return count - 1;
    default: return null;
  }
}

export class AppMenu {
  /**
   * @param {Object} options
   * @param {HTMLButtonElement} options.button – ☰
   * @param {HTMLElement} options.menu – role="menu"
   * @param {string} [options.itemSelector='.menu-item']
   * @param {string} [options.wrapSelector='.menu-wrap'] – Clicks inside do not close it.
   * @param {Document} [options.document=document]
   */
  constructor({ button, menu, itemSelector = '.menu-item', wrapSelector = '.menu-wrap', document: doc = globalThis.document }) {
    this.button = button;
    this.menu = menu;
    this.itemSelector = itemSelector;
    this.wrapSelector = wrapSelector;
    this.document = doc;
    this.#bind();
  }

  /** @returns {boolean} */
  get isOpen() {
    return Boolean(this.menu) && !this.menu.hidden;
  }

  /** @returns {HTMLElement[]} Entries of the menu that are shown. */
  get items() {
    return [...this.menu.querySelectorAll(this.itemSelector)].filter((item) => !item.hidden);
  }

  /**
   * setOpen
   * -------
   * @param {boolean} open – The first entry gets the focus when it opens.
   */
  setOpen(open) {
    this.menu.hidden = !open;
    this.button.setAttribute('aria-expanded', String(open));
    if (open) this.items[0]?.focus();
  }

  toggle() {
    this.setOpen(!this.isOpen);
  }

  #bind() {
    if (!this.button || !this.menu) return;
    this.button.addEventListener('click', (event) => {
      event.stopPropagation();
      this.toggle();
    });
    this.menu.addEventListener('click', (event) => {
      if (event.target.closest(this.itemSelector)) this.setOpen(false);
    });
    this.menu.addEventListener('keydown', (event) => {
      const items = this.items;
      const index = nextMenuIndex(event.key, items.indexOf(this.document.activeElement), items.length);
      if (index === null) return;
      event.preventDefault();
      items[index].focus();
    });
    this.document.addEventListener('click', (event) => {
      if (this.isOpen && !event.target.closest(this.wrapSelector)) this.setOpen(false);
    });
    this.document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && this.isOpen) {
        this.setOpen(false);
        this.button.focus();
      }
    });
  }
}
