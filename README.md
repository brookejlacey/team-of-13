# team-of-13

A free starter kit and checker for shipping a whole product alone by running a coding agent as a
team of 13 roles. It works in Claude Code, Codex, OpenCode and Hermes Agent. The last two cost
nothing to run. Each role gets a kit you copy into your own repo and a checker that tells you
whether the role landed. Role 1 is here today.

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

The written step-by-step for each role goes out free on [her Substack](https://brookejlacey.substack.com/?utm_source=github&utm_medium=kit&utm_campaign=kit-readme).

## Role 1: Chief of staff

Role 1 is the system that keeps the agent on your rules:

- a short rules file the agent loads every session (`CLAUDE.md`),
- a memory folder with an index, so corrections survive into the next session,
- a decisions log, so the agent knows why things are the way they are,
- hooks that enforce the rules that matter,
- a morning job: a file that says the job the way you'd tell a person, run every morning with no
  chat window, that writes you `today.md`.

The hooks are the point. An agent forgets a rule once it scrolls out of context. Some agents are
also told by their own system prompt to do things your rules forbid. A hook is a script the agent
runs on every matching tool call, so it can't be forgotten.

## Requirements

Node 20 or newer and git. No other dependencies.

## Pick an agent

| Agent | What it costs | Where the model runs |
| --- | --- | --- |
| [Claude Code](https://code.claude.com) | A Claude Pro or Max plan. Pro was $20 a month in November 2026. | Anthropic |
| [Codex](https://developers.openai.com/codex) | A ChatGPT plan that includes Codex | OpenAI |
| [OpenCode](https://opencode.ai) | Nothing. Its free models need no account. | OpenCode's hosted free models |
| [Hermes Agent](https://hermes-agent.nousresearch.com) | Nothing, with a model on your own computer | Your computer, through [Ollama](https://ollama.com) |

Before you pick a free one, read [Free models and your data](#free-models-and-your-data).

Every agent gets the same rules, memory and morning job. Each one loads them its own way:

| | Claude Code | Codex | OpenCode | Hermes |
| --- | --- | --- | --- | --- |
| Rules | Loads `CLAUDE.md` | `AGENTS.md` sends it to `CLAUDE.md` | `opencode.json` loads `CLAUDE.md` and the memory index | `AGENTS.md` sends it to `CLAUDE.md` |
| Hooks | `.claude/settings.json` | `.codex/hooks.json` | The plugin in `.opencode/plugins/` | Lines you add to Hermes's own config |
| Morning job | `claude -p` | `codex exec` | `opencode run --agent morning` | `hermes -z` with file tools only |

The hooks are the same scripts in `.claude/hooks/` for all four. OpenCode and Hermes don't read
`.claude/settings.json`, so `.claude/hooks/bridge.mjs` runs the hooks it registers for them.

## Start

In the root of your repo:

```sh
npx github:brookejlacey/team-of-13 init
```

Once the package is on npm, the short form is `npx @brookelacey/team-of-13 init`. Every command below works
with either.

Then make it yours. A fresh `init` fails `check 1` on purpose, because the checker tests what you
wrote, not what the kit copied:

1. Add one rule this project needs to `CLAUDE.md`.
2. Save one correction you gave the agent as a file in `memory/` and link it from `memory/MEMORY.md`.
3. Write your first decision at the top of `DECISIONS.md`.
4. Commit it all, then run `npx @brookelacey/team-of-13 check 1`.

## init

```sh
npx @brookelacey/team-of-13 init               # copy the kit into the root of the repo you're in
npx @brookelacey/team-of-13 init --git-hooks   # also install git pre-commit and commit-msg hooks
npx @brookelacey/team-of-13 init --dir ./app   # copy into another folder
```

`init` never overwrites. It lists each file it wrote and each file it skipped because it was
already there. If it skips your `CLAUDE.md` or `.claude/settings.json`, it tells you which part
of the template to copy in by hand. It also adds `today.md` and `notes.md` to `.gitignore`
(creating it if there is none), so your notes and the morning summary stay out of git.

## check

```sh
npx @brookelacey/team-of-13 check 1
npx @brookelacey/team-of-13 check 1 --json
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
| Morning job | `morning.md` exists. |

**Codex**, when the repo has `AGENTS.md` or `.codex/hooks.json`

| Check | What it proves |
| --- | --- |
| AGENTS.md | It exists and sends Codex to `CLAUDE.md`, so both agents follow one list. |
| .codex/hooks.json is valid | It exists and parses. Without it Codex runs none of the hooks. |
| Each named hook is registered for Codex | Under the right event, with a matcher that covers `Bash` or `apply_patch`. |
| Each hook blocks and allows under Codex | The same probes, run the way Codex runs them: from the project root, with no `CLAUDE_PROJECT_DIR`, edits sent as an `apply_patch`. |

**OpenCode**, when the repo has `opencode.json` or `.opencode/`

| Check | What it proves |
| --- | --- |
| opencode.json is valid and loads CLAUDE.md | Its `instructions` list loads the rules into every session. |
| opencode.json works in 1.x and 2.x | It has no 2.x `permissions` list, which OpenCode 1.x refuses to start with. |
| opencode.json keeps .env files and folders outside the repo away from the model | Its `permission` block denies both. |
| The plugin and bridge.mjs exist | OpenCode runs the hooks through them. |
| Each hook blocks and allows under OpenCode | The same probes, run through the plugin the way OpenCode 1.x and 2.x each call it. A pass needs both versions. |

If `opencode.json` doesn't name `model` and `small_model`, a NOTE line says OpenCode will pick a
model for you, which can be one that keeps what you send.

**Hermes**, when the repo has `.claude/hooks/bridge.mjs`

| Check | What it proves |
| --- | --- |
| Each hook blocks and allows under Hermes | The same probes, sent to `bridge.mjs` the way Hermes sends a tool call. |

Hermes keeps its hooks in its own config, which the checker doesn't read, so a NOTE line reminds
you to add and approve them (see [Hermes Agent](#hermes-agent)).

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
| `AGENTS.md` | Codex, OpenCode and Hermes read this file. It points them at `CLAUDE.md` so every agent follows one list. |
| `.claude/settings.json` | Registers the hooks with Claude Code. |
| `.claude/hooks/block-secrets.mjs` | Before a `git commit`, scans what the commit would add for API keys, tokens, private keys, database URLs with a password and `.env` files. It blocks the commit on a hit. |
| `.claude/hooks/block-ai-attribution.mjs` | Before a `git commit`, blocks a message with a co-author trailer, session link or "generated with" line naming an AI tool. Human co-authors are fine. |
| `.claude/hooks/protect-files.mjs` | Blocks the agent's edit tools from changing a file listed under "Protected files" in `CLAUDE.md`. |
| `.claude/hooks/stop-uncommitted.mjs` | When the agent finishes a turn, warns you and the agent if `git status` shows changes. Warns once per set of changes. Never blocks. |
| `.claude/hooks/bridge.mjs` | Runs the hooks in `.claude/settings.json` for OpenCode and Hermes, which don't read that file. It answers in the form each one reads. |
| `.codex/hooks.json` | Registers the same four scripts with Codex. |
| `opencode.json` | Loads `CLAUDE.md` and `memory/MEMORY.md` into every OpenCode session and stops the model from reading `.env` files or any folder outside the repo. |
| `.opencode/plugins/team-of-13.js` | The OpenCode plugin. It hands each shell, edit, write and patch call to `bridge.mjs` and stops the call when a hook blocks. One file for OpenCode 1.x and 2.x. |
| `.opencode/agents/morning.md` | The OpenCode agent for the morning job. It can read files and write `today.md`. It can't do anything else. |
| `morning.md` | The morning job, written the way you'd tell a person. |
| `memory/MEMORY.md` | The memory index: one line per memory file. The agent reads it at the start of a session and opens a file when the work touches it. |
| `memory/feedback_*.md` | An example memory file. The frontmatter (`name`, `description`, `type`) lets the agent decide whether to open it; the body says the rule, why and how to apply it. |
| `DECISIONS.md` | The decisions log, newest first. One entry per decision: what, why and what it rules out. |

## The morning job

`morning.md` is a job written the way you'd tell a person: read `notes.md`, then write `today.md`
with what needs you today, what's coming up and what you're waiting on. It reads and writes a
summary and nothing else. It doesn't send, post, buy or delete anything. Change the steps to your
own boring thing.

1. Paste what you want looked at into `notes.md`: an email, a to-do list, yesterday's sales
   numbers. Git ignores `notes.md` and `today.md`.
2. Run it by hand a few times and read `today.md` every time:

   ```sh
   claude -p "Do the job in morning.md" --allowedTools "Read,Write"              # Claude Code
   codex exec -s workspace-write "Do the job in morning.md"                      # Codex
   opencode run --agent morning "Do the job in morning.md"                       # OpenCode
   hermes -z "Do the job in morning.md" -t file                                  # Hermes
   ```

   In Claude Code, OpenCode and Hermes those flags mean reading and writing files only, and
   OpenCode's `morning` agent can't write any file but `today.md`. Codex has no files-only switch:
   `-s workspace-write` lets it write in this folder and run commands here, with no network.
3. Put it on a schedule. On a Mac or Linux computer, run `echo $PATH` and copy what it prints.
   Then open your schedule with `crontab -e` and add two lines:

   ```
   PATH=<what echo $PATH printed>
   0 8 * * * cd /path/to/your/repo && claude -p "Do the job in morning.md" --allowedTools "Read,Write" || echo "The morning job failed. Run it by hand to see why." > today.md
   ```

   Cron starts with almost nothing on its PATH, so without the first line it can't find `claude`,
   `opencode`, `hermes` or `node`. The second line runs the job at 8 every morning. The part after
   `||` is how it says so when it breaks: if the run fails, `today.md` says so instead of showing
   yesterday's summary. Swap in the command for your agent.

The computer has to be on and awake at 8. On a Mac, keep the repo out of Desktop, Documents and
Downloads, because macOS doesn't let cron open those folders.

## OpenCode

[OpenCode](https://opencode.ai) is a free, open source coding agent for the terminal, with free
models that need no account. Two versions are in use and the kit works with both:

- 1.x: `npm install -g opencode-ai` or `curl -fsSL https://opencode.ai/install | bash`
- 2.x: `npm install -g @opencode/cli` or `curl -fsSL https://opencode.ai/v2/install | bash`

Run `opencode` in your repo. `opencode.json` loads `CLAUDE.md` and `memory/MEMORY.md` into every
session. The plugin runs the hooks: when one blocks, the call is stopped and the agent sees the
reason, the same as in Claude Code. When the agent finishes a turn with uncommitted changes, it
gets one more turn to commit them or say what's left.

**The model.** With no account, `opencode models` lists only the free ones. `opencode.json`
names DeepSeek V4.1 Flash Free, which OpenCode's model page listed as keeping nothing on December
3, 2026. Without that line OpenCode picks Big Pickle, which may keep what you send (see below).
OpenCode also sends your first message to a second model, `small_model`, to title the session, so
the kit names the same one there. To use another model, change both lines yourself (it's a
protected file) or add `-m opencode/<model>` to one command. The free list changes often: if
`opencode` says the model isn't found, pick another free one the model page says keeps nothing.

**Your rules from other projects.** If you use Claude Code too, you may have rules for every
project in `~/.claude/CLAUDE.md`. OpenCode 1.x sends that file to the model as well, unless
`~/.config/opencode/AGENTS.md` exists. An empty one is enough (2.x doesn't send it):

```sh
mkdir -p ~/.config/opencode && touch ~/.config/opencode/AGENTS.md
```

**What doesn't carry over.** OpenCode 1.x `opencode run` exits as soon as the agent stops, so the
end-of-turn warning never reaches it there. It does in the 1.x app and in 2.x.

## Hermes Agent

[Hermes Agent](https://hermes-agent.nousresearch.com) from Nous Research is a free, open source
agent that runs on your computer with the model you choose. Run `hermes` in your repo: Hermes
loads `AGENTS.md`, which sends it to `CLAUDE.md`, `memory/MEMORY.md` and `DECISIONS.md`. Hermes
drops the whole of `AGENTS.md` if a line in it looks like a prompt injection (a line that reads a
`.env` file, for one), so keep it as plain as the kit's.

**A free model on your own computer.** Install [Ollama](https://ollama.com) and pull a model that
can call tools, for example `ollama pull qwen3:14b` (a 9 GB download). Hermes needs a context
window of at least 64,000 tokens, so add this to `~/.hermes/config.yaml`:

```yaml
model:
  provider: custom
  base_url: http://localhost:11434/v1
  default: qwen3:14b
  context_length: 65536
  ollama_num_ctx: 65536
```

**The hooks.** Hermes reads hooks only from its own config, never from a repo. Run this in your
repo:

```sh
npx @brookelacey/team-of-13 hermes
```

It prints the lines to add to `~/.hermes/config.yaml` with the full paths filled in, plus the one
command that approves them. Hermes skips a hook nobody approved without saying so, so check that
`hermes hooks list` shows them as allowed.

**What doesn't carry over.**

- Hermes 0.17 has no end-of-turn event, so the stop hook doesn't run there. From 0.18 it runs
  after each turn that changed files.
- The hooks are in Hermes's config, so they run for every Hermes session on the computer. Hermes
  0.17 says which folder a session is in. The hooks do nothing outside a repo with the kit.
  Newer Hermes runs hooks from a background service that doesn't say, so every session is checked
  against the repo whose path is in the config. If you use Hermes for other projects too, make a
  profile for this one (`hermes profile create jarvis`), add the lines to
  `~/.hermes/profiles/jarvis/config.yaml` and start it with `hermes -p jarvis`.
- In Hermes 0.17 a hook that crashes lets the call run. Newer Hermes stops the call instead,
  because the printed lines set `fail_closed: true`.
- `execute_code` runs code no hook sees. The morning job's `-t file` leaves it out.

## Free models and your data

Free models are usually free because what you send them can be kept.

- **OpenCode's free models.** The [model page](https://opencode.ai/docs/console/models) says which
  ones keep what you send or use it to improve the model. On December 3, 2026 that included Big
  Pickle, the one OpenCode picks when no model is named, so the kit's `opencode.json` names
  DeepSeek V4.1 Flash Free instead. It and Hy4 Flash Free were listed as keeping nothing. The list
  changes, so read it the day you choose.
- **A model in Ollama** runs on your computer and sends nothing anywhere.
- **OpenRouter's free models** for Hermes need an OpenRouter account and key. OpenRouter lets
  providers that store and train on prompts serve them unless you add
  `provider_routing: {data_collection: deny}` to `~/.hermes/config.yaml`.
- **Whatever model you pick gets** your rules, your memory files and, for the morning job,
  `notes.md`. Hermes also sends its own memory of you from `~/.hermes/memories`. Don't put a bank
  statement or a password in `notes.md` for a model that keeps what it's sent.
- **What the kit keeps from the model.** `opencode.json` names a model that keeps nothing and
  stops OpenCode's model from reading `.env` files and any folder outside the repo. Hermes won't
  read a `.env` file on its own. Your `~/.claude/CLAUDE.md` stays out of OpenCode 1.x once
  `~/.config/opencode/AGENTS.md` exists. OpenCode 2.x leaves it out on its own.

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
4. Run `npx @brookelacey/team-of-13 check 1`.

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
- OpenCode and Hermes only run the hooks while the plugin or Hermes's config calls `bridge.mjs`,
  and the bridge needs `node` on the agent's PATH. A hook that can't start blocks the call.

## Development

```sh
npm test
```

The tests copy the kit into temporary git repos, pass the checker on a finished copy, then break
each piece (delete a hook, unregister one, make one always allow or always block, take a file off
the protected list, oversize `CLAUDE.md`, leave a change uncommitted) and confirm the matching
check fails, for Claude Code, Codex, OpenCode and Hermes. Other tests send OpenCode and Hermes
tool calls through the bridge. One test makes real `git commit` attempts with a fake key and an AI
trailer and confirms neither lands.
