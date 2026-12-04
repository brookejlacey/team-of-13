import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PKG = fileURLToPath(new URL('../', import.meta.url));
export const BIN = path.join(PKG, 'bin', 'team-of-13.mjs');
export const HOOKS = path.join(PKG, 'templates', 'claude', 'hooks');

// Built at runtime so no test file carries a real-looking key or trailer.
export const FAKE_AWS = 'AKIA' + 'Q7XZ4M2RW9KD3TPN';
export const FAKE_GITHUB = 'ghp_' + 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8';
export const FAKE_ANTHROPIC = 'sk-ant-' + 'api03-Zx81kQm2Lp0Rt7Yv5Nc3Bw9';
export const FAKE_PRIVATE_KEY = '-----BEGIN ' + 'RSA PRIVATE KEY-----';
export const AI_TRAILER = 'Co-' + 'Authored-By: Claude <noreply@' + 'anthropic.com>';
export const GENERATED_LINE = 'Generated with [' + 'Claude Code](https://claude.com/claude-code)';

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (claims) => [b64({ alg: 'HS256', typ: 'JWT' }), b64(claims), 'c2lnbmF0dXJlLW5vdC1yZWFsLTAxMjM0NTY3ODk'].join('.');
export const FAKE_STRIPE_WEBHOOK = 'whsec_' + 'Q2xr9TbV7mNc4KpZ8wYs1LdF6hJ3gR0e';
export const FAKE_STRIPE_TEST = 'sk_' + 'test_' + '51Hx8QmZr2LpT7vNc4BwYs9KdF';
export const FAKE_SUPABASE_PAT = 'sbp_' + '0a1b2c3d4e5f60718293a4b5c6d7e8f901234567';
export const FAKE_SUPABASE_SECRET = 'sb_' + 'secret_' + 'Zx81kQm2Lp0Rt7Yv5Nc3Bw9Hf6Dj';
export const FAKE_SERVICE_ROLE = jwt({ iss: 'supabase', ref: 'abcdefghijklmnop', role: 'service' + '_role' });
export const FAKE_ANON = jwt({ iss: 'supabase', ref: 'abcdefghijklmnop', role: 'anon' });
export const FAKE_RESEND = 're_' + 'Ab12Cd34' + '_' + 'Ef56Gh78Ij90Kl12Mn34Op56';
// A literal value that reads like a key, and a database URL, both put together at runtime so the
// file holds no string a secret scanner (GitGuardian, GitHub's) reports.
export const FAKE_LITERAL = 'q8Zr2LmP0x' + 'Vb7NcT4wYs';
export const FAKE_DB_PASSWORD = 'Sup3rS3' + 'cretPw9';
export const dbUrl = (scheme, user, password, rest) => scheme + '://' + user + ':' + password + '@' + rest;
export const FAKE_DB_URL = dbUrl('postgresql', 'postgres.abcdefghijklmnop', FAKE_DB_PASSWORD, 'aws-0-us-east-1.pooler.supabase.com:6543/postgres');

const made = [];

// Every fixture runs with the GIT_* variables stripped and HOME pointed at an empty
// folder, so the caller's repo, index and global git config never leak in.
const HOME = mkdtempSync(path.join(tmpdir(), 'team-of-13-home-'));
made.push(HOME);
export function env(extra = {}) {
  const out = {};
  for (const [k, v] of Object.entries(process.env)) if (!k.startsWith('GIT_')) out[k] = v;
  delete out.CLAUDE_PROJECT_DIR;
  return { ...out, HOME, XDG_CONFIG_HOME: path.join(HOME, '.config'), ...extra };
}

export function tempDir(prefix = 'team-of-13-test-') {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), prefix)));
  made.push(dir);
  return dir;
}

export function git(args, cwd) {
  return execFileSync('git', args, { cwd, env: env(), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

export function tryGit(args, cwd) {
  return spawnSync('git', args, { cwd, env: env(), encoding: 'utf8' });
}

export function tempRepo() {
  const dir = tempDir();
  git(['init', '-q', '-b', 'main'], dir);
  git(['config', 'user.name', 'Test Person'], dir);
  git(['config', 'user.email', 'test@example.com'], dir);
  git(['config', 'commit.gpgsign', 'false'], dir);
  return dir;
}

export function cli(args, cwd) {
  return spawnSync(process.execPath, [BIN, ...args], { cwd, env: env(), encoding: 'utf8' });
}

export function hook(name, payload, { cwd, args = [], projectDir } = {}) {
  return spawnSync(process.execPath, [path.join(HOOKS, name), ...args], {
    cwd,
    env: env(projectDir ? { CLAUDE_PROJECT_DIR: projectDir } : {}),
    input: payload === undefined ? '' : JSON.stringify({ cwd, ...payload }),
    encoding: 'utf8',
  });
}

export const bash = (command) => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } });

export function mkdirp(dir) {
  mkdirSync(dir, { recursive: true });
}

process.on('exit', () => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});
