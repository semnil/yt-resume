// T2: the state machine of content.js, cell by cell and row by row. The numbers
// are those of the sections of docs/design.md.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { DAY, NOW, VIDEO_A, VIDEO_B, VIDEO_C, World, keyOf, plain, record } from './helpers/world.mjs';

const KEY_A = keyOf(VIDEO_A);
const message = (change) => ({
  type: 'timeupdate', videoId: VIDEO_A, playbackId: 'P1', live: false, ad: false, position: 60, duration: 1000, ...change
});

describe('4.1 the table of events and states', () => {
  const STATES = ['idle', 'restoring', 'tracking', 'suspended'];
  const EVENTS = ['emptied', 'loadedmetadata', 'timeupdate', 'seeking', 'seeked', 'pause', 'ended'];

  /** Reaches a state through events. tracking and suspended hold 50 seconds; only the former has yet to save it. */
  async function reach(name) {
    const world = new World({ prunedAt: NOW });
    const tab = world.tab();
    const send = (change) => tab.send(JSON.stringify(message(change)));
    send({ type: 'loadedmetadata', position: 0, live: name === 'idle' });
    if (name === 'tracking' || name === 'suspended') {
      await world.flush();
      send({ position: 50 });
    }
    if (name === 'suspended') {
      send({ type: 'emptied', position: 0 });
      await world.flush();
    }
    assert.equal(tab.state.name, name);
    assert.equal(tab.state.playbackId, 'P1');
    world.operations.length = 0;
    world.time += 1000;
    return { world, tab };
  }

  const set = (t) => ({ name: 'set', key: KEY_A, t });
  // What each state turns into: null where nothing happens at all, or the name, the
  // playback, the writes, the number of reads and more items of the new state.
  const toIdle = (event) => ({ name: 'idle', playbackId: event.playbackId });
  const toRestoring = () => ({
    name: 'restoring', playbackId: 'P2', reads: 1, items: { videoId: VIDEO_B, duration: 500 }
  });
  const saved = (event) => ({ name: 'tracking', playbackId: 'P1', writes: [set(51)], items: { position: event.position } });
  const removed = { name: 'remove', key: KEY_A, t: undefined };
  const forgotten = STATES.map((name) => () => ({ name, playbackId: 'P1', writes: [removed] }));
  const rows = [
    {
      name: 'emptied, or any event with an ad',
      events: [
        { type: 'emptied', position: 0 },
        { type: 'emptied', videoId: VIDEO_B, playbackId: 'P2', position: 0 },
        ...EVENTS.map((type) => ({ type, ad: true, position: 3 }))
      ],
      cells: [null, () => ({ name: 'idle', playbackId: null }),
        () => ({ name: 'suspended', playbackId: 'P1', writes: [set(50)], items: { position: 50 } }), null]
    },
    {
      name: 'loadedmetadata, same playback',
      events: [{}, { live: true }, { live: null }, { duration: null }, { videoId: null }]
        .map((change) => ({ type: 'loadedmetadata', position: 0, ...change })),
      cells: [null, null, null,
        () => ({ name: 'tracking', playbackId: 'P1', items: { position: 50, savedAt: NOW + 1000 } })]
    },
    {
      name: 'loadedmetadata, live or unreadable',
      events: [{ live: true }, { live: null }, { videoId: null }, { duration: null }, { playbackId: null }]
        .map((change) => ({ type: 'loadedmetadata', videoId: VIDEO_B, playbackId: 'P2', position: 0, ...change })),
      cells: [toIdle, toIdle, (event) => ({ ...toIdle(event), writes: [set(50)] }), toIdle]
    },
    {
      name: 'loadedmetadata, otherwise',
      events: [{ type: 'loadedmetadata', videoId: VIDEO_B, playbackId: 'P2', position: 0, duration: 500 }],
      cells: [toRestoring, toRestoring, () => ({ ...toRestoring(), writes: [set(50)] }), toRestoring]
    },
    {
      name: 'timeupdate or seeking, same playback, 4.999 seconds',
      wait: 3999,
      events: ['timeupdate', 'seeking'].map((type) => ({ type, position: 51 })),
      cells: [null, null, () => ({ name: 'tracking', playbackId: 'P1', items: { position: 51, savedAt: NOW } }), null]
    },
    {
      name: 'timeupdate or seeking, same playback, 5 seconds',
      wait: 4000,
      events: ['timeupdate', 'seeking'].map((type) => ({ type, position: 51 })),
      cells: [null, null, saved, null]
    },
    {
      name: 'pause, ended or seeked, same playback',
      events: ['pause', 'ended', 'seeked'].map((type) => ({ type, position: 51 })),
      cells: [null, null, saved, null]
    },
    {
      name: 'another playback',
      wait: 9000,
      events: ['timeupdate', 'seeking', 'pause', 'ended', 'seeked']
        .flatMap((type) => [{ type, playbackId: 'P2' }, { type, playbackId: null }]),
      cells: [null, null, null, null]
    },
    {
      name: 'pagehide',
      events: ['pagehide'],
      cells: [null, null, () => ({ name: 'tracking', playbackId: 'P1', writes: [set(50)] }), null]
    },
    {
      name: 'the popup has the record of the video of the viewing deleted',
      events: ['forget'],
      cells: forgotten
    }
  ];

  for (const { name, events, cells, wait = 0 } of rows) {
    for (const [index, from] of STATES.entries()) {
      for (const event of events) {
        test(`${name} | ${from} | ${JSON.stringify(event)}`, async () => {
          const { world, tab } = await reach(from);
          world.time += wait;
          const before = tab.state;
          const items = plain(before);
          if (event === 'pagehide') tab.close();
          else if (event === 'forget') tab.ask({ type: 'forget', videoId: VIDEO_A });
          else tab.send(JSON.stringify(message(event)));

          const expected = cells[index]?.(event);
          if (!expected) {
            assert.equal(tab.state, before);
            assert.deepEqual(plain(tab.state), items);
            assert.deepEqual(world.operations, []);
            return;
          }
          assert.equal(tab.state.name, expected.name);
          assert.equal(tab.state.playbackId, expected.playbackId);
          for (const [item, value] of Object.entries(expected.items ?? {})) assert.equal(tab.state[item], value, item);
          assert.deepEqual(world.writes().map((write) => {
            if (write.name === 'remove') return { ...removed, key: write.argument };
            const [key, value] = Object.entries(write.argument)[0];
            return { name: write.name, key, t: value.t };
          }), expected.writes ?? []);
          assert.equal(world.operations.filter((operation) => operation.name === 'get').length, expected.reads ?? 0);
        });
      }
    }
  }

  test('two playbacks that cannot be read are not the same one', async () => {
    const world = new World({ prunedAt: NOW });
    const tab = world.tab();
    tab.send(JSON.stringify(message({ type: 'loadedmetadata', playbackId: null })));
    const before = tab.state;
    tab.send(JSON.stringify(message({ type: 'loadedmetadata', playbackId: null })));
    assert.notEqual(tab.state, before);
    assert.deepEqual(plain(tab.state), { name: 'idle', playbackId: null });
  });

  test('3 a message of another form changes nothing', async () => {
    const { world, tab } = await reach('tracking');
    const items = plain(tab.state);
    for (const detail of [null, '{', JSON.stringify(message({ type: 'pause', position: -1 })), { type: 'pause' }]) tab.send(detail);
    assert.deepEqual(plain(tab.state), items);
    assert.deepEqual(world.operations, []);
  });
});

