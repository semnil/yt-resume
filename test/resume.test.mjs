// T1: the functions of resume.js.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, test } from 'node:test';
import { DAY, NOW, VIDEO_A, VIDEO_B, VIDEO_C, keyOf, loadResume, plain, record } from './helpers/world.mjs';

const resume = loadResume();

describe('the range that is saved', () => {
  const isSavedRange = resume('isSavedRange');
  for (const [position, duration, expected] of [
    [9.9, 1000, false], [10, 1000, true], [979.9, 1000, true], [980, 1000, false], [1000, 1000, false],
    [10, 30, false], [10, 30.1, true], [0, 0, false]
  ]) {
    test(`${position} of ${duration} seconds: ${expected}`, () => {
      assert.equal(isSavedRange(position, duration), expected);
    });
  }
});

describe('the position to restore', () => {
  const restorablePosition = resume('restorablePosition');
  for (const [name, value, expected] of [
    ['a record in the range', record(300), 300],
    ['10 seconds', record(10), 10],
    ['20.1 seconds left', record(979.9), 979.9],
    ['180 days old', record(300, NOW - 180 * DAY), 300],
    ['a millisecond past 180 days', record(300, NOW - 180 * DAY - 1), null],
    ['9.9 seconds', record(9.9), null],
    ['20 seconds left', record(980), null],
    ['no record', undefined, null],
    ['null', null, null],
    ['a string', '300', null],
    ['no position', { u: NOW }, null],
    ['no time', { t: 300 }, null],
    ['a position in a string', record('300'), null],
    ['a time in a string', record(300, String(NOW)), null],
    ['a negative position', record(-1), null],
    ['a negative time', record(300, -1), null],
    ['a position that is not finite', record(Infinity), null],
    ['a time that is not finite', record(300, Infinity), null]
  ]) {
    test(name, () => { assert.equal(restorablePosition(value, 1000, NOW), expected); });
  }
});

describe('deleting old records', () => {
  test('is due without a time, and past 24 hours', () => {
    const isPruneDue = resume('isPruneDue');
    for (const [prunedAt, expected] of [
      [undefined, true], ['x', true], [null, true], [-1, true],
      [NOW, false], [NOW - DAY, false], [NOW - DAY - 1, true]
    ]) assert.equal(isPruneDue(prunedAt, NOW), expected, String(prunedAt));
  });

  test('takes the records that are too old or of another form, and no other key', () => {
    const items = {
      [keyOf(VIDEO_A)]: record(300, NOW - 180 * DAY - 1),
      [keyOf(VIDEO_B)]: record(300, NOW - 180 * DAY),
      [keyOf(VIDEO_C)]: { t: 'x' },
      prunedAt: 1,
      other: { t: 1, u: 1 }
    };
    assert.deepEqual(plain(resume('keysToPrune')(items, NOW)), [keyOf(VIDEO_A), keyOf(VIDEO_C)]);
    assert.deepEqual(plain(resume('recordKeys')(items)), [VIDEO_A, VIDEO_B, VIDEO_C].map(keyOf));
  });
});

describe('a message from page-bridge.js', () => {
  const parse = resume('parsePlayerMessage');
  const message = {
    type: 'pause', videoId: 'aZ09_-aZ09_', playbackId: 'P1', live: false, ad: false, position: 1.5, duration: 60
  };

  test('is read item by item', () => {
    assert.deepEqual(plain(parse(JSON.stringify({ ...message, extra: 1 }))), message);
    const unread = { ...message, videoId: null, playbackId: null, live: null, duration: null };
    assert.deepEqual(plain(parse(JSON.stringify(unread))), unread);
    for (const type of resume('MEDIA_EVENTS')) assert.equal(parse(JSON.stringify({ ...message, type })).type, type);
  });

  for (const [name, change] of [
    ['another type', { type: 'play' }], ['no type', { type: undefined }],
    ['an ID of 10 characters', { videoId: 'a'.repeat(10) }], ['an ID of 12 characters', { videoId: 'a'.repeat(12) }],
    ['an ID with another character', { videoId: 'aaaaaaaaaa.' }], ['an ID in an array', { videoId: ['a'.repeat(11)] }],
    ['no ID', { videoId: undefined }],
    ['an empty playback ID', { playbackId: '' }], ['a playback ID that is a number', { playbackId: 1 }],
    ['no playback ID', { playbackId: undefined }],
    ['live as a number', { live: 0 }], ['no live', { live: undefined }],
    ['ad as null', { ad: null }], ['no ad', { ad: undefined }],
    ['a negative position', { position: -1 }], ['a position of null', { position: null }],
    ['a position in a string', { position: '1' }],
    ['a negative duration', { duration: -1 }], ['no duration', { duration: undefined }]
  ]) {
    test(`is dropped with ${name}`, () => { assert.equal(parse(JSON.stringify({ ...message, ...change })), null); });
  }

  test('is dropped where it is not a JSON object in a string', () => {
    for (const detail of [undefined, null, message, '', '{', 'null', '1', '[]']) assert.equal(parse(detail), null);
  });
});

test('the names shared by the two worlds are the same in page-bridge.js', () => {
  const read = (file, name) => {
    const source = fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    return source.match(new RegExp(`const ${name} = (.+);`))[1];
  };
  for (const name of ['PLAYER_EVENT', 'MEDIA_EVENTS']) {
    assert.equal(read('page-bridge.js', name), read('resume.js', name), name);
  }
});
