// OpenCode plugin: runs this repo's hooks.
//
// OpenCode has no hooks file like Claude Code's .claude/settings.json; plugins take their place.
// This one hands every shell, edit, write and patch call to .claude/hooks/bridge.mjs, which runs
// the hooks .claude/settings.json registers and says whether the call may go ahead. A hook that
// blocks stops the call, and the agent sees the reason and carries on, the way it does in Claude
// Code. When the agent finishes a turn it runs the Stop hooks; if they speak up (uncommitted
// changes, for example), the agent gets one more turn with what they said.
//
// One file for both versions of OpenCode: 1.x calls `server`, 2.x calls `setup`.
// It imports only Node built-ins, so there is nothing to install.

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ID = 'team-of-13';
const CHECKED = new Set(['bash', 'shell', 'edit', 'write', 'patch', 'apply_patch']);

// This file lives in <repo>/.opencode/plugins/, so the repo it guards is two folders up.
function here() {
  try {
    return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
  } catch {
    return null;
  }
}
const HERE = here();

// The first folder that has the bridge, else the first one OpenCode gave us.
const rootOf = (...dirs) => dirs.find((d) => d && existsSync(path.join(d, '.claude', 'hooks', 'bridge.mjs'))) || dirs.find(Boolean);

function bridge(root, payload) {
  const script = path.join(root, '.claude', 'hooks', 'bridge.mjs');
  if (!existsSync(script)) {
    return { decision: 'block', reason: `The team-of-13 hooks can't run: ${script} is missing. Run \`npx @brookelacey/team-of-13 init\` to restore it.` };
  }
  const res = spawnSync('node', [script, '--opencode'], {
    cwd: root,
    input: JSON.stringify(payload),
    encoding: 'utf8',
    timeout: 120000,
  });
  try {
    if (res.status === 0) return JSON.parse(res.stdout);
  } catch {
    // fall through to the error below
  }
  const why = res.error ? res.error.message : (res.stderr || '').trim().split('\n')[0] || `exit code ${res.status}`;
  return { decision: 'block', reason: `The team-of-13 hooks couldn't run (${why}), so the call was stopped. They need Node 20 or newer on PATH.` };
}

function guard(root, tool, args, sessionID) {
  if (!CHECKED.has(tool)) return;
  const verdict = bridge(root, { event: 'tool', tool, args: args ?? {}, directory: root, sessionID });
  if (verdict.decision === 'block') throw new Error(verdict.reason);
}

function stop(root, sessionID) {
  return bridge(root, { event: 'stop', directory: root, sessionID });
}

export default {
  id: ID,

  // OpenCode 1.x
  server: async ({ client, directory, worktree }) => {
    const root = rootOf(HERE, worktree, directory);
    return {
      'tool.execute.before': async (input, output) => guard(root, input.tool, output.args, input.sessionID),
      event: async ({ event }) => {
        if (event?.type !== 'session.idle') return;
        const sessionID = event.properties?.sessionID;
        const verdict = stop(root, sessionID);
        try {
          if (verdict.message) await client?.tui?.showToast?.({ body: { title: ID, message: verdict.message, variant: 'warning' } });
          if (verdict.context && sessionID) {
            await client?.session?.prompt?.({ path: { id: sessionID }, body: { parts: [{ type: 'text', text: verdict.context }] } });
          }
        } catch {
          // a warning that can't be shown never breaks the session
        }
      },
    };
  },

  // OpenCode 2.x
  async setup(ctx) {
    const root = rootOf(HERE, ctx?.location?.project?.directory, ctx?.location?.directory);
    await ctx.tool.hook('execute.before', (event) => guard(root, event.tool, event.input, event.sessionID));
    await ctx.session?.hook?.('experimental.idle', async ({ sessionID, background }) => {
      // Work still running (a shell or subagent) wakes the session again when it ends.
      if (background?.length) return;
      try {
        const verdict = stop(root, sessionID);
        if (verdict.context) await ctx.session.synthetic({ sessionID, text: verdict.context });
      } catch {
        // a warning that can't be shown never breaks the session
      }
    });
  },
};