describe('5 restoring', () => {
  const recorded = () => {
    const world = new World({ [KEY_A]: record(300), prunedAt: NOW });
    return { world, tab: world.tab() };
  };

  for (const [name, next] of [
    ['an ad', (tab) => { tab.ad(true); tab.media('emptied'); }],
    ['another video', (tab) => tab.open(VIDEO_B, 'P2')],
    ['the same video again', (tab) => tab.open(VIDEO_A, 'P1')]
  ]) {
    test(`row 1: the answer to an earlier read is not used after ${name}`, async () => {
      const { world, tab } = recorded();
      tab.open(VIDEO_A, 'P1');
      next(tab);
      const { state } = tab;
      await world.step();
      assert.equal(tab.state, state);
      assert.equal(tab.video.currentTime, 0);
    });
  }

  test('row 1: a failed earlier read does not end the later one', async () => {
    const { world, tab } = recorded();
    world.failNext('get');
    tab.open(VIDEO_B, 'P1');
    tab.open(VIDEO_A, 'P2');
    await world.flush();
    assert.equal(tab.video.currentTime, 300);
    assert.deepEqual(tab.errors, []);
  });

  test('row 2: a failed read is reported, and the earlier record is kept', async () => {
    const { world, tab } = recorded();
    world.failNext('get');
    tab.open(VIDEO_A, 'P1');
    await world.flush();
    assert.deepEqual(plain(tab.state), { name: 'idle', playbackId: 'P1' });
    assert.equal(tab.errors.length, 1);
    tab.play(60);
    tab.pause();
    tab.close();
    await world.flush();
    assert.equal(world.data[KEY_A].t, 300);
    assert.deepEqual(world.writes(), []);
  });

  for (const [name, change] of [
    ['no video in the player', (tab) => { tab.playerPresent = false; }],
    ['an ad showing', (tab) => tab.ad(true)]
  ]) {
    test(`row 3: ${name}, and the next loadedmetadata starts over`, async () => {
      const { world, tab } = recorded();
      tab.open(VIDEO_A, 'P1');
      change(tab);
      await world.flush();
      assert.deepEqual(plain(tab.state), { name: 'idle', playbackId: null });
      assert.equal(tab.video.currentTime, 0);
      tab.playerPresent = true;
      tab.ad(false);
      tab.open(VIDEO_A, 'P1');
      await world.flush();
      assert.equal(tab.video.currentTime, 300);
    });
  }

  test('row 3: the source has changed, and the next video starts from its own record', async () => {
    const world = new World({ [KEY_A]: record(300), [keyOf(VIDEO_B)]: record(50), prunedAt: NOW });
    const tab = world.tab();
    tab.open(VIDEO_A, 'P1');
    tab.change(VIDEO_B, 'P2');
    await world.flush();
    assert.deepEqual(plain(tab.state), { name: 'idle', playbackId: null });
    assert.equal(tab.video.currentTime, 0);
    tab.emptied();
    tab.loaded();
    await world.flush();
    assert.equal(tab.video.currentTime, 50);
    assert.deepEqual(world.writes(), []);
  });

  for (const [start, expected] of [[0, 300], [1, 300], [1.01, 1.01], [60, 60]]) {
    test(`row 4: started at ${start}, it goes on from ${expected}`, async () => {
      const { world, tab } = recorded();
      tab.open(VIDEO_A, 'P1', 1000, start);
      world.time += 700;
      await world.flush();
      assert.equal(tab.video.currentTime, expected);
      assert.deepEqual(plain(tab.state), {
        name: 'tracking', videoId: VIDEO_A, playbackId: 'P1', duration: 1000,
        position: expected, moved: false, savedAt: NOW + 700, saveFailed: false
      });
      assert.deepEqual(plain(tab.viewing), {
        videoId: VIDEO_A, heldFrom: start > 1 ? start : null, forgotten: false, leftAt: null
      });
      tab.close();
      assert.deepEqual(world.writes(), []);
    });
  }

  test('row 4: a read slower than the first second restores nothing', async () => {
    const { world, tab } = recorded();
    tab.open(VIDEO_A, 'P1');
    tab.play(1.25);
    await world.flush();
    assert.equal(tab.video.currentTime, 1.25);
    assert.equal(tab.state.name, 'tracking');
  });

  for (const [name, value] of [
    ['there is none', undefined], ['of another form', { t: '300', u: NOW }],
    ['too old', record(300, NOW - 180 * DAY - 1)], ['out of the range', record(980)]
  ]) {
    test(`row 5: a record that is ${name} is not used`, async () => {
      const world = new World({ prunedAt: NOW, ...(value && { [KEY_A]: value }) });
      const tab = world.tab();
      tab.open(VIDEO_A, 'P1');
      await world.flush();
      assert.equal(tab.video.currentTime, 0);
      assert.equal(tab.state.name, 'tracking');
      assert.deepEqual(world.writes(), []);
    });
  }

  test('the range is worked out with the length at the loadedmetadata', async () => {
    const { world, tab } = recorded();
    tab.open(VIDEO_A, 'P1', 310);
    tab.video.duration = 1000;
    await world.flush();
    assert.equal(tab.video.currentTime, 0);
  });
});

