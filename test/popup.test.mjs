// T2: the popup (section 7 of docs/design.md).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { messagesOf, openPopup } from './helpers/popup.mjs';
import { NOW, VIDEO_A, VIDEO_B, VIDEO_C, World, keyOf, record } from './helpers/world.mjs';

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

for (const locale of ['en', 'ja']) {
  test(`every string of the popup is in the ${locale} catalog`, async () => {
    const world = two();
    const popup = await openPopup(world, locale);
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
    for (const name of ['countUnreadable', 'deleteFailed']) assert.notEqual(message(name), '');
  });
}
