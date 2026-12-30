// popup.js — The number of videos with a saved position, and deleting all of
// them (section 7). Loaded after resume.js.
'use strict';

const countText = document.getElementById('count');
const deleteAllButton = document.getElementById('deleteAll');
const confirmGroup = document.getElementById('confirm');
const confirmDeleteButton = document.getElementById('confirmDelete');
const cancelDeleteButton = document.getElementById('cancelDelete');
const errorText = document.getElementById('error');
const expiryText = document.getElementById('expiry');

let latestRead = 0;

function translate() {
  document.documentElement.lang = chrome.i18n.getMessage('lang');
  for (const element of document.querySelectorAll('[data-i18n]')) {
    element.textContent = chrome.i18n.getMessage(element.dataset.i18n);
  }
  expiryText.textContent = chrome.i18n.getMessage('expiry', [String(RECORD_LIFETIME_MS / DAY_MS)]);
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
  if (countText.textContent !== message) countText.textContent = message;
  deleteAllButton.disabled = !count;
  if (!count) closeConfirm();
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
deleteAllButton.addEventListener('click', openConfirm);
cancelDeleteButton.addEventListener('click', closeConfirm);
confirmDeleteButton.addEventListener('click', deleteAll);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local') refresh();
});
refresh();
