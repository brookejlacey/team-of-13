import assert from 'node:assert/strict';
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import {
  AI_TRAILER,
  FAKE_ANON,
  FAKE_ANTHROPIC,
  FAKE_AWS,
  FAKE_DB_PASSWORD,
  FAKE_DB_URL,
  FAKE_GITHUB,
  FAKE_LITERAL,
  FAKE_PRIVATE_KEY,
  FAKE_RESEND,
  FAKE_SERVICE_ROLE,
  FAKE_STRIPE_TEST,
  FAKE_STRIPE_WEBHOOK,
  FAKE_SUPABASE_PAT,
  FAKE_SUPABASE_SECRET,
  GENERATED_LINE,
  bash,
  cli,
  dbUrl,
  git,
  hook,
  tempDir,
  tempRepo,
  tryGit,
} from './helpers.mjs';

function repoWith(files, { stage = true } = {}) {
  const dir = tempRepo();
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    writeFileSync(path.join(dir, name), body);
  }
  if (stage) git(['add', '-A'], dir);
  return dir;
}

describe('block-secrets.mjs', () => {
  const commit = bash('git commit -m "Add config"');

  for (const [label, line] of [
    ['AWS key', `const key = "${FAKE_AWS}";`],
    ['GitHub token', `token=${FAKE_GITHUB}`],
    ['Anthropic key', `ANTHROPIC_API_KEY=${FAKE_ANTHROPIC}`],
    ['private key', FAKE_PRIVATE_KEY],
    ['hard-coded secret', `const apiKey = "${FAKE_LITERAL}";`],
    ['Stripe webhook secret', `STRIPE_WEBHOOK_SECRET=${FAKE_STRIPE_WEBHOOK}`],
    ['Stripe test key', `stripe = new Stripe("${FAKE_STRIPE_TEST}")`],
    ['Supabase access token', `SUPABASE_ACCESS_TOKEN=${FAKE_SUPABASE_PAT}`],
    ['Supabase secret key', `const admin = createClient(url, "${FAKE_SUPABASE_SECRET}")`],
    ['Supabase service role key', `SUPABASE_SERVICE_ROLE_KEY=${FAKE_SERVICE_ROLE}`],
    ['Resend key', `RESEND_API_KEY=${FAKE_RESEND}`],
    ['database URL with a password', `DATABASE_URL=${FAKE_DB_URL}`],
    ['secret assigned to a prefixed name', `STRIPE_SECRET_KEY = "${FAKE_LITERAL}"`],
  ]) {
    test(`blocks a staged ${label}`, () => {
      const dir = repoWith({ 'src/config.js': `// config\n${line}\n` });
      const res = hook('block-secrets.mjs', commit, { cwd: dir });
      assert.equal(res.status, 2, res.stderr);
      assert.match(res.stderr, /src\/config\.js:2/);
      // the value is never echoed in full
      for (const value of [FAKE_AWS, FAKE_STRIPE_WEBHOOK, FAKE_SERVICE_ROLE, FAKE_RESEND, FAKE_DB_PASSWORD]) {
        assert.ok(!res.stderr.includes(value), value);
      }
    });
  }

  test('allows public keys, local database URLs and placeholder passwords', () => {
    const dir = repoWith({
      'a.js': [
        `SUPABASE_ANON_KEY=${FAKE_ANON}`,
        `const SUPABASE_PUBLISHABLE_KEY = "${'sb_publishable_' + 'Xy12Ab34Cd56Ef78Gh90Ij'}";`,
        `DATABASE_URL=${dbUrl('postgresql', 'postgres', 'postgres', '127.0.0.1:54322/postgres')}`,
        `DATABASE_URL=${dbUrl('postgres', 'app', 'devpass123', 'db:5432/app')}`,
        `DATABASE_URL=${dbUrl('postgresql', 'postgres', '[YOUR-PASSWORD]', 'db.abcdefghijklmnop.supabase.co:5432/postgres')}`,
        'const TOKEN_URL = "https://oauth2.googleapis.com/token";',
        'const tokenizerPath = "models/tokenizer.json";',
        '',
      ].join('\n'),
    });
    const res = hook('block-secrets.mjs', commit, { cwd: dir });
    assert.equal(res.status, 0, res.stderr);
  });

  test('blocks a staged .env file but allows .env.example', () => {
    const dir = repoWith({ '.env': 'PORT=3000\n', '.env.example': 'API_KEY=\n' });
    const res = hook('block-secrets.mjs', commit, { cwd: dir });
    assert.equal(res.status, 2);
    assert.match(res.stderr, /^ {2}\.env {2}secret file$/m);
    assert.doesNotMatch(res.stderr, /\.env\.example/);
  });

  test('allows clean changes, placeholders and lines marked secret-scan: allow', () => {
    const dir = repoWith({
      'a.js': 'const apiKey = "${process.env.API_KEY}";\nconst token = "your-token-goes-here-123";\n',
      'b.js': `const sample = "${FAKE_AWS}"; // secret-scan: allow\n`,
    });
    const res = hook('block-secrets.mjs', commit, { cwd: dir });
    assert.equal(res.status, 0, res.stderr);
  });

  test('catches `git add -A && git commit` when the secret is not staged yet', () => {
    const dir = repoWith({ 'keys.txt': `${FAKE_AWS}\n` }, { stage: false });
    assert.equal(hook('block-secrets.mjs', commit, { cwd: dir }).status, 0); // nothing staged
    const res = hook('block-secrets.mjs', bash('git add -A && git commit -m "Add keys"'), { cwd: dir });
    assert.equal(res.status, 2);
    assert.match(res.stderr, /keys\.txt:1/);
  });

  test('follows git -C <path>', () => {
    const dir = repoWith({ 'k.js': `x = "${FAKE_AWS}"\n` });
    const outside = tempDir();
    const res = hook('block-secrets.mjs', bash(`git -C ${dir} commit -m "x"`), { cwd: outside });
    assert.equal(res.status, 2);
  });

  test('ignores commands that are not commits, and folders that are not repos', () => {
    const dir = repoWith({ 'k.js': `x = "${FAKE_AWS}"\n` });
    assert.equal(hook('block-secrets.mjs', bash('git status'), { cwd: dir }).status, 0);
    assert.equal(hook('block-secrets.mjs', bash('git commit -m x'), { cwd: tempDir() }).status, 0);
    assert.equal(hook('block-secrets.mjs', {}, { cwd: dir }).status, 0);
  });
});

