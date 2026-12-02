#!/usr/bin/env node
// Runs this repo's hooks for OpenCode and Hermes Agent.
//
// Claude Code and Codex run the hooks in .claude/settings.json and .codex/hooks.json
// themselves. OpenCode and Hermes don't read those files, so this script does it for them:
// it turns their tool call into the shape Claude Code sends, runs every hook that
// .claude/settings.json registers for it, and answers in the form the agent reads. One list
// of hooks serves every agent.
//
//   OpenCode: the plugin in .opencode/plugins/team-of-13.js calls
//             node .claude/hooks/bridge.mjs --opencode
//   Hermes:   a shell hook in Hermes's own config.yaml calls
//             node .claude/hooks/bridge.mjs --hermes
//             (`npx @brookelacey/team-of-13 hermes` prints the lines to add)
//
// Tool calls it checks, by the Claude Code name the hooks see:
//   Bash   OpenCode bash or shell, Hermes terminal
//   Write  OpenCode write, Hermes write_file
//   Edit   OpenCode edit, OpenCode patch or apply_patch and Hermes patch (one per file)
// The end of a turn runs the Stop hooks: OpenCode's session idle event and Hermes's
// pre_verify. Every other tool call passes.
//
// A hook blocks the way it does in Claude Code: exit 2, or JSON with a "deny" or "block"
// decision. A hook that can't start (node or the script is missing) blocks too, with the
// reason, because a hook that never ran hasn't checked anything. Outside a repo with
// .claude/settings.json the script does nothing.
//
// TEAM_OF_13_ONLY=<file name> runs only the hooks whose command names that file. The checker
// uses it to test one hook at a time.

import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The repo this script belongs to: it lives in <repo>/.claude/hooks/.
const OWN_REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const MODE = process.argv.includes('--hermes') ? 'hermes' : 'opencode';

function readPayload() {
  try {
    return JSON.parse(readFileSync(0, 'utf8') || '{}');
  } catch {
    return {};
  }
}

function projectRoot(cwd) {
  try {
    return execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return cwd;
  }
}

// File names in a patch: "*** Update File: path", "*** Add File: path", "*** Delete File: path",
// "*** Move to: path". The added lines go with each file, so a hook that reads new text sees it.
function patchFiles(text) {
  const files = [];
  let current = null;
  for (const line of String(text ?? '').split('\n')) {
    const m = line.match(/^\*\*\* (?:Add|Update|Delete) File: (.+)$|^\*\*\* Move to: (.+)$/);
    if (m) {
      current = { path: (m[1] || m[2]).trim(), added: [] };
      files.push(current);
    } else if (current && line.startsWith('+')) {
      current.added.push(line.slice(1));
    }
  }
  return files;
}

// One tool call, from either agent, as the Claude Code calls the hooks should see.
function claudeCalls(tool, input = {}, cwd) {
  const abs = (p) => (p ? path.resolve(cwd, String(p).replace(/^~(?=\/|$)/, process.env.HOME || '~')) : p);
  switch (tool) {
    case 'bash':
    case 'shell':
    case 'terminal':
      return [{ tool_name: 'Bash', tool_input: { command: String(input.command ?? '') }, cwd: input.workdir ? abs(input.workdir) : cwd }];
    case 'write':
    case 'write_file':
      return [{ tool_name: 'Write', tool_input: { file_path: abs(input.filePath ?? input.path), content: String(input.content ?? '') }, cwd }];
    case 'edit':
      return [
        {
          tool_name: 'Edit',
          tool_input: { file_path: abs(input.filePath ?? input.path), old_string: String(input.oldString ?? ''), new_string: String(input.newString ?? '') },
          cwd,
        },
      ];
    case 'patch':
    case 'apply_patch': {
      // Hermes patch replaces a string in one file unless mode is "patch"; OpenCode's carries patch text.
      if (tool === 'patch' && input.path && input.mode !== 'patch') {
        return [
          {
            tool_name: 'Edit',
            tool_input: { file_path: abs(input.path), old_string: String(input.old_string ?? ''), new_string: String(input.new_string ?? '') },
            cwd,
          },
        ];
      }
      return patchFiles(input.patchText ?? input.patch ?? input.command).map((f) => ({
        tool_name: 'Edit',
        tool_input: { file_path: abs(f.path), old_string: '', new_string: f.added.join('\n') },
        cwd,
      }));
    }
    default:
      return [];
  }
}

function covers(matcher, tool) {
  if (matcher === undefined || matcher === null || matcher === '' || matcher === '*') return true;
  if (/^[\w|]+$/.test(matcher)) return matcher.split('|').includes(tool);
  try {
    return new RegExp(`^(?:${matcher})$`).test(tool);
  } catch {
    return false;
  }
}

function commandsFor(settings, event, tool) {
  const groups = settings?.hooks?.[event];
  if (!Array.isArray(groups)) return [];
  const only = process.env.TEAM_OF_13_ONLY;
  return groups
    .filter((g) => tool === null || covers(g?.matcher, tool))
    .flatMap((g) => (Array.isArray(g?.hooks) ? g.hooks : []))
    .filter((h) => h?.type === 'command' && typeof h.command === 'string' && (!only || h.command.includes(only)))
    .map((h) => ({ command: h.command, timeout: Number(h.timeout) > 0 ? Number(h.timeout) * 1000 : 60000 }));
}

