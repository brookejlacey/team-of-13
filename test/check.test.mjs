import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { cli, git, tempDir, tempRepo } from './helpers.mjs';

const SHIPPED = ['block-secrets.mjs', 'block-ai-attribution.mjs', 'protect-files.mjs', 'stop-uncommitted.mjs'];
const PREFIXES = ['', 'codex-', 'opencode-', 'hermes-'];
// The bad or good probe of one hook, for every agent the kit sets up.
const probes = (name, ...kinds) => PREFIXES.flatMap((p) => kinds.map((k) => `${p}hook-probe-${k}:${name}`)).sort();
const YOURS = ['committed', 'own-decision', 'own-memory', 'own-rule'];

function freshKit() {
  const dir = tempRepo();
  const res = cli(['init'], dir);
  assert.equal(res.status, 0, res.stderr);
  return dir;
}

function commitAll(dir) {
  git(['add', '-A'], dir);
  git(['commit', '-q', '--allow-empty', '-m', 'Update the rules'], dir);
}

const MEMORY = `---
name: feedback_no_force_push
description: Never force-push to main.
type: feedback
---

**Rule.** Never force-push to main.

**Why.** A force push to main erased a teammate's commit.

**How to apply.** Push a new commit that reverts the change instead.
`;

// What a learner has after role 1: the kit plus one rule, one memory and one decision of their
// own, all committed.
function finishedKit() {
  const dir = freshKit();
  const claude = path.join(dir, 'CLAUDE.md');
  writeFileSync(claude, readFileSync(claude, 'utf8').replace('## Rules\n\n', '## Rules\n\n- Run `npm test` before every commit.\n'));
  writeFileSync(path.join(dir, 'memory', 'feedback_no_force_push.md'), MEMORY);
  appendFileSync(path.join(dir, 'memory', 'MEMORY.md'), '- [Never force-push to main](feedback_no_force_push.md), revert instead\n');
  const decisions = path.join(dir, 'DECISIONS.md');
  writeFileSync(
    decisions,
    readFileSync(decisions, 'utf8').replace(
      '## 2026-01-15',
      '## 2026-02-01: Plain CSS over a component library\n\n**Decided.** Plain CSS.\n\n**Why.** Three pages.\n\n**Rules out.** A design system for now.\n\n## 2026-01-15',
    ),
  );
  commitAll(dir);
  return dir;
}

// Commits whatever the test changed first, so only the change itself can fail.
function runCheck(dir, { commit = true, args = [] } = {}) {
  if (commit) commitAll(dir);
  const res = cli(['check', '1', '--json', ...args], dir);
  const result = JSON.parse(res.stdout);
  return { res, result, failed: result.checks.filter((c) => c.status === 'fail').map((c) => c.id).sort() };
}

const find = (result, id) => result.checks.find((c) => c.id === id);
const settingsPath = (dir) => path.join(dir, '.claude', 'settings.json');
const codexPath = (dir) => path.join(dir, '.codex', 'hooks.json');
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const writeJson = (file, s) => writeFileSync(file, JSON.stringify(s, null, 2));
const hookPath = (dir, name) => path.join(dir, '.claude', 'hooks', name);
const editClaude = (dir, fn) => {
  const p = path.join(dir, 'CLAUDE.md');
  writeFileSync(p, fn(readFileSync(p, 'utf8')));
};

function unregister(file, name) {
  const s = readJson(file);
  for (const groups of Object.values(s.hooks)) {
    for (const g of groups) g.hooks = g.hooks.filter((h) => !h.command.includes(name));
  }
  writeJson(file, s);
}

// ---------- the learner's own work ----------

