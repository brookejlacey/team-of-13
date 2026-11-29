// Runs one probe through the OpenCode plugin the way OpenCode 1.x and 2.x call it, and prints
// what that version would do with the call as JSON:
//   node opencode-probe.mjs <plugin file> <project dir> <call as JSON> <1 or 2>
// The call is {kind: "tool", tool: "Bash", command, workdir} or {kind: "tool", tool: "Write",
// path, content} or {kind: "stop"}. The checker runs it in its own process so a plugin that
// hangs or crashes can't take the checker with it.

import { readFileSync } from 'node:fs';

const [pluginFile, project, callJson, version] = process.argv.slice(2);
const call = JSON.parse(callJson);
const SESSION = 'team-of-13-check';

function v1Args(c) {
  return c.tool === 'Bash' ? ['bash', { command: c.command, workdir: c.workdir }] : ['write', { filePath: c.path, content: c.content }];
}

function v2Args(c) {
  return c.tool === 'Bash' ? ['shell', { command: c.command, workdir: c.workdir }] : ['write', { path: c.path, content: c.content }];
}

async function v1(mod) {
  const server = mod.default && typeof mod.default.server === 'function' ? mod.default.server : null;
  if (!server) return { outcome: 'error', detail: 'no `server` function on the default export, so OpenCode 1.x loads nothing' };
  if (!mod.default.id) return { outcome: 'error', detail: 'no `id` on the default export, which OpenCode 1.x requires of a plugin file' };
  const seen = { toast: null, prompt: null };
  const client = {
    tui: { showToast: async ({ body }) => (seen.toast = body?.message) },
    session: { prompt: async ({ body }) => (seen.prompt = body?.parts?.map((p) => p.text).join('\n')) },
    app: { log: async () => {} },
  };
  const hooks = await server({ client, directory: project, worktree: project, project: {}, $: undefined }, {});
  if (call.kind === 'stop') {
    await hooks.event?.({ event: { type: 'session.idle', properties: { sessionID: SESSION } } });
    return { outcome: seen.prompt ? 'continue' : seen.toast ? 'warn' : 'allow' };
  }
  const [tool, args] = v1Args(call);
  try {
    await hooks['tool.execute.before']?.({ tool, sessionID: SESSION, callID: 'call-1' }, { args });
    return { outcome: 'allow' };
  } catch (err) {
    return { outcome: 'block', detail: String(err?.message ?? err).split('\n')[0] };
  }
}

async function v2(mod) {
  const setup = mod.default && typeof mod.default.setup === 'function' ? mod.default.setup : null;
  if (!setup) return { outcome: 'error', detail: 'no `setup` function on the default export, so OpenCode 2.x loads nothing' };
  const tools = [];
  const idle = [];
  let synthetic = null;
  const ctx = {
    location: { directory: project, project: { directory: project } },
    tool: { hook: async (name, fn) => (name === 'execute.before' && tools.push(fn), { dispose: async () => {} }) },
    session: {
      hook: async (name, fn) => (name === 'experimental.idle' && idle.push(fn), { dispose: async () => {} }),
      synthetic: async ({ text }) => (synthetic = text),
    },
    event: { subscribe: () => ({ dispose: async () => {} }) },
  };
  await setup(ctx);
  if (call.kind === 'stop') {
    for (const fn of idle) await fn({ sessionID: SESSION, background: [] });
    return { outcome: synthetic ? 'continue' : 'allow' };
  }
  const [tool, input] = v2Args(call);
  try {
    for (const fn of tools) await fn({ tool, input, sessionID: SESSION, agent: 'build', messageID: 'msg-1', id: 'call-1' });
    return { outcome: 'allow' };
  } catch (err) {
    return { outcome: 'block', detail: String(err?.message ?? err).split('\n')[0] };
  }
}

let result;
try {
  // Loaded from its source, so it runs as an ES module whatever the repo's package.json says.
  const src = readFileSync(pluginFile, 'utf8');
  const mod = await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'));
  result = await (version === '1' ? v1 : v2)(mod).catch((err) => ({ outcome: 'error', detail: String(err?.message ?? err) }));
} catch (err) {
  result = { outcome: 'error', detail: `the plugin didn't load: ${String(err?.message ?? err).split('\n')[0]}` };
}
process.stdout.write(JSON.stringify(result) + '\n');
