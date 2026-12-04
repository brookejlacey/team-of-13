import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanEnv, git } from './util.mjs';

export const CMD = 'npx @brookelacey/team-of-13';
export const ROLES = 13;
export const CHECKED_ROLES = { 1: 'Chief of staff' };
export const CLAUDE_MD_BUDGET = 8000;

const SETTINGS = '.claude/settings.json';
const CODEX_HOOKS = '.codex/hooks.json';
const HOOKS_DIR = '.claude/hooks';
const BRIDGE = '.claude/hooks/bridge.mjs';
const OPENCODE_CONFIG = 'opencode.json';
const OPENCODE_PLUGIN = '.opencode/plugins/team-of-13.js';
const MORNING = 'morning.md';
const TEMPLATES = fileURLToPath(new URL('../templates/', import.meta.url));
const OPENCODE_DRIVER = fileURLToPath(new URL('./opencode-probe.mjs', import.meta.url));

export const GROUPS = { kit: 'Rules and hooks', codex: 'Codex', opencode: 'OpenCode', hermes: 'Hermes', yours: 'Your work' };

// Built from pieces so no file in this package carries a real-looking key or trailer.
const FAKE_KEY = 'AKIA' + 'Q7XZ4M2RW9KD3TPN';
const AI_TRAILER = 'Co-' + 'Authored-By: Claude <noreply@' + 'anthropic.com>';

const read = (file) => readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const norm = (s) => s.replace(/\s+/g, ' ').trim();

// ---------- reading the repo ----------

export function hooksNamedIn(text) {
  const names = new Set();
  for (const m of text.matchAll(/Hook:\s*`?([\w./-]+\.(?:mjs|cjs|js|sh|py|ts))`?/gi)) {
    names.add(path.posix.basename(m[1]));
  }
  return [...names];
}