describe('6 saving', () => {
  async function tracking(data = {}) {
    const world = new World({ prunedAt: NOW, ...data });
    const tab = world.tab();
    tab.open(VIDEO_A, 'P1');
    await world.flush();
    return { world, tab };
  }

  test('sets inside the range, removes outside, and skips where it has not moved since', async () => {
    const { world, tab } = await tracking();
    tab.seek(100);
    await world.flush();
    assert.deepEqual(world.data[KEY_A], { t: 100, u: NOW });
    tab.pause();
    tab.close();
    tab.media('timeupdate');
    assert.equal(world.writes().length, 1);
    for (const position of [5, 990]) {
      tab.seek(position);
      await world.flush();
      assert.equal(KEY_A in world.data, false);
      assert.deepEqual(world.writes().at(-1), { owner: 'tab', name: 'remove', argument: KEY_A });
    }
  });

  test('saves every 5 seconds of playing', async () => {
    const { world, tab } = await tracking();
    tab.seek(100);
    tab.play(4.75);
    assert.equal(world.writes().length, 1);
    tab.play(0.25);
    assert.equal(world.writes().length, 2);
    tab.play(5);
    assert.deepEqual(world.writes().map((write) => write.argument[KEY_A].t), [100, 105, 110]);
  });

  for (const [name, position] of [['set', 400], ['remove', 5]]) {
    test(`a failed ${name} is reported once per playback and is not tried again in place`, async () => {
      const { world, tab } = await tracking({ [KEY_A]: record(300) });
      world.failNext(name);
      tab.seek(position);
      await world.flush();
      assert.equal(tab.errors.length, 1);
      assert.equal(tab.state.moved, false);
      tab.pause();
      tab.close();
      assert.equal(world.writes().length, 1);
      assert.equal(world.data[KEY_A].t, 300);

      world.failNext('set');
      tab.seek(500);
      await world.flush();
      assert.equal(tab.errors.length, 1);
      tab.seek(501);
      await world.flush();
      assert.equal(world.data[KEY_A].t, 501);

      tab.open(VIDEO_B, 'P2');
      await world.flush();
      world.failNext('set');
      tab.seek(100);
      await world.flush();
      assert.equal(tab.errors.length, 2);
    });
  }
});

