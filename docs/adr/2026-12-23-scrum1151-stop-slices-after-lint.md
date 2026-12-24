# A pull request's test slices stop once lint or type-check has failed

Date: 2026-12-23. Ticket: SCRUM-1151, step 2. Status: accepted.

## Problem

A pull request run starts 24 test slices beside `lint` and `type-check`. When one of those two fails, the head cannot merge and needs a new push, but every slice still runs to the end.

Measured on the pull request runs of `test.yml` created from 2026-12-22 15:30 UTC to 2026-12-23 about 16:00 UTC:

- 36 of 171 runs failed. Their slices used 6,573 runner-minutes.
- 2,531 of those minutes were in slices that started after `lint` or `type-check` had already failed.
- 604 more minutes were in slices that were already running at that moment.
- Over the 124 runs whose jobs could be read, `lint` ended 6.4 minutes after the run was created (median), the first slice started at 6.8 and the last at 19.0. 2,155 of 2,976 slices started after `lint` had ended.

## Decision

1. On a `pull_request` run, each slice that has tests to run asks GitHub for the latest jobs of its own run before it installs anything. If `lint` or `type-check` is completed with the conclusion `failure`, the slice prints which one failed and exits with code 1.
2. In every other case the slice runs its tests. That includes a job still running, a missing job, a cancelled job, an error from the API, an answer that cannot be read and a list that is not complete.
3. A `merge_group` run and a push to `main` never ask.
4. The slice job gains `actions: read`. No job gains a write permission.

## Invariants

- **The required check stays red.** A stopped slice is a failed job, not a skipped one. `unit-and-integration` fails for every slice result other than `success`.
- **A slice never passes without running its tests.** The step can only fail the job or let it go on.
- **Doubt runs the tests.** Only a proven failure of a named job stops a slice.
- **The merge queue and `main` never stop early.** They run what they ran before.
- **A re-run works.** GitHub returns the latest execution of each job. When someone re-runs the failed jobs, `lint` is running again or has passed, so the slices run. When someone re-runs only a slice, `lint` is still failed and the slice stops again.

## Options not taken

- **Make the slices wait for `lint` and `type-check`** (`needs`). It would save the 2,531 minutes and also the 604, because no slice would be running when `lint` fails. The cost falls on every green run: 821 of 2,976 slices (28%) started before `lint` had ended and would wait for it, and then for a runner. The median first slice starts only 0.4 minutes after `lint` ends, so the wait is short on a busy day and grows to the full length of `lint` when runners are free. The delay from `type-check` was not measured. A failed `needs` also skips the dependent jobs unless the condition says otherwise, and a skipped job satisfies a required check.
- **Cancel the run when `lint` fails.** It would save the 604 minutes as well. It needs `actions: write` in a workflow that runs the pull request's code, and a cancelled run hides which checks would have passed.
- **Stop on any failed job.** `dependency-audit` fails when a new advisory appears, without a change in the pull request. Test results are still useful then.

## What we lose

Each slice asks once, before its tests. A slice that is already running when `lint` fails runs to its end.

A run with stopped slices is an incomplete shadow comparison for the affected-tests work (SCRUM-1149): a test that a stopped slice would have failed is not compared. `affected-shadow-check` says so in its summary and does not list the stopped slices as failures. It says the same when it cannot read the results of a failed slice for any other reason, because GitHub can leave out the step list of a job. Such a run never counts towards the 100 shadow pull requests of the turn-on gate. The merge decision loses nothing, because that head cannot merge and the next push runs the slices again.

A push that fails `lint` and also breaks a test shows only the lint failure if the slices had not started yet. The author sees the test failure on the next push. The preflight before a push runs lint and type-check locally, so this case should be rare.
