#!/usr/bin/env node
// Hook: block a commit that would add a secret.
//
// As a Claude Code or Codex PreToolUse hook (matcher "Bash") it reads the tool call
// as JSON on stdin. When the command runs `git commit`, it scans what the commit
// would add: the staged diff, plus unstaged and untracked files when the same
// command also runs `git add` or `commit -a`. A hit exits 2, which cancels the tool
// call and hands the reason (stderr) back to the agent.
//
// As a git pre-commit hook it scans the staged diff and exits 1 on a hit:
//   node .claude/hooks/block-secrets.mjs --git
//
// A line that is a known false positive passes if it carries the comment
// "secret-scan: allow".

import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const KEY_PATTERNS = [
  ['AWS access key', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{36,}\b/],
  ['GitHub token', /\bgithub_pat_[A-Za-z0-9_]{50,}\b/],
  ['Anthropic API key', /\bsk-ant-[A-Za-z0-9_-]{20,}/],
  ['OpenAI API key', /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{32,}/],
  ['Stripe secret key', /\b[sr]k_(?:live|test)_[0-9A-Za-z]{20,}/],
  ['Stripe webhook secret', /\bwhsec_[0-9A-Za-z+/=]{20,}/],
  ['Supabase access token', /\bsbp_[0-9a-f]{40}\b/],
  ['Supabase secret key', /\bsb_secret_[0-9A-Za-z_-]{20,}/],
  ['Resend API key', /\bre_[0-9A-Za-z]{6,}_[0-9A-Za-z]{16,}\b/],
  ['Slack token', /\bxox[abposr]-[0-9A-Za-z-]{10,}/],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['private key', /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/],
];

// A JWT whose payload grants the service role: a Supabase service_role key. The anon key is
// public by design and passes.
const JWT = /\beyJ[A-Za-z0-9_-]{8,}\.(eyJ[A-Za-z0-9_-]{8,})\.[A-Za-z0-9_-]{8,}/g;
const ADMIN_ROLES = new Set(['service_role', 'supabase_admin']);