test('a fresh init fails exactly the four checks for your own work', () => {
  const dir = freshKit();
  const { res, result, failed } = runCheck(dir, { commit: false });
  assert.equal(res.status, 1);
  assert.deepEqual(failed, YOURS);
  assert.equal(result.passed, false);
  for (const id of YOURS) assert.equal(find(result, id).group, 'yours');
  assert.match(find(result, 'own-rule').fix, /still one the kit shipped/);
  assert.match(find(result, 'own-decision').fix, /only the example/);
  assert.match(find(result, 'committed').fix, /git add CLAUDE\.md/);
});

test('a finished kit passes every check, for Claude Code and Codex, and exits 0', () => {
  const dir = finishedKit();
  const { res, result, failed } = runCheck(dir, { commit: false });
  assert.deepEqual(failed, []);
  assert.equal(res.status, 0);
  assert.equal(result.passed, true);
  assert.equal(result.role, 1);
  for (const name of SHIPPED) {
    for (const id of [`hook-probe-bad:${name}`, `hook-probe-good:${name}`, `codex-hook-probe-bad:${name}`, `codex-hook-probe-good:${name}`]) {
      assert.equal(find(result, id)?.status, 'pass', id);
    }
  }
  assert.equal(find(result, 'own-rule').rules, 1);
  assert.equal(find(result, 'own-memory').memories, 1);
});

test('the text report groups the checks and ends with the total', () => {
  const dir = finishedKit();
  const res = cli(['check'], dir);
  assert.equal(res.status, 0, res.stdout);
  assert.match(res.stdout, /^team-of-13, role 1: Chief of staff\n\nRules and hooks\n/);
  assert.match(res.stdout, /\nCodex\n/);
  assert.match(res.stdout, /\nYour work\n {2}PASS {2}CLAUDE\.md has 1 rule you wrote\n/);
  assert.match(res.stdout, /PASS {2}block-secrets\.mjs blocks a commit that adds a fake API key/);
  assert.match(res.stdout, /All \d+ checks passed\.\n$/);
});

test('check works from a subfolder of the repo', () => {
  const dir = finishedKit();
  const res = cli(['check', '1'], path.join(dir, 'memory'));
  assert.equal(res.status, 0, res.stdout);
});