function run(root, hook, payload) {
  return spawnSync('/bin/sh', ['-c', hook.command], {
    cwd: root,
    input: JSON.stringify(payload),
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: root },
    timeout: hook.timeout,
  });
}

function parse(stdout) {
  try {
    const j = JSON.parse(stdout);
    return j && typeof j === 'object' ? j : null;
  } catch {
    return null;
  }
}

// The PreToolUse hooks for each call, in order. The first block wins.
function checkTool(root, settings, calls, sessionID) {
  for (const call of calls) {
    for (const hook of commandsFor(settings, 'PreToolUse', call.tool_name)) {
      const res = run(root, hook, { session_id: sessionID, hook_event_name: 'PreToolUse', ...call });
      const name = (hook.command.match(/[\w.-]+\.(?:mjs|cjs|js|sh|py|ts)\b/) || [hook.command])[0];
      if (res.error || res.status === 126 || res.status === 127) {
        const why = res.error ? res.error.message : (res.stderr || '').trim().split('\n')[0];
        return { decision: 'block', reason: `The hook ${name} couldn't run (${why}), so nothing was checked and the call was stopped. Fix the hook or install Node 20 or newer.` };
      }
      if (res.status === 2) return { decision: 'block', reason: (res.stderr || '').trim() || `Blocked by ${name}.` };
      const j = res.status === 0 ? parse(res.stdout) : null;
      if (j?.hookSpecificOutput?.permissionDecision === 'deny') {
        return { decision: 'block', reason: j.hookSpecificOutput.permissionDecisionReason || `Blocked by ${name}.` };
      }
      if (j?.decision === 'block') return { decision: 'block', reason: j.reason || `Blocked by ${name}.` };
    }
  }
  return { decision: 'allow' };
}

// The Stop hooks. They never block here: what they say goes to the person (message) and the
// agent (context).
function checkStop(root, settings, cwd, sessionID) {
  const message = [];
  const context = [];
  for (const hook of commandsFor(settings, 'Stop', null)) {
    const res = run(root, hook, { session_id: sessionID, hook_event_name: 'Stop', stop_hook_active: false, cwd });
    const j = res.status === 0 ? parse(res.stdout) : null;
    if (j?.systemMessage) message.push(j.systemMessage);
    const extra = j?.hookSpecificOutput?.additionalContext || (j?.decision === 'block' ? j.reason : null) || (res.status === 2 ? res.stderr?.trim() : null);
    if (extra) context.push(extra);
  }
  return { decision: 'allow', ...(message.length ? { message: message.join('\n') } : {}), ...(context.length ? { context: context.join('\n\n') } : {}) };
}

function answer(verdict, stop) {
  if (MODE === 'hermes') {
    // Hermes reads {"decision":"block","reason":...} on stdout with exit 0, in every version.
    // At pre_verify a "block" keeps the agent going with the reason as its next step.
    if (verdict.decision === 'block') process.stdout.write(JSON.stringify({ decision: 'block', reason: verdict.reason }) + '\n');
    else if (stop && verdict.context) process.stdout.write(JSON.stringify({ decision: 'block', reason: verdict.context }) + '\n');
  } else {
    process.stdout.write(JSON.stringify(verdict) + '\n');
  }
  process.exit(0);
}

const payload = readPayload();
let event;
let tool;
let input;
let cwd;
if (MODE === 'hermes') {
  event = payload.hook_event_name === 'pre_verify' ? 'stop' : payload.hook_event_name === 'pre_tool_call' ? 'tool' : null;
  tool = payload.tool_name;
  input = payload.tool_input || {};
  cwd = payload.cwd || process.cwd();
} else {
  event = payload.event;
  tool = payload.tool;
  input = payload.args || {};
  cwd = payload.directory || process.cwd();
}

// Hermes 0.17 reports the session's folder. Newer Hermes runs hooks from a background service
// and reports the folder Hermes is installed in instead, with paths relative to the session. A
// session can't be told apart from another there, so the call is checked against the repo this
// script lives in, the one whose path is in Hermes's config.
if (MODE === 'hermes' && existsSync(path.join(cwd, 'hermes_cli')) && !existsSync(path.join(cwd, '.claude', 'settings.json'))) cwd = OWN_REPO;
const root = projectRoot(cwd);
const settingsFile = path.join(root, '.claude', 'settings.json');
if (!event || !existsSync(settingsFile)) answer({ decision: 'allow' });
let settings;
try {
  settings = JSON.parse(readFileSync(settingsFile, 'utf8'));
} catch (err) {
  answer({ decision: 'block', reason: `.claude/settings.json isn't valid JSON (${err.message}), so the hooks can't run. Fix it, then try again.` });
}
const sessionID = String(payload.session_id ?? payload.sessionID ?? 'bridge');
if (event === 'stop') answer(checkStop(root, settings, cwd, sessionID), true);
answer(checkTool(root, settings, claudeCalls(tool, input, cwd), sessionID));
