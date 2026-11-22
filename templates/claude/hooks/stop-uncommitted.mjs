#!/usr/bin/env node
// Hook: warn when the agent finishes a turn with uncommitted changes.
//
// Claude Code Stop hook. It never blocks. When `git status` shows changes, it
// prints a warning for you (systemMessage) and a note for the agent
// (additionalContext) so it can commit finished work or say why it is leaving it.
// It warns once per set of changes, so it doesn't nag on every turn while you
// are mid-task; the last warned set is kept in .git/stop-uncommitted-warned.
//
// For Codex, register it with --codex. Codex continues the turn with the reason
// as its next prompt, and it stops again on the next turn because the hook sees
// stop_hook_active.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

function git(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
}

function readPayload() {
  try {
    return JSON.parse(readFileSync(0, 'utf8') || '{}');
  } catch {
    return {};
  }
}

const payload = readPayload();
if (payload.stop_hook_active) process.exit(0);

const cwd = payload.cwd || process.cwd();
let status;
let gitDir;
try {
  status = git(['status', '--porcelain'], cwd);
  gitDir = path.resolve(cwd, git(['rev-parse', '--git-dir'], cwd).trim());
} catch {
  process.exit(0); // not a git repo
}
if (!status.trim()) process.exit(0);

const stateFile = path.join(gitDir, 'stop-uncommitted-warned');
const fingerprint = createHash('sha256').update(status).digest('hex');
try {
  if (readFileSync(stateFile, 'utf8').trim() === fingerprint) process.exit(0);
} catch {
  // first warning in this repo
}
try {
  writeFileSync(stateFile, fingerprint + '\n');
} catch {
  // read-only .git: warn anyway
}

const lines = status.trimEnd().split('\n');
const shown = lines.slice(0, 10).join('\n');
const more = lines.length > 10 ? `\n...and ${lines.length - 10} more` : '';
const note =
  `Uncommitted changes (${lines.length}):\n${shown}${more}\n` +
  'If this work is finished, commit it by path with a message that says why. ' +
  'If it is not finished, say in one line what is left.';

if (process.argv.includes('--codex')) {
  process.stdout.write(JSON.stringify({ decision: 'block', reason: note }) + '\n');
} else {
  process.stdout.write(
    JSON.stringify({
      systemMessage: `${lines.length} uncommitted change${lines.length === 1 ? '' : 's'} in this repo.`,
      hookSpecificOutput: { hookEventName: 'Stop', additionalContext: note },
    }) + '\n',
  );
}
process.exit(0);
