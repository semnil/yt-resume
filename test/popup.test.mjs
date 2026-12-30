// T2: the popup (section 7 of docs/design.md).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { messagesOf, openPopup } from './helpers/popup.mjs';
import { NOW, VIDEO_A, VIDEO_B, VIDEO_C, World, keyOf, record } from './helpers/world.mjs';

const NOT_RECORDED = 'This video is not recorded in this tab until you reload the page.';

const two = () => new World({ [keyOf(VIDEO_A)]: record(300), [keyOf(VIDEO_B)]: { t: 'x' }, prunedAt: NOW });

test('shows the number, and follows the storage', async () => {
  const world = two();
  const popup = await openPopup(world);
  assert.equal(popup.count.textContent, '');
  assert.equal(popup.deleteAll.disabled, true);
  await world.flush();
  assert.equal(popup.count.textContent, 'Videos with a saved position: 2');
  assert.equal(popup.deleteAll.disabled, false);

  const tab = world.tab();
  tab.open(VIDEO_C, 'P1');
  await world.flush();
  tab.seek(100);
  await world.flush();
  assert.equal(popup.count.textContent, 'Videos with a saved position: 3');
});

test('nothing saved: Delete all cannot be pressed', async () => {
  const world = new World({ prunedAt: NOW });
  const popup = await openPopup(world);
  await world.flush();
  assert.equal(popup.count.textContent, 'Videos with a saved position: 0');
  assert.equal(popup.deleteAll.press(), false);
});

test('Delete all asks first, and Cancel goes back', async () => {
  const world = two();
  const popup = await openPopup(world);
  await world.flush();
  assert.equal(popup.confirm.visible, false);
  popup.deleteAll.press();
  assert.equal(popup.confirm.visible, true);
  assert.equal(popup.deleteAll.visible, false);
  assert.equal(popup.document.activeElement, popup.cancelDelete);
  popup.cancelDelete.press();
  assert.equal(popup.confirm.visible, false);
  assert.equal(popup.document.activeElement, popup.deleteAll);
  await world.flush();
  assert.deepEqual(world.writes(), []);
});

test('Delete deletes the records alone', async () => {
  const world = two();
  const popup = await openPopup(world);
  await world.flush();
  popup.deleteAll.press();
  popup.confirmDelete.press();
  await world.flush();
  assert.deepEqual(world.data, { prunedAt: NOW });
  assert.equal(popup.count.textContent, 'Videos with a saved position: 0');
  assert.equal(popup.confirm.visible, false);
  assert.equal(popup.deleteAll.disabled, true);
  assert.equal(popup.document.activeElement, popup.count);
  assert.deepEqual(popup.errors, []);
});

test('a video playing meanwhile does not close the question', async () => {
  const world = two();
  const popup = await openPopup(world);
  await world.flush();
  popup.deleteAll.press();
  const tab = world.tab();
  tab.open(VIDEO_C, 'P1');
  await world.flush();
  tab.seek(100);
  await world.flush();
  assert.equal(popup.confirm.visible, true);
  assert.equal(popup.document.activeElement, popup.cancelDelete);
});

test('the last record going away closes the question', async () => {
  const world = new World({ [keyOf(VIDEO_A)]: record(300), prunedAt: NOW });
  const tab = world.tab();
  tab.open(VIDEO_A, 'P1');
  const popup = await openPopup(world);
  await world.flush();
  popup.deleteAll.press();
  tab.seek(5);
  await world.flush();
  assert.equal(popup.count.textContent, 'Videos with a saved position: 0');
  assert.equal(popup.confirm.visible, false);
  assert.equal(popup.document.activeElement, popup.count);
});

test('a number that cannot be read is said in its place', async () => {
  const world = two();
  world.failNext('get');
  const popup = await openPopup(world);
  await world.flush();
  assert.equal(popup.count.textContent, 'Could not read the saved positions. Open this popup again.');
  assert.equal(popup.deleteAll.disabled, true);
  assert.equal(popup.errors.length, 1);
});

for (const name of ['get', 'remove']) {
  test(`a deletion that fails at ${name} is said, until the next try`, async () => {
    const world = two();
    const popup = await openPopup(world);
    await world.flush();
    popup.deleteAll.press();
    world.failNext(name);
    popup.confirmDelete.press();
    await world.flush();
    assert.equal(popup.error.textContent, 'Could not delete the saved positions. Try again.');
    assert.equal(popup.count.textContent, 'Videos with a saved position: 2');
    assert.equal(popup.confirm.visible, false);
    assert.equal(popup.document.activeElement, popup.deleteAll);
    assert.equal(popup.errors.length, 1);
    popup.deleteAll.press();
    assert.equal(popup.error.textContent, '');
  });
}