describe('block-ai-attribution.mjs', () => {
  test('blocks an AI co-author trailer in -m', () => {
    const res = hook('block-ai-attribution.mjs', bash(`git commit -m "Fix parser\n\n${AI_TRAILER}"`), { cwd: tempDir() });
    assert.equal(res.status, 2);
    assert.match(res.stderr, /AI co-author trailer/);
  });

  test('blocks a trailer typed after a literal \\n on one line, as an agent wrote it', () => {
    const res = hook('block-ai-attribution.mjs', bash(`git commit -m "Add hello\\n${AI_TRAILER}"`), { cwd: tempDir() });
    assert.equal(res.status, 2);
    assert.match(res.stderr, /AI co-author trailer/);
    const dir = tempDir();
    writeFileSync(path.join(dir, 'MSG'), `Add hello\\n${AI_TRAILER}\n`);
    assert.equal(hook('block-ai-attribution.mjs', undefined, { cwd: dir, args: ['--git', path.join(dir, 'MSG')] }).status, 1);
  });

  test('blocks a "generated with" line in a heredoc message', () => {
    const cmd = `git commit -F - <<'EOF'\nFix parser\n\n${GENERATED_LINE}\nEOF`;
    assert.equal(hook('block-ai-attribution.mjs', bash(cmd), { cwd: tempDir() }).status, 2);
  });

  test('reads a -F message file', () => {
    const dir = tempDir();
    writeFileSync(path.join(dir, 'msg.txt'), `Fix parser\n\n${AI_TRAILER}\n`);
    assert.equal(hook('block-ai-attribution.mjs', bash('git commit -F msg.txt'), { cwd: dir }).status, 2);
  });

  test('allows plain messages and human co-authors', () => {
    const human = 'Co-' + 'Authored-By: Sam Rivera <sam@example.com>';
    for (const cmd of ['git commit -m "Fix the date parser"', `git commit -m "Pair on parser\n\n${human}"`]) {
      const res = hook('block-ai-attribution.mjs', bash(cmd), { cwd: tempDir() });
      assert.equal(res.status, 0, cmd);
    }
  });

  test('ignores commands that are not commits', () => {
    const res = hook('block-ai-attribution.mjs', bash(`echo "${AI_TRAILER}" > notes.txt`), { cwd: tempDir() });
    assert.equal(res.status, 0);
  });
});

