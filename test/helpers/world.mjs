// A stand-in for Chrome and for tabs that hold YouTube's player. The extension's
// own files run in it unchanged: page-bridge.js in one node:vm context, and
// resume.js with content.js in another, as in the two worlds of a page.
import fs from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const compiled = new Map();

export const DAY = 24 * 60 * 60 * 1000;
export const NOW = 1_800_000_000_000;
export const VIDEO_A = 'AAAAAAAAAAA';
export const VIDEO_B = 'BBBBBBBBBBB';
export const VIDEO_C = 'CCCCCCCCCCC';

export const keyOf = (videoId) => `v:${videoId}`;
export const record = (t, u = NOW - DAY) => ({ t, u });
/** A copy made of this realm's own objects, for deepEqual. */
export const plain = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
export const tick = () => new Promise((resolve) => { setImmediate(resolve); });

export function runFile(context, name) {
  if (!compiled.has(name)) {
    const path = ROOT + name;
    compiled.set(name, new vm.Script(fs.readFileSync(path, 'utf8'), { filename: pathToFileURL(path).href }));
  }
  compiled.get(name).runInContext(context);
}

/** resume.js alone; `read` returns a top-level name of it. */
export function loadResume() {
  const context = vm.createContext({});
  runFile(context, 'resume.js');
  return (name) => vm.runInContext(name, context);
}

class MediaDocument extends EventTarget {
  #capture = new Map();

  addEventListener(type, listener, options) {
    if (options !== true && !options?.capture) {
      super.addEventListener(type, listener, options);
      return;
    }
    this.#capture.set(type, [...(this.#capture.get(type) ?? []), listener]);
  }

  /** A media event reaches the document in the capture phase alone. */
  media(type, target) {
    for (const listener of this.#capture.get(type) ?? []) listener({ type, target });
  }
}

class HTMLVideoElement {
  currentTime = 0;
  duration = NaN;
  readyState = 1;
  player = null;

  closest(selector) {
    return selector === '#movie_player' ? this.player : null;
  }
}

/** The clock and chrome.storage.local, shared by the tabs and the popup. */
export class World {
  constructor(data = {}) {
    this.time = NOW;
    this.data = structuredClone(data);
    this.operations = [];
    this.waiting = [];
    this.failures = [];
    this.changeListeners = [];
  }

  #call(owner, name, argument) {
    const operation = { owner, name, argument: plain(argument) };
    this.operations.push(operation);
    return new Promise((resolve, reject) => { this.waiting.push({ operation, resolve, reject }); });
  }

  storage(owner) {
    const call = (name) => (argument) => this.#call(owner, name, argument);
    return {
      local: { get: call('get'), set: call('set'), remove: call('remove') },
      onChanged: { addListener: (listener) => this.changeListeners.push(listener) }
    };
  }

  /** Makes the next call of `name` that `when` accepts fail. */
  failNext(name, when = () => true) {
    this.failures.push({ name, when });
  }

  /** Carries out the oldest call that has not returned. Returns whether there was one. */
  async step() {
    const call = this.waiting.shift();
    if (!call) return false;
    const { name, argument } = call.operation;
    const failure = this.failures.findIndex((entry) => entry.name === name && entry.when(argument));
    if (failure >= 0) {
      this.failures.splice(failure, 1);
      call.reject(new Error(`${name} failed`));
    } else if (name === 'get') {
      const keys = argument === null ? Object.keys(this.data) : [argument].flat();
      call.resolve(structuredClone(Object.fromEntries(
        keys.filter((key) => key in this.data).map((key) => [key, this.data[key]]))));
    } else {
      const changed = name === 'set' ? Object.keys(argument) : [argument].flat().filter((key) => key in this.data);
      if (name === 'set') Object.assign(this.data, structuredClone(argument));
      else for (const key of changed) delete this.data[key];
      call.resolve();
      if (changed.length > 0) for (const listener of this.changeListeners) listener({}, 'local');
    }
    await tick();
    return true;
  }

  async flush() {
    await tick();
    while (await this.step());
  }

  writes(owner) {
    return this.operations.filter((operation) => operation.name !== 'get'
      && (owner === undefined || operation.owner === owner));
  }

  tab(owner = 'tab') {
    return new Tab(this, owner);
  }
}