describe('6 a start somewhere other than the beginning', () => {
  /** A record at 300 seconds, and the video started at 60 by the URL. */
  async function startedAt60() {
    const world = new World({ [KEY_A]: record(300), prunedAt: NOW });
    const tab = world.tab();
    tab.open(VIDEO_A, 'P1', 1000, 60);
    await world.flush();
    return { world, tab };
  }

  for (const [position, saved] of [[69.9, false], [70, true], [50.1, false], [50, true], [5, true], [985, true]]) {
    test(`at ${position} the earlier record is ${saved ? 'replaced or deleted' : 'kept'}`, async () => {
      const { world, tab } = await startedAt60();
      tab.seek(position);
      tab.pause();
      tab.close();
      await world.flush();
      const expected = !saved ? 300 : position < 10 || position > 980 ? undefined : position;
      assert.equal(world.data[KEY_A]?.t, expected);
      assert.equal(world.writes().length, saved ? 1 : 0);
    });
  }

  test('playing on, it is saved at 10 seconds from the start, and every 5 seconds from then on', async () => {
    const { world, tab } = await startedAt60();
    tab.play(9.75);
    tab.pause();
    assert.deepEqual(world.writes(), []);
    tab.play(10.25);
    assert.deepEqual(world.writes().map((write) => write.argument[KEY_A].t), [70, 75, 80]);
  });

  test('once it has been 10 seconds away, it is saved near the start as well', async () => {
    const { world, tab } = await startedAt60();
    tab.startSeek(400);
    tab.seek(62);
    await world.flush();
    assert.equal(world.data[KEY_A].t, 62);
  });

  test('the player loads the video again on the way: the start stays the same', async () => {
    const { world, tab } = await startedAt60();
    tab.play(6);
    tab.empty(VIDEO_A, 'P1');
    tab.loaded(1000, 66);
    tab.play(3.75);
    tab.pause();
    assert.deepEqual(world.writes(), []);
    tab.play(0.25);
    tab.pause();
    await world.flush();
    assert.equal(world.data[KEY_A].t, 70);
  });

  test('a video played to its end before that keeps its earlier record', async () => {
    const world = new World({ [KEY_A]: record(300), prunedAt: NOW });
    const tab = world.tab();
    tab.open(VIDEO_A, 'P1', 1000, 995);
    await world.flush();
    tab.play(5);
    tab.media('ended');
    tab.close();
    await world.flush();
    assert.equal(world.data[KEY_A].t, 300);
  });
});

