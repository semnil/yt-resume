// T2: whole sequences of events through page-bridge.js and content.js, in the
// order YouTube's player gives them.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { DAY, NOW, VIDEO_A, VIDEO_B, VIDEO_C, World, keyOf, record } from './helpers/world.mjs';

const KEY_A = keyOf(VIDEO_A);
const KEY_B = keyOf(VIDEO_B);
const worldWith = (data = {}) => new World({ prunedAt: NOW, ...data });

describe('ads', () => {
  for (const slow of [false, true]) {
    test(`before the video, with a ${slow ? 'slow' : 'fast'} read`, async () => {
      const world = worldWith({ [KEY_A]: record(300) });
      const tab = world.tab();
      tab.ads(2, VIDEO_A, 'P1');
      if (!slow) await world.flush();
      assert.deepEqual(world.writes(), []);
      tab.open(VIDEO_A, 'P1');
      if (slow) tab.play(0.75);
      await world.flush();
      assert.equal(tab.video.currentTime, 300);
      tab.play(10);
      tab.close();
      await world.flush();
      assert.equal(world.data[KEY_A].t, 310);
    });
  }

  test('before the video, with a start in the URL', async () => {
    const world = worldWith({ [KEY_A]: record(300) });
    const tab = world.tab();
    tab.ads(1, VIDEO_A, 'P1');
    tab.open(VIDEO_A, 'P1', 1000, 60);
    await world.flush();
    assert.equal(tab.video.currentTime, 60);
  });

  for (const playbackId of ['P1', 'P2']) {
    for (const back of ['at the loadedmetadata', 'after the read']) {
      test(`in the middle, ${playbackId === 'P1' ? 'the same' : 'another'} playback, YouTube goes back ${back}`, async () => {
        const world = worldWith();
        const tab = world.tab();
        tab.open(VIDEO_A, 'P1');
        await world.flush();
        tab.seek(290);
        tab.play(12);
        const position = tab.video.currentTime;
        tab.ads(2, VIDEO_A, playbackId);
        await world.flush();
        assert.equal(world.data[KEY_A].t, position);

        tab.empty(VIDEO_A, playbackId);
        if (back === 'at the loadedmetadata') {
          tab.loaded(1000, position);
          await world.flush();
        } else {
          tab.loaded(1000);
          await world.flush();
          tab.seek(position);
        }
        await world.flush();
        assert.equal(tab.state.name, 'tracking');
        assert.equal(tab.video.currentTime, position);
        assert.equal(world.data[KEY_A].t, position);
        tab.play(12);
        tab.close();
        await world.flush();
        assert.equal(world.data[KEY_A].t, position + 12);
        assert.ok(world.writes().every((write) => write.name === 'set' && write.argument[KEY_A].t >= 290));
      });
    }
  }

  test('the page is closed during an ad in the middle', async () => {
    const world = worldWith();
    const tab = world.tab();
    tab.open(VIDEO_A, 'P1');
    await world.flush();
    tab.seek(300);
    tab.play(1.5);
    tab.ad(true);
    tab.empty(VIDEO_A, 'P1');
    tab.loaded(15);
    tab.play(12);
    tab.close();
    await world.flush();
    assert.equal(world.data[KEY_A].t, 301.5);
  });
});

for (const slow of [false, true]) {
  test(`the player loads the video again without an ad, with a ${slow ? 'slow' : 'fast'} read`, async () => {
    const world = worldWith({ [KEY_A]: record(300) });
    const tab = world.tab();
    tab.open(VIDEO_A, 'P1');
    if (!slow) {
      await world.flush();
      assert.equal(tab.video.currentTime, 300);
      tab.play(1.25);
    }
    const position = tab.video.currentTime;
    tab.empty(VIDEO_A, 'P1');
    tab.loaded(1000, slow ? undefined : position);
    await world.flush();
    const from = slow ? 300 : position;
    assert.equal(tab.video.currentTime, from);
    tab.play(6);
    tab.close();
    await world.flush();
    assert.equal(world.data[KEY_A].t, from + 6);
  });
}