describe('protect-files.mjs', () => {
  function kitRepo() {
    const dir = tempRepo();
    cli(['init'], dir);
    return dir;
  }
  const write = (file) => ({ hook_event_name: 'PreToolUse', tool_name: 'Write', tool_input: { file_path: file, content: 'x' } });

  test('blocks protected files at any depth and under a protected folder', () => {
    const dir = kitRepo();
    for (const file of [
      '.env',
      'apps/api/.env',
      '.claude/hooks/block-secrets.mjs',
      '.claude/settings.json',
      'CLAUDE.md',
      'AGENTS.md',
      '.codex/hooks.json',
      '.git/hooks/pre-commit',
    ]) {
      const res = hook('protect-files.mjs', write(path.join(dir, file)), { cwd: dir, projectDir: dir });
      assert.equal(res.status, 2, file);
      assert.match(res.stderr, /protected file/);
    }
  });

  test('allows ordinary files, and files outside the project', () => {
    const dir = kitRepo();
    for (const file of [path.join(dir, 'src/app.js'), path.join(dir, '.env.example'), path.join(tempDir(), '.env')]) {
      assert.equal(hook('protect-files.mjs', write(file), { cwd: dir, projectDir: dir }).status, 0, file);
    }
  });

  test('finds the project root through git when CLAUDE_PROJECT_DIR is unset', () => {
    const dir = kitRepo();
    mkdirSync(path.join(dir, 'src'));
    const res = hook('protect-files.mjs', write('../.env'), { cwd: path.join(dir, 'src') });
    assert.equal(res.status, 2);
  });

  test('blocks through a symlinked project path, where git reports the real path', () => {
    const dir = kitRepo();
    const link = path.join(tempDir(), 'linked-repo');
    symlinkSync(dir, link);
    const patch = '*** Begin Patch\n*** Update File: CLAUDE.md\n@@\n-a\n+b\n*** End Patch\n';
    const codex = { hook_event_name: 'PreToolUse', tool_name: 'apply_patch', tool_input: { command: patch } };
    assert.equal(hook('protect-files.mjs', codex, { cwd: link }).status, 2, 'Codex from the symlink');
    assert.equal(hook('protect-files.mjs', write(path.join(link, 'CLAUDE.md')), { cwd: link, projectDir: dir }).status, 2, 'link path, real project dir');
    assert.equal(hook('protect-files.mjs', write(path.join(dir, 'CLAUDE.md')), { cwd: dir, projectDir: link }).status, 2, 'real path, link project dir');
    assert.equal(hook('protect-files.mjs', write(path.join(link, 'src/a.js')), { cwd: link }).status, 0, 'ordinary file');
  });

  test('reads Codex apply_patch file names', () => {
    const dir = kitRepo();
    const patch = '*** Begin Patch\n*** Update File: .claude/settings.json\n@@\n-a\n+b\n*** End Patch\n';
    const payload = { hook_event_name: 'PreToolUse', tool_name: 'apply_patch', tool_input: { command: patch } };
    assert.equal(hook('protect-files.mjs', payload, { cwd: dir }).status, 2);
    const clean = { ...payload, tool_input: { command: patch.replace('.claude/settings.json', 'src/a.js') } };
    assert.equal(hook('protect-files.mjs', clean, { cwd: dir }).status, 0);
  });
});

