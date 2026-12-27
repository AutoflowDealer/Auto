# SCRUM-1271: the browser checks on main run as two parallel jobs

Status: accepted, 2026-12-25. Ticket: SCRUM-1271, step 2.

## Problem

`trusted-main-e2e.yml` ran two long checks one after the other in one job. The whole job took 22 to 27 minutes, and releases wait for it.

| Step | Measured time |
|---|---|
| Deal cockpit visual gate | 640 to 716 s |
| Full Playwright suite | 513 to 618 s |

Neither step uses the other's output.

## Decision

The workflow has three jobs.

| Job | What it holds |
|---|---|
| `visual-gate` | The static visual gate and its frame censuses. Chromium and WebKit. No secret, no backend. |
| `full-suite` | The local Convex backend, the Playwright suite, the approve-door assert and the backend tripwire. Every secret of this workflow is here. Chromium only, because `playwright.config.ts` has only Desktop Chrome projects. |
| `playwright` | Joins the two. It passes only if both results are `success`. No checkout, no secret. |

The release guard (`scripts/releaseGuard.ts`) requires one `github-actions/playwright` check with conclusion `success` at the released commit. The joining job keeps that name, so the guard does not change.

## Invariant

A release needs both halves green. Any other result refuses: `failure`, `cancelled`, `skipped` or an empty value.

The joining job runs under `always()`. A job that needs a failed job is skipped by default ([needs](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#jobsjob_idneeds)), and we want a red check, not a skipped one.

GitHub's [status check functions](https://docs.github.com/en/actions/reference/workflows-and-actions/expressions#status-check-functions) page warns that `always()` also runs when a run is cancelled, and suggests `!cancelled()` for tasks that could hang. The joining job checks out nothing and has a 5 minute limit, so it cannot hang that way. A cancelled run can end with this check failed, cancelled or missing. The release guard refuses all three.

`scripts/trustedMainE2eWorkflow.test.ts` pins every step of the three jobs. It also runs the joining script with bash for every pair of results.

## Re-running

"Re-run failed jobs" runs the red half again, and GitHub also runs the jobs that depend on it, so the joining job runs again ([re-running jobs](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs)). Use it on the push run. Never dispatch this workflow by hand at the same commit (`AGENTS.md`).

## Rejected

- **Require two new check names in the release guard.** A commit made before the change has neither, so the guard would refuse it. The workflow and the guard would also have to agree on the list.
- **More sharding.** Not approved. It changes how the suite runs against one backend.
- **Share a build between the jobs.** Not approved.

## Cost

Both halves install dependencies and browsers, so the run uses more runner minutes. The time saved is not claimed here. Measure it on the runs after the merge.

## Rollback

Revert the commit. The workflow, its tests and its pin change together.
