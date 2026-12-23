# A push to main reuses the merge queue's unit test result

Status: accepted when its two review seats certify it (SCRUM-1151 step 2).

## Problem

The merge queue runs `Tests` in full on the exact commit that then becomes main's tip. The push to main starts `Tests` again on the same commit. For 55 of the last 60 pushes to main the queue had already passed `Tests` on that commit (measured 2026-12-23).

In push run 51303451423 the 24 unit slices used about 186 of about 204 runner-minutes. At 11:02 UTC that day about 160 jobs waited for a runner.

## Invariant

`unit-and-integration` on a push to main succeeds only when every unit test ran and passed on that exact commit: in this run, or in one identified merge-queue run of the same workflow file on the same commit.

Any doubt means the full suite. A doubt found after the slices were skipped means a red check, never a green one.

## Decision

1. `unit-plan` gets a third mode, `queue-reuse`. Only a `push` to `refs/heads/main` on its first attempt can get it.
2. The plan chooses it only when GitHub's API shows one run that meets every condition:
   - the workflow file is `.github/workflows/test.yml`, the event is `merge_group`, and the repository and head repository are this one
   - the head SHA is the pushed SHA, and the branch starts with `gh-readonly-queue/main/`
   - the run is completed with the conclusion `success`
   - the latest attempt has one `unit-and-integration` job and 24 slice jobs, all concluded `success`
   - exactly one live `coverage-report` artifact (`expired` is `false`) was created between the start and the end of that successful `unit-and-integration` job. The plan records the artifact id and the run attempt in which the job really ran: "Re-run failed jobs" copies a passed job into the new attempt with the same times, so it is the earliest attempt that holds them.

   A run, job or artifact list that is shorter than its `total_count`, or that fills its page, is not trusted.
3. In this mode the slice job is skipped as a job, so it takes no runner. The required `unit-and-integration` job still runs. It accepts skipped slices only when the event is `push`, the ref is `refs/heads/main` and the mode is `queue-reuse`; in every other case each slice must succeed.
4. `unit-and-integration` downloads that one report by artifact id, never by name, so a report from a failed attempt or one uploaded after the plan cannot take its place. It refuses a missing artifact id, because the download action would then take every artifact. Before it stamps the report, it checks the queue run's own provenance: same SHA, run id, run attempt, workflow and repository, event `merge_group`, mode `full`, and matching byte length and SHA-256 of `lcov.info`. A mismatch fails the check.
5. It then uploads the report as this run's `coverage-report`, with this run's identity and `mode`, `reusedFromSha` and `reusedFromRunId`. Sonar Main and the docs-only path keep reading a push run on main. Their admission rules do not change.
6. "Re-run all jobs" is attempt 2 or later, so it always runs the full suite. That is the way out when a reuse fails. "Re-run failed jobs" keeps the old plan.

## What does not change

- The other jobs of `Tests` (type-check, convex-backend, lint, production-build, mobile-and-shared, dealer-worker, dependency-audit, secret-scan) still run on the push. Together they use about 16 runner-minutes. Making them wait for the plan would add a skipped-job path to eight required checks for little gain.
- The queue and pull requests run what they ran before.
- The release guard still reads only the push run's results and drops the queue's (`2026-12-16-merge-queue-readiness.md`, decision 5). A lone queue result still counts for nothing.

This record replaces two older sentences that say a push to main always runs the full suite: decision 1 of `2026-12-16-merge-queue-readiness.md`, and decision 7 with section 6 of `2026-12-17-scrum1149-affected-unit-tests.md`.

## What the release evidence now means

The push run's `unit-and-integration` can rest on the queue run of the same commit. The commit fixes the test code, the workflow file and the lockfile, so a second run would execute the same inputs. What is lost is the second roll of the dice: a flaky failure that shows only on the second run, or a change in an outside service between the two runs. The nightly library and the release rehearsal still run separately.

## Rejected

- Let Sonar Main admit a `merge_group` run: it widens a trusted workflow's admission and leaves the docs-only path without a source.
- Compare trees instead of commits: the queue's commit is the landed commit, so SHA equality is enough and simpler.
- Do not run `Tests` on push at all: the release guard, Sonar Main and the docs-only path need a push result.

## Sources

GitHub Docs: *Managing a merge queue*; *Events that trigger workflows* (`merge_group`); *Troubleshooting required status checks* (a job skipped by a conditional reports success, which is why the required job itself never has a skipping condition); REST *Workflow runs*, *Workflow jobs* and *Artifacts*.
