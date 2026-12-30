// The package: what the manifest and the popup refer to, and what pack.py packs.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const read = (name) => fs.readFileSync(path.join(ROOT, name), 'utf8');
const manifest = JSON.parse(read('manifest.json'));
const LOCALES = ['en', 'ja'];
const catalogs = Object.fromEntries(LOCALES.map((locale) => [locale, JSON.parse(read(`_locales/${locale}/messages.json`))]));

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', timeout: 30_000, ...options });
  assert.equal(result.status, 0, `${result.error ?? ''}${result.stdout}${result.stderr}`);
  return result.stdout;
}

test('the manifest asks for storage alone, on YouTube alone, and stays out of incognito windows', () => {
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.permissions, ['storage']);
  for (const key of ['host_permissions', 'optional_permissions', 'optional_host_permissions', 'background',
    'externally_connectable', 'web_accessible_resources']) assert.equal(key in manifest, false, key);
  assert.equal(manifest.incognito, 'not_allowed');
  assert.equal(manifest.minimum_chrome_version, '111');
  assert.deepEqual(manifest.content_scripts, [
    { matches: ['https://www.youtube.com/*'], js: ['page-bridge.js'], run_at: 'document_start', world: 'MAIN' },
    { matches: ['https://www.youtube.com/*'], js: ['resume.js', 'content.js'], run_at: 'document_start' }
  ]);
});

test('pack.py packs the manifest, the license and every file they refer to, and no other', () => {
  const popup = manifest.action.default_popup;
  const expected = new Set(['manifest.json', 'LICENSE', popup,
    ...manifest.content_scripts.flatMap((script) => script.js),
    ...Object.values(manifest.icons), ...Object.values(manifest.action.default_icon),
    ...[...read(popup).matchAll(/(?:src|href)="([^"]+)"/g)].map((match) => match[1]),
    ...fs.readdirSync(path.join(ROOT, '_locales')).map((locale) => `_locales/${locale}/messages.json`)]);
  assert.deepEqual(run('python3', ['-B', 'pack.py', '--list'], { cwd: ROOT }).trim().split('\n'), [...expected].sort());
});

test('pack.py makes the same zip from the same files, named after the version', () => {
  const box = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'yt-resume-pack-'));
  try {
    const names = run('python3', ['-B', 'pack.py', '--list'], { cwd: ROOT }).trim().split('\n');
    const archives = ['first', 'second'].map((folder) => {
      const copy = path.join(box, folder);
      for (const name of [...names, 'pack.py']) {
        fs.mkdirSync(path.dirname(path.join(copy, name)), { recursive: true });
        fs.copyFileSync(path.join(ROOT, name), path.join(copy, name));
      }
      const archive = run('python3', ['-B', 'pack.py'], { cwd: copy }).trim();
      assert.equal(archive, `yt-resume-${manifest.version_name ?? manifest.version}.zip`);
      return path.join(copy, archive);
    });
    assert.ok(fs.readFileSync(archives[0]).equals(fs.readFileSync(archives[1])));
    const packed = run('python3', ['-c', `
import hashlib, json, sys, zipfile
z = zipfile.ZipFile(sys.argv[1])
print(json.dumps([[e.filename, e.date_time, e.external_attr >> 16, hashlib.sha256(z.read(e)).hexdigest()] for e in z.infolist()]))
`, archives[0]]);
    assert.deepEqual(JSON.parse(packed), names.map((name) => [name, [1980, 1, 1, 0, 0, 0], 0o644,
      createHash('sha256').update(fs.readFileSync(path.join(ROOT, name))).digest('hex')]));
  } finally {
    fs.rmSync(box, { recursive: true, force: true });
  }
});

test('the two catalogs hold the same strings, and the manifest refers to ones they hold', () => {
  assert.equal(manifest.default_locale, 'en');
  assert.deepEqual(Object.keys(catalogs.ja), Object.keys(catalogs.en));
  for (const locale of LOCALES) {
    for (const value of [manifest.name, manifest.description]) {
      const name = value.match(/^__MSG_(\w+)__$/)[1];
      assert.ok(catalogs[locale][name].message, `${locale} ${name}`);
    }
    for (const [name, { message, placeholders }] of Object.entries(catalogs[locale])) {
      assert.deepEqual([...message.matchAll(/\$([A-Z]+)\$/g)].map((match) => match[1].toLowerCase()),
        Object.keys(placeholders ?? {}), `${locale} ${name}`);
      assert.deepEqual(placeholders, catalogs.en[name].placeholders, `${locale} ${name}`);
    }
    // The Chrome Web Store refuses a longer one.
    assert.ok(catalogs[locale].extDescription.message.length <= 132, locale);
  }
});

test('the icons have the sizes the manifest gives them', () => {
  assert.deepEqual(manifest.action.default_icon, manifest.icons);
  for (const [size, name] of Object.entries(manifest.icons)) {
    const image = fs.readFileSync(path.join(ROOT, name));
    assert.equal(image.toString('latin1', 1, 4), 'PNG', name);
    assert.deepEqual([image.readUInt32BE(16), image.readUInt32BE(20)], [Number(size), Number(size)], name);
  }
});