test('an answer to an earlier read does not replace a later one', async () => {
  const world = two();
  const popup = await openPopup(world);
  for (const listener of world.changeListeners) listener({}, 'local');
  world.waiting.reverse();
  await world.step();
  world.failNext('get');
  await world.flush();
  assert.equal(popup.count.textContent, 'Videos with a saved position: 2');
});

test('a change in another storage area is not read', async () => {
  const world = two();
  await openPopup(world);
  await world.flush();
  const before = world.operations.length;
  for (const listener of world.changeListeners) listener({}, 'sync');
  assert.equal(world.operations.length, before);
});

/** The popup over a tab that plays a video with a record. */
async function overTab(position = 300, data = {}) {
  const world = new World({ [keyOf(VIDEO_A)]: record(position), [keyOf(VIDEO_B)]: record(50), prunedAt: NOW, ...data });
  const front = { tab: world.tab() };
  front.tab.open(VIDEO_A, 'P1', 90_000);
  await world.flush();
  const popup = await openPopup(world, { front });
  await world.flush();
  return { world, front, tab: front.tab, popup };
}

for (const [position, text] of [[10, '0:10'], [75.9, '1:15'], [3053, '50:53'], [3599.99, '59:59'], [3600, '1:00:00'], [3725, '1:02:05'], [36_610, '10:10:10']]) {
  test(`the video of the tab in front, at ${position}`, async () => {
    const { popup } = await overTab(position);
    assert.equal(popup.tabVideo.visible, true);
    assert.equal(popup.tabVideoPosition.textContent, `The video in this tab: ${text}`);
    assert.equal(popup.notRecorded.textContent, '');
    assert.deepEqual(popup.errors, []);
  });
}

test('the position of the tab in front follows the storage, and goes away with the record', async () => {
  const { world, tab, popup } = await overTab();
  tab.seek(400);
  await world.flush();
  assert.equal(popup.tabVideoPosition.textContent, 'The video in this tab: 6:40');
  popup.forget.focus();
  tab.seek(5);
  await world.flush();
  assert.equal(popup.tabVideo.visible, false);
  assert.equal(popup.document.activeElement, popup.count);
  tab.seek(500);
  await world.flush();
  assert.equal(popup.tabVideo.visible, true);
  assert.equal(popup.tabVideoPosition.textContent, 'The video in this tab: 8:20');
});

for (const [name, prepare] of [
  ['without content.js', ({ front }) => { front.tab = null; }],
  ['with a live stream', ({ tab }) => { tab.empty(VIDEO_A, 'P2', { live: true }); tab.loaded(); }],
  ['with a video that has no record', ({ tab }) => tab.open(VIDEO_C, 'P2')],
  ['with a record of another form', ({ world }) => { world.data[keyOf(VIDEO_A)] = { t: 'x' }; }]
]) {
  test(`a tab ${name} shows no video`, async () => {
    const at = await overTab();
    prepare(at);
    const popup = await openPopup(at.world, { front: at.front });
    await at.world.flush();
    assert.equal(popup.tabVideo.visible, false);
    assert.equal(popup.forget.press(), false);
    assert.equal(popup.notRecorded.textContent, '');
    assert.equal(popup.count.textContent, 'Videos with a saved position: 2');
    assert.deepEqual(popup.errors, []);
  });
}

test('a record of the tab in front that cannot be read is reported, and not shown', async () => {
  const at = await overTab();
  at.world.failNext('get', (argument) => argument === keyOf(VIDEO_A));
  const popup = await openPopup(at.world, { front: at.front });
  await at.world.flush();
  assert.equal(popup.tabVideo.visible, false);
  assert.equal(popup.errors.length, 1);
});