describe('7.1 what the popup asks', () => {
  async function tracking() {
    const world = new World({ [KEY_A]: record(300), [keyOf(VIDEO_B)]: record(50), prunedAt: NOW });
    const tab = world.tab();
    tab.open(VIDEO_A, 'P1');
    await world.flush();
    return { world, tab };
  }
  const forget = async (world, tab, videoId = VIDEO_A) => {
    const answer = tab.ask({ type: 'forget', videoId });
    await world.flush();
    return answer;
  };

  test('current: the video of the state, and null where none is followed', async () => {
    const world = new World({ prunedAt: NOW });
    const tab = world.tab();
    const current = () => tab.ask({ type: 'current' });
    assert.deepEqual(await current(), { videoId: null, forgotten: false });
    tab.open(VIDEO_A, 'P1');
    assert.deepEqual(await current(), { videoId: VIDEO_A, forgotten: false });
    await world.flush();
    assert.deepEqual(await current(), { videoId: VIDEO_A, forgotten: false });
    tab.ads(1);
    assert.equal(tab.state.name, 'suspended');
    assert.deepEqual(await current(), { videoId: VIDEO_A, forgotten: false });
    tab.empty(VIDEO_B, 'P2', { live: true });
    tab.loaded();
    assert.deepEqual(await current(), { videoId: null, forgotten: false });
  });

  test('current after a record that could not be read: no video', async () => {
    const world = new World({ prunedAt: NOW });
    const tab = world.tab();
    world.failNext('get');
    tab.open(VIDEO_A, 'P1');
    await world.flush();
    assert.equal(tab.state.name, 'idle');
    assert.deepEqual(await tab.ask({ type: 'current' }), { videoId: null, forgotten: false });
  });

  test('a message of another type gets no answer and changes nothing', async () => {
    const { world, tab } = await tracking();
    const before = tab.state;
    const answer = tab.ask({ type: 'other', videoId: VIDEO_A });
    await world.flush();
    assert.equal(tab.state, before);
    assert.deepEqual(world.writes(), []);
    assert.equal(await answer, undefined);
  });

  test('forget: the playback is not recorded again, and the next one is', async () => {
    const { world, tab } = await tracking();
    tab.seek(400);
    assert.equal(await forget(world, tab), true);
    assert.equal(KEY_A in world.data, false);
    tab.play(20);
    tab.pause();
    tab.empty(VIDEO_A, 'P1');
    tab.loaded(1000, 420);
    tab.play(20);
    tab.close();
    await world.flush();
    assert.equal(KEY_A in world.data, false);

    tab.open(VIDEO_A, 'P2');
    await world.flush();
    assert.equal(tab.video.currentTime, 0);
    tab.seek(100);
    await world.flush();
    assert.equal(world.data[KEY_A].t, 100);
    assert.deepEqual(tab.errors, []);
  });

  test('forget while the record is being read: the video is not moved', async () => {
    const world = new World({ [KEY_A]: record(300), prunedAt: NOW });
    const tab = world.tab();
    tab.open(VIDEO_A, 'P1');
    assert.equal(await forget(world, tab), true);
    assert.equal(tab.video.currentTime, 0);
    tab.play(20);
    tab.close();
    await world.flush();
    assert.equal(KEY_A in world.data, false);
  });

  test('current after forget: forgotten over an ad, until the next viewing', async () => {
    const { world, tab } = await tracking();
    const current = () => tab.ask({ type: 'current' });
    await forget(world, tab);
    assert.deepEqual(await current(), { videoId: VIDEO_A, forgotten: true });
    tab.ads(1);
    assert.deepEqual(await current(), { videoId: VIDEO_A, forgotten: true });
    tab.empty(VIDEO_A, 'P1');
    tab.loaded(1000, 350);
    assert.deepEqual(await current(), { videoId: VIDEO_A, forgotten: true });
    tab.open(VIDEO_A, 'P2');
    assert.deepEqual(await current(), { videoId: VIDEO_A, forgotten: false });
  });

  test('forget of a video the tab has left: the tab goes on recording its own', async () => {
    const { world, tab } = await tracking();
    tab.open(VIDEO_B, 'P2');
    await world.flush();
    const before = tab.state;
    assert.equal(await forget(world, tab), true);
    assert.equal(tab.state, before);
    assert.equal(KEY_A in world.data, false);
    tab.seek(70);
    await world.flush();
    assert.equal(world.data[keyOf(VIDEO_B)].t, 70);
  });

  test('a failed forget is reported, the playback is recorded on, and the next one deletes', async () => {
    const { world, tab } = await tracking();
    const before = tab.state;
    world.failNext('remove');
    assert.equal(await forget(world, tab), false);
    assert.equal(tab.state, before);
    assert.equal(tab.errors.length, 1);
    tab.seek(400);
    await world.flush();
    assert.equal(world.data[KEY_A].t, 400);
    assert.equal(await forget(world, tab), true);
    assert.equal(KEY_A in world.data, false);
  });

  test('a failed forget leaves the video the tab has gone on to as it is', async () => {
    const { world, tab } = await tracking();
    world.failNext('remove');
    const answer = tab.ask({ type: 'forget', videoId: VIDEO_A });
    tab.open(VIDEO_B, 'P2');
    await world.flush();
    assert.equal(await answer, false);
    assert.equal(tab.state.videoId, VIDEO_B);
    assert.equal(tab.video.currentTime, 50);
  });

  test('a failed forget while the record is being read: the video is not moved, and is recorded on', async () => {
    const world = new World({ [KEY_A]: record(300), prunedAt: NOW });
    const tab = world.tab();
    tab.open(VIDEO_A, 'P1');
    world.failNext('remove');
    assert.equal(await forget(world, tab), false);
    assert.equal(tab.video.currentTime, 0);
    assert.equal(world.data[KEY_A].t, 300);
    tab.seek(100);
    await world.flush();
    assert.equal(world.data[KEY_A].t, 100);
  });
});