test('moving to another video and back: each record holds its own position', async () => {
  const world = worldWith({ [KEY_B]: record(200) });
  const tab = world.tab();
  tab.open(VIDEO_A, 'P1');
  await world.flush();
  tab.seek(100);
  tab.play(2.25);
  tab.open(VIDEO_B, 'P2');
  await world.flush();
  assert.equal(world.data[KEY_A].t, 102.25);
  assert.equal(tab.video.currentTime, 200);
  assert.equal(world.data[KEY_B].t, 200);
  tab.play(5);
  tab.open(VIDEO_A, 'P3');
  await world.flush();
  assert.equal(world.data[KEY_B].t, 205);
  assert.equal(tab.video.currentTime, 102.25);
});

test('watched to the end, then played again', async () => {
  const world = worldWith({ [KEY_A]: record(900) });
  const tab = world.tab();
  tab.open(VIDEO_A, 'P1');
  await world.flush();
  tab.play(100);
  tab.media('pause');
  tab.media('ended');
  await world.flush();
  assert.equal(KEY_A in world.data, false);
  tab.seek(0);
  tab.play(30);
  tab.close();
  await world.flush();
  assert.equal(world.data[KEY_A].t, 30);
});

test('a live stream leaves no record, and the video before it keeps its own', async () => {
  const world = worldWith();
  const tab = world.tab();
  tab.open(VIDEO_A, 'P1');
  await world.flush();
  tab.seek(100);
  tab.empty(VIDEO_B, 'P2', { live: true });
  await world.flush();
  assert.equal(world.data[KEY_A].t, 100);
  tab.loaded(7200.5);
  tab.play(30);
  tab.pause();
  tab.close();
  await world.flush();
  assert.equal(KEY_B in world.data, false);
  tab.open(VIDEO_A, 'P3');
  await world.flush();
  assert.equal(tab.video.currentTime, 100);
});

for (const [name, leave] of [
  ['the page is closed', (tab) => tab.close()],
  ['another video starts', (tab) => tab.open(VIDEO_B, 'P2')],
  ['an ad starts', (tab) => tab.ads(1)]
]) {
  test(`a seek still waiting for its data when ${name} is saved`, async () => {
    const world = worldWith();
    const tab = world.tab();
    tab.open(VIDEO_A, 'P1');
    await world.flush();
    tab.seek(100);
    tab.startSeek(500);
    leave(tab);
    await world.flush();
    assert.equal(world.data[KEY_A].t, 500);
  });
}

describe('two tabs on one video', () => {
  for (const failed of [false, true]) {
    test(`a still tab writes nothing${failed ? ', also after a failed write' : ''}`, async () => {
      const world = worldWith();
      const still = world.tab('still');
      const moved = world.tab('moved');
      still.open(VIDEO_A, 'P1');
      await world.flush();
      if (failed) world.failNext('set');
      still.seek(300);
      still.pause();
      await world.flush();
      moved.open(VIDEO_A, 'P2');
      await world.flush();
      moved.seek(500);
      moved.pause();
      moved.close();
      await world.flush();
      const before = world.writes('still').length;
      still.close();
      await world.flush();
      assert.equal(world.writes('still').length, before);
      assert.equal(world.data[KEY_A].t, 500);
    });
  }

  test('a still tab writes nothing after the player loads its video again', async () => {
    const world = worldWith();
    const [still, moved] = [world.tab('still'), world.tab('moved')];
    still.open(VIDEO_A, 'P1');
    moved.open(VIDEO_A, 'P2');
    await world.flush();
    still.seek(300);
    moved.seek(500);
    still.empty(VIDEO_A, 'P1');
    still.loaded(1000, 300);
    still.close();
    await world.flush();
    assert.equal(world.data[KEY_A].t, 500);
  });

  for (const [name, leave] of [
    ['a seek that did not finish', (tab) => tab.startSeek(600)],
    ['less than 5 seconds of playing', (tab) => tab.play(3)]
  ]) {
    for (const finished of [true, false]) {
      for (const [position, other, expected] of [
        [300, 'moved', 300], [0, 'moved', undefined], [300, 'deleted', 300]
      ]) {
        test(`back at ${position} after ${name}, the other record ${other}, the seek back ${finished ? '' : 'not '}finished`, async () => {
          const world = worldWith();
          const [first, second] = [world.tab('first'), world.tab('second')];
          first.open(VIDEO_A, 'P1');
          second.open(VIDEO_A, 'P2');
          await world.flush();
          if (position > 0) first.seek(position);
          second.seek(500);
          await world.flush();
          if (other === 'deleted') delete world.data[KEY_A];
          leave(first);
          if (finished) first.seek(position);
          else first.startSeek(position);
          first.close();
          second.close();
          await world.flush();
          assert.equal(world.data[KEY_A]?.t, expected);
        });
      }
    }
  }

  test('the one that moved last keeps its position', async () => {
    const world = worldWith();
    const [first, second] = [world.tab('first'), world.tab('second')];
    first.open(VIDEO_A, 'P1');
    second.open(VIDEO_A, 'P2');
    await world.flush();
    first.seek(300);
    second.seek(500);
    second.pause();
    first.play(1);
    first.close();
    second.close();
    await world.flush();
    assert.equal(world.data[KEY_A].t, 301);
  });
});