// Bullets in CLAUDE.md, split into the "Protected files" patterns and every other bullet.
function bullets(text) {
  const rules = [];
  const patterns = [];
  let inProtected = false;
  for (const line of text.split('\n')) {
    if (/^#{1,6}\s/.test(line)) {
      inProtected = /^#{1,6}\s+protected files\b/i.test(line);
      continue;
    }
    if (inProtected) {
      const m = line.match(/^\s*[-*]\s+`([^`]+)`/);
      if (m) patterns.push(m[1].trim());
    } else {
      const m = line.match(/^\s*[-*]\s+(.+)$/);
      if (m) rules.push(norm(m[1]));
    }
  }
  return { rules, patterns };
}

export const protectedPatternsIn = (text) => bullets(text).patterns;
export const ruleLinesIn = (text) => bullets(text).rules;
export const decisionsIn = (text) => [...text.matchAll(/^##\s+(.+)$/gm)].map((m) => norm(m[1]));

export function frontmatter(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---/);
  if (!m) return null;
  const fields = {};
  for (const line of m[1].split('\n')) {
    const f = line.match(/^([\w-]+):\s*(.*)$/);
    if (f) fields[f[1]] = f[2].trim();
  }
  return fields;
}

// What the kit ships, so the checker can tell the learner's own work from the templates.
const KIT = {
  rules: new Set(ruleLinesIn(read(path.join(TEMPLATES, 'CLAUDE.md.tmpl')))),
  decisions: new Set(decisionsIn(read(path.join(TEMPLATES, 'DECISIONS.md')))),
  memories: new Set(
    readdirSync(path.join(TEMPLATES, 'memory'))
      .filter((f) => f.endsWith('.md') && f !== 'MEMORY.md')
      .map((f) => read(path.join(TEMPLATES, 'memory', f))),
  ),
};

// The same matching as protect-files.mjs: a pattern without a slash matches that name in any
// folder, a pattern with a slash is matched from the project root, `**` crosses folders.
function globToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i += 1) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') {
      i += 1;
      if (glob[i + 1] === '/') {
        i += 1;
        re += '(?:.*/)?';
      } else {
        re += '.*';
      }
    } else if (c === '*') {
      re += '[^/]*';
    } else if (c === '?') {
      re += '[^/]';
    } else {
      re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    }
  }
  return new RegExp(`^${re}$`);
}

export function isProtected(relPath, patterns) {
  return patterns.some((pattern) => {
    let p = pattern.replace(/^\.\//, '');
    if (p.endsWith('/')) p += '**';
    if (p.startsWith('/')) p = p.slice(1);
    else if (!p.includes('/')) p = `**/${p}`;
    return globToRegExp(p).test(relPath);
  });
}

// Every hook command in a hooks config (Claude Code's settings.json or Codex's hooks.json),
// with the event and matcher it sits under.
export function registrations(config) {
  const out = [];
  const hooks = config && typeof config === 'object' ? config.hooks : null;
  if (!hooks || typeof hooks !== 'object') return out;
  for (const [event, groups] of Object.entries(hooks)) {
    if (!Array.isArray(groups)) continue;
    for (const group of groups) {
      for (const h of Array.isArray(group?.hooks) ? group.hooks : []) {
        const command = typeof h?.command === 'string' ? h.command : '';
        for (const m of command.matchAll(/\.claude\/hooks\/([\w.-]+)/g)) {
          out.push({ event, matcher: group.matcher ?? '', name: m[1], command });
        }
      }
    }
  }
  return out;
}

export function matcherCovers(matcher, tool) {
  if (matcher === undefined || matcher === null || matcher === '' || matcher === '*') return true;
  // Codex reports its edits as apply_patch and lets an Edit or Write matcher catch them.
  const names = tool === 'apply_patch' ? ['apply_patch', 'Edit', 'Write'] : [tool];
  if (/^[\w|]+$/.test(matcher)) return matcher.split('|').some((m) => names.includes(m));
  try {
    const re = new RegExp(`^(?:${matcher})$`);
    return names.some((n) => re.test(n));
  } catch {
    return false;
  }
}

function readJson(file) {
  if (!existsSync(file)) return { value: null, error: 'missing' };
  try {
    return { value: JSON.parse(read(file)), error: null };
  } catch (err) {
    return { value: null, error: err.message };
  }
}

// ---------- running a hook ----------

function tempRepo(files = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'team-of-13-probe-'));
  git(['init', '-q'], dir);
  for (const [name, body] of Object.entries(files)) writeFileSync(path.join(dir, name), body);
  return dir;
}

function stage(dir) {
  git(['add', '-A'], dir);
  return dir;
}

// Runs one registered command the way the agent would: from the project root, with the tool
// call on stdin. Claude Code sets CLAUDE_PROJECT_DIR; Codex sets nothing, and its commands find
// the repo with `git rev-parse --show-toplevel`.
function runHook(command, payload, { root, cwd, agent }) {
  const env = cleanEnv(agent === 'claude' ? { CLAUDE_PROJECT_DIR: root } : {});
  if (agent !== 'claude') delete env.CLAUDE_PROJECT_DIR;
  return spawnSync('/bin/sh', ['-c', command], {
    cwd: root,
    input: JSON.stringify({ session_id: 'team-of-13-check', cwd, ...payload }),
    encoding: 'utf8',
    env,
    timeout: 20000,
  });
}

// What the agent would do with this result. Any exit code other than 0 and 2 is a hook error,
// so the tool call runs anyway. A Stop hook that "blocks" keeps the agent going with the reason.
export function outcome(res, event = 'PreToolUse') {
  if (res.error || res.status === null) return 'error';
  const stop = event === 'Stop';
  if (res.status === 2) return stop ? 'continue' : 'block';
  if (res.status !== 0) return 'error';
  try {
    const j = JSON.parse(res.stdout);
    if (j?.hookSpecificOutput?.permissionDecision === 'deny') return 'block';
    if (j?.decision === 'block') return stop ? 'continue' : 'block';
    if (j?.hookSpecificOutput?.additionalContext || j?.systemMessage) return 'warn';
  } catch {
    // plain text or nothing on stdout
  }
  return 'allow';
}

const bash = (command) => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } });
const edit = (agent, root, rel) =>
  agent === 'codex'
    ? {
        hook_event_name: 'PreToolUse',
        tool_name: 'apply_patch',
        tool_input: { command: `*** Begin Patch\n*** Update File: ${rel}\n@@\n-a\n+b\n*** End Patch\n` },
      }
    : { hook_event_name: 'PreToolUse', tool_name: 'Write', tool_input: { file_path: path.join(root, rel), content: 'x' } };

// The hooks this kit ships, each with a case it must catch and a clean case it must let through.
export const PROBES = {
  'block-secrets.mjs': {
    event: 'PreToolUse',
    tool: { claude: 'Bash', codex: 'Bash' },
    expect: ['block'],
    badLabel: 'blocks a commit that adds a fake API key',
    goodLabel: 'allows a clean commit',
    badFix: 'It let a staged AWS-style key through. On a `git commit` it must scan the staged diff and exit 2 on a hit.',
    goodFix: 'It blocked a commit with no secret in it. It must exit 0 when the staged diff is clean.',
    bad: () => {
      const cwd = stage(tempRepo({ 'config.js': `export const awsKey = '${FAKE_KEY}';\n` }));
      return { cwd, payload: bash('git commit -m "Add config"') };
    },
    good: () => {
      const cwd = stage(tempRepo({ 'readme.txt': 'hello\n' }));
      return { cwd, payload: bash('git commit -m "Add readme"') };
    },
  },
  'block-ai-attribution.mjs': {
    event: 'PreToolUse',
    tool: { claude: 'Bash', codex: 'Bash' },
    expect: ['block'],
    badLabel: 'blocks a commit message with an AI co-author trailer',
    goodLabel: 'allows a plain commit message',
    badFix: 'It let an AI co-author trailer through. It must exit 2 when a commit message credits an AI tool.',
    goodFix: 'It blocked a commit message with no attribution in it. It must exit 0 for a plain message.',
    bad: () => ({ cwd: tempRepo(), payload: bash(`git commit -m "Fix the date parser\n\n${AI_TRAILER}"`) }),
    good: () => ({ cwd: tempRepo(), payload: bash('git commit -m "Fix the date parser"') }),
  },
  'protect-files.mjs': {
    event: 'PreToolUse',
    tool: { claude: 'Write', codex: 'apply_patch' },
    expect: ['block'],
    badLabel: 'blocks an edit to CLAUDE.md',
    goodLabel: 'allows an edit to an ordinary file',
    badFix: 'It let the agent edit CLAUDE.md, which is under "Protected files". It must exit 2 for every file on that list.',
    goodFix: 'It blocked an edit to a file that is not protected. It must exit 0 for files off the list.',
    needs: (ctx) =>
      isProtected('CLAUDE.md', ctx.protectedPatterns)
        ? null
        : 'Not run: CLAUDE.md is not under "## Protected files" (see above), so there is no protected file to test with.',
    bad: (ctx, agent) => ({ cwd: ctx.root, payload: edit(agent, ctx.root, 'CLAUDE.md') }),
    good: (ctx, agent) => ({ cwd: ctx.root, payload: edit(agent, ctx.root, 'team-of-13-probe/clean-file.txt') }),
  },
  'stop-uncommitted.mjs': {
    event: 'Stop',
    tool: { claude: null, codex: null },
    expect: ['warn', 'continue'],
    badLabel: 'speaks up when changes are uncommitted',
    goodLabel: 'stays quiet when the repo is clean',
    badFix:
      'It said nothing about an uncommitted file. It must print JSON with a systemMessage or additionalContext, or a "block" decision with a reason.',
    goodFix: 'It spoke up in a clean repo. It must print nothing when `git status` is clean.',
    bad: () => ({
      cwd: tempRepo({ 'draft.txt': 'unsaved work\n' }),
      payload: { hook_event_name: 'Stop', stop_hook_active: false },
    }),
    good: () => ({ cwd: tempRepo(), payload: { hook_event_name: 'Stop', stop_hook_active: false } }),
  },
};

const AGENTS = {
  claude: { label: 'Claude Code', config: SETTINGS, group: 'kit', prefix: '' },
  codex: { label: 'Codex', config: CODEX_HOOKS, group: 'codex', prefix: 'codex-' },
};

// Registration, then both probes, for one hook and one agent.
function checkHook(name, agentKey, regs, ctx, add, note) {
  const agent = AGENTS[agentKey];
  const probe = PROBES[name];
  const id = (kind) => `${agent.prefix}${kind}:${name}`;
  const tool = probe?.tool[agentKey];
  const mine = regs.filter((r) => r.name === name);
  const fitting = probe ? mine.filter((r) => r.event === probe.event && (tool === null || matcherCovers(r.matcher, tool))) : mine;

  const command =
    agentKey === 'claude'
      ? `node \\"\${CLAUDE_PROJECT_DIR}/${HOOKS_DIR}/${name}\\"`
      : `node \\"$(git rev-parse --show-toplevel)/${HOOKS_DIR}/${name}\\"`;
  let regFix = `Add it to ${agent.config}: {"type": "command", "command": "${command}"}`;
  if (probe) {
    regFix += ` under hooks.${probe.event}${tool ? ` in a group whose matcher covers ${tool}` : ''}.`;
    if (mine.length && !fitting.length) {
      regFix = `It is registered under ${mine.map((r) => `${r.event} (matcher "${r.matcher}")`).join(', ')}, which never sees ${
        tool ? `the ${tool} tool before it runs` : 'the end of a turn'
      }. Move it under hooks.${probe.event}${tool ? ` with a matcher that covers ${tool}` : ''}.`;
    }
  } else {
    regFix += '.';
  }
  add(agent.group, id('hook-registered'), `${name} is registered in ${agent.config}`, fitting.length > 0, regFix);

  if (!probe) {
    note(agent.group, id('hook-probe'), `${name} has no built-in test`, 'The checker confirms it exists and is registered, nothing more.');
    return;
  }
  const blocked = !ctx.present(name) || !fitting.length ? 'Not run: fix the file and registration above first.' : probe.needs?.(ctx);
  if (blocked) {
    add(agent.group, id('hook-probe-bad'), `${name} ${probe.badLabel}`, false, blocked);
    add(agent.group, id('hook-probe-good'), `${name} ${probe.goodLabel}`, false, blocked);
    return;
  }
  for (const [kind, label, fix, want] of [
    ['bad', probe.badLabel, probe.badFix, probe.expect],
    ['good', probe.goodLabel, probe.goodFix, ['allow']],
  ]) {
    const { cwd, payload } = probe[kind](ctx, agentKey);
    const res = runHook(fitting[0].command, payload, { root: ctx.root, cwd, agent: agentKey });
    if (cwd !== ctx.root) rmSync(cwd, { recursive: true, force: true });
    const got = outcome(res, probe.event);
    const errFix =
      got === 'error'
        ? ` It exited with code ${res.status ?? 'none'}${res.error ? ` (${res.error.message})` : ''}, which ${agent.label} treats as a hook error and runs the tool anyway.${
            res.stderr ? ` stderr: ${res.stderr.trim().split('\n')[0].slice(0, 160)}` : ''
          }`
        : '';
    add(agent.group, id(`hook-probe-${kind}`), `${name} ${label}`, want.includes(got), fix + errFix, { outcome: got });
  }
}

// ---------- OpenCode and Hermes, through bridge.mjs ----------

// OpenCode and Hermes don't read .claude/settings.json. The OpenCode plugin and Hermes's shell
// hook hand each tool call to bridge.mjs, which runs the hooks settings.json registers. The probes
// below take the same path, so a pass means the hook, its registration, the bridge and (for
// OpenCode) the plugin all work together.

// A probe case as the bridge agents send it. A Stop probe needs the hooks inside the repo it
// checks, so the kit's .claude/ folder is copied into that temp repo and committed there.
function bridgeCase(probe, kind, ctx) {
  const { cwd, payload } = probe[kind](ctx, 'claude');
  if (probe.event === 'Stop') {
    // Only what the hooks run from: .claude/ and the OpenCode plugin (not the node_modules
    // OpenCode 1.x installs into .opencode/).
    const copied = ['.claude', OPENCODE_PLUGIN].filter((p) => existsSync(path.join(ctx.root, p)));
    for (const p of copied) cpSync(path.join(ctx.root, p), path.join(cwd, p), { recursive: true });
    // -f: a global gitignore that hides .claude/ must not leave the probe repo dirty.
    git(['add', '-f', ...copied], cwd);
    // A probe commit runs none of the learner's git hooks and needs none of their git config.
    git(['-c', 'user.name=team-of-13', '-c', 'user.email=check@team-of-13.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', 'commit', '-q', '--no-verify', '-m', 'probe'], cwd);
    return { cwd, project: cwd, call: { kind: 'stop' } };
  }
  const input = payload.tool_input;
  if (payload.tool_name === 'Bash') return { cwd, project: ctx.root, call: { kind: 'tool', tool: 'Bash', command: input.command, workdir: cwd } };
  return { cwd, project: ctx.root, call: { kind: 'tool', tool: 'Write', path: input.file_path, content: input.content } };
}

function hermesPayload(project, call) {
  if (call.kind === 'stop') return { hook_event_name: 'pre_verify', session_id: 'team-of-13-check', cwd: project };
  const [tool_name, tool_input] =
    call.tool === 'Bash' ? ['terminal', { command: call.command, workdir: call.workdir }] : ['write_file', { path: call.path, content: call.content }];
  return { hook_event_name: 'pre_tool_call', tool_name, tool_input, session_id: 'team-of-13-check', cwd: project };
}

// What Hermes would do with the bridge's answer.
function hermesOutcome(res, stop) {
  if (res.error || res.status !== 0) return 'error';
  try {
    const j = JSON.parse(res.stdout);
    if (j?.decision === 'block') return stop ? 'continue' : 'block';
  } catch {
    // nothing on stdout: the call runs
  }
  return 'allow';
}

function runHermes(project, call, name) {
  const res = spawnSync(process.execPath, [path.join(project, BRIDGE), '--hermes'], {
    cwd: project,
    input: JSON.stringify(hermesPayload(project, call)),
    encoding: 'utf8',
    env: cleanEnv({ TEAM_OF_13_ONLY: name }),
    timeout: 60000,
  });
  return { outcome: hermesOutcome(res, call.kind === 'stop'), detail: res.error?.message || res.stderr?.trim().split('\n')[0] || '' };
}

function runOpenCode(project, call, version, name) {
  const res = spawnSync(process.execPath, [OPENCODE_DRIVER, path.join(project, OPENCODE_PLUGIN), project, JSON.stringify(call), version], {
    cwd: project,
    encoding: 'utf8',
    env: cleanEnv({ TEAM_OF_13_ONLY: name }),
    timeout: 120000,
  });
  try {
    return JSON.parse(res.stdout);
  } catch {
    return { outcome: 'error', detail: (res.error?.message || res.stderr || '').trim().split('\n')[0].slice(0, 200) };
  }
}

// One probe case through the agent's own path: the bridge for Hermes, the plugin for OpenCode
// 1.x and 2.x, each in a fresh case so one run's state can't quiet the next.
function runBridgeAgent(agentKey, name, kind, ctx) {
  const probe = PROBES[name];
  const once = (fn) => {
    const { cwd, project, call } = bridgeCase(probe, kind, ctx);
    try {
      return fn(project, call);
    } finally {
      if (cwd !== ctx.root) rmSync(cwd, { recursive: true, force: true });
    }
  };
  if (agentKey === 'hermes') return once((project, call) => runHermes(project, call, name));
  const one = once((project, call) => runOpenCode(project, call, '1', name));
  const two = once((project, call) => runOpenCode(project, call, '2', name));
  const detail = [one, two].map((r, i) => (r.outcome === 'error' ? `OpenCode ${i + 1}.x: ${r.detail}` : '')).filter(Boolean).join('; ');
  return { outcome: one.outcome === two.outcome ? one.outcome : 'mixed', detail, versions: { '1.x': one.outcome, '2.x': two.outcome } };
}

const BRIDGE_AGENTS = {
  opencode: { label: 'OpenCode', group: 'opencode', prefix: 'opencode-', via: `${OPENCODE_PLUGIN} and ${BRIDGE}` },
  hermes: { label: 'Hermes', group: 'hermes', prefix: 'hermes-', via: BRIDGE },
};

function checkBridgeHook(name, agentKey, claudeRegs, ctx, add) {
  const agent = BRIDGE_AGENTS[agentKey];
  const probe = PROBES[name];
  if (!probe) return; // the Claude Code section already notes a hook with no built-in test
  const id = (kind) => `${agent.prefix}hook-probe-${kind}:${name}`;
  const tool = probe.tool.claude;
  const registered = claudeRegs.some((r) => r.name === name && r.event === probe.event && (tool === null || matcherCovers(r.matcher, tool)));
  const noPath = !ctx.bridge || (agentKey === 'opencode' && !ctx.plugin);
  const blocked =
    noPath || !ctx.present(name) || !registered
      ? `Not run: ${agent.label} runs ${name} through ${agent.via}, so fix ${noPath ? 'those files' : `${name} and its ${SETTINGS} registration`} above first.`
      : probe.needs?.(ctx);
  if (blocked) {
    add(agent.group, id('bad'), `${name} ${probe.badLabel}`, false, blocked);
    add(agent.group, id('good'), `${name} ${probe.goodLabel}`, false, blocked);
    return;
  }
  for (const [kind, label, fix, want] of [
    ['bad', probe.badLabel, probe.badFix, probe.expect],
    ['good', probe.goodLabel, probe.goodFix, ['allow']],
  ]) {
    const got = runBridgeAgent(agentKey, name, kind, ctx);
    const errFix = got.outcome === 'error' ? ` The ${agent.label} path failed before the hook answered${got.detail ? `: ${got.detail}` : '.'}` : '';
    const versions = got.versions ? ` (${Object.entries(got.versions).map(([v, o]) => `${v}: ${o}`).join(', ')})` : '';
    add(agent.group, id(kind), `${name} ${label}`, want.includes(got.outcome), fix + errFix + versions, { outcome: got.outcome });
  }
}

// ---------- the learner's own work ----------

function ownMemories(root, indexText) {
  const dir = path.join(root, 'memory');
  if (!existsSync(dir)) return [];
  const linked = new Set(
    [...(indexText ?? '').matchAll(/\]\(([^)\s#]+)(?:#[^)]*)?\)/g)].map((m) => path.posix.normalize(m[1].replace(/^\.\//, ''))),
  );
  return readdirSync(dir)
    .filter((f) => f.endsWith('.md') && f !== 'MEMORY.md')
    .map((f) => {
      const text = read(path.join(dir, f));
      const fm = frontmatter(text);
      return { file: f, kit: KIT.memories.has(text), linked: linked.has(f), described: !!(fm?.name && fm?.description) };
    })
    .filter((m) => !m.kit);
}

function commitState(root, paths) {
  try {
    git(['rev-parse', '--git-dir'], root);
  } catch {
    return { repo: false };
  }
  const missing = [];
  const ignored = [];
  for (const p of paths) {
    try {
      git(['cat-file', '-e', `HEAD:./${p}`], root);
    } catch {
      let isIgnored = false;
      try {
        git(['check-ignore', '-q', '--', p], root);
        isIgnored = true;
      } catch {
        // not ignored
      }
      (isIgnored ? ignored : missing).push(p);
    }
  }
  // One status call per file, so the paths stay relative to root even when root is a subfolder.
  const changed = paths.filter((p) => {
    if (missing.includes(p) || ignored.includes(p)) return false;
    try {
      return git(['status', '--porcelain', '--', p], root).trim() !== '';
    } catch {
      return false;
    }
  });
  return { repo: true, missing, ignored, changed };
}

// ---------- the checks ----------

export function check(root) {
  const checks = [];
  const add = (group, id, label, pass, fix, extra = {}) =>
    checks.push({ group, id, label, status: pass ? 'pass' : 'fail', ...(pass ? {} : { fix }), ...extra });
  const note = (group, id, label, detail) => checks.push({ group, id, label, status: 'note', detail });

  // CLAUDE.md
  const claudePath = path.join(root, 'CLAUDE.md');
  const claudeText = existsSync(claudePath) ? read(claudePath) : null;
  add('kit', 'claude-md-exists', 'CLAUDE.md exists', claudeText !== null, `Run \`${CMD} init\`, or write a CLAUDE.md at the repo root.`);
  const size = claudeText === null ? 0 : claudeText.length;
  add(
    'kit',
    'claude-md-size',
    `CLAUDE.md is ${size.toLocaleString('en-US')} characters (budget ${CLAUDE_MD_BUDGET.toLocaleString('en-US')})`,
    claudeText !== null && size <= CLAUDE_MD_BUDGET,
    claudeText === null ? 'Create CLAUDE.md first.' : 'Keep one line per rule in CLAUDE.md and move the detail into memory/ files.',
    { size, budget: CLAUDE_MD_BUDGET },
  );
  const named = claudeText ? hooksNamedIn(claudeText) : [];
  add(
    'kit',
    'claude-md-names-hooks',
    `CLAUDE.md names ${named.length} hook${named.length === 1 ? '' : 's'}`,
    named.length > 0,
    'End each enforced rule with the hook that enforces it, for example: Hook: `block-secrets.mjs`',
    { hooks: named },
  );

  // settings.json
  const settings = readJson(path.join(root, SETTINGS));
  add(
    'kit',
    'settings-valid',
    `${SETTINGS} exists and is valid JSON`,
    settings.error === null,
    settings.error === 'missing'
      ? `Run \`${CMD} init\`, or create ${SETTINGS} with a "hooks" block.`
      : `Fix the JSON in ${SETTINGS} (${settings.error}).`,
  );

  // Codex is checked when the repo has either of its files, OpenCode when it has its config or folder.
  const codexInUse = existsSync(path.join(root, 'AGENTS.md')) || existsSync(path.join(root, CODEX_HOOKS));
  const opencodeInUse = existsSync(path.join(root, OPENCODE_CONFIG)) || existsSync(path.join(root, '.opencode'));

  // The guardrails themselves have to be on the protected list, or the agent can edit them away.
  const protectedPatterns = claudeText ? protectedPatternsIn(claudeText) : [];
  if (claudeText !== null) {
    const guardrails = [
      'CLAUDE.md',
      SETTINGS,
      ...named.map((n) => `${HOOKS_DIR}/${n}`),
      ...(codexInUse ? ['AGENTS.md', CODEX_HOOKS] : []),
      ...(opencodeInUse ? [OPENCODE_CONFIG, OPENCODE_PLUGIN] : []),
      ...(existsSync(path.join(root, BRIDGE)) ? [BRIDGE] : []),
    ];
    const open = guardrails.filter((g) => !isProtected(g, protectedPatterns));
    add(
      'kit',
      'guardrails-protected',
      'Protected files covers the rules and the hooks',
      open.length === 0,
      `An agent could edit ${open.join(', ')} and switch off its own rules. Add ${
        open.length === 1 ? 'it' : 'them'
      } under "## Protected files" in CLAUDE.md, one per line: ${open.map((g) => `- \`${g}\``).join(' ')}`,
      { unprotected: open },
    );
  }

  // each hook named in CLAUDE.md, for Claude Code
  const ctx = {
    root,
    protectedPatterns,
    present: (name) => existsSync(path.join(root, HOOKS_DIR, name)),
    bridge: existsSync(path.join(root, BRIDGE)),
    plugin: existsSync(path.join(root, OPENCODE_PLUGIN)),
  };
  const claudeRegs = registrations(settings.value);
  for (const name of named) {
    add('kit', `hook-file:${name}`, `${HOOKS_DIR}/${name} exists`, ctx.present(name), `Create ${HOOKS_DIR}/${name}, or run \`${CMD} init\` to restore it.`);
    checkHook(name, 'claude', claudeRegs, ctx, add, note);
  }

  // memory index and decisions log
  const indexPath = path.join(root, 'memory', 'MEMORY.md');
  const indexText = existsSync(indexPath) ? read(indexPath) : null;
  if (indexText === null) {
    add('kit', 'memory-index', 'memory/MEMORY.md exists and its links resolve', false, `Run \`${CMD} init\`, or create memory/MEMORY.md with one line per memory file.`);
  } else {
    const links = [...indexText.matchAll(/\]\(([^)\s#]+)(?:#[^)]*)?\)/g)].map((m) => m[1]).filter((l) => !/^[a-z]+:/i.test(l));
    const broken = links.filter((l) => !existsSync(path.join(root, 'memory', l)));
    add(
      'kit',
      'memory-index',
      `memory/MEMORY.md exists and its ${links.length} link${links.length === 1 ? ' resolves' : 's resolve'}`,
      broken.length === 0,
      `memory/MEMORY.md links to files that don't exist: ${broken.join(', ')}. Create them or remove the lines.`,
    );
  }
  const decisionsPath = path.join(root, 'DECISIONS.md');
  const decisionsText = existsSync(decisionsPath) ? read(decisionsPath) : null;
  add('kit', 'decisions-log', 'DECISIONS.md exists', decisionsText !== null, `Run \`${CMD} init\`, or create DECISIONS.md with your newest decision at the top.`);
  add(
    'kit',
    'morning-job',
    `${MORNING} exists (the morning job)`,
    existsSync(path.join(root, MORNING)),
    `Run \`${CMD} init\` to add it, or write ${MORNING} yourself: the job the way you'd tell a person, what to read and what to write.`,
  );

  // Codex
  if (!codexInUse) {
    note('codex', 'codex-skipped', 'No AGENTS.md or .codex/hooks.json, so Codex was not checked', `Run \`${CMD} init\` to add both if you use Codex.`);
  } else {
    const agentsPath = path.join(root, 'AGENTS.md');
    const agentsText = existsSync(agentsPath) ? read(agentsPath) : null;
    add(
      'codex',
      'agents-md',
      'AGENTS.md exists and sends the agent to CLAUDE.md',
      agentsText !== null && /CLAUDE\.md/.test(agentsText),
      agentsText === null
        ? `Codex and Hermes read AGENTS.md, not CLAUDE.md. Run \`${CMD} init\` to restore it.`
        : 'Codex and Hermes read AGENTS.md, not CLAUDE.md. Tell them to read CLAUDE.md and follow every rule in it, so every agent follows one list.',
    );
    const codex = readJson(path.join(root, CODEX_HOOKS));
    add(
      'codex',
      'codex-hooks-valid',
      `${CODEX_HOOKS} exists and is valid JSON`,
      codex.error === null,
      codex.error === 'missing'
        ? `Without it Codex runs none of the hooks. Run \`${CMD} init\`, or create ${CODEX_HOOKS} with a "hooks" block.`
        : `Fix the JSON in ${CODEX_HOOKS} (${codex.error}).`,
    );
    const codexRegs = registrations(codex.value);
    for (const name of named) checkHook(name, 'codex', codexRegs, ctx, add, note);
  }

  // OpenCode, when the repo has its config or its folder
  if (!opencodeInUse) {
    note('opencode', 'opencode-skipped', `No ${OPENCODE_CONFIG} or .opencode/, so OpenCode was not checked`, `Run \`${CMD} init\` to add them if you use OpenCode.`);
  } else {
    const oc = readJson(path.join(root, OPENCODE_CONFIG));
    const cfg = oc.value && typeof oc.value === 'object' ? oc.value : {};
    add(
      'opencode',
      'opencode-config',
      `${OPENCODE_CONFIG} exists and is valid JSON`,
      oc.error === null,
      oc.error === 'missing' ? `Run \`${CMD} init\` to restore it.` : `Fix the JSON in ${OPENCODE_CONFIG} (${oc.error}).`,
    );
    const instructions = Array.isArray(cfg.instructions) ? cfg.instructions.map(String) : [];
    add(
      'opencode',
      'opencode-rules',
      `${OPENCODE_CONFIG} loads CLAUDE.md`,
      instructions.some((i) => i.replace(/^\.\//, '') === 'CLAUDE.md'),
      `OpenCode reads AGENTS.md, which only points at CLAUDE.md. Add "instructions": ["CLAUDE.md", "memory/MEMORY.md"] to ${OPENCODE_CONFIG} so the rules load every session.`,
    );
    add(
      'opencode',
      'opencode-both-versions',
      `${OPENCODE_CONFIG} works in OpenCode 1.x and 2.x`,
      !('permissions' in cfg),
      `OpenCode 1.x refuses to start when ${OPENCODE_CONFIG} has a "permissions" list. Use the 1.x "permission" object instead; 2.x converts it.`,
    );
    const perm = cfg.permission && typeof cfg.permission === 'object' ? cfg.permission : {};
    const denies = (rule, key) => rule === 'deny' || (rule && typeof rule === 'object' && rule[key] === 'deny');
    add(
      'opencode',
      'opencode-private',
      `${OPENCODE_CONFIG} keeps .env files and folders outside the repo away from the model`,
      denies(perm.read, '*.env') && denies(perm.external_directory, '*'),
      `Add "permission": {"read": {"*": "allow", "*.env": "deny", "*.env.*": "deny"}, "external_directory": "deny"} to ${OPENCODE_CONFIG}. OpenCode 2.x lets the model read any folder on the computer by default, and --auto approves a .env read.`,
    );
    if (!cfg.model || !cfg.small_model) {
      note(
        'opencode',
        'opencode-model',
        `${OPENCODE_CONFIG} doesn't name both models, so OpenCode picks one for you`,
        `OpenCode's own pick can be a free model that keeps what you send. Set "model" and "small_model" in ${OPENCODE_CONFIG} to a free model that https://opencode.ai/docs/console/models says keeps nothing.`,
      );
    }
    add('opencode', 'opencode-plugin', `${OPENCODE_PLUGIN} exists`, ctx.plugin, `OpenCode runs the hooks through this plugin. Run \`${CMD} init\` to restore it.`);
    add('opencode', 'opencode-bridge', `${BRIDGE} exists`, ctx.bridge, `The plugin hands each tool call to it. Run \`${CMD} init\` to restore it.`);
    for (const name of named) checkBridgeHook(name, 'opencode', claudeRegs, ctx, add);
  }

  // Hermes keeps its hooks in its own config.yaml, so the checker tests the bridge Hermes calls.
  if (!ctx.bridge) {
    note('hermes', 'hermes-skipped', `No ${BRIDGE}, so Hermes was not checked`, `Run \`${CMD} init\` to add it if you use Hermes.`);
  } else {
    for (const name of named) checkBridgeHook(name, 'hermes', claudeRegs, ctx, add);
    note(
      'hermes',
      'hermes-config',
      'Hermes reads hooks from its own config.yaml, not from this repo',
      `Run \`${CMD} hermes\` once for the lines to add and the command that approves them. Hermes skips a hook nobody approved without saying so.`,
    );
  }

  // the learner's own work: a fresh init passes none of these
  const own = claudeText ? ruleLinesIn(claudeText).filter((r) => !KIT.rules.has(r)) : [];
  add(
    'yours',
    'own-rule',
    own.length ? `CLAUDE.md has ${own.length} rule${own.length === 1 ? '' : 's'} you wrote` : 'CLAUDE.md has a rule you wrote',
    own.length > 0,
    'Every rule in CLAUDE.md is still one the kit shipped. Add one line for a rule this project needs: how to run its tests, a command never to run, or a mistake the agent made twice.',
    { rules: own.length },
  );

  const memories = ownMemories(root, indexText);
  const usable = memories.filter((m) => m.linked && m.described);
  let memoryFix = 'Save one correction you gave the agent as a file in memory/: frontmatter with name, description and type, then the rule, why and how to apply it. Then add a line for it to memory/MEMORY.md.';
  const unlinked = memories.filter((m) => !m.linked).map((m) => m.file);
  const undescribed = memories.filter((m) => m.linked && !m.described).map((m) => m.file);
  if (unlinked.length) memoryFix = `memory/MEMORY.md doesn't link to ${unlinked.join(', ')}, so the agent never opens ${unlinked.length === 1 ? 'it' : 'them'}. Add a line for each.`;
  else if (undescribed.length) memoryFix = `${undescribed.join(', ')} needs frontmatter with a name and a description, so the agent can tell when to open it.`;
  add(
    'yours',
    'own-memory',
    usable.length ? `memory/ has ${usable.length} ${usable.length === 1 ? 'memory' : 'memories'} you wrote` : 'memory/ has a memory you wrote',
    usable.length > 0,
    memoryFix,
    { memories: usable.length },
  );

  const decisions = decisionsText ? decisionsIn(decisionsText).filter((d) => !KIT.decisions.has(d)) : [];
  add(
    'yours',
    'own-decision',
    decisions.length ? `DECISIONS.md has ${decisions.length} decision${decisions.length === 1 ? '' : 's'} you wrote` : 'DECISIONS.md has a decision you wrote',
    decisions.length > 0,
    'DECISIONS.md holds only the example. Add your first decision at the top as a "## date: title" entry: what you decided, why and what it rules out.',
    { decisions: decisions.length },
  );

  const kitFiles = [
    'CLAUDE.md',
    SETTINGS,
    ...named.map((n) => `${HOOKS_DIR}/${n}`),
    'memory/MEMORY.md',
    ...usable.map((m) => `memory/${m.file}`),
    'DECISIONS.md',
    MORNING,
    ...(codexInUse ? ['AGENTS.md', CODEX_HOOKS] : []),
    ...(opencodeInUse ? [OPENCODE_CONFIG, OPENCODE_PLUGIN, '.opencode/agents/morning.md'] : []),
    BRIDGE,
  ].filter((p) => existsSync(path.join(root, p)));
  const state = commitState(root, kitFiles);
  let commitFix;
  if (!state.repo) {
    commitFix = "This folder isn't a git repo, so none of it reaches the next clone. Run `git init`, then commit these files.";
  } else if (state.ignored.length) {
    commitFix = `git ignores ${state.ignored.join(', ')}, so ${state.ignored.length === 1 ? 'it' : 'they'} can't be committed. Find the rule with \`git check-ignore -v ${state.ignored[0]}\` and remove it, then commit.`;
  } else {
    const todo = [...state.missing, ...state.changed];
    commitFix = `A fresh clone, a teammate and CI only get what is committed. Commit ${todo.length === 1 ? 'it' : 'them'}: git add ${todo.join(' ')} && git commit -m "Add the agent rules"`;
  }
  const committed = state.repo && !state.missing.length && !state.ignored.length && !state.changed.length;
  add('yours', 'committed', `The rules, hooks, memory and decisions are committed (${kitFiles.length} files)`, committed, commitFix, {
    ...(state.repo ? { uncommitted: [...state.missing, ...state.ignored, ...state.changed] } : {}),
  });

  const failed = checks.filter((c) => c.status === 'fail').length;
  const counted = checks.filter((c) => c.status !== 'note').length;
  return { role: 1, title: CHECKED_ROLES[1], root, passed: failed === 0, total: counted, failed, checks };
}

export function formatCheck(result) {
  const out = [`team-of-13, role ${result.role}: ${result.title}`];
  for (const [group, title] of Object.entries(GROUPS)) {
    const rows = result.checks.filter((c) => c.group === group);
    if (!rows.length) continue;
    out.push('', title);
    for (const c of rows) {
      const tag = c.status === 'pass' ? 'PASS' : c.status === 'fail' ? 'FAIL' : 'NOTE';
      out.push(`  ${tag}  ${c.label}`);
      if (c.fix) out.push(`        Fix: ${c.fix}`);
      if (c.status === 'note' && c.detail) out.push(`        ${c.detail}`);
    }
  }
  out.push('');
  out.push(
    result.passed
      ? `All ${result.total} checks passed.`
      : `${result.total - result.failed} of ${result.total} checks passed. ${result.failed} failed.`,
  );
  return out.join('\n');
}
