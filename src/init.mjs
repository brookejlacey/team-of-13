import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CMD } from './check.mjs';
import { git } from './util.mjs';

export const TEMPLATES = fileURLToPath(new URL('../templates/', import.meta.url));

// [template file, path in the learner's repo]. Templates that agents would pick up
// as live rules inside this package are stored under other names.
export const MANIFEST = [
  ['CLAUDE.md.tmpl', 'CLAUDE.md'],
  ['AGENTS.md.tmpl', 'AGENTS.md'],
  ['claude/settings.json', '.claude/settings.json'],
  ['claude/hooks/block-secrets.mjs', '.claude/hooks/block-secrets.mjs'],
  ['claude/hooks/block-ai-attribution.mjs', '.claude/hooks/block-ai-attribution.mjs'],
  ['claude/hooks/protect-files.mjs', '.claude/hooks/protect-files.mjs'],
  ['claude/hooks/stop-uncommitted.mjs', '.claude/hooks/stop-uncommitted.mjs'],
  ['claude/hooks/bridge.mjs', '.claude/hooks/bridge.mjs'],
  ['codex/hooks.json', '.codex/hooks.json'],
  ['opencode/opencode.json', 'opencode.json'],
  ['opencode/plugins/team-of-13.js', '.opencode/plugins/team-of-13.js'],
  ['opencode/agents/morning.md', '.opencode/agents/morning.md'],
  ['morning.md', 'morning.md'],
  ['memory/MEMORY.md', 'memory/MEMORY.md'],
  ['memory/feedback_full_test_suite_before_commit.md', 'memory/feedback_full_test_suite_before_commit.md'],
  ['DECISIONS.md', 'DECISIONS.md'],
];

// What the morning job reads and writes is yours, not the repo's: notes.md holds what you paste
// in for it, today.md is the summary it writes every morning. Both stay out of git.
// Where the written step-by-step for each role goes out. Tagged so the kit's readers can be counted.
export const SUBSTACK = 'https://brookejlacey.substack.com/?utm_source=github&utm_medium=kit&utm_campaign=kit-setup';

export const IGNORED = ['today.md', 'notes.md'];

// Adds the IGNORED lines .gitignore doesn't have yet. Creates .gitignore if there is none and
// never changes a line that's already there.
function ignorePrivate(dir) {
  const file = path.join(dir, '.gitignore');
  const had = existsSync(file);
  const text = had ? readFileSync(file, 'utf8') : '';
  const bare = (l) => l.trim().replace(/^\//, '').replace(/\/$/, '');
  const lines = new Set(text.split(/\r?\n/).map(bare));
  const missing = IGNORED.filter((p) => !lines.has(bare(p)));
  if (missing.length) {
    const block = `${text && !text.endsWith('\n') ? '\n' : ''}${text ? '\n' : ''}# The morning job: your notes and its summary stay out of git\n${missing.join('\n')}\n`;
    if (had) appendFileSync(file, block);
    else writeFileSync(file, block.replace(/^\n+/, ''));
  }
  return { file: '.gitignore', created: !had && missing.length > 0, added: missing };
}

const GIT_HOOKS = {
  'pre-commit': '#!/bin/sh\n# Installed by team-of-13: refuse a commit that adds a secret.\nexec node "$(git rev-parse --show-toplevel)/.claude/hooks/block-secrets.mjs" --git\n',
  'commit-msg': '#!/bin/sh\n# Installed by team-of-13: refuse a commit message that credits an AI tool.\nexec node "$(git rev-parse --show-toplevel)/.claude/hooks/block-ai-attribution.mjs" --git "$1"\n',
};

function writeNew(dest, content, mode) {
  mkdirSync(path.dirname(dest), { recursive: true });
  try {
    writeFileSync(dest, content, { flag: 'wx', mode });
    return true;
  } catch (err) {
    if (err.code === 'EEXIST') return false;
    throw err;
  }
}

// Copies every template into dir. Never overwrites: a file that exists is skipped.
export function init(dir, { gitHooks = false } = {}) {
  const wrote = [];
  const skipped = [];
  for (const [src, dest] of MANIFEST) {
    const content = readFileSync(path.join(TEMPLATES, src));
    (writeNew(path.join(dir, dest), content) ? wrote : skipped).push(dest);
  }

  const gitHookResult = { wrote: [], skipped: [], note: null };
  if (gitHooks) {
    let hooksDir = null;
    try {
      hooksDir = path.resolve(dir, git(['rev-parse', '--git-path', 'hooks'], dir).trim());
    } catch {
      gitHookResult.note = 'not a git repository, so no git hooks were installed';
    }
    let hooksPath = '';
    try {
      hooksPath = git(['config', '--get', 'core.hooksPath'], dir).trim();
    } catch {
      // unset: git uses .git/hooks
    }
    if (hooksDir && hooksPath) {
      gitHookResult.note =
        `core.hooksPath is set to ${hooksPath}, so another tool manages your git hooks. ` +
        'No git hooks were installed; call the two scripts from your pre-commit and commit-msg hooks (see the README).';
      hooksDir = null;
    }
    if (hooksDir) {
      for (const [name, body] of Object.entries(GIT_HOOKS)) {
        const dest = path.join(hooksDir, name);
        const label = path.relative(dir, dest).split(path.sep).join('/');
        if (writeNew(dest, body, 0o755)) {
          chmodSync(dest, 0o755);
          gitHookResult.wrote.push(label);
        } else {
          gitHookResult.skipped.push(label);
        }
      }
    }
  }
  return { dir, wrote, skipped, gitignore: ignorePrivate(dir), gitHooks: gitHooks ? gitHookResult : null };
}

export function formatInit(result) {
  const out = [`team-of-13 init: ${result.dir}`, ''];
  for (const f of result.wrote) out.push(`  wrote    ${f}`);
  for (const f of result.skipped) out.push(`  skipped  ${f} (already exists, left as it was)`);
  const ig = result.gitignore;
  if (ig?.added.length) out.push(`  ${ig.created ? 'wrote   ' : 'added   '} ${ig.added.join(' and ')} to .gitignore`);
  if (result.gitHooks) {
    for (const f of result.gitHooks.wrote) out.push(`  wrote    ${f}`);
    for (const f of result.gitHooks.skipped) out.push(`  skipped  ${f} (already exists, left as it was)`);
    if (result.gitHooks.note) out.push(`  note     ${result.gitHooks.note}`);
  }
  out.push('');
  if (result.skipped.includes('.claude/settings.json')) {
    out.push(
      'Your .claude/settings.json was kept. Copy the "hooks" block from',
      `  ${path.join(TEMPLATES, 'claude/settings.json')}`,
      'into it so the hooks run.',
      '',
    );
  }
  if (result.skipped.includes('CLAUDE.md')) {
    out.push(
      'Your CLAUDE.md was kept. Add the rule lines that end in "Hook:" and the "Protected files"',
      `section from ${path.join(TEMPLATES, 'CLAUDE.md.tmpl')}.`,
      '',
    );
  }
  out.push(
    'Next, make it yours:',
    '  1. Add one rule this project needs to CLAUDE.md.',
    '  2. Save one correction you gave the agent in memory/ and link it from memory/MEMORY.md.',
    '  3. Write your first decision at the top of DECISIONS.md.',
    `  4. Commit it all, then run: ${CMD} check 1`,
    '',
    `The written step-by-step for each role goes out free on Brooke's Substack: ${SUBSTACK}`,
  );
  return out.join('\n');
}

