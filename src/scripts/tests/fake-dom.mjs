/**
 * ==========================================================================
 * Module       : tests/fake-dom.mjs
 * Project      : Indoor Wayfinder – AR Indoor Navigation PWA
 * Team         : SUP'COM SIA – Indoor Wayfinder
 * Authors      : Amin, Yassine, Oussema
 * Created      : 2026-12-13
 * Modified     : 2026-12-13
 * Version      : 5.0.0
 * Description  : A very small stand-in for the browser DOM, enough to run
 *                the screens of ui/ in Node:
 *                - elements with classes, attributes, data-*, style,
 *                  children, text, focus, events and a bounding box;
 *                - a document that creates elements and fragments and
 *                  keeps the focused element;
 *                - simple selectors: tag, .class, #id, [attr],
 *                  [attr="value"], one :not(…), lists separated by commas;
 *                - fire(): an event that bubbles from an element to the
 *                  document (when the element is in the page) and stops on
 *                  stopPropagation(), as in a browser;
 *                - withGlobals(): browser globals (document, localStorage,
 *                  requestAnimationFrame, Option…) for the time of a test.
 * ==========================================================================
 */

/** Element properties that selectors read as properties, not attributes. */
const PROPERTY_ATTRIBUTES = new Set(['value', 'disabled', 'hidden', 'inert']);

const FRAGMENT_TAG = '#DOCUMENT-FRAGMENT';

const camel = (text) => text.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());

export class FakeClassList {
  #names = new Set();

