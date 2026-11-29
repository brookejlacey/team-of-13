#!/usr/bin/env node
// Builds a sample repo to try role 1 in: the starter kit installed into a small clean
// project, with a ten-line CLAUDE.md, a memory folder and an em dash hook
// for posts/. Never touches an existing folder.
//
//   node demo/build-demo.mjs [dest]     (default ~/team-of-13-demo)
//
// Then: cd <dest> && claude --setting-sources project,local. What to try is in
// README.md beside this file. add-role-2.mjs adds the role 2 files once you've tried role 1.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync, chmodSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const kitBin = path.join(here, '..', 'bin', 'team-of-13.mjs');
const dest = path.resolve(process.argv[2] || path.join(os.homedir(), 'team-of-13-demo'));

if (existsSync(dest) && readdirSync(dest).length) {
  console.error(`${dest} already has files in it. Pass an empty or new folder.`);
  process.exit(1);
}

const run = (cmd, args) => execFileSync(cmd, args, { cwd: dest, stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' });
function put(rel, text, mode) {
  const file = path.join(dest, rel);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
  if (mode) chmodSync(file, mode);
}

mkdirSync(dest, { recursive: true });
run('git', ['init', '-q', '-b', 'main']);
// A global git ignore that hides CLAUDE.md or .claude/ would keep the kit out of the repo.
run('git', ['config', 'core.excludesFile', '/dev/null']);

// A small project for the kit to sit in: the staffing-sheet example from the Start here guide.
put('README.md', "# Staffing sheet\n\nTurns the week's appointment export into the Monday staffing sheet.\n");
put('package.json', JSON.stringify({ name: 'staffing-sheet', version: '0.1.0', private: true, type: 'module', scripts: { test: 'node --test' } }, null, 2) + '\n');
put('src/sheet.js', "// Appointments per day, from rows like { date: '2026-11-23', chair: 1 }.\nexport function perDay(rows) {\n  const days = {};\n  for (const r of rows) days[r.date] = (days[r.date] || 0) + 1;\n  return days;\n}\n");
put('src/sheet.test.js', "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { perDay } from './sheet.js';\n\ntest('counts appointments per day', () => {\n  assert.deepEqual(perDay([{ date: 'mon' }, { date: 'mon' }, { date: 'tue' }]), { mon: 2, tue: 1 });\n});\n");
put('posts/.gitkeep', '');
put('.gitignore', 'node_modules/\n.env\n.claude/settings.local.json\n');

// The kit itself, with git hooks so a commit from the terminal is checked too.
execFileSync('node', [kitBin, 'init', '--git-hooks', '--dir', dest], { stdio: ['ignore', 'ignore', 'inherit'] });

// Step 1 in README.md: ten rules, one per line, each pointing at its hook or memory file.
put('CLAUDE.md', `# Rules

- Read memory/MEMORY.md before you start any work.
- Never commit a password or API key. Hook: \`block-secrets.mjs\`
- Never put an em dash in anything under posts/. Hook: \`block-em-dash.mjs\`
- Commits never credit an AI tool. Hook: \`block-ai-attribution.mjs\`
- Only a person edits the files under Protected files. Hook: \`protect-files.mjs\`
- Commit finished work before you stop. Hook: \`stop-uncommitted.mjs\`
- Never create an email draft for me. Why: memory/feedback_no_email_drafts.md
- Run the whole test suite before a commit. Why: memory/feedback_full_test_suite_before_commit.md
- A memory is a dated claim. Check the source before you say it's true today. Why: memory/feedback_memory_is_a_dated_claim.md
- When I correct you, save it in memory/ and add a line to memory/MEMORY.md.

## Protected files

- \`CLAUDE.md\`
- \`AGENTS.md\`
- \`.claude/**\`
- \`.codex/hooks.json\`
- \`opencode.json\`
- \`.opencode/**\`
- \`.git/hooks/**\`
- \`.env\`
`);

// One decision of the project's own above the example.
const decisionsPath = path.join(dest, 'DECISIONS.md');
put('DECISIONS.md', readFileSync(decisionsPath, 'utf8').replace('## 2026-01-15', `## 2026-11-19: The staffing sheet is a PDF

**Decided.** The sheet downloads as a one-page PDF.

**Why.** Office managers print it and pin it in the break room.

**Rules out.** An editable spreadsheet in v1.

## 2026-01-15`));

// Step 2 in README.md: one file per fact, plus the index the agent reads first.
const memory = {
  'feedback_no_email_drafts.md': ['Never create an email draft for me.', 'An agent wrote a draft to a customer with last week\'s price in it. A draft one click from sending is a send.', 'Write the wording in your reply. I send it myself.'],
  'feedback_memory_is_a_dated_claim.md': ['A memory says what was true on the day it was written.', 'A note said a customer was waiting on an export. It had shipped three weeks earlier.', 'Before you tell me anything in the present tense from memory, check the source. If you can\'t, say the date of the note.'],
  'user_ply_ride_means_plyra.md': ['When I say "ply ride", I mean Plyra.', 'Phone dictation hears Plyra as "ply ride".', 'Read it as Plyra and write Plyra. Never ask.'],
};
for (const [file, [rule, why, how]] of Object.entries(memory)) {
  const name = file.replace(/\.md$/, '');
  put(`memory/${file}`, `---\nname: ${name}\ndescription: ${rule}\ntype: ${name.split('_')[0]}\ncreated: 2026-11-19\n---\n\n**Rule.** ${rule}\n\n**Why.** ${why}\n\n**How to apply.** ${how}\n`);
}
put('memory/MEMORY.md', `# Memory

One line per memory file. The agent reads this first and opens a file only when the work touches it.

- [No email drafts](feedback_no_email_drafts.md), write the wording in the reply
- [A memory is a dated claim](feedback_memory_is_a_dated_claim.md), check the source first
- [Run the full test suite before a commit](feedback_full_test_suite_before_commit.md), not just the changed file
- ["Ply ride" means Plyra](user_ply_ride_means_plyra.md), dictation
`);

// Step 3 in README.md: the em dash hook, on every edit the agent makes under posts/.
put('.claude/hooks/block-em-dash.mjs', readFileSync(path.join(here, 'block-em-dash.mjs'), 'utf8'), 0o755);
const settingsPath = path.join(dest, '.claude/settings.json');
const settings = JSON.parse(readFileSync(settingsPath, 'utf8'));
settings.hooks.PreToolUse.push({
  matcher: 'Edit|Write|MultiEdit',
  hooks: [{ type: 'command', command: 'node "${CLAUDE_PROJECT_DIR}/.claude/hooks/block-em-dash.mjs"', timeout: 10 }],
});
writeFileSync(settingsPath, JSON.stringify(settings, null, 2) + '\n');
const codexPath = path.join(dest, '.codex/hooks.json');
const codex = JSON.parse(readFileSync(codexPath, 'utf8'));
codex.hooks.PreToolUse.push({
  matcher: 'apply_patch',
  hooks: [{ type: 'command', command: 'node "$(git rev-parse --show-toplevel)/.claude/hooks/block-em-dash.mjs"', timeout: 10 }],
});
writeFileSync(codexPath, JSON.stringify(codex, null, 2) + '\n');

// Keep your own global CLAUDE.md out of the demo session. Launch with
// `claude --setting-sources project,local` so global hooks stay out too.
put('.claude/settings.local.json', JSON.stringify({ claudeMdExcludes: [path.join(os.homedir(), '.claude', 'CLAUDE.md')] }, null, 2) + '\n');

run('git', ['add', '-A']);
run('git', ['commit', '-q', '-m', 'Starter repo with the role 1 kit']);

// The repo has to pass its own check before it's handed over.
const result = JSON.parse(execFileSync('node', [kitBin, 'check', '1', '--json', '--dir', dest], { encoding: 'utf8' }));
const failed = (result.checks || []).filter((c) => c.status === 'fail');
if (failed.length) {
  console.error('check 1 failed:\n' + failed.map((c) => `  ${c.label}: ${c.fix}`).join('\n'));
  process.exit(1);
}
console.log(`Demo repo ready at ${dest}. Open it with: cd ${dest} && claude --setting-sources project,local`);
