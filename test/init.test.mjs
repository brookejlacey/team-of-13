import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { MANIFEST } from '../src/init.mjs';
import { cli, git, tempDir, tempRepo } from './helpers.mjs';

test('init writes every kit file into an empty repo and lists them', () => {
  const dir = tempRepo();
  const res = cli(['init'], dir);
  assert.equal(res.status, 0, res.stderr);
  for (const [, dest] of MANIFEST) {
    assert.ok(existsSync(path.join(dir, dest)), dest);
    assert.match(res.stdout, new RegExp(`wrote {4}${dest.replace(/[.*]/g, '\\$&')}\\n`));
  }
  assert.doesNotMatch(res.stdout, /skipped/);
});

test('init never overwrites: a second run skips everything, and a file you wrote is kept', () => {
  const dir = tempRepo();
  writeFileSync(path.join(dir, 'CLAUDE.md'), '# My own rules\n');
  const first = cli(['init'], dir);
  assert.match(first.stdout, /skipped {2}CLAUDE\.md \(already exists/);
  assert.match(first.stdout, /Your CLAUDE\.md was kept/);
  assert.equal(readFileSync(path.join(dir, 'CLAUDE.md'), 'utf8'), '# My own rules\n');

  const second = cli(['init', '--json'], dir);
  const result = JSON.parse(second.stdout);
  assert.deepEqual(result.wrote, []);
  assert.equal(result.skipped.length, MANIFEST.length);
});

test('init finds the repo root from a subfolder, and --dir overrides it', () => {
  const dir = tempRepo();
  mkdirSync(path.join(dir, 'src'));
  cli(['init'], path.join(dir, 'src'));
  assert.ok(existsSync(path.join(dir, 'CLAUDE.md')));
  assert.ok(!existsSync(path.join(dir, 'src', 'CLAUDE.md')));

  const other = tempDir();
  cli(['init', '--dir', other], dir);
  assert.ok(existsSync(path.join(other, '.claude', 'settings.json')));
});

test('init --git-hooks installs executable pre-commit and commit-msg hooks, never over existing ones', () => {
  const dir = tempRepo();
  writeFileSync(path.join(dir, '.git', 'hooks', 'commit-msg'), '#!/bin/sh\nexit 0\n');
  const res = cli(['init', '--git-hooks'], dir);
  assert.match(res.stdout, /wrote {4}\.git\/hooks\/pre-commit/);
  assert.match(res.stdout, /skipped {2}\.git\/hooks\/commit-msg/);
  assert.ok(statSync(path.join(dir, '.git', 'hooks', 'pre-commit')).mode & 0o100);
  assert.equal(readFileSync(path.join(dir, '.git', 'hooks', 'commit-msg'), 'utf8'), '#!/bin/sh\nexit 0\n');
});

test('init --git-hooks leaves hooks alone when core.hooksPath points elsewhere', () => {
  const dir = tempRepo();
  git(['config', 'core.hooksPath', '.husky'], dir);
  const res = cli(['init', '--git-hooks'], dir);
  assert.match(res.stdout, /core\.hooksPath is set to \.husky/);
  assert.ok(!existsSync(path.join(dir, '.husky')));
  assert.ok(!existsSync(path.join(dir, '.git', 'hooks', 'pre-commit')));
});

test('the settings template registers every hook the CLAUDE.md template names', () => {
  const dir = tempRepo();
  cli(['init'], dir);
  const claude = readFileSync(path.join(dir, 'CLAUDE.md'), 'utf8');
  const settings = readFileSync(path.join(dir, '.claude', 'settings.json'), 'utf8');
  const codex = readFileSync(path.join(dir, '.codex', 'hooks.json'), 'utf8');
  const named = [...claude.matchAll(/Hook: `([^`]+)`/g)].map((m) => m[1]);
  assert.equal(named.length, 4);
  for (const name of named) {
    assert.ok(settings.includes(`.claude/hooks/${name}`), name);
    assert.ok(codex.includes(`.claude/hooks/${name}`), name);
    assert.ok(existsSync(path.join(dir, '.claude', 'hooks', name)), name);
  }
});

test('init keeps the morning job notes and summary out of git, adding only the lines that are missing', () => {
  const dir = tempRepo();
  const res = cli(['init'], dir);
  assert.match(res.stdout, /wrote {4}today\.md and notes\.md to \.gitignore\n/);
  assert.equal(readFileSync(path.join(dir, '.gitignore'), 'utf8'), '# The morning job: your notes and its summary stay out of git\ntoday.md\nnotes.md\n');

  const other = tempRepo();
  writeFileSync(path.join(other, '.gitignore'), 'node_modules/\n/notes.md');
  const second = cli(['init'], other);
  assert.match(second.stdout, /added {4}today\.md to \.gitignore\n/);
  assert.equal(readFileSync(path.join(other, '.gitignore'), 'utf8'), 'node_modules/\n/notes.md\n\n# The morning job: your notes and its summary stay out of git\ntoday.md\n');
  assert.doesNotMatch(cli(['init'], other).stdout, /gitignore/);
  assert.deepEqual(JSON.parse(cli(['init', '--json'], other).stdout).gitignore.added, []);
});

test('hermes prints config lines that point at this repo, and the approval step', () => {
  const dir = tempRepo();
  cli(['init'], dir);
  const res = cli(['hermes'], dir);
  assert.equal(res.status, 0, res.stderr);
  const bridge = JSON.stringify(path.join(dir, '.claude', 'hooks', 'bridge.mjs'));
  assert.match(res.stdout, /^hooks:\n {2}pre_tool_call:\n {4}- matcher: "terminal\|write_file\|patch"\n/m);
  assert.ok(res.stdout.includes(`${bridge} --hermes'`), res.stdout);
  assert.match(res.stdout, /fail_closed: true\n {2}pre_verify:\n/);
  assert.match(res.stdout, /hermes --accept-hooks chat -q "Say ok" -Q/);
  assert.doesNotMatch(res.stdout, /is missing/);
  const bare = tempRepo();
  assert.match(cli(['hermes'], bare).stdout, /bridge\.mjs is missing\. Run `npx @brookelacey\/team-of-13 init` first\./);
});
