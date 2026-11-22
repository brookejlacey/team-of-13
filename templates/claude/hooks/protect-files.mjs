#!/usr/bin/env node
// Hook: block the agent from editing a protected file.
//
// The list lives in CLAUDE.md, under a "## Protected files" heading, one
// backticked pattern per bullet:
//   - `.env`
//   - `.claude/hooks/**`
// A pattern without a slash matches that name in any folder. A pattern with a
// slash is matched from the project root. `*` matches within one folder name,
// `**` matches across folders.
//
// Claude Code PreToolUse hook (matcher "Edit|Write|MultiEdit|NotebookEdit"): reads
// the tool call as JSON on stdin and exits 2 when the target file is protected.
// Codex PreToolUse hook (matcher "apply_patch"): reads the file names out of the
// patch text in tool_input.command.
//
// Shell commands can still write files; this hook covers the edit tools only.
// To let the agent change a protected file, take it off the list yourself first.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';

function projectRoot(cwd) {
  if (process.env.CLAUDE_PROJECT_DIR) return process.env.CLAUDE_PROJECT_DIR;
  try {
    return execFileSync('git', ['rev-parse', '--show-toplevel'], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return cwd;
  }
}

function protectedPatterns(root) {
  const file = path.join(root, 'CLAUDE.md');
  if (!existsSync(file)) return [];
  const patterns = [];
  let inSection = false;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (/^#{1,6}\s/.test(line)) {
      inSection = /^#{1,6}\s+protected files\b/i.test(line);
      continue;
    }
    const m = inSection && line.match(/^\s*[-*]\s+`([^`]+)`/);
    if (m) patterns.push(m[1].trim());
  }
  return patterns;
}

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

function matches(relPath, pattern) {
  let p = pattern.replace(/^\.\//, '');
  if (p.endsWith('/')) p += '**';
  if (p.startsWith('/')) p = p.slice(1);
  else if (!p.includes('/')) p = `**/${p}`;
  return globToRegExp(p).test(relPath);
}

function targetPaths(payload) {
  const input = payload.tool_input || {};
  if (payload.tool_name === 'apply_patch') {
    const text = String(input.command ?? input.patch ?? '');
    return [...text.matchAll(/^\*\*\* (?:Add|Update|Delete) File: (.+)$|^\*\*\* Move to: (.+)$/gm)].map(
      (m) => (m[1] || m[2]).trim(),
    );
  }
  return [input.file_path, input.notebook_path, input.path].filter(Boolean);
}

// The path with every folder resolved through symlinks, leaving the last name as written. git
// reports the real path, while an agent started in a symlinked folder (macOS /var, a linked
// ~/repos) reports the link; a file that doesn't exist yet still resolves through its folder.
function realDir(p) {
  try {
    return path.join(realpathSync(path.dirname(p)), path.basename(p));
  } catch {
    const parent = path.dirname(p);
    return parent === p ? p : path.join(realDir(parent), path.basename(p));
  }
}

function real(p) {
  try {
    return realpathSync(p);
  } catch {
    return realDir(p);
  }
}

// The target relative to the root, both as written and through symlinks. Either can match.
function relativePaths(root, cwd, target) {
  const full = path.resolve(cwd, target);
  const out = new Set();
  for (const [r, f] of [
    [root, full],
    [real(root), realDir(full)],
  ]) {
    const rel = path.relative(r, f).split(path.sep).join('/');
    if (!rel.startsWith('..') && !path.isAbsolute(rel)) out.add(rel);
  }
  return [...out];
}

function readPayload() {
  try {
    return JSON.parse(readFileSync(0, 'utf8') || '{}');
  } catch {
    return {};
  }
}

const payload = readPayload();
const cwd = payload.cwd || process.cwd();
const root = projectRoot(cwd);
const patterns = protectedPatterns(root);
if (!patterns.length) process.exit(0);

for (const target of targetPaths(payload)) {
  for (const rel of relativePaths(root, cwd, target)) {
    const hit = patterns.find((p) => matches(rel, p));
    if (!hit) continue;
    process.stderr.write(
      [
        `Edit blocked: ${rel} is a protected file (CLAUDE.md lists \`${hit}\`).`,
        'A person edits this file, not the agent. If the change is needed, say what to change and why.',
        'The owner will make it or take the file off the list.',
      ].join('\n') + '\n',
    );
    process.exit(2);
  }
}
process.exit(0);