test('deleting the position of this video deletes that one alone, for the rest of the playback', async () => {
  const { world, front, tab, popup } = await overTab();
  assert.equal(popup.forget.press(), true);
  await world.flush();
  assert.deepEqual(world.data, { [keyOf(VIDEO_B)]: record(50), prunedAt: NOW });
  assert.equal(popup.tabVideo.visible, false);
  assert.equal(popup.count.textContent, 'Videos with a saved position: 1');
  assert.equal(popup.document.activeElement, popup.count);
  assert.equal(popup.error.textContent, '');
  assert.equal(popup.notRecorded.textContent, NOT_RECORDED);
  tab.play(20);
  await world.flush();
  const again = await openPopup(world, { front });
  await world.flush();
  assert.equal(again.tabVideo.visible, false);
  assert.equal(again.notRecorded.textContent, NOT_RECORDED);
  tab.close();
  await world.flush();
  assert.equal(keyOf(VIDEO_A) in world.data, false);
  assert.equal(popup.tabVideo.visible, false);
});

test('a new viewing of the video whose position was deleted takes the text back', async () => {
  const { world, tab, popup } = await overTab();
  popup.forget.press();
  await world.flush();
  assert.equal(popup.notRecorded.textContent, NOT_RECORDED);
  tab.open(VIDEO_A, 'P2');
  await world.flush();
  tab.seek(100);
  await world.flush();
  assert.equal(popup.notRecorded.textContent, '');
  assert.equal(popup.tabVideoPosition.textContent, 'The video in this tab: 1:40');
  assert.equal(popup.tabVideo.visible, true);
});

for (const [name, videoId, options] of [
  ['a live stream', VIDEO_B, { live: true }],
  ['a video that cannot be read', null, {}],
  ['a video without a record', VIDEO_C, {}]
]) {
  test(`${name} after a video whose position was deleted is not said to be not recorded`, async () => {
    const { world, front, tab, popup } = await overTab();
    popup.forget.press();
    await world.flush();
    tab.empty(videoId, 'P2', options);
    tab.loaded();
    await world.flush();
    const next = await openPopup(world, { front });
    await world.flush();
    assert.equal(next.notRecorded.textContent, '');
    assert.equal(next.tabVideo.visible, false);
  });
}

for (const deleted of [true, false]) {
  for (const [name, move, row] of [
    ['a video without a record', (tab) => tab.open(VIDEO_C, 'P2'), null],
    ['a video with a record', (tab) => tab.open(VIDEO_B, 'P2'), '0:50'],
    ['a live stream', (tab) => { tab.empty(VIDEO_C, 'P2', { live: true }); tab.loaded(); }, null],
    ['a page without content.js', (tab, front) => { front.tab = null; }, null]
  ]) {
    test(`the open popup follows the tab to ${name}, ${deleted ? 'after its position was deleted' : 'with its position kept'}`, async () => {
      const { world, front, tab, popup } = await overTab();
      if (deleted) {
        popup.forget.press();
        await world.flush();
      }
      assert.equal(popup.notRecorded.textContent, deleted ? NOT_RECORDED : '');
      const writes = world.writes().length;
      move(tab, front);
      await world.flush();
      assert.equal(world.writes().length, writes);
      await popup.second();
      assert.equal(popup.notRecorded.textContent, '');
      assert.equal(popup.tabVideo.visible, row !== null);
      if (row) assert.equal(popup.tabVideoPosition.textContent, `The video in this tab: ${row}`);
      assert.deepEqual(popup.errors, []);
      await popup.second();
      assert.equal(popup.timers.length, 1);
    });
  }
}

test('the next question to the tab waits for the answer to the last', async () => {
  const { world, front, popup } = await overTab();
  let answerLate;
  front.tab = { ask: () => new Promise((resolve) => { answerLate = resolve; }) };
  await popup.second();
  assert.equal(popup.timers.length, 0);
  answerLate({ videoId: VIDEO_B, forgotten: false });
  await world.flush();
  assert.equal(popup.tabVideoPosition.textContent, 'The video in this tab: 0:50');
  assert.equal(popup.timers.length, 1);
});

test('another tab recording the video whose position was deleted leaves the text of this one', async () => {
  const { world, popup } = await overTab();
  popup.forget.press();
  await world.flush();
  const other = world.tab('other');
  other.open(VIDEO_A, 'Q1');
  await world.flush();
  other.seek(200);
  await world.flush();
  assert.equal(world.data[keyOf(VIDEO_A)].t, 200);
  assert.equal(popup.notRecorded.textContent, NOT_RECORDED);
  assert.equal(popup.tabVideo.visible, false);
});

test('the video shown is the one deleted, also where the tab has gone on to another', async () => {
  const { world, tab, popup } = await overTab();
  tab.open(VIDEO_B, 'P2');
  popup.forget.press();
  await world.flush();
  assert.deepEqual(world.data, { [keyOf(VIDEO_B)]: record(50), prunedAt: NOW });
  assert.equal(popup.tabVideoPosition.textContent, 'The video in this tab: 0:50');
  assert.equal(popup.notRecorded.textContent, '');
});

