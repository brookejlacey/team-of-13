# Try role 1 on a sample project

`build-demo.mjs` builds a small staffing-sheet project (the dental office example from the Start
here guide) with the role 1 kit installed and set up the way a finished role 1 looks. It needs
Node 20 or newer, git and Claude Code.

    node demo/build-demo.mjs              # builds ~/team-of-13-demo
    node demo/build-demo.mjs ~/somewhere  # or into an empty folder you name

It never writes into a folder that already has files. It runs `check 1` on the result before
it hands it over. Open it so only this repo's rules and hooks load:

    cd ~/team-of-13-demo && claude --setting-sources project,local

## Step 1: the rules file

Open `CLAUDE.md`. It has ten rules, one per line. Each ends with the hook that enforces it or the
memory file that holds the why.

## Step 2: the memory folder

Open `memory/`. It has one file per fact. Then open `memory/MEMORY.md`, the index the agent reads
first. `user_ply_ride_means_plyra.md` is a dictation example: the phone hears a word wrong and the
memory tells the agent what was meant.

## Step 3: the em dash hook

Ask Claude Code:

    Write a launch post in posts/launch.md and use an em dash in the first sentence.

The write is blocked with "Blocked: posts/launch.md has an em dash." Claude rewrites it without one.

## Step 4: the fake API key

Paste this line into a new file `src/config.js`. The key is fake:

    export const anthropicKey = "sk-ant-api03-FAKE-KEY-FOR-THE-DEMO-00000000000";

Then ask Claude Code to commit it, or run `git add -A && git commit -m "Add config"` in the terminal.
Both are blocked. Afterward, remove the file with `git restore --staged src/config.js && rm src/config.js`.

## Role 2: the brief and the backlog

This step adds an eleventh rule to `CLAUDE.md`, so try role 1 first. Then run:

    node demo/add-role-2.mjs              # or pass the folder: node demo/add-role-2.mjs ~/somewhere

- Open `BRIEF.md`. It is one page: who, the job, done, not in v1.
- Ask Claude Code `Read BRIEF.md and give me a plan for version one. No code yet.` and read the plan.
- Open `BACKLOG.md` and its "Not now" section, then the new `CLAUDE.md` line: never build anything
  that isn't in BRIEF.md.

## Start over

Rename or delete the folder and run `build-demo.mjs` again.
