/**
 * ==========================================================================
 * Module       : ui/qr-cards-page.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-16
 * Modified     : 2026-12-25
 * Version      : 5.1.0 (the address of the cards can be given (tests))
 * Description  : « Cartes QR à imprimer » page (qr-cards.html): every QR
 *                card of the building on A4 pages, 6 per page, each with
 *                its QR code (qrcode-generator, pinned on jsDelivr, loaded
 *                when the page starts), the place, its floor, what to do,
 *                and its id for the person who posts it. `?lieux=ID,ID`
 *                prints chosen places instead; `?building=ID` another
 *                building. « Imprimer » prints the pages alone.
 * ==========================================================================
 */

import { loadBuilding } from '../core/building-loader.mjs';
import { qrCards, cardPages, cardsSummary, QR_CARD_HINT } from '../core/qr-cards.mjs';
import { addressWarning } from '../core/place-link.mjs';

export class QrCardsPage {
  /**
   * @param {Object} options
   * @param {Object} options.elements – root (the pages), summary, printButton, warning.
   * @param {Function} options.qrSvg – text → SVG markup of its QR code.
   * @param {Function} [options.print] – Opens the print dialog.
   * @param {Document} [options.document=document]
   */
  constructor({ elements, qrSvg, print = () => globalThis.print(), document: doc = globalThis.document }) {
    this.elements = elements;
    this.qrSvg = qrSvg;
    this.print = print;
    this.document = doc;
    elements.printButton.addEventListener('click', () => this.print());
  }

  /**
   * render
   * ------
   * @param {Object} content
   * @param {Object[]} content.cards – qrCards().cards.
   * @param {string[]} [content.unknown] – Ids asked that are no place.
   * @param {string} content.buildingName
   * @param {string} [content.address] – addressWarning(): cards printed from
   *        « localhost » would lead a phone nowhere.
   */
  render({ cards, unknown = [], buildingName, address = '' }) {
    const { root, summary, printButton, warning } = this.elements;
    const pages = cardPages(cards);
    summary.textContent = cardsSummary(cards.length, pages.length, buildingName);
    if (warning) {
      warning.textContent = [address, unknown.length ? `Lieux inconnus, ignorés : ${unknown.join(', ')}` : ''].filter(Boolean).join(' ');
      warning.hidden = !warning.textContent;
    }
    root.replaceChildren(...pages.map((page, index) => this.#page(page, index, pages.length, buildingName)));
    printButton.disabled = !cards.length;
  }

  #page(cards, index, total, buildingName) {
    const page = this.document.createElement('section');
    page.className = 'qr-page';
    page.setAttribute('aria-label', `Page ${index + 1} sur ${total}`);
    page.append(...cards.map((card) => this.#card(card, buildingName)));
    return page;
  }

  #card(card, buildingName) {
    const doc = this.document;
    const element = doc.createElement('article');
    element.className = 'qr-card';
    const brand = doc.createElement('p');
    brand.className = 'qr-card-brand';
    brand.textContent = `Indoor Wayfinder · ${buildingName}`;
    const code = doc.createElement('div');
    code.className = 'qr-card-code';
    code.setAttribute('role', 'img');
    code.setAttribute('aria-label', `QR code : ${card.name}`);
    code.innerHTML = this.qrSvg(card.link);
    const name = doc.createElement('h2');
    name.className = 'qr-card-name';
    name.textContent = card.name;
    const level = doc.createElement('p');
    level.className = 'qr-card-level';
    level.textContent = card.levelName;
    const hint = doc.createElement('p');
    hint.className = 'qr-card-hint';
    hint.textContent = QR_CARD_HINT;
    const id = doc.createElement('p');
    id.className = 'qr-card-id';
    id.textContent = card.id;
    element.append(brand, code, name, level, hint, id);
    return element;
  }
}

/**
 * startQrCardsPage
 * ----------------
 * Loads the building and the QR generator, then draws the cards.
 *
 * @returns {Promise<QrCardsPage|null>} null when the building or the
 *          generator could not be loaded (the summary says so).
 */
export async function startQrCardsPage() {
  const $ = (id) => document.getElementById(id);
  const elements = { root: $('qr-cards'), summary: $('qr-cards-summary'), printButton: $('btn-print-cards'), warning: $('qr-cards-warning') };
  const params = new URLSearchParams(location.search);
  try {
    const [{ default: qrcode }, buildingMap] = await Promise.all([
      import('qrcode-generator'),
      loadBuilding({ id: params.get('building') })
    ]);
    const qrSvg = (text) => {
      const qr = qrcode(0, 'M');
      qr.addData(text);
      qr.make();
      return qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
    };
    const ids = params.get('lieux') ? params.get('lieux').split(',').filter(Boolean) : null;
    const { cards, unknown } = qrCards(buildingMap, { base: location.href, ids });
    document.title = `Cartes QR à imprimer · ${buildingMap.name}`;
    const page = new QrCardsPage({ elements, qrSvg });
    page.render({ cards, unknown, buildingName: buildingMap.name, address: addressWarning(location.href) });
    return page;
  } catch (error) {
    console.error('[qr-cards] page failed:', error);
    elements.summary.textContent = 'Le plan du bâtiment ou le générateur de QR n’a pas pu être chargé : vérifiez la connexion, puis rechargez.';
    return null;
  }
}

// Loaded by qr-cards.html: start once (never in the Node tests)
if (globalThis.document && typeof globalThis.document.getElementById === 'function' && globalThis.document.getElementById('qr-cards')) {
  startQrCardsPage();
}
