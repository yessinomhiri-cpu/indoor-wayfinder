/**
 * ==========================================================================
 * Module       : ui/place-qr.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-10
 * Modified     : 2026-12-25
 * Version      : 5.1.0 (a warning when a phone cannot open the address of the QR)
 * Description  : « QR du départ » : the QR code of any place of the building,
 *                drawn on screen (or printed) from the start chosen in the
 *                app. It encodes a link `…/?depart=ID[&destination=ID]`, so
 *                the phone's own camera opens the app already placed there,
 *                and the app's scanner reads it too (as it reads the plain
 *                place ids of the printed QR codes). Works for every place
 *                of the building data: nothing is specific to one building.
 * ==========================================================================
 */

import qrcode from 'qrcode-generator';
import { placeLink, addressWarning } from '../core/place-link.mjs';

export { placeLink, readPlaceQr } from '../core/place-link.mjs';


export class PlaceQrSheet {
  /**
   * @param {Object} options
   * @param {HTMLElement} options.sheet – #place-qr-sheet.
   * @param {HTMLElement} options.backdrop – Shared sheet backdrop.
   * @param {HTMLElement[]} [options.inertWhileOpen] – Made inert while open.
   * @param {Function} options.levelName – (level) → « Étage 2 ».
   */
  constructor({ sheet, backdrop, inertWhileOpen = [], levelName }) {
    this.sheet = sheet;
    this.backdrop = backdrop;
    this.inertWhileOpen = inertWhileOpen;
    this.levelName = levelName;
    this.isOpen = false;
    sheet.querySelector('#btn-close-place-qr').addEventListener('click', () => this.close());
    sheet.querySelector('#btn-print-place-qr').addEventListener('click', () => this.print());
    document.addEventListener('keydown', (event) => { if (this.isOpen && event.key === 'Escape') this.close(); });
  }

  /**
   * @param {Object} place – Building place ({id, name, level}).
   * @param {Object|null} [destination] – Current destination, carried in the link.
   */
  open(place, destination = null) {
    const url = placeLink(place.id, location.href, destination ? destination.id : null);
    const qr = qrcode(0, 'M');
    qr.addData(url);
    qr.make();
    const $ = (selector) => this.sheet.querySelector(selector);
    $('#place-qr-code').innerHTML = qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
    $('#place-qr-name').textContent = place.name;
    $('#place-qr-level').textContent = this.levelName(place.level);
    $('#place-qr-trip').textContent = destination ? `Destination incluse : ${destination.name}` : 'Sans destination (à choisir sur le téléphone)';
    $('#place-qr-url').textContent = url;
    const warning = $('#place-qr-warning');
    warning.textContent = addressWarning(location.href);
    warning.hidden = !warning.textContent;
    this.url = url;
    for (const element of this.inertWhileOpen) element.inert = true;
    this.sheet.inert = false;
    this.backdrop.classList.add('is-open');
    this.sheet.classList.add('is-open');
    this.sheet.setAttribute('aria-hidden', 'false');
    this.isOpen = true;
    $('#btn-close-place-qr').focus();
  }

  close() {
    if (!this.isOpen) return;
    for (const element of this.inertWhileOpen) element.inert = false;
    this.sheet.inert = true;
    this.backdrop.classList.remove('is-open');
    this.sheet.classList.remove('is-open');
    this.sheet.setAttribute('aria-hidden', 'true');
    this.isOpen = false;
  }

  /** Prints the card alone (to stick at the door). */
  print() {
    document.body.classList.add('is-printing-place-qr');
    const done = () => {
      document.body.classList.remove('is-printing-place-qr');
      window.removeEventListener('afterprint', done);
    };
    window.addEventListener('afterprint', done);
    window.print();
  }
}