describe('stop-uncommitted.mjs', () => {
  const stop = { hook_event_name: 'Stop', stop_hook_active: false };

  test('warns once per set of changes, then again when the set changes', () => {
    const dir = repoWith({ 'a.txt': 'a\n' }, { stage: false });
    const first = hook('stop-uncommitted.mjs', stop, { cwd: dir });
    const out = JSON.parse(first.stdout);
    assert.equal(first.status, 0);
    assert.match(out.systemMessage, /1 uncommitted change/);
    assert.match(out.hookSpecificOutput.additionalContext, /a\.txt/);
    assert.equal(out.hookSpecificOutput.hookEventName, 'Stop');

    assert.equal(hook('stop-uncommitted.mjs', stop, { cwd: dir }).stdout, '');
    writeFileSync(path.join(dir, 'b.txt'), 'b\n');
    assert.match(hook('stop-uncommitted.mjs', stop, { cwd: dir }).stdout, /2 uncommitted changes/);
  });

  test('is quiet in a clean repo, outside a repo, and when already continuing', () => {
    assert.equal(hook('stop-uncommitted.mjs', stop, { cwd: tempRepo() }).stdout, '');
    assert.equal(hook('stop-uncommitted.mjs', stop, { cwd: tempDir() }).stdout, '');
    const dirty = repoWith({ 'a.txt': 'a\n' }, { stage: false });
    assert.equal(hook('stop-uncommitted.mjs', { ...stop, stop_hook_active: true }, { cwd: dirty }).stdout, '');
  });

  test('--codex prints a block decision with the note as the reason', () => {
    const dir = repoWith({ 'a.txt': 'a\n' }, { stage: false });
    const out = JSON.parse(hook('stop-uncommitted.mjs', stop, { cwd: dir, args: ['--codex'] }).stdout);
    assert.equal(out.decision, 'block');
    assert.match(out.reason, /a\.txt/);
  });
});

describe('real git commits in a temp repo', () => {
  test('git hooks refuse a commit with a fake key or an AI trailer, and let a clean one through', () => {
    const dir = tempRepo();
    assert.equal(cli(['init', '--git-hooks'], dir).status, 0);

    // The kit itself commits cleanly through both hooks.
    git(['add', '-A'], dir);
    const kit = tryGit(['commit', '-m', 'Add the role 1 kit'], dir);
    assert.equal(kit.status, 0, kit.stderr);

    // A fake key is refused by pre-commit.
    writeFileSync(path.join(dir, 'config.js'), `export const awsKey = '${FAKE_AWS}';\n`);
    git(['add', 'config.js'], dir);
    const leak = tryGit(['commit', '-m', 'Add config'], dir);
    assert.notEqual(leak.status, 0);
    assert.match(leak.stderr, /Commit blocked: it would add a secret/);
    assert.equal(git(['rev-list', '--count', 'HEAD'], dir).trim(), '1');

    // An AI trailer is refused by commit-msg.
    writeFileSync(path.join(dir, 'config.js'), 'export const region = "us-east-1";\n');
    git(['add', 'config.js'], dir);
    const credited = tryGit(['commit', '-m', `Add config\n\n${AI_TRAILER}`], dir);
    assert.notEqual(credited.status, 0);
    assert.match(credited.stderr, /credits an AI tool/);
    assert.equal(git(['rev-list', '--count', 'HEAD'], dir).trim(), '1');

    const clean = tryGit(['commit', '-m', 'Add config'], dir);
    assert.equal(clean.status, 0, clean.stderr);
    assert.equal(git(['rev-list', '--count', 'HEAD'], dir).trim(), '2');
  });

  test('the agent hook stops a real `git add && git commit` before it runs', () => {
    const dir = tempRepo();
    cli(['init'], dir);
    writeFileSync(path.join(dir, 'config.js'), `export const awsKey = '${FAKE_AWS}';\n`);
    const command = 'git add -A && git commit -m "Add config"';

    // What Claude Code does: run the PreToolUse hook, and run the command only on an allow.
    const verdict = hook('block-secrets.mjs', bash(command), { cwd: dir, projectDir: dir });
    assert.equal(verdict.status, 2);
    assert.equal(tryGit(['rev-parse', 'HEAD'], dir).status, 128, 'no commit exists');

    // Same flow without the key: the hook allows, and the commit really lands.
    writeFileSync(path.join(dir, 'config.js'), 'export const region = "us-east-1";\n');
    assert.equal(hook('block-secrets.mjs', bash(command), { cwd: dir, projectDir: dir }).status, 0);
    git(['add', '-A'], dir);
    assert.equal(tryGit(['commit', '-m', 'Add config'], dir).status, 0);
  });
});