for (const failed of [false, true]) {
  for (const movedAfterPause of [false, true]) {
    test(`every record is deleted, then a still tab is closed (failed write: ${failed}, seek while paused: ${movedAfterPause})`, async () => {
      const world = worldWith();
      const tab = world.tab();
      tab.open(VIDEO_A, 'P1');
      await world.flush();
      if (failed) world.failNext('set');
      tab.seek(300);
      tab.pause();
      if (movedAfterPause) tab.seek(305);
      await world.flush();
      delete world.data[KEY_A];
      tab.close();
      await world.flush();
      assert.deepEqual(Object.keys(world.data), ['prunedAt']);
    });
  }
}

// Random walks through the same kinds of steps, against what section 1 promises:
// a video opened again starts where it was left, and the record of a video holds
// its own last position, but not within 10 seconds of a start somewhere else nor
// after the popup had it deleted. The seeds are fixed.
describe('random walks', () => {
  const LENGTHS = { [VIDEO_A]: 1000, [VIDEO_B]: 600, [VIDEO_C]: 25 };
  const isSaved = (position, duration) => position >= 10 && duration - position > 20;

  function random(seed) {
    let state = seed;
    return () => {
      state = (state + 0x6D2B79F5) | 0;
      let value = Math.imul(state ^ (state >>> 15), 1 | state);
      value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
      return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
  }

  async function walk(seed, tabCount) {
    const next = random(seed);
    const below = (limit) => Math.floor(next() * limit);
    const pick = (list) => list[below(list.length)];
    const world = new World({ prunedAt: next() < 0.5 ? NOW : NOW - 2 * DAY });
    const expected = {};
    const trace = [];
    let playbacks = 0;
    const newPlayback = () => `P${++playbacks}`;
    const tabs = Array.from({ length: tabCount }, (_, i) => ({
      owner: `tab${i}`, tab: world.tab(`tab${i}`), videoId: null, moved: false, heldFrom: null, forgotten: false
    }));
    const context = (what) => `seed ${seed}, ${what}\n${trace.join('\n')}`;

    /** A new playback, started by YouTube or the URL where `heldFrom` is a number. */
    const begin = (entry, heldFrom) => Object.assign(entry, { moved: false, heldFrom, forgotten: false });
    const moveTo = (entry, position) => {
      entry.moved = true;
      if (Math.abs(position - entry.heldFrom) >= 10) entry.heldFrom = null;
    };
    /** The place this tab is at becomes the record, where the tab has moved. */
    const settle = (entry) => {
      if (!entry.moved || entry.heldFrom !== null || entry.forgotten) return;
      const position = entry.tab.video.currentTime;
      expected[entry.videoId] = isSaved(position, LENGTHS[entry.videoId]) ? position : undefined;
      entry.moved = false;
    };
    const check = (videoId, what) => {
      assert.equal(world.data[keyOf(videoId)]?.t, expected[videoId], context(what));
    };

    for (let i = 0; i < 16; i++) {
      const entry = pick(tabs);
      const { tab } = entry;
      const length = LENGTHS[entry.videoId];
      const action = entry.videoId
        ? pick(['open', 'open', 'play', 'play', 'seek', 'back', 'ad', 'reload', 'close', 'end', 'forget'])
        : 'open';
      trace.push(`${entry.owner} ${action} ${entry.videoId} ${tab.video.currentTime}`);
      if (action === 'open') {
        const left = entry.videoId;
        settle(entry);
        entry.videoId = pick(Object.keys(LENGTHS));
        const duration = LENGTHS[entry.videoId];
        const playbackId = newPlayback();
        const start = next() < 0.2 ? 60 % duration : undefined;
        // The player may pass another video on the way, before its record has been read.
        const passing = next() < 0.3;
        if (passing) tab.open(pick(Object.keys(LENGTHS)), newPlayback());
        if (next() < 0.3) tab.ads(1 + below(2), entry.videoId, playbackId);
        tab.change(entry.videoId, playbackId);
        if (passing) await world.flush();
        tab.emptied();
        await world.flush();
        if (left) check(left, 'left');
        tab.loaded(duration, start);
        if (next() < 0.5) tab.play(0.5);
        const played = tab.video.currentTime;
        await world.flush();
        const from = start === undefined ? expected[entry.videoId] ?? played : played;
        assert.equal(tab.video.currentTime, from, context('restored'));
        begin(entry, start === undefined ? null : from);
      } else if (action === 'play') {
        if (tab.video.currentTime === length) continue;
        tab.play(1 + below(12));
        tab.pause();
        moveTo(entry, tab.video.currentTime);
        settle(entry);
        await world.flush();
        check(entry.videoId, 'played');
      } else if (action === 'seek' || action === 'end') {
        const position = action === 'end' ? length : below(length);
        if (position === tab.video.currentTime) continue;
        tab.seek(position);
        if (action === 'end') {
          tab.media('pause');
          tab.media('ended');
        }
        moveTo(entry, position);
        settle(entry);
        await world.flush();
        check(entry.videoId, 'moved');
      } else if (action === 'back') {
        const position = tab.video.currentTime;
        const away = position < length / 2 ? length : 0;
        tab.startSeek(away);
        tab.seek(position);
        moveTo(entry, away);
        settle(entry);
        await world.flush();
        check(entry.videoId, 'back');
      } else if (action === 'close') {
        tab.close();
        await world.flush();
        check(entry.videoId, 'closed');
        Object.assign(entry, { tab: world.tab(entry.owner), videoId: null });
        begin(entry, null);
      } else if (action === 'forget') {
        tab.ask({ type: 'forget', videoId: entry.videoId });
        await world.flush();
        expected[entry.videoId] = undefined;
        entry.forgotten = true;
        check(entry.videoId, 'forgotten');
      } else {
        const position = tab.video.currentTime;
        if (position <= 1) continue;
        const playbackBefore = tab.playback.cpn;
        const playbackId = action === 'ad' && next() < 0.5 ? newPlayback() : playbackBefore;
        if (action === 'ad') tab.ads(1, entry.videoId, playbackId);
        tab.empty(entry.videoId, playbackId);
        tab.loaded(length, position);
        await world.flush();
        assert.equal(tab.video.currentTime, position, context(action));
        if (playbackId !== playbackBefore) begin(entry, position);
        check(entry.videoId, action);
      }
    }
    for (const { tab } of tabs) assert.deepEqual(tab.errors, [], context('errors'));
  }

  for (const tabCount of [1, 2]) {
    test(`${tabCount} tab(s)`, async () => {
      for (let seed = 1; seed <= 60; seed++) await walk(seed * 7919 + tabCount, tabCount);
    });
  }
});
