// T2: what page-bridge.js sends (section 3 of docs/design.md).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VIDEO_A, World } from './helpers/world.mjs';

const EVENTS = ['emptied', 'loadedmetadata', 'timeupdate', 'seeking', 'seeked', 'pause', 'ended'];

function playing() {
  const tab = new World().tab();
  tab.playback = { video_id: VIDEO_A, cpn: 'P1', isLive: false };
  tab.video.currentTime = 12.5;
  tab.video.duration = 60;
  return tab;
}

test('every event carries the state of the player at that moment', () => {
  const tab = playing();
  for (const type of EVENTS) tab.media(type);
  const message = { videoId: VIDEO_A, playbackId: 'P1', live: false, ad: false, position: 12.5, duration: 60 };
  assert.deepEqual(tab.sent, EVENTS.map((type) => ({ type, ...message })));

  tab.sent.length = 0;
  tab.playback.isLive = true;
  tab.ad(true);
  tab.video.duration = Infinity;
  tab.media('pause');
  assert.deepEqual(tab.sent, [{ type: 'pause', ...message, live: true, ad: true, duration: null }]);
});

test('other media events are not sent', () => {
  const tab = playing();
  for (const type of ['play', 'playing', 'waiting', 'durationchange']) tab.media(type);
  assert.deepEqual(tab.sent, []);
});

test('a video outside the player and an audio element are not sent', () => {
  const tab = playing();
  tab.document.media('timeupdate', { closest: () => tab.player, currentTime: 1, duration: 2 });
  tab.video.player = null;
  tab.media('timeupdate');
  assert.deepEqual(tab.sent, []);
});

for (const [name, change] of [
  ['the ID', (tab) => { delete tab.playback.video_id; }],
  ['the playback', (tab) => { tab.playback.cpn = ''; }],
  ['whether it is live', (tab) => { tab.playback.isLive = undefined; }],
  ['anything, without data', (tab) => { tab.playback = undefined; }],
  ['anything, without the method', (tab) => { delete tab.player.getVideoData; }],
  ['anything, with a method that throws', (tab) => { tab.player.getVideoData = () => { throw new Error('refused'); }; }]
]) {
  test(`not being able to read ${name} is reported once, at a loadedmetadata`, () => {
    const tab = playing();
    change(tab);
    tab.media('timeupdate');
    assert.equal(tab.errors.length, 0);
    tab.media('loadedmetadata');
    tab.media('loadedmetadata');
    assert.equal(tab.errors.length, 1);
    assert.ok([tab.sent[1].videoId, tab.sent[1].playbackId, tab.sent[1].live].includes(null));
    assert.equal(tab.state.name, 'idle');
  });
}

test('the report says what the method threw', () => {
  const tab = playing();
  tab.player.getVideoData = () => { throw new Error('refused'); };
  tab.media('loadedmetadata');
  assert.match(tab.errors[0], /refused/);
});

test('nothing is reported where all of it can be read', () => {
  const tab = playing();
  tab.media('loadedmetadata');
  assert.deepEqual(tab.errors, []);
});