export class Tab {
  constructor(world, owner) {
    this.world = world;
    this.errors = [];
    this.sent = [];
    this.playerPresent = true;
    this.classes = new Set();
    this.playback = { video_id: undefined, cpn: undefined, isLive: false };
    this.video = new HTMLVideoElement();
    this.player = {
      classList: { contains: (name) => this.classes.has(name) },
      getVideoData: () => this.playback
    };
    this.video.player = this.player;
    this.document = new MediaDocument();
    this.document.querySelector = (selector) =>
      (selector === '#movie_player video' && this.playerPresent ? this.video : null);
    this.document.addEventListener('yt-resume:player', (event) => {
      try {
        this.sent.push(JSON.parse(event.detail));
      } catch { /* sent malformed by a test */ }
    });
    this.window = new EventTarget();
    this.messageListeners = [];
    const onMessage = { addListener: (listener) => this.messageListeners.push(listener) };
    this.chrome = { runtime: { id: 'extension', onMessage }, storage: world.storage(owner) };

    const console = { error: (...args) => this.errors.push(args.map(String).join(' ')) };
    const { document, window, chrome } = this;
    this.page = vm.createContext({ document, console, CustomEvent, HTMLVideoElement });
    this.extension = vm.createContext({ document, window, chrome, console, Date: { now: () => world.time } });
    runFile(this.page, 'page-bridge.js');
    runFile(this.extension, 'resume.js');
    runFile(this.extension, 'content.js');
  }

  get state() {
    return vm.runInContext('state', this.extension);
  }

  get viewing() {
    return vm.runInContext('viewing', this.extension);
  }

  /** Dispatches the bridge's event with a detail of the test's own. */
  send(detail) {
    this.document.dispatchEvent(new CustomEvent('yt-resume:player', { detail }));
  }

  /** As chrome.tabs.sendMessage: the answer of content.js, which may come later. */
  ask(message) {
    return new Promise((resolve) => {
      const later = this.messageListeners.map((listener) => listener(plain(message), {}, (answer) => resolve(plain(answer))));
      if (!later.includes(true)) resolve();
    });
  }

  media(type) {
    this.document.media(type, this.video);
  }

  ad(showing) {
    if (showing) this.classes.add('ad-showing');
    else this.classes.delete('ad-showing');
  }

  /** The player gives the video element another source. The events of it come later. */
  change(videoId, playbackId, { live = false } = {}) {
    this.playback = { video_id: videoId, cpn: playbackId, isLive: live };
    this.video.currentTime = 0;
    this.video.duration = NaN;
    this.video.readyState = 0;
  }

  emptied() {
    this.media('emptied');
    this.media('timeupdate');
  }

  empty(videoId, playbackId, options) {
    this.change(videoId, playbackId, options);
    this.emptied();
  }

  /**
   * The video starts at a `currentTime` written since the source changed, as in Chrome.
   * YouTube writes `startAt` while it handles loadedmetadata, after the bridge has.
   */
  loaded(duration = 1000, startAt = undefined) {
    this.video.duration = duration;
    this.video.readyState = 1;
    this.media('loadedmetadata');
    if (startAt !== undefined) this.seek(startAt);
  }

  open(videoId, playbackId, duration = 1000, startAt = undefined) {
    this.empty(videoId, playbackId);
    this.loaded(duration, startAt);
  }

  play(seconds) {
    for (let left = seconds; left > 1e-9; left -= 0.25) {
      const step = Math.min(0.25, left);
      this.video.currentTime = Math.min(this.video.currentTime + step, this.video.duration);
      this.world.time += step * 1000;
      this.media('timeupdate');
    }
  }

  pause() {
    this.media('timeupdate');
    this.media('pause');
  }

  /** A seek that waits for the data at its target. */
  startSeek(position) {
    this.video.currentTime = position;
    this.media('seeking');
  }

  seek(position) {
    this.startSeek(position);
    this.media('timeupdate');
    this.media('seeked');
  }

  /** Ads in a row. The class goes away while the last ad is still the source. */
  ads(count, videoId = this.playback.video_id, playbackId = this.playback.cpn) {
    this.ad(true);
    for (let i = 0; i < count; i++) {
      this.empty(videoId, playbackId);
      this.loaded(15);
      this.play(15);
      this.pause();
    }
    this.ad(false);
    this.media('timeupdate');
  }

  close() {
    this.window.dispatchEvent(new Event('pagehide'));
  }
}
