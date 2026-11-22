import { execFileSync } from 'node:child_process';

// The environment with every GIT_* variable removed. A checker run from inside a git
// hook inherits GIT_DIR and GIT_INDEX_FILE, which would point its scratch repos at the
// learner's repo.
export function cleanEnv(extra = {}) {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (!k.startsWith('GIT_')) env[k] = v;
  }
  return { ...env, ...extra };
}

export function git(args, cwd) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: cleanEnv(),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

export function repoRoot(cwd) {
  try {
    return git(['rev-parse', '--show-toplevel'], cwd).trim();
  } catch {
    return cwd;
  }
}
