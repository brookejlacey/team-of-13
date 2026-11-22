#!/usr/bin/env node
// Hook: no em dash in anything under posts/.
// Claude Code PreToolUse hook (matcher "Edit|Write|MultiEdit") and Codex PreToolUse hook
// (matcher "apply_patch"). Exits 2 to block the edit.

import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';

const EM_DASH = '—';

// Resolves symlinked folders, so a path from git and a path from the agent compare equal.
function real(p) {
  try {
    return realpathSync(p);
  } catch {
    return path.join(real(path.dirname(p)), path.basename(p));
  }
}

const { tool_name: tool, tool_input: input = {}, cwd = process.cwd() } = JSON.parse(readFileSync(0, 'utf8') || '{}');
let root = process.env.CLAUDE_PROJECT_DIR;
if (!root) {
  try {
    root = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    root = cwd;
  }
}

// [file, text the edit adds]. Claude Code edits one file per call; a Codex patch can touch several.
const edits = [];
if (tool === 'apply_patch') {
  let file = null;
  for (const line of String(input.command ?? input.patch ?? '').split('\n')) {
    const m = line.match(/^\*\*\* (?:Add|Update) File: (.+)$/) || line.match(/^\*\*\* Move to: (.+)$/);
    if (m) file = m[1].trim();
    else if (line.startsWith('*** ')) file = null;
    else if (file && line.startsWith('+')) edits.push([file, line.slice(1)]);
  }
} else {
  const added = [input.content, input.new_string, ...(input.edits || []).map((e) => e.new_string)];
  edits.push([input.file_path || '', added.filter(Boolean).join('\n')]);
}

for (const [file, text] of edits) {
  const rel = path.relative(real(root), real(path.resolve(cwd, file)));
  if (rel.startsWith('posts' + path.sep) && text.includes(EM_DASH)) {
    console.error(`Blocked: ${rel} has an em dash. Rewrite the sentence with a comma, a period or "and", then try again.`);
    process.exit(2);
  }
}
