// content.js — Runs in the extension's world, after resume.js. Holds the state
// of the tab, saves, restores and deletes old records, and answers the popup.
'use strict';

// One of (section 4):
//   { name: 'idle', playbackId }
//   { name: 'restoring', videoId, playbackId, duration }
//   { name: 'tracking' or 'suspended', videoId, playbackId, duration,
//     position, moved, heldFrom, savedAt, saveFailed }
let state = idle(null);

function idle(playbackId) {
  return { name: 'idle', playbackId };
}

/** Whether the extension that injected this script is still there (section 6.3). */
function isConnected() {
  return Boolean(chrome.runtime?.id);
}

/** Stops for good once the extension is gone. Returns whether it is. */
function stopIfDisconnected() {
  if (isConnected()) return false;
  document.removeEventListener(PLAYER_EVENT, onPlayerEvent);
  window.removeEventListener('pagehide', onPageHide);
  state = idle(null);
  return true;
}

/** Section 6. */
function save(tracked) {
  if (!tracked.moved || tracked.heldFrom !== null) return;
  const { videoId, duration, position } = tracked;
  const now = Date.now();
  tracked.moved = false;
  tracked.savedAt = now;
  const key = recordKey(videoId);
  const write = isSavedRange(position, duration)
    ? chrome.storage.local.set({ [key]: { t: position, u: now } })
    : chrome.storage.local.remove(key);
  write.catch((error) => {
    if (stopIfDisconnected() || tracked.saveFailed) return;
    tracked.saveFailed = true;
    console.error('[yt-resume] Could not save the position', error);
  });
}

/** Section 5. */
async function restore({ videoId, playbackId, duration }) {
  const restoring = { name: 'restoring', videoId, playbackId, duration };
  state = restoring;

  const key = recordKey(videoId);
  let items = null;
  let failure = null;
  try {
    items = await chrome.storage.local.get([key, PRUNED_AT_KEY]);
  } catch (error) {
    failure = error;
  }
  if (stopIfDisconnected() || state !== restoring) return;
  if (failure) {
    state = idle(playbackId);
    console.error('[yt-resume] Could not read the saved position', failure);
    return;
  }

  const video = document.querySelector('#movie_player video');
  if (!video || video.readyState === 0 || video.closest('#movie_player').classList.contains('ad-showing')) {
    state = idle(null);
    return;
  }

  const now = Date.now();
  const startedElsewhere = video.currentTime > STARTED_POSITION;
  if (!startedElsewhere) {
    const saved = restorablePosition(items[key], duration, now);
    if (saved !== null) video.currentTime = saved;
  }
  const position = video.currentTime;
  state = {
    name: 'tracking',
    videoId,
    playbackId,
    duration,
    position,
    moved: false,
    heldFrom: startedElsewhere ? position : null,
    savedAt: now,
    saveFailed: false
  };
  if (isPruneDue(items[PRUNED_AT_KEY], now)) await prune();
}

/** Section 6.2. */
async function prune() {
  try {
    const keys = keysToPrune(await chrome.storage.local.get(null), Date.now());
    if (keys.length > 0) await chrome.storage.local.remove(keys);
    await chrome.storage.local.set({ [PRUNED_AT_KEY]: Date.now() });
  } catch (error) {
    if (stopIfDisconnected()) return;
    console.error('[yt-resume] Could not delete the old records', error);
  }
}

/** The table of section 4.1, from its top row. */
function onPlayerEvent(event) {
  if (stopIfDisconnected()) return;
  const message = parsePlayerMessage(event.detail);
  if (!message) return;
  const samePlayback = message.playbackId !== null && message.playbackId === state.playbackId;

  if (message.type === 'emptied' || message.ad) {
    onVideoGone();
  } else if (message.type === 'loadedmetadata') {
    if (samePlayback) onVideoBack();
    else onNewPlayback(message);
  } else if (samePlayback && state.name === 'tracking') {
    if (message.position !== state.position) state.moved = true;
    state.position = message.position;
    if (state.heldFrom !== null && Math.abs(state.position - state.heldFrom) >= HELD_DISTANCE) state.heldFrom = null;
    const passing = message.type === 'timeupdate' || message.type === 'seeking';
    if (!passing || Date.now() - state.savedAt >= SAVE_INTERVAL_MS) save(state);
  }
}

function onVideoGone() {
  if (state.name === 'restoring') {
    state = idle(null);
  } else if (state.name === 'tracking') {
    save(state);
    state.name = 'suspended';
  }
}

function onVideoBack() {
  if (state.name !== 'suspended') return;
  state.savedAt = Date.now();
  state.name = 'tracking';
}

function onNewPlayback({ videoId, playbackId, live, duration }) {
  if (state.name === 'tracking') save(state);
  if (live !== false || videoId === null || playbackId === null || duration === null) {
    state = idle(playbackId);
  } else {
    restore({ videoId, playbackId, duration });
  }
}

function onPageHide() {
  if (stopIfDisconnected()) return;
  if (state.name === 'tracking') save(state);
}

/** Section 7.1. Returns whether the answer comes later. */
function onPopupMessage(message, sender, answer) {
  if (message.type === 'current') answer(state.videoId ?? null);
  if (message.type !== 'forget') return false;
  forget(message.videoId).then(answer);
  return true;
}

/** Deletes the record of a video, and stops following it where it is the one of this tab. */
async function forget(videoId) {
  const before = state;
  const stopped = idle(before.playbackId);
  if (before.videoId === videoId) state = stopped;
  try {
    await chrome.storage.local.remove(recordKey(videoId));
    return true;
  } catch (error) {
    if (stopIfDisconnected()) return false;
    if (state === stopped && before.name !== 'restoring') state = before;
    console.error('[yt-resume] Could not delete the position', error);
    return false;
  }
}

document.addEventListener(PLAYER_EVENT, onPlayerEvent);
chrome.runtime.onMessage.addListener(onPopupMessage);
window.addEventListener('pagehide', onPageHide);
