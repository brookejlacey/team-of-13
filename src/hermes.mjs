import { existsSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { CMD } from './check.mjs';

// The node on PATH (a stable link like /opt/homebrew/bin/node or ~/.nvm/.../bin/node) when it is
// the one running now, else this one. A versioned install folder changes on every upgrade.
export function nodePath() {
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    const candidate = path.join(dir, 'node');
    try {
      if (dir && realpathSync(candidate) === realpathSync(process.execPath)) return candidate;
    } catch {
      // not here
    }
  }
  return process.execPath;
}

// YAML single quotes keep the double quotes Hermes splits the command on; a ' doubles.
const yamlQuote = (s) => `'${s.replace(/'/g, "''")}'`;

// Hermes reads hooks only from its own config.yaml, never from a repo, and runs each command
// without a shell. So the lines name node and the bridge by their full paths: Hermes started
// from cron has almost nothing on its PATH.
export function hermesLines(root, node = nodePath()) {
  const command = yamlQuote(`${JSON.stringify(node)} ${JSON.stringify(path.join(root, '.claude', 'hooks', 'bridge.mjs'))} --hermes`);
  return [
    'hooks:',
    '  pre_tool_call:',
    '    - matcher: "terminal|write_file|patch"',
    `      command: ${command}`,
    '      timeout: 60',
    '      fail_closed: true',
    '  pre_verify:',
    `    - command: ${command}`,
    '      timeout: 60',
  ].join('\n');
}

export function hermesSetup(root) {
  const bridge = path.join(root, '.claude', 'hooks', 'bridge.mjs');
  const missing = existsSync(bridge) ? [] : [`${bridge} is missing. Run \`${CMD} init\` first.`, ''];
  return [
    ...missing,
    'Hermes reads hooks from its own config, not from this repo. Add these lines to',
    '~/.hermes/config.yaml (or $HERMES_HOME/config.yaml). If it already has a hooks: section,',
    'put the two entries under it:',
    '',
    hermesLines(root),
    '',
    'Then approve them once, from this folder:',
    '',
    `  cd ${JSON.stringify(root)} && hermes --accept-hooks chat -q "Say ok" -Q`,
    '',
    'Hermes skips a hook nobody approved without saying so. `hermes hooks list` shows each one as',
    'allowed once it is approved. If you move this repo or Node, run this again and approve the new',
    'lines. An older Hermes skips the settings it does not know: 0.17 skips pre_verify and fail_closed.',
  ].join('\n');
}
