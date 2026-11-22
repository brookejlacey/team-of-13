# team-of-13

A free starter kit and checker for shipping a whole product alone by running Claude Code (or
Codex) as a team of 13 roles. Each role gets a kit you copy into your own repo and a checker
that tells you whether the role landed. Role 1 is here today.

| # | Role | What it covers |
| --- | --- | --- |
| 1 | Chief of staff | The rules, memory and hooks that keep the agent on your rules |
| 2 | Product manager | Spec, backlog, version one |
| 3 | Software architect | Stack, data model, the plan before code |
| 4 | UI/UX designer | Research, build, check at phone and desktop width |
| 5 | Full-stack developer | The build loop, parallel agents |
| 6 | Code reviewer | Reading a diff you didn't write |
| 7 | QA engineer | Failing test first, browser tests on the live site |
| 8 | Security engineer | Logins, secrets, database rules |
| 9 | Database engineer | Migrations, data you can't lose |
| 10 | DevOps and release engineer | Deploy by push, CI, rollbacks |
| 11 | Site reliability and on-call | Logs, alerts, checking the live result |
| 12 | Technical writer | Decisions log, docs, handoffs |
| 13 | Growth and analytics | Pricing page, Stripe, the first paying user |

Made by [Brooke J. Lacey](https://brookejlacey.com). MIT licensed.

## Role 1: Chief of staff

Role 1 is the system that keeps the agent on your rules:

- a short rules file the agent loads every session (`CLAUDE.md`),
- a memory folder with an index, so corrections survive into the next session,
- a decisions log, so the agent knows why things are the way they are,
- hooks that enforce the rules that matter.

The hooks are the point. An agent forgets a rule once it scrolls out of context. Some agents are
also told by their own system prompt to do things your rules forbid. A hook is a script the agent
runs on every matching tool call, so it can't be forgotten.

## Requirements

Node 20 or newer and git. No other dependencies.

## Start

In the root of your repo:

```sh
npx github:brookejlacey/team-of-13 init
```

Once the package is on npm, the short form is `npx team-of-13 init`. Every command below works
with either.

Then make it yours. A fresh `init` fails `check 1` on purpose, because the checker tests what you
wrote, not what the kit copied:

1. Add one rule this project needs to `CLAUDE.md`.
2. Save one correction you gave the agent as a file in `memory/` and link it from `memory/MEMORY.md`.
3. Write your first decision at the top of `DECISIONS.md`.
4. Commit it all, then run `npx team-of-13 check 1`.

## init

```sh
npx team-of-13 init               # copy the kit into the root of the repo you're in
npx team-of-13 init --git-hooks   # also install git pre-commit and commit-msg hooks
npx team-of-13 init --dir ./app   # copy into another folder
```

`init` never overwrites. It lists each file it wrote and each file it skipped because it was
already there. If it skips your `CLAUDE.md` or `.claude/settings.json`, it tells you which part
of the template to copy in by hand.

## check

```sh
npx team-of-13 check 1
npx team-of-13 check 1 --json
```

It inspects the repo and prints a pass or fail line for each check, with the fix under each
failure. It exits 0 only when every check passes, so you can run it in CI. `check` with no number
checks role 1; a role with no checks yet says so and exits 2.

**Rules and hooks**

| Check | What it proves |
| --- | --- |
| CLAUDE.md exists | There is a rules file for the agent to load. |
| CLAUDE.md size | It is under 8,000 characters. A long rules file gets skimmed. |
| CLAUDE.md names hooks | At least one rule says which hook enforces it (`` Hook: `name.mjs` ``). |
| settings.json is valid | `.claude/settings.json` exists and parses. |
| Protected files covers the rules and the hooks | `CLAUDE.md`, `.claude/settings.json` and each named hook are on the protected list, plus `AGENTS.md` and `.codex/hooks.json` for Codex. Otherwise the agent could edit its own guardrails away. |
| Each named hook exists | The file is in `.claude/hooks/`. |
| Each named hook is registered | It is in `.claude/settings.json` under the right event, with a matcher that covers the tool it guards. |
| Each blocking hook blocks | The checker runs it with a crafted case (a staged fake key, an AI co-author trailer, an edit to `CLAUDE.md`) and confirms it blocks. |
| Each blocking hook allows | It runs it with a clean case and confirms it lets it through. |
| Memory index | `memory/MEMORY.md` exists and every file it links to exists. |
| Decisions log | `DECISIONS.md` exists. |

**Codex**, when the repo has `AGENTS.md` or `.codex/hooks.json`

| Check | What it proves |
| --- | --- |
| AGENTS.md | It exists and sends Codex to `CLAUDE.md`, so both agents follow one list. |
| .codex/hooks.json is valid | It exists and parses. Without it Codex runs none of the hooks. |
| Each named hook is registered for Codex | Under the right event, with a matcher that covers `Bash` or `apply_patch`. |
| Each hook blocks and allows under Codex | The same probes, run the way Codex runs them: from the project root, with no `CLAUDE_PROJECT_DIR`, edits sent as an `apply_patch`. |

**Your work**

| Check | What it proves |
| --- | --- |
| A rule you wrote | `CLAUDE.md` has at least one rule that isn't one the kit shipped. |
| A memory you wrote | `memory/` has a file of your own, with a name and description in its frontmatter, linked from `memory/MEMORY.md`. |
| A decision you wrote | `DECISIONS.md` has an entry besides the example. |
| Committed | The rules, hooks, memory and decisions are all committed. A fresh clone, a teammate and CI only get what is committed. |

The checker runs each hook through the command registered in the config, the same way the agent
would. A hook that crashes counts as not blocking, because both agents treat any exit code other
than 0 and 2 as a non-blocking error and run the tool anyway. A hook you add yourself that the
checker has no test for shows up as a NOTE line: it confirms the file exists and is registered,
nothing more.

## What each file is for

| File | What it does |
| --- | --- |
| `CLAUDE.md` | The rules. One line per rule. A rule that ends in `Hook:` names the hook that enforces it. The "Protected files" section lists files the agent may not edit. |
| `AGENTS.md` | Codex reads this file instead of `CLAUDE.md`. It points Codex at `CLAUDE.md` so both agents follow one list. |
| `.claude/settings.json` | Registers the hooks with Claude Code. |
| `.claude/hooks/block-secrets.mjs` | Before a `git commit`, scans what the commit would add for API keys, tokens, private keys, database URLs with a password and `.env` files. It blocks the commit on a hit. |
| `.claude/hooks/block-ai-attribution.mjs` | Before a `git commit`, blocks a message with a co-author trailer, session link or "generated with" line naming an AI tool. Human co-authors are fine. |
| `.claude/hooks/protect-files.mjs` | Blocks the agent's edit tools from changing a file listed under "Protected files" in `CLAUDE.md`. |
| `.claude/hooks/stop-uncommitted.mjs` | When the agent finishes a turn, warns you and the agent if `git status` shows changes. Warns once per set of changes. Never blocks. |
| `.codex/hooks.json` | Registers the same four scripts with Codex. |
| `memory/MEMORY.md` | The memory index: one line per memory file. The agent reads it at the start of a session and opens a file when the work touches it. |
| `memory/feedback_*.md` | An example memory file. The frontmatter (`name`, `description`, `type`) lets the agent decide whether to open it; the body says the rule, why and how to apply it. |
| `DECISIONS.md` | The decisions log, newest first. One entry per decision: what, why and what it rules out. |

## What the secret scan catches

AWS keys, GitHub tokens, Anthropic and OpenAI keys, Stripe secret keys (live and test) and
webhook secrets, Supabase access tokens, secret keys and service role keys, Resend keys, Slack
tokens, Google API keys, private keys, database URLs with a password in them (Postgres, MySQL,
MongoDB, Redis, AMQP), long literal values assigned to names like `apiKey`, `STRIPE_SECRET_KEY` or
`db_password` and secret files such as `.env`, `*.pem` and `credentials.json`.

It lets through what is public or local by design: the Supabase anon and publishable keys, a
database URL on `localhost` or a one-word docker host, placeholder passwords like
`[YOUR-PASSWORD]` and `.env.example`. Mark a known false positive with the comment
`secret-scan: allow` on that line.

## How the hooks work

Claude Code reads hooks from the `hooks` key in `.claude/settings.json`. Each event
(`PreToolUse`, `PostToolUse`, `UserPromptSubmit`, `Stop` and others) holds groups, each with a
`matcher` (a tool name like `Bash`, a list like `Edit|Write`, or empty for all) and a list of
commands. `${CLAUDE_PROJECT_DIR}` in a command is the project root.

Claude Code sends the hook a JSON object on stdin. For `PreToolUse` it includes `tool_name`,
`tool_input` (for `Bash`, `tool_input.command`; for `Write` and `Edit`, `tool_input.file_path`)
and `cwd`. For `Stop` it includes `stop_hook_active`, which is true when a Stop hook already
kept the turn going.

A hook answers with its exit code:

- **0** allows. If stdout is a JSON object, Claude Code reads it.
- **2** blocks. For `PreToolUse` the tool call is cancelled and stderr goes to the agent as the
  reason.
- **anything else** is a hook error. The tool call still runs.

A `PreToolUse` hook can also block by exiting 0 and printing
`{"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": "deny", "permissionDecisionReason": "..."}}`.
The stop hook prints `systemMessage` (shown to you) and `hookSpecificOutput.additionalContext`
(given to the agent).

The full reference is at https://code.claude.com/docs/en/hooks.

## Git hooks

The agent hooks only see commits the agent makes and only the message text in the command.
`init --git-hooks` adds a `pre-commit` and a `commit-msg` hook to `.git/hooks` that run the same
scripts, so every commit is checked: yours, Codex's, or one made with an editor. It skips any
hook file that already exists. It installs nothing if `core.hooksPath` is set (for example by
husky). In that case, add these lines to your own hooks:

```sh
# pre-commit
node "$(git rev-parse --show-toplevel)/.claude/hooks/block-secrets.mjs" --git
# commit-msg
node "$(git rev-parse --show-toplevel)/.claude/hooks/block-ai-attribution.mjs" --git "$1"
```

## Codex

Codex loads `AGENTS.md` from the repo root (and from `~/.codex/AGENTS.md`) instead of
`CLAUDE.md`. The kit's `AGENTS.md` sends it to `CLAUDE.md`, so you keep one list of rules.

Codex runs hooks from `.codex/hooks.json` in the same shape as Claude Code: the same event
names, matchers, JSON on stdin and exit 2 to block. Its commands run from the session's folder
with no `CLAUDE_PROJECT_DIR`, so the kit's file finds the scripts with
`$(git rev-parse --show-toplevel)`. Codex edits files with `apply_patch`, so `protect-files.mjs`
reads the file names out of the patch. A Stop hook that answers `{"decision": "block"}` makes
Codex continue with the reason as its next prompt. Codex asks you to trust project hooks before it
runs them: run `/hooks` in Codex once. The reference is at
https://developers.openai.com/codex/hooks.

## Adding a rule

1. Add one line to `CLAUDE.md`. It's a protected file, so you edit it yourself.
2. If breaking it would do real harm, or it has been broken twice, write a hook for it in
   `.claude/hooks/`, register it in `.claude/settings.json` (and `.codex/hooks.json`) and end the
   rule line with `` Hook: `your-hook.mjs` ``.
3. Test it the way the checker does: give it a case it must block and a case it must allow. A
   hook you have never seen block proves nothing.
4. Run `npx team-of-13 check 1`.

To let the agent edit a protected file, take it off the list in `CLAUDE.md` yourself first. The
rules, the hooks folder and both hook configs are on the list by default so the agent can't
switch off its own guardrails.

## Try it on a sample project

`demo/` builds a small project with a finished role 1 in it and says what to try. See
[demo/README.md](demo/README.md).

## Limits

- `protect-files.mjs` covers the edit tools. A shell command can still write a protected file.
- `block-secrets.mjs` matches known key formats and long literal values assigned to names that
  usually hold a secret. It won't catch every secret.
- The agent-side attribution hook sees the message in the command (`-m`, a heredoc, `-F file`).
  The git `commit-msg` hook sees the final message however it was written.

## Development

```sh
npm test
```

The tests copy the kit into temporary git repos, pass the checker on a finished copy, then break
each piece (delete a hook, unregister one, make one always allow or always block, take a file off
the protected list, oversize `CLAUDE.md`, leave a change uncommitted) and confirm the matching
check fails, for Claude Code and for Codex. One test makes real `git commit` attempts with a fake
key and an AI trailer and confirms neither lands.