  add(...names) { for (const name of names) this.#names.add(name); }
  remove(...names) { for (const name of names) this.#names.delete(name); }
  contains(name) { return this.#names.has(name); }

  toggle(name, force) {
    const on = force === undefined ? !this.#names.has(name) : Boolean(force);
    if (on) this.#names.add(name); else this.#names.delete(name);
    return on;
  }

  get value() { return [...this.#names].join(' '); }
}

/** A text node (the strings given to append()). */
export class FakeText {
  constructor(text) {
    this.textContent = String(text);
    this.parentElement = null;
    this.children = [];
  }

  matches() { return false; }

  remove() {
    const parent = this.parentElement;
    if (parent) parent.children = parent.children.filter((child) => child !== this);
    this.parentElement = null;
  }
}

/** Value of `[name]` for a selector. */
function attributeOf(element, name) {
  if (PROPERTY_ATTRIBUTES.has(name)) {
    const value = element[name];
    if (typeof value === 'boolean') return value ? '' : null;
    return value === undefined || value === null ? null : String(value);
  }
  if (name.startsWith('data-')) {
    const value = element.dataset[camel(name.slice(5))];
    return value === undefined ? null : String(value);
  }
  return element.getAttribute(name);
}

/** One compound selector: tag, classes, id, attributes, then one :not(…). */
function matchesCompound(element, selector) {
  const notMatch = selector.match(/^(.*):not\((.+)\)$/);
  if (notMatch) return matchesCompound(element, notMatch[1] || '*') && !matchesCompound(element, notMatch[2]);
  if (selector === '*') return true;
  const parts = selector.match(/^([a-zA-Z][\w-]*)?((?:[.#][\w-]+)*)((?:\[[^\]]+\])*)$/);
  if (!parts) throw new Error(`fake-dom: unsupported selector "${selector}"`);
  const [, tag, names, attributes] = parts;
  if (tag && element.tagName !== tag.toUpperCase()) return false;
  for (const name of names.match(/[.#][\w-]+/g) || []) {
    if (name[0] === '.' && !element.classList.contains(name.slice(1))) return false;
    if (name[0] === '#' && element.id !== name.slice(1)) return false;
  }
  for (const attribute of attributes.match(/\[[^\]]+\]/g) || []) {
    const [, name, value] = attribute.match(/^\[([\w-]+)(?:="([^"]*)")?\]$/) || [];
    if (!name) throw new Error(`fake-dom: unsupported attribute selector "${attribute}"`);
    const actual = attributeOf(element, name);
    if (value === undefined ? actual === null : actual !== value) return false;
  }
  return true;
}

export class FakeElement extends EventTarget {
  /** Own text, before the children (textContent = '…' replaces both). */
  #text = '';

  /**
   * @param {string} [tagName='div']
   * @param {Object} [options]
   * @param {string} [options.id]
   * @param {string} [options.className]
   * @param {FakeDocument} [options.document]
   */
  constructor(tagName = 'div', { id = '', className = '', document = null } = {}) {
    super();
    this.children = [];
    this.parentElement = null;
    this.tagName = tagName.toUpperCase();
    this.id = id;
    this.ownerDocument = document;
    this.classList = new FakeClassList();
    if (className) this.classList.add(...className.split(/\s+/).filter(Boolean));
    this.attributes = new Map();
    this.dataset = {};
    this.style = {};
    this.hidden = false;
    this.disabled = false;
    this.inert = false;
    this.value = '';
    this.title = '';
    this.rect = { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 };
  }

  get isFragment() { return this.tagName === FRAGMENT_TAG; }

  get className() { return this.classList.value; }

  set className(value) {
    this.classList = new FakeClassList();
    this.classList.add(...String(value).split(/\s+/).filter(Boolean));
  }

  /** Own text followed by the text of the children, as in the DOM. */
  get textContent() {
    return this.#text + this.children.map((child) => child.textContent).join('');
  }

  set textContent(value) {
    this.#detachChildren();
    this.#text = value === null || value === undefined ? '' : String(value);
  }

  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.has(name) ? this.attributes.get(name) : null; }
  removeAttribute(name) { this.attributes.delete(name); }
  hasAttribute(name) { return this.attributes.has(name); }

  append(...nodes) {
    for (const node of nodes) this.appendChild(typeof node === 'string' ? new FakeText(node) : node);
  }

  appendChild(node) {
    return this.insertBefore(node, null);
  }

  /**
   * insertBefore
   * ------------
   * @param {FakeElement|FakeText} node – A fragment gives its children.
   * @param {FakeElement|null} reference – Child to insert before (null: at the end).
   */
  insertBefore(node, reference) {
    const nodes = node.isFragment ? [...node.children] : [node];
    for (const item of nodes) {
      if (item.parentElement) item.remove();
      item.parentElement = this;
      if (item instanceof FakeElement && !item.ownerDocument) item.ownerDocument = this.ownerDocument;
    }
    const index = reference ? this.children.indexOf(reference) : -1;
    if (index < 0) this.children.push(...nodes);
    else this.children.splice(index, 0, ...nodes);
    return node;
  }

  replaceChildren(...nodes) {
    this.#detachChildren();
    this.#text = '';
    this.append(...nodes);
  }

  remove() {
    const parent = this.parentElement;
    if (parent) parent.children = parent.children.filter((child) => child !== this);
    this.parentElement = null;
  }

  contains(node) {
    for (let current = node; current; current = current.parentElement) if (current === this) return true;
    return false;
  }

  focus() {
    if (this.ownerDocument) this.ownerDocument.activeElement = this;
  }

  blur() {
    if (this.ownerDocument && this.ownerDocument.activeElement === this) this.ownerDocument.activeElement = this.ownerDocument.body;
  }

  scrollIntoView() {}

  matches(selector) {
    return selector.split(',').some((part) => matchesCompound(this, part.trim()));
  }

  closest(selector) {
    for (let current = this; current; current = current.parentElement) {
      if (current instanceof FakeElement && current.matches(selector)) return current;
    }
    return null;
  }

  querySelectorAll(selector) {
    const found = [];
    const visit = (element) => {
      for (const child of element.children) {
        if (child.matches(selector)) found.push(child);
        visit(child);
      }
    };
    visit(this);
    return found;
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }

  /** Hidden elements are not rendered: no box. */
  getClientRects() {
    return this.hidden ? [] : [this.rect];
  }

  getBoundingClientRect() {
    return this.rect;
  }

  #detachChildren() {
    for (const child of this.children) child.parentElement = null;
    this.children = [];
  }
}

export class FakeDocument extends EventTarget {
  constructor() {
    super();
    this.body = this.createElement('body');
    this.activeElement = this.body;
  }

  /** @returns {FakeElement} */
  createElement(tagName, options = {}) {
    return new FakeElement(tagName, { ...options, document: this });
  }

  /** @returns {FakeElement} Its children move where it is inserted. */
  createDocumentFragment() {
    return new FakeElement(FRAGMENT_TAG, { document: this });
  }

  /**
   * Creates one element per name, the name as id:
   * build({ panel: 'section', title: 'h2' }) → { panel, title }
   * @returns {Object<string, FakeElement>}
   */
  build(spec) {
    const elements = {};
    for (const [name, tag] of Object.entries(spec)) elements[name] = this.createElement(tag, { id: name });
    return elements;
  }
}

/** Gives an event read-only DOM fields (key, target, touches…) as own values. */
function defineFields(event, fields) {
  for (const [name, value] of Object.entries(fields)) {
    Object.defineProperty(event, name, { value, configurable: true, enumerable: true, writable: true });
  }
  return event;
}

/**
 * keyEvent
 * --------
 * A keyboard event for the functions that take one (trapFocus…).
 *
 * @param {string} key
 * @param {Object} [fields] – ctrlKey, shiftKey, target…
 * @returns {Event}
 */
export function keyEvent(key, fields = {}) {
  const event = new Event('keydown', { bubbles: true, cancelable: true });
  return defineFields(event, { key, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...fields });
}

/**
 * fire
 * ----
 * Dispatches an event on an element, then on its parents and, when the
 * element is in the page (under document.body), on the document; the
 * target stays the element, stopPropagation() ends the trip.
 *
 * @param {FakeElement|FakeDocument} target
 * @param {string} type – click, keydown, input, change, touchstart…
 * @param {Object} [fields] – key, ctrlKey, touches…
 * @returns {Event} The event (defaultPrevented…).
 */
export function fire(target, type, fields = {}) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  const keys = type.startsWith('key') ? { ctrlKey: false, metaKey: false, shiftKey: false, altKey: false } : {};
  defineFields(event, { ...keys, ...fields, target });
  const path = [];
  for (let node = target; node; node = node.parentElement) path.push(node);
  const doc = target instanceof FakeElement ? target.ownerDocument : null;
  if (doc && path[path.length - 1] === doc.body) path.push(doc);
  for (const node of path) {
    node.dispatchEvent(event);
    if (event.cancelBubble) break;
  }
  return event;
}

/**
 * withGlobals
 * -----------
 * Runs a test body with browser globals set, then puts back what was there.
 *
 * @param {Object<string, *>} values – e.g. { document, localStorage }.
 * @param {Function} run – May be async.
 * @returns {Promise<*>} What run() returned.
 */
export async function withGlobals(values, run) {
  const saved = new Map();
  for (const [name, value] of Object.entries(values)) {
    saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  }
  try {
    return await run();
  } finally {
    for (const [name, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  }
}

/** localStorage stand-in. */
export class MemoryStorage {
  constructor(entries = {}) { this.entries = { ...entries }; }
  getItem(key) { return Object.hasOwn(this.entries, key) ? this.entries[key] : null; }
  setItem(key, value) { this.entries[key] = String(value); }
  removeItem(key) { delete this.entries[key]; }
  clear() { this.entries = {}; }
}

/** Lets pending promise callbacks run (setImmediate is never mocked here). */
export function flush() {
  return new Promise((resolve) => setImmediate(resolve));
}
