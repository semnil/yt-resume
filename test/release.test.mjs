// The release path: the scripts under tools/ and the workflows that run them.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const tool = (name) => path.join(ROOT, 'tools', name);
const workflow = (name) => fs.readFileSync(path.join(ROOT, '.github/workflows', name), 'utf8');
const ci = workflow('ci.yaml');
const release = workflow('release.yaml');
const tagRelease = workflow('tag-release.yaml');

// Git finds the repository of the caller through these, and reads the caller's own settings.
for (const name of Object.keys(process.env)) if (name.startsWith('GIT_')) delete process.env[name];
Object.assign(process.env, { GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: '1' });

let box;
beforeEach(() => { box = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'yt-resume-release-')); });
afterEach(() => { fs.rmSync(box, { recursive: true, force: true }); });

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', timeout: 30_000, ...options });
  assert.ifError(result.error);
  return { ...result, said: result.stdout + result.stderr };
}

/** One job of a workflow, from its key to the next one. */
function jobOf(text, name) {
  const [, rest] = text.split(new RegExp(`\\n {2}${name}:\\n`));
  assert.ok(rest, `job ${name}`);
  return rest.split(/\n {2}[\w-]+:\n/)[0];
}

describe('tools/check-tag.sh', () => {
  function ask(refType, ref) {
    const out = path.join(box, 'out');
    fs.writeFileSync(out, '');
    const result = run('bash', [tool('check-tag.sh')], {
      env: { ...process.env, GITHUB_REF_TYPE: refType, GITHUB_REF_NAME: ref, GITHUB_OUTPUT: out, RUNNER_DEBUG: '' }
    });
    return { ...result, flags: fs.readFileSync(out, 'utf8').split('\n').filter(Boolean) };
  }

  for (const [refType, ref, flags] of [
    ['tag', 'v1.2.3', ['validTag=true', 'prerelease=false', 'version=v1.2.3']],
    ['tag', 'v1.2.3-rc1', ['validTag=true', 'prerelease=true', 'version=v1.2.3-rc1']],
    ['branch', 'main', ['validTag=false']],
    ['branch', 'v1.2.3', ['validTag=false']]
  ]) {
    test(`a run on ${refType} ${ref} passes`, () => {
      const result = ask(refType, ref);
      assert.equal(result.status, 0, result.said);
      assert.deepEqual(result.flags, flags);
    });
  }

  for (const ref of ['v1.2', 'v1.2.3.4', 'v1.2.3-nightly']) {
    test(`a run on tag ${ref} is refused`, () => {
      const result = ask('tag', ref);
      assert.notEqual(result.status, 0);
      assert.match(result.said, /names no release/);
      assert.deepEqual(result.flags, []);
    });
  }
});

describe('tools/verify-version.sh', () => {
  function ask(manifest, tag) {
    const file = path.join(box, 'manifest.json');
    fs.writeFileSync(file, JSON.stringify(manifest));
    return run('bash', [tool('verify-version.sh'), file, tag]);
  }

  for (const [manifest, tag] of [
    [{ version: '1.2.0' }, 'v1.2.0'],
    [{ version: '1.2.0', version_name: '1.2.0-rc1' }, 'v1.2.0-rc1']
  ]) {
    test(`${tag} meets ${JSON.stringify(manifest)}`, () => {
      const result = ask(manifest, tag);
      assert.equal(result.status, 0, result.said);
    });
  }

  for (const [manifest, tag, why] of [
    [{ version: '1.2.0' }, 'v1.2.1', /does not match tag/],
    [{ version: '1.2.0', version_name: '1.2.0-rc1' }, 'v1.2.0', /does not match tag/],
    [{ version: '1.0.1', version_name: '1.0.10-rc1' }, 'v1.0.10-rc1', /does not begin with version/],
    [{}, 'v1.2.0', /names no version/]
  ]) {
    test(`${tag} does not meet ${JSON.stringify(manifest)}`, () => {
      const result = ask(manifest, tag);
      assert.notEqual(result.status, 0);
      assert.match(result.said, why);
    });
  }

  test("a run on a tag of this repository's version passes both checks of release.yaml", () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
    const env = {
      ...process.env,
      GITHUB_REF_TYPE: 'tag',
      GITHUB_REF_NAME: `v${manifest.version_name ?? manifest.version}`,
      GITHUB_OUTPUT: path.join(box, 'out')
    };
    for (const name of ['check-tag.sh', 'verify-version.sh']) {
      const result = run('bash', [tool(name)], { cwd: ROOT, env });
      assert.equal(result.status, 0, result.said);
    }
  });
});

