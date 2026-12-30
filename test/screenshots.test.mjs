// The screenshots of the README and the store listing: what gen_screenshots.py
// draws, and that the committed ones are what it draws now.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const FOLDER = 'docs/screenshots';
const read = (name) => fs.readFileSync(path.join(ROOT, name), 'utf8');
const python = (args, cwd = ROOT) => spawnSync('python3', ['-B', ...args], { encoding: 'utf8', timeout: 60_000, cwd });
const generate = (args, cwd) => python(['gen_screenshots.py', ...args], cwd);

const NO_PILLOW = python(['-c', 'import PIL']).status !== 0 && 'Pillow is not installed';
const names = fs.readdirSync(path.join(ROOT, FOLDER)).filter((name) => name.endsWith('.png')).sort();

/** Runs `use` with a copy of what the generator reads and writes. */
function withCopy(use) {
  const box = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'yt-resume-screenshots-'));
  try {
    for (const name of ['gen_screenshots.py', 'popup.css', '_locales', 'tools/fonts', FOLDER]) {
      fs.cpSync(path.join(ROOT, name), path.join(box, name), { recursive: true });
    }
    use(box, (name, change) => {
      const file = path.join(box, name);
      const before = fs.readFileSync(file, 'utf8');
      const after = change(before);
      assert.notEqual(after, before, name);
      fs.writeFileSync(file, after);
    });
  } finally {
    fs.rmSync(box, { recursive: true, force: true });
  }
}

test('the pictures show the elements of the popup in its order, each with the message the popup gives it', () => {
  const listed = python(['-c', 'import json, gen_screenshots as g; print(json.dumps(g.POPUP))']);
  assert.equal(listed.status, 0, listed.stderr);
  const drawn = JSON.parse(listed.stdout);
  const elements = [...read('popup.html').matchAll(/<(p|button) id="(\w+)"([^>]*)>/g)]
    .filter(([, , id]) => !['notRecorded', 'error'].includes(id));
  assert.deepEqual(drawn.map(([id, kind]) => [id, kind]),
    elements.map(([, tag, id]) => [id, tag === 'p' ? 'text' : 'button']));
  const script = read('popup.js');
  for (const [index, [id, , message]] of drawn.entries()) {
    const inPage = elements[index][3].match(/data-i18n="(\w+)"/)?.[1];
    if (inPage) assert.equal(message, inPage, id);
    else assert.ok(script.includes(`getMessage('${message}', [`), `${id} ${message}`);
  }
});

test('each README shows every picture of its language, and there is no other picture', () => {
  const linked = Object.entries({ en: 'README.md', ja: 'README.ja.md' }).flatMap(([language, name]) => {
    const found = [...read(name).matchAll(/!\[[^\]]+\]\(docs\/screenshots\/([^)]+)\)/g)].map((match) => match[1]);
    assert.deepEqual(found, ['resume', 'popup', 'delete'].map((sheet) => `${sheet}_${language}.png`));
    return found;
  });
  assert.deepEqual(linked.sort(), names);
});

test('the pictures have a size the Chrome Web Store takes', () => {
  for (const name of names) {
    const file = fs.readFileSync(path.join(ROOT, FOLDER, name));
    assert.deepEqual([file.readUInt32BE(16), file.readUInt32BE(20)], [640, 400], name);
  }
});

test('the number of days the pictures show is the one the extension uses', () => {
  const days = read('resume.js').match(/RECORD_LIFETIME_MS = (\d+) \* DAY_MS/)[1];
  for (const language of ['en', 'ja']) {
    assert.equal(JSON.parse(read(`_locales/${language}/messages.json`)).expiry.placeholders.days.example, days, language);
  }
});

test('a wrong argument is refused, and nothing is written', () => {
  withCopy((box) => {
    const before = fs.readdirSync(box, { recursive: true }).sort();
    for (const args of [['--chek'], ['--ch'], ['--out'], ['--check', '--out', 'elsewhere'], ['elsewhere']]) {
      assert.equal(generate(args, box).status, 2, args.join(' '));
    }
    assert.deepEqual(fs.readdirSync(box, { recursive: true }).sort(), before);
  });
});

test('no annotation is evaluated, so the script loads on the Python 3.9 of macOS', () => {
  const read = python(['-c', 'import gen_screenshots as g; print(repr(g.style.__annotations__["default"]))']);
  assert.equal(read.stdout.trim(), "'str | None'", read.stderr);
});

test('the committed pictures are what the code draws', { skip: NO_PILLOW }, () => {
  const checked = generate(['--check']);
  assert.equal(checked.status, 0, checked.stderr);
});

