import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { AI_TRAILER, FAKE_AWS, cli, env, git, tempDir, tempRepo } from './helpers.mjs';

// A repo with the kit in it, committed, so the stop hook starts quiet.
function kitRepo() {
  const dir = tempRepo();
  assert.equal(cli(['init'], dir).status, 0);
  git(['add', '-A'], dir);
  git(['commit', '-q', '-m', 'Add the kit'], dir);
  return dir;
}

function bridge(dir, mode, payload) {
  const res = spawnSync(process.execPath, [path.join(dir, '.claude', 'hooks', 'bridge.mjs'), `--${mode}`], {
    cwd: dir,
    env: env(),
    input: JSON.stringify(payload),
    encoding: 'utf8',
  });
  assert.equal(res.status, 0, res.stderr);
  return res.stdout.trim() ? JSON.parse(res.stdout) : null;
}

const hermes = (dir, tool_name, tool_input, extra = {}) =>
  bridge(dir, 'hermes', { hook_event_name: 'pre_tool_call', tool_name, tool_input, cwd: dir, session_id: 's1', ...extra });
const opencode = (dir, tool, args) => bridge(dir, 'opencode', { event: 'tool', tool, args, directory: dir, sessionID: 's1' });
const patch = (file) => `*** Begin Patch\n*** Update File: ${file}\n@@\n-a\n+b\n*** End Patch\n`;

function stagedKey() {
  const dir = tempRepo();
  writeFileSync(path.join(dir, 'config.js'), `export const awsKey = '${FAKE_AWS}';\n`);
  git(['add', '-A'], dir);
  return dir;
}

describe('bridge.mjs for Hermes', () => {
  test('blocks write_file and both kinds of patch on a protected file, with the hook reason', () => {
    const dir = kitRepo();
    for (const [tool, input] of [
      ['write_file', { path: 'CLAUDE.md', content: 'x' }],
      ['write_file', { path: path.join(dir, '.claude', 'settings.json'), content: '{}' }],
      ['patch', { path: './AGENTS.md', old_string: 'a', new_string: 'b' }],
      ['patch', { mode: 'patch', patch: patch('.codex/hooks.json') }],
    ]) {
      const out = hermes(dir, tool, input);
      assert.equal(out?.decision, 'block', `${tool} ${JSON.stringify(input)}`);
      assert.match(out.reason, /is a protected file/);
    }
  });

  test('lets an ordinary write and a read through with no output', () => {
    const dir = kitRepo();
    assert.equal(hermes(dir, 'write_file', { path: 'today.md', content: '# Today\n' }), null);
    assert.equal(hermes(dir, 'read_file', { path: 'CLAUDE.md' }), null);
  });

  test('blocks a commit that credits an AI tool and one that adds a key, from the tool workdir', () => {
    const dir = kitRepo();
    const out = hermes(dir, 'terminal', { command: `git commit -m "Fix it\n\n${AI_TRAILER}"` });
    assert.equal(out?.decision, 'block');
    assert.match(out.reason, /credits an AI tool/);
    const keyed = hermes(dir, 'terminal', { command: 'git commit -m "Add config"', workdir: stagedKey() });
    assert.equal(keyed?.decision, 'block');
    assert.match(keyed.reason, /would add a secret/);
    assert.equal(hermes(dir, 'terminal', { command: 'git commit -m "Fix it"' }), null);
  });

  test('pre_verify keeps the agent going once when there are uncommitted changes', () => {
    const dir = kitRepo();
    const stop = () => bridge(dir, 'hermes', { hook_event_name: 'pre_verify', cwd: dir, session_id: 's1' });
    assert.equal(stop(), null);
    writeFileSync(path.join(dir, 'draft.txt'), 'unsaved\n');
    const out = stop();
    assert.equal(out?.decision, 'block');
    assert.match(out.reason, /Uncommitted changes \(1\)/);
    assert.equal(stop(), null, 'the same changes are not raised twice');
  });

  test('when newer Hermes reports its own install folder, checks the call against the repo the bridge is in', () => {
    const dir = kitRepo();
    const install = tempDir();
    mkdirSync(path.join(install, 'hermes_cli'));
    const out = hermes(dir, 'write_file', { path: 'CLAUDE.md', content: 'x' }, { cwd: install, profile: 'default' });
    assert.equal(out?.decision, 'block');
    assert.match(out.reason, /CLAUDE\.md is a protected file/);
    assert.equal(hermes(dir, 'write_file', { path: 'today.md', content: 'x' }, { cwd: install, profile: 'default' }), null);
  });

  test('does nothing outside a repo that has .claude/settings.json', () => {
    const dir = kitRepo();
    const other = tempRepo();
    const out = bridge(dir, 'hermes', { hook_event_name: 'pre_tool_call', tool_name: 'write_file', tool_input: { path: 'CLAUDE.md' }, cwd: other });
    assert.equal(out, null);
  });
});