describe('6.2 deleting old records', () => {
  const OLD = keyOf(VIDEO_B);
  const EDGE = keyOf(VIDEO_C);
  const BROKEN = keyOf('DDDDDDDDDDD');
  const old = { [OLD]: record(300, NOW - 180 * DAY - 1) };

  for (const [prunedAt, deleted] of [[NOW - DAY, false], [NOW - DAY - 1, true], [undefined, true], ['x', true]]) {
    test(`last deleted at ${prunedAt}: ${deleted ? 'deletes' : 'does not delete'}`, async () => {
      const world = new World({
        ...old, [EDGE]: record(300, NOW - 180 * DAY), [BROKEN]: { t: 'x' }, other: 1, ...(prunedAt && { prunedAt })
      });
      const tab = world.tab();
      tab.open(VIDEO_A, 'P1');
      await world.flush();
      assert.equal(OLD in world.data, !deleted);
      assert.equal(BROKEN in world.data, !deleted);
      assert.ok(EDGE in world.data);
      assert.equal(world.data.other, 1);
      assert.equal(world.data.prunedAt, deleted ? NOW : prunedAt);
      assert.deepEqual(tab.errors, []);
    });
  }

  test('nothing to delete: only the time is written', async () => {
    const world = new World({ [EDGE]: record(300) });
    world.tab().open(VIDEO_A, 'P1');
    await world.flush();
    assert.deepEqual(world.writes().map((write) => write.name), ['set']);
    assert.equal(world.data.prunedAt, NOW);
  });

  test('is not reached where nothing is followed', async () => {
    const world = new World(old);
    const tab = world.tab();
    tab.open(VIDEO_A, 'P1');
    tab.ad(true);
    await world.flush();
    tab.ad(false);
    tab.empty(VIDEO_A, 'P2', { live: true });
    tab.loaded();
    await world.flush();
    assert.ok(OLD in world.data);
  });

  for (const name of ['get', 'remove', 'set']) {
    test(`a failed ${name} ends it there, and the next opportunity tries again`, async () => {
      const world = new World(old);
      const tab = world.tab();
      world.failNext(name, (argument) => name !== 'get' || argument === null);
      tab.open(VIDEO_A, 'P1');
      await world.flush();
      assert.equal(tab.errors.length, 1);
      assert.equal('prunedAt' in world.data, false);
      assert.equal(OLD in world.data, name !== 'set');
      assert.equal(tab.state.name, 'tracking');
      tab.open(VIDEO_C, 'P2');
      await world.flush();
      assert.equal(OLD in world.data, false);
      assert.equal(world.data.prunedAt, NOW);
    });
  }
});

