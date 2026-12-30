// popup.js — The number of videos with a saved position, and deleting the one of
// the video in the tab in front or all of them (section 7). Loaded after resume.js.
'use strict';

const TAB_INTERVAL_MS = 1000;

const countText = document.getElementById('count');
const tabVideoGroup = document.getElementById('tabVideo');
const tabVideoPosition = document.getElementById('tabVideoPosition');
const forgetButton = document.getElementById('forget');
const notRecordedText = document.getElementById('notRecorded');
const deleteAllButton = document.getElementById('deleteAll');
const confirmGroup = document.getElementById('confirm');
const confirmDeleteButton = document.getElementById('confirmDelete');
const cancelDeleteButton = document.getElementById('cancelDelete');
const errorText = document.getElementById('error');
const expiryText = document.getElementById('expiry');

let latestRead = 0;
let latestTabRead = 0;
// { tabId, videoId, position } of the video shown for the tab in front, or null.
let tabVideo = null;

function translate() {
  document.documentElement.lang = chrome.i18n.getMessage('lang');
  for (const element of document.querySelectorAll('[data-i18n]')) {
    element.textContent = chrome.i18n.getMessage(element.dataset.i18n);
  }
  expiryText.textContent = chrome.i18n.getMessage('expiry', [String(RECORD_LIFETIME_MS / DAY_MS)]);
}

/** Leaves the element alone where the text is the same, so that nothing reads it out again. */
function setText(element, text) {
  if (element.textContent !== text) element.textContent = text;
}

/** Reads the number again. A read that ends after a later one began is dropped. */
async function refresh() {
  const read = ++latestRead;
  let count = null;
  try {
    count = recordKeys(await chrome.storage.local.get(null)).length;
  } catch (error) {
    console.error('[yt-resume] Could not read the saved positions', error);
  }
  if (read === latestRead) show(count);
}

/** `count` is null where the number could not be read. */
function show(count) {
  const message = count === null
    ? chrome.i18n.getMessage('countUnreadable')
    : chrome.i18n.getMessage('savedCount', [String(count)]);
  setText(countText, message);
  deleteAllButton.disabled = !count;
  if (!count) closeConfirm();
}

/** Reads the video of the tab in front again, but not while Delete all is asking. */
async function refreshTabVideo() {
  const read = ++latestTabRead;
  const found = await findTabVideo();
  if (read === latestTabRead && confirmGroup.hidden) showTabVideo(found);
}

/** The tab can go on to another video without a change in the storage. */
async function followTab() {
  await refreshTabVideo();
  setTimeout(followTab, TAB_INTERVAL_MS);
}

/**
 * Null where the tab follows no video, or the video has no record. `{ forgotten: true }`
 * where the popup had the record deleted, and the tab saves none for the viewing.
 */
async function findTabVideo() {
  let tab;
  let videoId;
  let forgotten;
  try {
    [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    ({ videoId, forgotten } = await chrome.tabs.sendMessage(tab.id, { type: 'current' }));
  } catch {
    return null; // There is no content.js in the tab.
  }
  if (forgotten) return { forgotten };
  if (!videoId) return null;
  try {
    const key = recordKey(videoId);
    const record = (await chrome.storage.local.get(key))[key];
    return isRecord(record) ? { tabId: tab.id, videoId, position: record.t } : null;
  } catch (error) {
    console.error('[yt-resume] Could not read the saved position', error);
    return null;
  }
}

function showTabVideo(found) {
  setText(notRecordedText, found?.forgotten ? chrome.i18n.getMessage('notRecorded') : '');
  tabVideo = found?.forgotten ? null : found;
  if (tabVideo) {
    setText(tabVideoPosition, chrome.i18n.getMessage('tabVideoPosition', [formatPosition(tabVideo.position)]));
  } else if (tabVideoGroup.contains(document.activeElement)) {
    countText.focus();
  }
  tabVideoGroup.hidden = !tabVideo;
}

/** 75 as 1:15, and 3725 as 1:02:05. */
function formatPosition(position) {
  const seconds = Math.floor(position);
  const pad = (value) => String(value).padStart(2, '0');
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  return `${hours > 0 ? `${hours}:${pad(minutes)}` : minutes}:${pad(seconds % 60)}`;
}

/** Has the tab delete the record of the video shown (section 7.1). */
async function forgetTabVideo() {
  const { tabId, videoId } = tabVideo;
  errorText.textContent = '';
  closeConfirm();
  let deleted = false;
  try {
    deleted = await chrome.tabs.sendMessage(tabId, { type: 'forget', videoId });
  } catch (error) {
    console.error('[yt-resume] Could not reach the tab', error);
  }
  if (!deleted) errorText.textContent = chrome.i18n.getMessage('deleteFailed');
  await refreshTabVideo();
}

function openConfirm() {
  errorText.textContent = '';
  deleteAllButton.hidden = true;
  confirmGroup.hidden = false;
  cancelDeleteButton.focus();
}

/** Puts the button back, and the focus on what can take it where it was in the group. */
function closeConfirm() {
  if (confirmGroup.hidden) return;
  const hadFocus = confirmGroup.contains(document.activeElement);
  confirmGroup.hidden = true;
  deleteAllButton.hidden = false;
  if (hadFocus) (deleteAllButton.disabled ? countText : deleteAllButton).focus();
  refreshTabVideo();
}

async function deleteAll() {
  try {
    const keys = recordKeys(await chrome.storage.local.get(null));
    await chrome.storage.local.remove(keys);
  } catch (error) {
    console.error('[yt-resume] Could not delete the saved positions', error);
    errorText.textContent = chrome.i18n.getMessage('deleteFailed');
  }
  await refresh();
  closeConfirm();
}

translate();
forgetButton.addEventListener('click', forgetTabVideo);
deleteAllButton.addEventListener('click', openConfirm);
cancelDeleteButton.addEventListener('click', closeConfirm);
confirmDeleteButton.addEventListener('click', deleteAll);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  refresh();
  refreshTabVideo();
});
refresh();
followTab();
