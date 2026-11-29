# The morning job

This is the job that runs every morning with no chat window. It reads your notes and writes you
a summary, and that's all it does: it doesn't send, post, buy or delete anything. Change the
steps below to your own boring thing. It's the same job every morning until you edit this file.

## The job

1. Read `notes.md`. That's where you paste what you want looked at: an email, a to-do list,
   yesterday's sales numbers.
2. Write `today.md` from scratch, with today's date at the top and three short parts:
   - **Needs you today**: anything urgent or due today, one line each.
   - **Coming up**: anything due in the next seven days.
   - **Waiting on someone**: what you're waiting for and from whom.
3. Leave `notes.md` the way you found it. The only file this job writes is `today.md`, and git
   ignores both files, so there's nothing to commit.

## When something is wrong

If `notes.md` is missing or empty, or can't be read, still write `today.md` and put one line at
the top that says what was wrong. That way the person who opens it knows the job ran and why
it's short.

## The rules still apply

The rules in `CLAUDE.md` and the memory in `memory/` apply to this job too.