describe('6.3 the extension is reloaded', () => {
  const gone = [
    ['no ID', (tab) => { tab.chrome.runtime = {}; }],
    ['no runtime', (tab) => { delete tab.chrome.runtime; }]
  ];

  for (const [name, disconnect] of gone) {
    for (const by of ['an event', 'pagehide']) {
      test(`${name}, noticed by ${by}: stops for good, without an error`, async () => {
        const world = new World({ prunedAt: NOW });
        const tab = world.tab();
        tab.open(VIDEO_A, 'P1');
        await world.flush();
        tab.seek(300);
        await world.flush();
        disconnect(tab);
        world.operations.length = 0;
        if (by === 'pagehide') {
          tab.close();
        } else {
          tab.play(6);
        }
        assert.deepEqual(plain(tab.state), { name: 'idle', playbackId: null });
        tab.chrome.runtime = { id: 'extension' };
        tab.open(VIDEO_B, 'P2');
        tab.play(6);
        tab.close();
        await world.flush();
        assert.deepEqual(world.operations, []);
        assert.deepEqual(tab.errors, []);
      });
    }

    for (const call of ['the read', 'the save', 'the deletion of old records', 'the forget']) {
      test(`${name}, while ${call} is on its way: no error`, async () => {
        const world = new World(call === 'the deletion of old records' ? {} : { prunedAt: NOW });
        const tab = world.tab();
        tab.open(VIDEO_A, 'P1');
        if (call !== 'the read') await world.step();
        if (call === 'the save') tab.seek(300);
        if (call === 'the forget') tab.ask({ type: 'forget', videoId: VIDEO_A });
        disconnect(tab);
        world.failNext({ 'the save': 'set', 'the forget': 'remove' }[call] ?? 'get');
        await world.flush();
        assert.deepEqual(plain(tab.state), { name: 'idle', playbackId: null });
        assert.deepEqual(tab.errors, []);
      });
    }

    test(`${name}, and the read succeeds: the video is not moved`, async () => {
      const world = new World({ [KEY_A]: record(300), prunedAt: NOW });
      const tab = world.tab();
      tab.open(VIDEO_A, 'P1');
      disconnect(tab);
      await world.flush();
      assert.equal(tab.video.currentTime, 0);
      assert.deepEqual(plain(tab.state), { name: 'idle', playbackId: null });
    });
  }
});
