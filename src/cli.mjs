import { readFileSync } from 'node:fs';
import path from 'node:path';
import { CHECKED_ROLES, CMD, check, formatCheck, ROLES } from './check.mjs';
import { hermesSetup } from './hermes.mjs';
import { formatInit, init } from './init.mjs';
import { repoRoot } from './util.mjs';

const HELP = `team-of-13: the starter kit and checker for running a coding agent as a team of 13 roles

Usage:
  team-of-13 init [--dir <path>] [--git-hooks]    copy the role 1 kit into the repo (never overwrites)
  team-of-13 check [<role>] [--dir <path>] [--json]  check the repo against a role (default 1)
  team-of-13 hermes [--dir <path>]                 print the lines that run this repo's hooks in Hermes
  team-of-13 --help | --version

init and check work on the root of the git repo you are in, or on --dir.
--git-hooks also installs git pre-commit and commit-msg hooks that run the same scripts,
so commits made outside an agent are checked too.
check exits 0 only when every check passes. Role 1 (Chief of staff) has checks today.`;

function option(args, name) {
  const i = args.indexOf(name);
  if (i === -1) return undefined;
  const value = args[i + 1];
  if (!value || value.startsWith('--')) throw new Error(`${name} needs a value`);
  args.splice(i, 2);
  return value;
}

function flag(args, name) {
  const i = args.indexOf(name);
  if (i === -1) return false;
  args.splice(i, 1);
  return true;
}

export function main(argv, { cwd = process.cwd(), stdout = process.stdout, stderr = process.stderr } = {}) {
  const args = [...argv];
  const say = (s) => stdout.write(s + '\n');
  try {
    if (!args.length || flag(args, '--help') || flag(args, '-h')) {
      say(HELP);
      return 0;
    }
    if (flag(args, '--version')) {
      const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
      say(pkg.version);
      return 0;
    }
    const json = flag(args, '--json');
    const dirOpt = option(args, '--dir');
    const root = dirOpt ? path.resolve(cwd, dirOpt) : repoRoot(cwd);
    const [command, ...rest] = args;

    if (command === 'init') {
      const gitHooks = flag(rest, '--git-hooks');
      if (rest.length) throw new Error(`unknown argument: ${rest[0]}`);
      const result = init(root, { gitHooks });
      say(json ? JSON.stringify(result, null, 2) : formatInit(result));
      return 0;
    }

    if (command === 'check') {
      if (rest.length > 1) throw new Error(`check takes one role number, for example: ${CMD} check 1`);
      const n = rest.length ? Number(rest[0]) : 1;
      if (!Number.isInteger(n) || n < 1 || n > ROLES) throw new Error(`roles run from 1 to ${ROLES}; got "${rest[0]}"`);
      if (!CHECKED_ROLES[n]) {
        const msg = `Role ${n} has no checks yet. Role 1 (${CHECKED_ROLES[1]}) does: ${CMD} check 1`;
        say(json ? JSON.stringify({ role: n, checks: null, message: msg }, null, 2) : msg);
        return 2;
      }
      const result = check(root);
      say(json ? JSON.stringify(result, null, 2) : formatCheck(result));
      return result.passed ? 0 : 1;
    }

    if (command === 'hermes') {
      if (rest.length) throw new Error(`unknown argument: ${rest[0]}`);
      say(hermesSetup(root));
      return 0;
    }

    throw new Error(`unknown command: ${command}`);
  } catch (err) {
    stderr.write(`team-of-13: ${err.message}\nRun ${CMD} --help for usage.\n`);
    return 2;
  }
}