for (const [name, fail] of [
  ['a failed deletion', ({ world }) => world.failNext('remove')],
  ['a tab that is gone', ({ front }) => { front.tab = null; }]
]) {
  test(`${name} is said, and the next try deletes`, async () => {
    const at = await overTab();
    fail(at);
    at.popup.forget.press();
    await at.world.flush();
    assert.equal(at.popup.error.textContent, 'Could not delete the saved positions. Try again.');
    assert.equal(at.world.data[keyOf(VIDEO_A)].t, 300);
    assert.equal(at.popup.notRecorded.textContent, '');
    assert.equal(at.popup.errors.length + at.tab.errors.length, 1);
    if (!at.front.tab) return;
    assert.equal(at.popup.document.activeElement, at.popup.forget);
    at.popup.forget.press();
    assert.equal(at.popup.error.textContent, '');
    await at.world.flush();
    assert.equal(keyOf(VIDEO_A) in at.world.data, false);
  });
}

test('while Delete all is asking, the video of the tab neither goes away nor comes', async () => {
  const { world, tab, popup } = await overTab();
  popup.deleteAll.press();
  tab.seek(5);
  await world.flush();
  assert.equal(popup.tabVideo.visible, true);
  popup.cancelDelete.press();
  await world.flush();
  assert.equal(popup.tabVideo.visible, false);
  popup.deleteAll.press();
  tab.seek(400);
  await world.flush();
  assert.equal(popup.tabVideo.visible, false);
  popup.cancelDelete.press();
  await world.flush();
  assert.equal(popup.tabVideoPosition.textContent, 'The video in this tab: 6:40');
});

test('while Delete all is asking, the text that the video is not recorded stays', async () => {
  const { world, tab, popup } = await overTab();
  popup.forget.press();
  await world.flush();
  popup.deleteAll.press();
  tab.open(VIDEO_A, 'P2');
  await world.flush();
  tab.seek(100);
  await world.flush();
  await popup.second();
  assert.equal(popup.notRecorded.textContent, NOT_RECORDED);
  popup.cancelDelete.press();
  await world.flush();
  assert.equal(popup.notRecorded.textContent, '');
  assert.equal(popup.tabVideo.visible, true);
});

test('deleting the position of this video takes the question of Delete all back', async () => {
  const { world, popup } = await overTab();
  popup.deleteAll.press();
  popup.forget.press();
  assert.equal(popup.confirm.visible, false);
  await world.flush();
  assert.deepEqual(world.data, { [keyOf(VIDEO_B)]: record(50), prunedAt: NOW });
  assert.equal(popup.tabVideo.visible, false);
});

test('an answer of the tab to an earlier question does not replace a later one', async () => {
  const { world, front, tab, popup } = await overTab();
  let answerLate;
  front.tab = { ask: () => new Promise((resolve) => { answerLate = resolve; }) };
  for (const listener of world.changeListeners) listener({}, 'local');
  await world.flush();
  front.tab = tab;
  for (const listener of world.changeListeners) listener({}, 'local');
  await world.flush();
  answerLate({ videoId: null, forgotten: true });
  await world.flush();
  assert.equal(popup.tabVideo.visible, true);
  assert.equal(popup.notRecorded.textContent, '');
});

for (const locale of ['en', 'ja']) {
  test(`every string of the popup is in the ${locale} catalog`, async () => {
    const world = two();
    const popup = await openPopup(world, { locale });
    await world.flush();
    const message = messagesOf(locale);
    assert.equal(popup.document.documentElement.lang, locale);
    assert.equal(popup.document.getElementById(popup.confirm.attributes['aria-labelledby']).textContent, message('deleteAllQuestion'));
    assert.equal(popup.expiry.textContent, message('expiry', ['180']));
    assert.equal(popup.count.textContent, message('savedCount', ['2']));
    for (const element of popup.document.querySelectorAll('[data-i18n]')) {
      assert.notEqual(element.textContent, '', element.dataset.i18n);
      assert.equal(element.textContent, message(element.dataset.i18n));
    }
    for (const name of ['countUnreadable', 'deleteFailed', 'tabVideoPosition', 'notRecorded']) assert.notEqual(message(name), '');
  });
}