describe('tools/tag-plan.sh', () => {
  const git = (...args) => {
    const result = run('git', args, { cwd: box });
    assert.equal(result.status, 0, result.said);
    return result.stdout.trim();
  };
  const commit = (manifest) => {
    if (manifest) fs.writeFileSync(path.join(box, 'manifest.json'), JSON.stringify(manifest));
    git('add', '.');
    git('commit', '-q', '--allow-empty', '-m', 'commit');
    return git('rev-parse', 'HEAD');
  };
  const plan = (sha) => run('bash', [tool('tag-plan.sh'), sha], { cwd: box });

  beforeEach(() => {
    git('init', '-q', '-b', 'main');
    for (const [key, value] of [['user.name', 'test'], ['user.email', 'test@example.invalid'], ['commit.gpgsign', 'false']]) git('config', key, value);
  });

  test('names the tag of the commit it is given, where the version moved', () => {
    commit({ version: '1.0.9' });
    const bump = commit({ version: '1.0.10', version_name: '1.0.10-rc1' });
    commit({ version: '1.0.10' });
    assert.equal(plan(bump).stdout, 'v1.0.10-rc1\n');
    assert.equal(plan('HEAD').stdout, 'v1.0.10\n');
  });

  test('names nothing for the first commit, and where the version did not move', () => {
    for (const manifest of [{ version: '1.0.9' }, { version: '1.0.9', name: 'x' }]) {
      const result = plan(commit(manifest));
      assert.equal(result.status, 0, result.said);
      assert.equal(result.stdout, '');
    }
  });

  test('refuses a version the release path declines, and a parent without a manifest', () => {
    commit(null);
    for (const [manifest, why] of [
      [{ version: '1.0.9' }, /cannot read manifest\.json/],
      [{ version: '1.0.10', version_name: '1.0.10-nightly' }, /names no release/],
      [{ version: '1.0.1', version_name: '1.0.11-rc1' }, /does not begin with version/]
    ]) {
      const result = plan(commit(manifest));
      assert.notEqual(result.status, 0);
      assert.equal(result.stdout, '');
      assert.match(result.stderr, why);
    }
  });
});

describe('the workflows', () => {
  test('a release runs what CI runs before it packs, apart from what needs a package', () => {
    const commands = (job) => [...job.matchAll(/^ {8}run: (.+)$/gm)].map((match) => match[1]);
    // The pictures are not in the archive, and the job that packs it can write to the repository.
    const ofPictures = (command) => /^pip install |^python3 gen_screenshots\.py /.test(command);
    const build = jobOf(release, 'build');
    const inCi = commands(jobOf(ci, 'test'));
    const checks = inCi.filter((command) => !ofPictures(command));
    assert.ok(checks.includes('bash tools/test.sh'));
    assert.ok(inCi.includes('python3 gen_screenshots.py --check'));
    assert.doesNotMatch(release, /pip install|gen_screenshots/);
    const packs = build.indexOf('python3 pack.py');
    assert.ok(packs > 0);
    for (const check of [...checks, 'bash tools/verify-version.sh']) {
      const at = build.indexOf(`\n        run: ${check}\n`);
      assert.ok(at >= 0 && at < packs, check);
    }
    assert.ok(release.includes('\n        run: bash tools/check-tag.sh\n'));
  });

  test('a release is made on a valid tag alone', () => {
    const made = jobOf(release, 'release').split(/\n {6}- /).filter((step) => step.includes('action-gh-release'));
    assert.equal(made.length, 1);
    assert.ok(made[0].includes("if: needs.check-event.outputs.validTag == 'true'"));
    assert.match(made[0], /^ {10}draft: true$/m);
  });

  test('tagging follows a CI run that passed on a push to main', () => {
    assert.match(ci, /^name: CI\n/);
    assert.match(ci, /\n {2}push:\n {4}branches: \[main\]\n/);
    assert.match(tagRelease, /\n {2}workflow_run:\n {4}workflows: \[CI\]\n {4}types: \[completed\]\n {4}branches: \[main\]\n/);
    assert.ok(tagRelease.includes("if: github.event.workflow_run.conclusion == 'success' && github.event.workflow_run.event == 'push'"));
    // tag-plan.sh compares the commit with its parent.
    assert.match(tagRelease, /^ {10}fetch-depth: 0$/m);
  });
});

