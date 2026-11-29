#!/usr/bin/env node
// Hook: block a commit message that credits an AI tool.
//
// Coding agents are often told by their own system prompt to add a co-author
// trailer or a "generated with" line to every commit. A rule in CLAUDE.md loses
// to that instruction sooner or later; this hook doesn't.
//
// As a Claude Code or Codex PreToolUse hook (matcher "Bash") it reads the tool call
// as JSON on stdin. When the command runs `git commit`, it checks the message the
// command carries (-m, a heredoc, or a -F file). A hit exits 2, which cancels the
// tool call and hands the reason (stderr) back to the agent.
//
// As a git commit-msg hook it checks the final message, however it was written,
// and exits 1 on a hit:
//   node .claude/hooks/block-ai-attribution.mjs --git "$1"
//
// Human co-authors are fine. Only trailers and phrases that name an AI tool block.

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const TOOLS = 'claude|anthropic|codex|openai|chatgpt|gpt-?\\d*|copilot|cursor|gemini|devin|aider|\\bai\\b';

const SIGNS = [
  ['AI co-author trailer', new RegExp(`^\\s*co-authored-by:.*(?:${TOOLS})`, 'im')],
  ['agent session trailer', /^\s*(?:claude|codex|agent)-session:/im],
  ['agent session link', /claude\.ai\/code\/session/i],
  ['"generated with" line', new RegExp(`\\b(?:generated|created|written|built|made)\\s+(?:with|by|using)\\s+\\[?(?:${TOOLS}|an ai\\b)`, 'i')],
  ['"powered by" line', new RegExp(`\\bpowered by\\s+(?:${TOOLS})`, 'i')],
  ['robot emoji', /\u{1F916}/u],
];

const COMMIT = /\bgit(?:\s+-C\s+\S+|\s+-c\s+\S+|\s+--[\w-]+(?:=\S+)?)*\s+commit\b/;

// A message typed on one line with \n escapes in it ("Fix it\nCo-authored-by: ...") still
// credits the tool in the commit, so each escape counts as a line break.
function findSign(message) {
  const text = message.replace(/(?:\\r)?\\n/g, '\n');
  for (const [label, re] of SIGNS) {
    const m = text.match(re);
    if (m) return `${label}: "${m[0].trim().slice(0, 60)}"`;
  }
  return null;
}

function report(sign) {
  return [
    `Commit blocked: the message credits an AI tool (${sign}).`,
    'Fix: remove that line and commit again. The project rules say commits carry no AI attribution.',
  ].join('\n');
}

function readPayload() {
  try {
    return JSON.parse(readFileSync(0, 'utf8') || '{}');
  } catch {
    return {};
  }
}

if (process.argv.includes('--git')) {
  const file = process.argv[process.argv.indexOf('--git') + 1];
  if (!file || !existsSync(file)) process.exit(0);
  const message = readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => !line.startsWith('#'))
    .join('\n');
  const sign = findSign(message);
  if (sign) {
    process.stderr.write(report(sign) + '\n');
    process.exit(1);
  }
  process.exit(0);
}

const payload = readPayload();
const command = String(payload?.tool_input?.command ?? '');
if (!COMMIT.test(command)) process.exit(0);

// The command text holds -m and heredoc messages. A -F <file> message is read too.
let message = command;
const fileArg = command.match(/\scommit\b[^|;&\n]*?\s(?:-F|--file)(?:\s+|=)("[^"]+"|'[^']+'|\S+)/);
if (fileArg) {
  const name = fileArg[1].replace(/^["']|["']$/g, '');
  const full = path.resolve(payload.cwd || process.cwd(), name);
  if (name !== '-' && existsSync(full)) message += '\n' + readFileSync(full, 'utf8');
}

const sign = findSign(message);
if (sign) {
  process.stderr.write(report(sign) + '\n');
  process.exit(2);
}
process.exit(0);
