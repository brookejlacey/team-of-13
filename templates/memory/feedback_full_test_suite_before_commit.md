---
name: feedback_full_test_suite_before_commit
description: Run the whole test suite before a commit, not only the tests next to the file that changed.
type: feedback
created: 2026-01-15
---

**Rule.** Before a commit, run `npm test` for the whole project and report the pass count.

**Why.** A change to the date helper passed its own tests and broke the invoice export, which
imports it. Only the full suite caught it.

**How to apply.** If the full suite is slow, still run it before the commit; run the single file
while you iterate. If a test was already failing before your change, say so and name it.