// The step of tag-release.yaml, run as GitHub runs it, with git, gh and
// tools/tag-plan.sh replaced by stubs that log what they are asked.
describe('the step that tags', () => {
  const HEAD = 'a'.repeat(40);
  const OTHER = 'b'.repeat(40);

  function runStep({ plan = 'v1.0.10', remote = '', releases = 0 }) {
    const [, body] = tagRelease.split('        run: |\n');
    const script = body.split('\n').map((line) => line.slice(10)).join('\n');
    const log = path.join(box, 'log');
    fs.writeFileSync(log, '');
    fs.mkdirSync(path.join(box, 'bin'));
    fs.mkdirSync(path.join(box, 'tools'));
    const stub = (name, lines) => {
      fs.writeFileSync(path.join(box, name), ['#!/usr/bin/env bash', `echo "${path.basename(name)} $*" >> "$STUB_LOG"`, lines, ''].join('\n'), { mode: 0o755 });
    };
    stub('bin/git', 'if [[ "$1" == ls-remote ]]; then printf "%s" "$STUB_REMOTE"; fi');
    stub('bin/gh', 'if [[ "$1 $2" == "run list" ]]; then echo "$STUB_RELEASES"; fi');
    stub('tools/tag-plan.sh', 'printf "%s" "$STUB_PLAN"');
    fs.writeFileSync(path.join(box, 'step.sh'), `PATH="${path.join(box, 'bin')}:$PATH"\n${script}`);
    const result = run('bash', ['--noprofile', '--norc', '-eo', 'pipefail', 'step.sh'], {
      cwd: box,
      env: {
        ...process.env, HEAD_SHA: HEAD, RUNNER_DEBUG: '', STUB_LOG: log, STUB_PLAN: plan, STUB_REMOTE: remote, STUB_RELEASES: String(releases)
      }
    });
    const calls = fs.readFileSync(log, 'utf8').split('\n').filter(Boolean);
    return { ...result, acts: calls.filter((call) => /^git (tag|push)|^gh workflow run/.test(call)) };
  }

  const TAGS = [`git tag v1.0.10 ${HEAD}`, 'git push origin refs/tags/v1.0.10'];
  const DISPATCH = 'gh workflow run release.yaml --ref v1.0.10';
  for (const [name, given, status, acts] of [
    ['no version bump', { plan: '' }, 0, []],
    ['a new tag', {}, 0, [...TAGS, DISPATCH]],
    ['the tag is at this commit, and no release ran', { remote: `${HEAD}\trefs/tags/v1.0.10\n` }, 0, [DISPATCH]],
    ['the tag is at this commit, and a release ran', { remote: `${HEAD}\trefs/tags/v1.0.10\n`, releases: 1 }, 0, []],
    ['an annotated tag that names this commit', { remote: `${OTHER}\trefs/tags/v1.0.10\n${HEAD}\trefs/tags/v1.0.10^{}\n` }, 0, [DISPATCH]],
    ['the tag is at another commit', { remote: `${OTHER}\trefs/tags/v1.0.10\n` }, 1, []]
  ]) {
    test(name, () => {
      const result = runStep(given);
      assert.equal(result.status, status, result.said);
      assert.deepEqual(result.acts, acts);
    });
  }
});
