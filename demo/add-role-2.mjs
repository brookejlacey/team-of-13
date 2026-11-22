#!/usr/bin/env node
// Adds the role 2 (product manager) files to the demo repo: BRIEF.md, BACKLOG.md
// with a "Not now" section, and one CLAUDE.md line that keeps the agent inside the brief.
// Run it after you've tried role 1, since it adds an eleventh rule to CLAUDE.md.
//
//   node demo/add-role-2.mjs [dest]     (default ~/team-of-13-demo)

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dest = path.resolve(process.argv[2] || path.join(os.homedir(), 'team-of-13-demo'));
const claudePath = path.join(dest, 'CLAUDE.md');
if (!existsSync(claudePath)) {
  console.error(`${dest} has no CLAUDE.md. Build it first with build-demo.mjs.`);
  process.exit(1);
}
if (existsSync(path.join(dest, 'BRIEF.md'))) {
  console.error(`${dest} already has BRIEF.md. Role 2 is already added.`);
  process.exit(1);
}

writeFileSync(path.join(dest, 'BRIEF.md'), `# Brief: the Monday staffing sheet

## Who

Office managers at small dental practices, one to five chairs.

## The job

Every Friday they turn next week's appointment export into a staffing sheet: which days are busy
and how many hygienists and assistants each day needs. Today they rebuild a spreadsheet by hand.

## Done

A manager signs up, pays, uploads the appointment export and downloads next week's staffing sheet
as a PDF.

## Not in v1

- Scheduling or moving appointments
- Insurance or billing
- A mobile app
- More than one office per account
`);

writeFileSync(path.join(dest, 'BACKLOG.md'), `# Backlog

## Now

- Upload the appointment export as a CSV
- Count appointments per day and the staff each day needs
- Download the staffing sheet as a PDF
- Sign up and pay with Stripe

## Not now

- Text the sheet to each staff member
- Read the export straight from the scheduling system
- Two offices on one account
- A holiday calendar
`);

const claude = readFileSync(claudePath, 'utf8');
const anchor = '- Run the whole test suite before a commit.';
if (!claude.includes(anchor)) {
  console.error('CLAUDE.md has changed since the demo was built; add the brief rule by hand.');
  process.exit(1);
}
const rule = "- Never build anything that isn't in BRIEF.md. Put the idea in BACKLOG.md under Not now and tell me.\n";
writeFileSync(claudePath, claude.replace(anchor, rule + anchor));

const git = (...args) => execFileSync('git', args, { cwd: dest, stdio: ['ignore', 'pipe', 'inherit'] });
git('add', 'BRIEF.md', 'BACKLOG.md', 'CLAUDE.md');
git('commit', '-q', '-m', 'Add the brief, the backlog and the stay-in-the-brief rule');
console.log(`Role 2 files added to ${dest}.`);