test('a memory you wrote counts only when the index links it and it has frontmatter', () => {
  const dir = freshKit();
  writeFileSync(path.join(dir, 'memory', 'feedback_no_force_push.md'), MEMORY);
  let { result } = runCheck(dir);
  assert.equal(find(result, 'own-memory').status, 'fail');
  assert.match(find(result, 'own-memory').fix, /doesn't link to feedback_no_force_push\.md/);

  appendFileSync(path.join(dir, 'memory', 'MEMORY.md'), '- [Force push](feedback_no_force_push.md)\n');
  writeFileSync(path.join(dir, 'memory', 'feedback_no_force_push.md'), 'Never force-push to main.\n');
  ({ result } = runCheck(dir));
  assert.match(find(result, 'own-memory').fix, /needs frontmatter/);

  writeFileSync(path.join(dir, 'memory', 'feedback_no_force_push.md'), MEMORY);
  ({ result } = runCheck(dir));
  assert.equal(find(result, 'own-memory').status, 'pass');
});

test('an uncommitted change to the rules fails the commit check and names the file', () => {
  const dir = finishedKit();
  editClaude(dir, (t) => t.replace('## Rules\n\n', '## Rules\n\n- Use pnpm, never npm.\n'));
  const { failed, result } = runCheck(dir, { commit: false });
  assert.deepEqual(failed, ['committed']);
  assert.deepEqual(find(result, 'committed').uncommitted, ['CLAUDE.md']);
  assert.match(find(result, 'committed').fix, /git add CLAUDE\.md && git commit/);
});

test('a kit that git ignores fails the commit check with the way to find the rule', () => {
  const dir = finishedKit();
  git(['rm', '-r', '-q', '--cached', '.claude'], dir);
  writeFileSync(path.join(dir, '.gitignore'), '.claude/\n');
  const { failed, result } = runCheck(dir);
  assert.deepEqual(failed, ['committed']);
  assert.match(find(result, 'committed').fix, /git ignores \.claude\/settings\.json/);
  assert.match(find(result, 'committed').fix, /git check-ignore -v/);
});

test('a folder that is not a git repo fails the commit check', () => {
  const dir = tempDir();
  cli(['init', '--dir', dir], dir);
  const res = cli(['check', '1', '--json', '--dir', dir], dir);
  const result = JSON.parse(res.stdout);
  assert.match(find(result, 'committed').fix, /isn't a git repo/);
});

// ---------- the rules file ----------

test('missing CLAUDE.md fails', () => {
  const dir = finishedKit();
  rmSync(path.join(dir, 'CLAUDE.md'));
  const { res, failed } = runCheck(dir);
  assert.equal(res.status, 1);
  assert.ok(failed.includes('claude-md-exists'));
  assert.ok(failed.includes('claude-md-names-hooks'));
  assert.ok(failed.includes('own-rule'));
});

test('oversize CLAUDE.md fails the size budget and nothing else', () => {
  const dir = finishedKit();
  appendFileSync(path.join(dir, 'CLAUDE.md'), '\n' + '- an extra rule line that runs long\n'.repeat(250));
  const { res, failed, result } = runCheck(dir);
  assert.equal(res.status, 1);
  assert.deepEqual(failed, ['claude-md-size']);
  assert.match(find(result, 'claude-md-size').fix, /memory\//);
});

test('a CLAUDE.md that names no hooks fails', () => {
  const dir = finishedKit();
  editClaude(dir, (t) => t.replace(/Hook:/g, 'Enforced by'));
  const { failed } = runCheck(dir);
  assert.deepEqual(failed, ['claude-md-names-hooks']);
});

// ---------- the protected list ----------

test('taking CLAUDE.md off the protected list fails the guardrail check and the protect-files probes', () => {
  const dir = finishedKit();
  editClaude(dir, (t) => t.replace('- `CLAUDE.md`\n', ''));
  const { failed, result } = runCheck(dir);
  assert.deepEqual(failed, ['guardrails-protected', ...probes('protect-files.mjs', 'bad', 'good')].sort());
  assert.deepEqual(find(result, 'guardrails-protected').unprotected, ['CLAUDE.md']);
  assert.match(find(result, 'hook-probe-bad:protect-files.mjs').fix, /CLAUDE\.md is not under/);
});

test('taking .codex/hooks.json or the hooks folder off the list fails the guardrail check', () => {
  const dir = finishedKit();
  editClaude(dir, (t) => t.replace('- `.codex/hooks.json`\n', '').replace('- `.claude/hooks/**`\n', ''));
  const { failed, result } = runCheck(dir);
  assert.deepEqual(failed, ['guardrails-protected']);
  assert.deepEqual(find(result, 'guardrails-protected').unprotected, [
    ...SHIPPED.map((n) => `.claude/hooks/${n}`),
    '.codex/hooks.json',
    '.claude/hooks/bridge.mjs',
  ]);
});

test('removing the protected files section fails the guardrail check and the protect-files probes', () => {
  const dir = finishedKit();
  editClaude(dir, (t) => t.replace(/## Protected files[\s\S]*$/, ''));
  const { failed, result } = runCheck(dir);
  assert.deepEqual(failed, ['guardrails-protected', ...probes('protect-files.mjs', 'bad', 'good')].sort());
  assert.match(find(result, 'guardrails-protected').fix, /Protected files/);
});

// ---------- the hooks ----------

test('a deleted hook file fails its file check and its probes for every agent', () => {
  const dir = finishedKit();
  rmSync(hookPath(dir, 'block-secrets.mjs'));
  const { res, failed } = runCheck(dir);
  assert.equal(res.status, 1);
  assert.deepEqual(failed, ['hook-file:block-secrets.mjs', ...probes('block-secrets.mjs', 'bad', 'good')].sort());
});

test('an unregistered hook fails its registration check', () => {
  const dir = finishedKit();
  unregister(settingsPath(dir), 'block-ai-attribution.mjs');
  const { res, failed, result } = runCheck(dir);
  assert.equal(res.status, 1);
  assert.ok(failed.includes('hook-registered:block-ai-attribution.mjs'));
  assert.ok(!failed.includes('hook-registered:block-secrets.mjs'));
  assert.ok(!failed.includes('codex-hook-registered:block-ai-attribution.mjs'));
  assert.match(find(result, 'hook-registered:block-ai-attribution.mjs').fix, /PreToolUse/);
});

test('a blocking hook registered under PostToolUse fails registration', () => {
  const dir = finishedKit();
  const s = readJson(settingsPath(dir));
  const [group] = s.hooks.PreToolUse.filter((g) => g.hooks.some((h) => h.command.includes('protect-files.mjs')));
  s.hooks.PreToolUse = s.hooks.PreToolUse.filter((g) => g !== group);
  s.hooks.PostToolUse = [group];
  writeJson(settingsPath(dir), s);
  const { failed, result } = runCheck(dir);
  assert.ok(failed.includes('hook-registered:protect-files.mjs'));
  assert.match(find(result, 'hook-registered:protect-files.mjs').fix, /PostToolUse/);
});

test('a matcher that does not cover Bash fails registration', () => {
  const dir = finishedKit();
  const s = readJson(settingsPath(dir));
  s.hooks.PreToolUse.find((g) => g.matcher === 'Bash').matcher = 'Read';
  writeJson(settingsPath(dir), s);
  const { failed } = runCheck(dir);
  assert.ok(failed.includes('hook-registered:block-secrets.mjs'));
  assert.ok(failed.includes('hook-registered:block-ai-attribution.mjs'));
});

test('settings.json that is not valid JSON fails', () => {
  const dir = finishedKit();
  writeFileSync(settingsPath(dir), '{ "hooks": ');
  const { failed } = runCheck(dir);
  assert.ok(failed.includes('settings-valid'));
  assert.ok(failed.includes('hook-registered:block-secrets.mjs'));
});

for (const name of ['block-secrets.mjs', 'block-ai-attribution.mjs', 'protect-files.mjs']) {
  test(`${name} made to always allow fails its blocking probe for every agent, and nothing else`, () => {
    const dir = finishedKit();
    writeFileSync(hookPath(dir, name), 'process.exit(0);\n');
    const { res, failed } = runCheck(dir);
    assert.equal(res.status, 1);
    assert.deepEqual(failed, probes(name, 'bad'));
  });

  test(`${name} made to always block fails its clean probe for every agent, and nothing else`, () => {
    const dir = finishedKit();
    writeFileSync(hookPath(dir, name), 'process.stderr.write("no");\nprocess.exit(2);\n');
    const { failed } = runCheck(dir);
    assert.deepEqual(failed, probes(name, 'good'));
  });
}

test('a hook that crashes counts as not blocking (exit 1 is a non-blocking error)', () => {
  const dir = finishedKit();
  writeFileSync(hookPath(dir, 'block-secrets.mjs'), 'throw new Error("boom");\n');
  const { failed, result } = runCheck(dir);
  assert.ok(failed.includes('hook-probe-bad:block-secrets.mjs'));
  const c = find(result, 'hook-probe-bad:block-secrets.mjs');
  assert.equal(c.outcome, 'error');
  assert.match(c.fix, /Claude Code treats as a hook error/);
  assert.match(find(result, 'codex-hook-probe-bad:block-secrets.mjs').fix, /Codex treats as a hook error/);
});

test('a hook that denies through JSON output counts as blocking', () => {
  const dir = finishedKit();
  const deny = JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: 'x' } });
  // Denies only commits whose message names Claude; allows everything else.
  writeFileSync(
    hookPath(dir, 'block-ai-attribution.mjs'),
    [
      "import { readFileSync } from 'node:fs';",
      "const input = readFileSync(0, 'utf8');",
      `if (/Claude/.test(input)) console.log(${JSON.stringify(deny)});`,
      '',
    ].join('\n'),
  );
  const { failed } = runCheck(dir);
  assert.deepEqual(failed, []);
});

test('a silent stop hook fails its probe for every agent', () => {
  const dir = finishedKit();
  writeFileSync(hookPath(dir, 'stop-uncommitted.mjs'), 'process.exit(0);\n');
  const { failed } = runCheck(dir);
  assert.deepEqual(failed, probes('stop-uncommitted.mjs', 'bad'));
});

test('a hook named in CLAUDE.md that the checker has no test for is a note, not a pass', () => {
  const dir = finishedKit();
  appendFileSync(path.join(dir, 'CLAUDE.md'), '\n- Lint before commit. Hook: `lint-check.mjs`\n');
  writeFileSync(hookPath(dir, 'lint-check.mjs'), 'process.exit(0);\n');
  const { failed, result } = runCheck(dir);
  // The line sits after "Protected files", so it is neither a pattern nor a rule; only registration fails.
  assert.deepEqual(failed, ['codex-hook-registered:lint-check.mjs', 'hook-registered:lint-check.mjs']);
  assert.equal(find(result, 'hook-probe:lint-check.mjs').status, 'note');
  assert.equal(find(result, 'codex-hook-probe:lint-check.mjs').status, 'note');
});

test('a broken memory link and a missing DECISIONS.md fail', () => {
  const dir = finishedKit();
  rmSync(path.join(dir, 'memory', 'feedback_full_test_suite_before_commit.md'));
  rmSync(path.join(dir, 'DECISIONS.md'));
  const { failed } = runCheck(dir);
  assert.deepEqual(failed, ['decisions-log', 'memory-index', 'own-decision']);
});

// ---------- Codex ----------

test('a missing .codex/hooks.json fails, because Codex would run none of the hooks', () => {
  const dir = finishedKit();
  rmSync(codexPath(dir));
  const { failed, result } = runCheck(dir);
  assert.ok(failed.includes('codex-hooks-valid'));
  for (const name of SHIPPED) assert.ok(failed.includes(`codex-hook-registered:${name}`), name);
  assert.ok(failed.every((id) => id.startsWith('codex-')), failed.join(', '));
  assert.match(find(result, 'codex-hooks-valid').fix, /runs none of the hooks/);
});

test('an AGENTS.md that never mentions CLAUDE.md fails', () => {
  const dir = finishedKit();
  writeFileSync(path.join(dir, 'AGENTS.md'), '# Agent rules\n\nBe careful.\n');
  const { failed } = runCheck(dir);
  assert.deepEqual(failed, ['agents-md']);
});

test('a Codex matcher that never sees apply_patch fails; Edit|Write covers it', () => {
  const dir = finishedKit();
  const s = readJson(codexPath(dir));
  const group = s.hooks.PreToolUse.find((g) => g.matcher === 'apply_patch');
  group.matcher = 'Read';
  writeJson(codexPath(dir), s);
  assert.ok(runCheck(dir).failed.includes('codex-hook-registered:protect-files.mjs'));
  group.matcher = 'Edit|Write';
  writeJson(codexPath(dir), s);
  assert.deepEqual(runCheck(dir).failed, []);
});

test('a Codex command that relies on CLAUDE_PROJECT_DIR fails its probes, since Codex never sets it', () => {
  const dir = finishedKit();
  const s = readJson(codexPath(dir));
  for (const g of s.hooks.PreToolUse) {
    for (const h of g.hooks) h.command = h.command.replace('$(git rev-parse --show-toplevel)', '${CLAUDE_PROJECT_DIR}');
  }
  writeJson(codexPath(dir), s);
  const { failed, result } = runCheck(dir);
  assert.ok(failed.includes('codex-hook-probe-bad:block-secrets.mjs'));
  assert.equal(find(result, 'codex-hook-probe-bad:block-secrets.mjs').outcome, 'error');
  assert.ok(!failed.includes('hook-probe-bad:block-secrets.mjs'));
});

test('a repo with neither AGENTS.md nor .codex/hooks.json skips Codex with a note', () => {
  const dir = finishedKit();
  rmSync(path.join(dir, 'AGENTS.md'));
  rmSync(path.join(dir, '.codex'), { recursive: true });
  const { failed, result } = runCheck(dir);
  assert.deepEqual(failed, []);
  assert.equal(find(result, 'codex-skipped').status, 'note');
  assert.ok(!result.checks.some((c) => c.id.startsWith('codex-hook')));
});

// ---------- the command line ----------

test('roles without checks say so and exit 2; check with no role checks role 1', () => {
  const dir = tempRepo();
  const res = cli(['check', '2'], dir);
  assert.equal(res.status, 2);
  assert.match(res.stdout, /^Role 2 has no checks yet\. Role 1 \(Chief of staff\) does: npx @brookelacey\/team-of-13 check 1\n$/);
  const j = cli(['check', '13', '--json'], dir);
  assert.equal(j.status, 2);
  assert.deepEqual(JSON.parse(j.stdout).role, 13);

  const kit = finishedKit();
  assert.equal(cli(['check'], kit).status, 0);
});

test('bad arguments exit 2 with usage help', () => {
  const dir = tempRepo();
  for (const args of [['check', '14'], ['check', 'one'], ['check', '1', '2'], ['frobnicate']]) {
    const res = cli(args, dir);
    assert.equal(res.status, 2, args.join(' '));
    assert.match(res.stderr, /--help/);
  }
});

test('init prints the steps that make the kit yours', () => {
  const dir = tempRepo();
  mkdirSync(path.join(dir, 'src'));
  const res = cli(['init'], dir);
  assert.match(res.stdout, /Next, make it yours:\n {2}1\. Add one rule/);
  assert.match(res.stdout, /4\. Commit it all, then run: npx @brookelacey\/team-of-13 check 1\n\n/);
  assert.ok(
    res.stdout.endsWith(
      "\nThe written step-by-step for each role goes out free on Brooke's Substack: " +
        'https://brookejlacey.substack.com/?utm_source=github&utm_medium=kit&utm_campaign=kit-setup\n',
    ),
    res.stdout,
  );
});

// ---------- OpenCode ----------

const opencodePath = (dir) => path.join(dir, 'opencode.json');
const pluginPath = (dir) => path.join(dir, '.opencode', 'plugins', 'team-of-13.js');

test('a finished kit passes the OpenCode and Hermes probes, with a note that Hermes keeps its own config', () => {
  const dir = finishedKit();
  const { result } = runCheck(dir, { commit: false });
  for (const prefix of ['opencode-', 'hermes-']) {
    for (const name of SHIPPED) {
      for (const kind of ['bad', 'good']) assert.equal(find(result, `${prefix}hook-probe-${kind}:${name}`)?.status, 'pass', `${prefix}${kind}:${name}`);
    }
  }
  assert.equal(find(result, 'hermes-config').status, 'note');
  assert.equal(find(result, 'morning-job').status, 'pass');
});

test('opencode.json that skips CLAUDE.md, uses the 2.x permissions list or lets the model read .env fails the matching check', () => {
  const dir = finishedKit();
  const s = readJson(opencodePath(dir));
  writeJson(opencodePath(dir), { ...s, instructions: ['memory/MEMORY.md'] });
  assert.deepEqual(runCheck(dir).failed, ['opencode-rules']);
  writeJson(opencodePath(dir), { ...s, permissions: [{ action: 'read', resource: '*', effect: 'allow' }] });
  assert.deepEqual(runCheck(dir).failed, ['opencode-both-versions']);
  writeJson(opencodePath(dir), { ...s, permission: { read: 'allow' } });
  const { failed, result } = runCheck(dir);
  assert.deepEqual(failed, ['opencode-private']);
  assert.match(find(result, 'opencode-private').fix, /external_directory/);
});

test('the kit names the OpenCode model, and a config that drops it gets a note, not a failure', () => {
  const dir = finishedKit();
  const s = readJson(opencodePath(dir));
  assert.match(s.model, /^opencode\/.+-free$/);
  assert.equal(s.small_model, s.model);
  assert.equal(find(runCheck(dir).result, 'opencode-model'), undefined);
  const { model, ...noModel } = s;
  writeJson(opencodePath(dir), noModel);
  const { failed, result } = runCheck(dir);
  assert.deepEqual(failed, []);
  assert.equal(find(result, 'opencode-model').status, 'note');
  assert.match(find(result, 'opencode-model').detail, /keeps nothing/);
});

test('a missing plugin fails its file check and every OpenCode probe, and leaves Hermes alone', () => {
  const dir = finishedKit();
  rmSync(pluginPath(dir));
  const { failed, result } = runCheck(dir);
  assert.ok(failed.includes('opencode-plugin'));
  assert.ok(failed.every((id) => id.startsWith('opencode-')), failed.join(', '));
  assert.match(find(result, 'opencode-hook-probe-bad:protect-files.mjs').fix, /Not run/);
});

test('a plugin that never stops a call fails the OpenCode blocking probes and says which version let it through', () => {
  const dir = finishedKit();
  writeFileSync(pluginPath(dir), "export default { id: 'x', server: async () => ({}), async setup() {} };\n");
  const { failed, result } = runCheck(dir);
  const bad = SHIPPED.map((n) => `opencode-hook-probe-bad:${n}`).sort();
  assert.deepEqual(failed, bad);
  assert.match(find(result, 'opencode-hook-probe-bad:protect-files.mjs').fix, /1\.x: allow, 2\.x: allow/);
});

test('a plugin written only for OpenCode 2.x fails, because 1.x loads nothing', () => {
  const dir = finishedKit();
  const src = readFileSync(pluginPath(dir), 'utf8').replace(/\n {2}\/\/ OpenCode 1\.x\n {2}server:/, '\n  // OpenCode 1.x\n  serverOff:');
  writeFileSync(pluginPath(dir), src);
  const { failed, result } = runCheck(dir);
  assert.ok(failed.includes('opencode-hook-probe-bad:protect-files.mjs'));
  assert.equal(find(result, 'opencode-hook-probe-bad:protect-files.mjs').outcome, 'mixed');
  assert.match(find(result, 'opencode-hook-probe-bad:protect-files.mjs').fix, /1\.x: error/);
});

test('a repo without opencode.json or .opencode/ skips OpenCode with a note; without bridge.mjs it skips Hermes too', () => {
  const dir = finishedKit();
  rmSync(opencodePath(dir));
  rmSync(path.join(dir, '.opencode'), { recursive: true });
  let { failed, result } = runCheck(dir);
  assert.deepEqual(failed, []);
  assert.equal(find(result, 'opencode-skipped').status, 'note');
  assert.ok(!result.checks.some((c) => c.id.startsWith('opencode-hook')));

  rmSync(hookPath(dir, 'bridge.mjs'));
  ({ failed, result } = runCheck(dir));
  assert.deepEqual(failed, []);
  assert.equal(find(result, 'hermes-skipped').status, 'note');
});

test('a missing morning.md fails the morning job check and nothing else', () => {
  const dir = finishedKit();
  rmSync(path.join(dir, 'morning.md'));
  const { failed, result } = runCheck(dir);
  assert.deepEqual(failed, ['morning-job']);
  assert.match(find(result, 'morning-job').fix, /the way you'd tell a person/);
});
