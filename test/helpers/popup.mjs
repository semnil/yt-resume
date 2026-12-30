// A stand-in for the popup's document, built from the tags of popup.html, with
// what popup.js uses of the DOM: text, attributes, hidden, disabled, focus, click.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { runFile, tick } from './world.mjs';

const read = (path) => fs.readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const VOID_TAGS = ['meta', 'link'];

class Element extends EventTarget {
  #document;

  constructor(document, tag, attributes, parent) {
    super();
    this.#document = document;
    this.tag = tag;
    this.attributes = attributes;
    this.parent = parent;
    this.hidden = 'hidden' in attributes;
    this.disabled = 'disabled' in attributes;
    this.textContent = '';
    this.dataset = 'data-i18n' in attributes ? { i18n: attributes['data-i18n'] } : {};
  }

  setAttribute(name, value) {
    this.attributes[name] = value;
  }

  contains(element) {
    for (let at = element; at; at = at.parent) if (at === this) return true;
    return false;
  }

  get visible() {
    return !this.hidden && (!this.parent || this.parent.visible);
  }

  focus() {
    const focusable = this.tag === 'button' ? !this.disabled : 'tabindex' in this.attributes;
    if (this.visible && focusable) this.#document.activeElement = this;
  }

  /** A press by the user: nothing on a button that is hidden or disabled. */
  press() {
    if (!this.visible || this.disabled) return false;
    this.focus();
    this.dispatchEvent(new Event('click'));
    return true;
  }
}

function buildDocument() {
  const document = { activeElement: null, documentElement: null };
  const elements = [];
  let parent = null;
  for (const [, closing, tag, rest] of read('popup.html').matchAll(/<(\/?)([a-z][a-z0-9]*)([^>]*)>/g)) {
    if (closing) {
      parent = parent.parent;
      continue;
    }
    const attributes = Object.fromEntries([...rest.matchAll(/([a-z][a-z0-9-]*)(?:="([^"]*)")?/gi)]
      .map(([, name, value]) => [name, value ?? '']));
    const element = new Element(document, tag, attributes, parent);
    elements.push(element);
    if (!VOID_TAGS.includes(tag)) parent = element;
  }
  document.documentElement = elements[0];
  document.getElementById = (id) => elements.find((element) => element.attributes.id === id) ?? null;
  document.querySelectorAll = (selector) => {
    if (selector !== '[data-i18n]') throw new Error(`unexpected selector ${selector}`);
    return elements.filter((element) => element.dataset.i18n);
  };
  return document;
}

/** As chrome.i18n.getMessage: an unknown name gives an empty string. */
export function messagesOf(locale) {
  const messages = JSON.parse(read(`_locales/${locale}/messages.json`));
  return (name, substitutions = []) => (messages[name]?.message ?? '')
    .replace(/\$([A-Z]+)\$/g, (_, placeholder) => messages[name].placeholders[placeholder.toLowerCase()].content)
    .replace(/\$(\d)/g, (_, index) => substitutions[index - 1] ?? '');
}

/**
 * The popup over the tab `front.tab`, or over a tab without content.js where it is
 * null. A test can put another one there while the popup is open.
 */
export async function openPopup(world, { locale = 'en', front = { tab: null } } = {}) {
  const document = buildDocument();
  const errors = [];
  const timers = [];
  const tabs = {
    async query(options) {
      assert.deepEqual({ ...options }, { active: true, currentWindow: true });
      return [{ id: 7 }];
    },
    async sendMessage(id, message) {
      assert.equal(id, 7);
      if (!front.tab) throw new Error('Could not establish connection. Receiving end does not exist.');
      return front.tab.ask(message);
    }
  };
  const context = vm.createContext({
    document,
    chrome: { i18n: { getMessage: messagesOf(locale) }, storage: world.storage('popup'), tabs },
    console: { error: (...args) => errors.push(args.map(String).join(' ')) },
    setTimeout: (callback, delay) => { timers.push({ callback, delay }); }
  });
  for (const [, name] of read('popup.html').matchAll(/<script src="([^"]+)"/g)) runFile(context, name);
  await tick();
  const byId = (id) => document.getElementById(id);
  return {
    document,
    errors,
    timers,
    /** The second between two questions to the tab goes by. */
    async second() {
      assert.deepEqual(timers.map((timer) => timer.delay), [1000]);
      timers.pop().callback();
      await world.flush();
    },
    count: byId('count'),
    tabVideo: byId('tabVideo'),
    tabVideoPosition: byId('tabVideoPosition'),
    forget: byId('forget'),
    notRecorded: byId('notRecorded'),
    deleteAll: byId('deleteAll'),
    confirm: byId('confirm'),
    confirmDelete: byId('confirmDelete'),
    cancelDelete: byId('cancelDelete'),
    error: byId('error'),
    expiry: byId('expiry')
  };
}
