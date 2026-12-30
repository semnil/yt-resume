// resume.js — The constants, and the functions whose answer depends on their
// arguments alone. Loaded ahead of content.js and popup.js. Touches neither
// Chrome's APIs nor the DOM. The numbers of sections in the comments of every
// script are those of docs/design.md.
'use strict';

// Mirrored in page-bridge.js, which runs in the page's own world.
const PLAYER_EVENT = 'yt-resume:player';
const MEDIA_EVENTS = ['emptied', 'loadedmetadata', 'timeupdate', 'seeking', 'seeked', 'pause', 'ended'];

const DAY_MS = 24 * 60 * 60 * 1000;

// Seconds. A position is saved from MIN_POSITION on, and while more than
// MIN_REMAINING is left.
const MIN_POSITION = 10;
const MIN_REMAINING = 20;
// Seconds. A video past this when the saved position arrives was started
// somewhere else by YouTube or the URL.
const STARTED_POSITION = 1;
// Seconds. How far from there the video has to be before anything is saved.
const HELD_DISTANCE = 10;

const SAVE_INTERVAL_MS = 5000;
const RECORD_LIFETIME_MS = 180 * DAY_MS;
const PRUNE_INTERVAL_MS = DAY_MS;

const RECORD_PREFIX = 'v:';
const PRUNED_AT_KEY = 'prunedAt';

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

function isNonNegative(value) {
  return Number.isFinite(value) && value >= 0;
}

function recordKey(videoId) {
  return RECORD_PREFIX + videoId;
}

/** The keys of every record in what chrome.storage.local.get(null) returned. */
function recordKeys(items) {
  return Object.keys(items).filter((key) => key.startsWith(RECORD_PREFIX));
}

function isRecord(value) {
  return typeof value === 'object' && value !== null
    && isNonNegative(value.t) && isNonNegative(value.u);
}

function isExpired(record, now) {
  return now - record.u > RECORD_LIFETIME_MS;
}

/** Whether a position is in the range that is saved (section 6). */
function isSavedRange(position, duration) {
  return position >= MIN_POSITION && duration - position > MIN_REMAINING;
}

/** The position to move to, or null where the record is not to be used (section 5, row 5). */
function restorablePosition(record, duration, now) {
  const usable = isRecord(record) && !isExpired(record, now) && isSavedRange(record.t, duration);
  return usable ? record.t : null;
}

/** Whether old records are due to be deleted (section 6.2). */
function isPruneDue(prunedAt, now) {
  return !isNonNegative(prunedAt) || now - prunedAt > PRUNE_INTERVAL_MS;
}

/** The keys of the records that are too old or of another form (section 6.2). */
function keysToPrune(items, now) {
  return recordKeys(items).filter((key) => !isRecord(items[key]) || isExpired(items[key], now));
}

/** What page-bridge.js sent, or null where its form is another one (section 3). */
function parsePlayerMessage(detail) {
  if (typeof detail !== 'string') return null;
  let message;
  try {
    message = JSON.parse(detail);
  } catch {
    return null;
  }
  if (typeof message !== 'object' || message === null) return null;
  const { type, videoId, playbackId, live, ad, position, duration } = message;
  const valid = MEDIA_EVENTS.includes(type)
    && (videoId === null || (typeof videoId === 'string' && VIDEO_ID.test(videoId)))
    && (playbackId === null || (typeof playbackId === 'string' && playbackId !== ''))
    && (live === null || typeof live === 'boolean')
    && typeof ad === 'boolean'
    && isNonNegative(position)
    && (duration === null || isNonNegative(duration));
  return valid ? { type, videoId, playbackId, live, ad, position, duration } : null;
}