// A database URL with a password in it: scheme://user:password@host. Local hosts and
// one-word hosts (a docker-compose service name) pass, and so do placeholder passwords.
const DB_URL = /\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|rediss?|amqps?)(?:\+[a-z0-9]+)?:\/\/[^\s:@/'"`]*:([^\s@/'"`]+)@([^\s/:'"`?]+)/gi;
const LOCAL_HOST = /^(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[?::1\]?|host\.docker\.internal|[^.]+)$/i;
const PLACEHOLDER = /^(?:\$|\[|<|\{|%|\*+$)|example|placeholder|changeme|password|secret|xxxx|your[_-]|^pass$|^pw$/i;

// name = "long literal value", for names that usually hold a secret, with any prefix or
// suffix: apiKey, STRIPE_SECRET_KEY, githubToken, db_password, SUPABASE_SERVICE_ROLE_KEY.
const ASSIGNMENT = /\b[\w-]*?(?:api[_-]?key|secret|token|passw(?:or)?d|private[_-]?key|access[_-]?key|service[_-]?role)[\w-]*["']?\s*[:=]\s*["']([^"'\s]{16,})["']/i;
const NOT_A_VALUE = /^\$\{|^<|process\.env|example|placeholder|changeme|xxxx|your[_-]|^[a-z][a-z0-9+.-]*:\/\//i;

// Files that hold secrets by convention. Templates like .env.example are fine.
const SECRET_FILE = /(?:^|\/)(?:\.env(?:\.[^/]+)?|[^/]+\.(?:pem|p12|pfx)|id_(?:rsa|ecdsa|ed25519)|credentials\.json|service-account[^/]*\.json)$/i;
const SAFE_FILE = /\.env\.(?:example|sample|template|dist|defaults)$/i;

const ALLOW_MARKER = 'secret-scan: allow';

const COMMIT = /\bgit(?:\s+-C\s+\S+|\s+-c\s+\S+|\s+--[\w-]+(?:=\S+)?)*\s+commit\b/;
const ADD = /\bgit(?:\s+-C\s+\S+|\s+-c\s+\S+)*\s+add\b/;
const COMMIT_ALL = /\bcommit\b[^|;&\n]*\s(?:-[a-zA-Z]*a[a-zA-Z]*|--all)\b/;

function git(args, cwd) {
  return execFileSync('git', ['-c', 'core.quotePath=false', ...args], {
    cwd,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'ignore'],
  });
}

function insideRepo(cwd) {
  try {
    return git(['rev-parse', '--is-inside-work-tree'], cwd).trim() === 'true';
  } catch {
    return false;
  }
}

function adminJwt(text) {
  for (const m of text.matchAll(JWT)) {
    try {
      const claims = JSON.parse(Buffer.from(m[1], 'base64url').toString('utf8'));
      if (ADMIN_ROLES.has(claims?.role)) return true;
    } catch {
      // not a JWT after all
    }
  }
  return false;
}

function dbPassword(text) {
  for (const m of text.matchAll(DB_URL)) {
    if (!LOCAL_HOST.test(m[2]) && !PLACEHOLDER.test(m[1])) return true;
  }
  return false;
}

// A literal that reads like a credential: it has a digit, and it isn't a file path.
function looksLikeSecret(value) {
  return !NOT_A_VALUE.test(value) && /\d/.test(value) && !/\/[^/]*\.[a-z]{2,4}$/i.test(value);
}

function scanLine(text) {
  if (text.includes(ALLOW_MARKER)) return null;
  for (const [label, re] of KEY_PATTERNS) {
    const m = text.match(re);
    if (m) return `${label} (${m[0].slice(0, 4)}...)`;
  }
  if (adminJwt(text)) return 'Supabase service role key (eyJ...)';
  if (dbPassword(text)) return 'database URL with a password';
  const a = text.match(ASSIGNMENT);
  if (a && looksLikeSecret(a[1])) return 'hard-coded secret';
  return null;
}

// Added lines from a unified diff, with the file and new line number of each.
function scanDiff(diff, hits) {
  let file = null;
  let lineNo = 0;
  for (const line of diff.split('\n')) {
    if (line.startsWith('+++ ')) {
      file = line.slice(4).replace(/^b\//, '');
    } else if (line.startsWith('@@')) {
      const m = line.match(/\+(\d+)/);
      lineNo = m ? Number(m[1]) : 0;
    } else if (line.startsWith('+') && file && file !== '/dev/null') {
      const why = scanLine(line.slice(1));
      if (why) hits.push(`${file}:${lineNo}  ${why}`);
      lineNo += 1;
    }
  }
}

function scanFileNames(names, hits) {
  for (const name of names) {
    if (SECRET_FILE.test(name) && !SAFE_FILE.test(name)) hits.push(`${name}  secret file`);
  }
}

function scanUntracked(root, names, hits) {
  for (const name of names) {
    const full = path.join(root, name);
    try {
      if (statSync(full).size > 1024 * 1024) continue;
      const text = readFileSync(full, 'utf8');
      if (text.includes('\0')) continue;
      text.split('\n').forEach((line, i) => {
        const why = scanLine(line);
        if (why) hits.push(`${name}:${i + 1}  ${why}`);
      });
    } catch {
      // unreadable or vanished: nothing to scan
    }
  }
}

function list(out) {
  return out.split('\0').filter(Boolean);
}

function scan(cwd, includePending) {
  const hits = [];
  const root = git(['rev-parse', '--show-toplevel'], cwd).trim();
  const diffArgs = ['--no-color', '--no-ext-diff', '-U0', '--diff-filter=ACMR'];
  scanFileNames(list(git(['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z'], root)), hits);
  scanDiff(git(['diff', '--cached', ...diffArgs], root), hits);
  if (includePending) {
    const untracked = list(git(['ls-files', '--others', '--exclude-standard', '-z'], root));
    scanFileNames(list(git(['diff', '--name-only', '--diff-filter=ACMR', '-z'], root)), hits);
    scanFileNames(untracked, hits);
    scanDiff(git(['diff', ...diffArgs], root), hits);
    scanUntracked(root, untracked, hits);
  }
  return [...new Set(hits)];
}

function report(hits) {
  return [
    'Commit blocked: it would add a secret.',
    ...hits.slice(0, 20).map((h) => `  ${h}`),
    'Fix: take the value out of the file and load it from an environment variable. Add secret files to',
    '.gitignore and unstage them with `git restore --staged <file>`. For a known false positive, add the',
    `comment "${ALLOW_MARKER}" to that line.`,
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
  const hits = scan(process.cwd(), false);
  if (hits.length) {
    process.stderr.write(report(hits) + '\n');
    process.exit(1);
  }
  process.exit(0);
}

const payload = readPayload();
const command = String(payload?.tool_input?.command ?? '');
if (!COMMIT.test(command)) process.exit(0);

let cwd = payload.cwd || process.cwd();
const dashC = command.match(/\bgit\s+-C\s+("[^"]+"|'[^']+'|\S+)/);
if (dashC) cwd = path.resolve(cwd, dashC[1].replace(/^["']|["']$/g, ''));
if (!insideRepo(cwd)) process.exit(0);

const hits = scan(cwd, ADD.test(command) || COMMIT_ALL.test(command));
if (hits.length) {
  process.stderr.write(report(hits) + '\n');
  process.exit(2);
}
process.exit(0);