test('--check names a picture that is changed, missing, broken or drawn by nothing', { skip: NO_PILLOW }, () => {
  withCopy((box) => {
    const at = (name) => path.join(box, FOLDER, name);
    fs.copyFileSync(at('popup_ja.png'), at('popup_en.png'));
    fs.rmSync(at('delete_en.png'));
    fs.writeFileSync(at('resume_ja.png'), 'not a picture');
    fs.copyFileSync(at('popup_ja.png'), at('settings_ja.png'));
    const checked = generate(['--check'], box);
    assert.equal(checked.status, 1);
    assert.deepEqual(checked.stderr.match(/^\S+\.png: [a-z ]+[a-z]/gm), [
      'popup_en.png: differs from what the code draws', 'delete_en.png: cannot be read',
      'resume_ja.png: cannot be read', 'settings_ja.png: drawn by nothing']);
    assert.ok(!fs.existsSync(at('delete_en.png')));
  });
});

test('the wording and the colors come from the popup, so a change to either shows', { skip: NO_PILLOW }, () => {
  withCopy((box, edit) => {
    const differing = () => generate(['--check'], box).stderr.match(/^\S+\.png/gm);
    edit('_locales/ja/messages.json', (text) => text.replace('すべて消す', '全部消す'));
    assert.deepEqual(differing(), ['popup_ja.png']);
    edit('popup.css', (text) => text.replace('background: #ff8fb1', 'background: #ff0000'));
    assert.deepEqual(differing(), ['delete_en.png', 'popup_ja.png', 'delete_ja.png']);
    assert.equal(generate([], box).status, 0);
    assert.equal(differing(), null);
  });
});

test('what does not fit, or is not there any more, stops the drawing before a picture is written', { skip: NO_PILLOW }, () => {
  for (const [name, change, said] of [
    ['_locales/en/messages.json', (text) => text.replace('Delete the position of this video', 'Delete the position of the video in this tab'), /does not fit on one line/],
    ['_locales/en/messages.json', (text) => text.replace('This cannot be undone.', 'This cannot be undone. '.repeat(6)), /the popup needs \d+ px/],
    ['_locales/ja/messages.json', (text) => text.replace('"deleteAll"', '"deleteEvery"'), /_locales\/ja has no message deleteAll,/],
    ['popup.css', (text) => text.replace('#confirm {', '#ask {'), /popup\.css has no gap for #confirm,/],
    ['popup.css', (text) => text.replace('font-size: 14px', 'font-size: 1.1em'), /the font-size of h1 in popup\.css is not in px/],
    ['popup.css', (text) => text.replace('color: #4ecdc4', 'color: teal'), /the color of h1 in popup\.css is not a color/]
  ]) {
    withCopy((box, edit) => {
      edit(name, change);
      const drawn = generate(['--out', 'drawn'], box);
      assert.equal(drawn.status, 1, drawn.stderr);
      assert.match(drawn.stderr, said);
      assert.ok(!fs.existsSync(path.join(box, 'drawn')));
    });
  }
});

test('a font that cannot be read is no difference between pictures: it answers 3', { skip: NO_PILLOW }, () => {
  withCopy((box) => {
    fs.rmSync(path.join(box, 'tools/fonts/MPLUS1p-Bold.ttf'));
    const checked = generate(['--check'], box);
    assert.equal(checked.status, 3, checked.stderr);
    assert.match(checked.stderr, /MPLUS1p-Bold\.ttf cannot be read/);
  });
});

test('a picture that cannot be written stops the run and leaves nothing half-written', { skip: NO_PILLOW }, () => {
  withCopy((box) => {
    const taken = path.join(box, FOLDER, 'popup_en.png');
    fs.rmSync(taken);
    fs.mkdirSync(taken);
    const before = fs.readdirSync(path.join(box, FOLDER)).sort();
    const drawn = generate([], box);
    assert.equal(drawn.status, 1);
    assert.match(drawn.stderr, /could not write the pictures/);
    assert.deepEqual(fs.readdirSync(path.join(box, FOLDER)).sort(), before);
  });
});

test('where Pillow is missing, the arguments are still read, and drawing answers 3', () => {
  withCopy((box) => {
    fs.mkdirSync(path.join(box, 'PIL'));
    fs.writeFileSync(path.join(box, 'PIL/__init__.py'), 'raise ImportError("no Pillow here")\n');
    for (const [args, status] of [[[], 3], [['--check'], 3], [['--chek'], 2]]) {
      assert.equal(generate(args, box).status, status, args.join(' '));
    }
  });
});