describe('bridge.mjs for OpenCode', () => {
  test('blocks the 1.x and 2.x edit tools on a protected file', () => {
    const dir = kitRepo();
    for (const [tool, args] of [
      ['write', { filePath: path.join(dir, 'CLAUDE.md'), content: 'x' }],
      ['write', { path: 'CLAUDE.md', content: 'x' }],
      ['edit', { filePath: path.join(dir, '.claude', 'hooks', 'protect-files.mjs'), oldString: 'a', newString: 'b' }],
      ['edit', { path: 'AGENTS.md', oldString: 'a', newString: 'b' }],
      ['apply_patch', { patchText: patch('CLAUDE.md') }],
      ['patch', { patchText: patch('.claude/settings.json') }],
    ]) {
      const out = opencode(dir, tool, args);
      assert.equal(out.decision, 'block', `${tool} ${JSON.stringify(args)}`);
    }
    assert.equal(opencode(dir, 'write', { path: 'today.md', content: 'x' }).decision, 'allow');
    assert.equal(opencode(dir, 'read', { path: 'CLAUDE.md' }).decision, 'allow');
  });

  test('blocks bash (1.x) and shell (2.x) commits that break the rules', () => {
    const dir = kitRepo();
    for (const tool of ['bash', 'shell']) {
      assert.equal(opencode(dir, tool, { command: `git commit -m "Fix\n\n${AI_TRAILER}"` }).decision, 'block', tool);
      assert.equal(opencode(dir, tool, { command: 'git commit -m "Add"', workdir: stagedKey() }).decision, 'block', tool);
      assert.equal(opencode(dir, tool, { command: 'ls' }).decision, 'allow', tool);
    }
  });

  test('the end of a turn returns the stop hook warning for the person and the agent', () => {
    const dir = kitRepo();
    writeFileSync(path.join(dir, 'draft.txt'), 'unsaved\n');
    const out = bridge(dir, 'opencode', { event: 'stop', directory: dir });
    assert.equal(out.decision, 'allow');
    assert.match(out.message, /1 uncommitted change in this repo/);
    assert.match(out.context, /draft\.txt/);
  });
});

describe('bridge.mjs when a hook is broken', () => {
  test('a hook that cannot start blocks with the reason', () => {
    const dir = kitRepo();
    const file = path.join(dir, '.claude', 'settings.json');
    const s = JSON.parse(readFileSync(file, 'utf8'));
    s.hooks.PreToolUse[1].hooks[0].command = 'no-such-command-t13 "$CLAUDE_PROJECT_DIR"';
    writeFileSync(file, JSON.stringify(s));
    const out = opencode(dir, 'write', { path: 'today.md', content: 'x' });
    assert.equal(out.decision, 'block');
    assert.match(out.reason, /couldn't run/);
  });

  test('a settings.json that is not JSON blocks with the fix', () => {
    const dir = kitRepo();
    writeFileSync(path.join(dir, '.claude', 'settings.json'), '{ "hooks": ');
    const out = hermes(dir, 'write_file', { path: 'today.md', content: 'x' });
    assert.equal(out?.decision, 'block');
    assert.match(out.reason, /isn't valid JSON/);
  });

  test('a folder that is not a git repo still finds its settings', () => {
    const dir = tempDir();
    assert.equal(cli(['init', '--dir', dir], dir).status, 0);
    assert.equal(hermes(dir, 'write_file', { path: 'CLAUDE.md', content: 'x' })?.decision, 'block');
  });
});
