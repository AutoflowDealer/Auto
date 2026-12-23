# SCRUM-1234: the required type-check job compares a change's calls with the deployed backend

## Context

On 2026-12-23, pull requests #1102 and #1111 merged with green checks. The
contract-skew monitor then failed on `main` with exit 10: ten new client calls
had no entry in `scripts/contractSkew/needs-evidence-baseline/`. A release was
postponed. Pull request CI checked the baseline's identities and renewal
evidence, but did not compare the change's calls with the live spec.

## Invariant

A change does not merge with evidence drift that it causes: drift that the
comparison of the change's tree reports and the comparison of its base tree,
with the same live spec, does not. A comparison that did not run is never
reported as a pass.

## Design

- The `type-check` job in `test.yml` runs the monitor's comparison on
  `pull_request` and `merge_group`. The job is already required, so no new check
  name is needed. The job gains `actions: read`.
- The live spec is the artifact of the last successful production release, taken
  as `contract-skew.yml` takes it (SCRUM-1070). No Convex credential.
- When the comparison of the change reports evidence drift, the step adds a `git worktree` of the base under `$RUNNER_TEMP`,
  installs the base's dependencies there, and runs the base's own `cli.mjs` with
  the same arguments and a copy of the same spec (the comparator reads a spec
  only from inside its directory or the OS temp directory). Without drift the
  base is not compared.
- The base installs its own dependencies instead of linking the checkout's
  `node_modules`: pnpm links workspace packages into `node_modules`, so a link
  would give the base the change's `packages/shared` and its dependency
  versions, and drift caused by them would look like drift of the base.
- The base is the first parent of the pull request's merge commit, or
  `merge_group.base_sha`.
- `scripts/contractSkew/prVerdict.mjs` decides from the two exit codes, the two
  reports and the changed files. It compares `causes.evidenceDrift` of the
  reports as multisets of messages. The changed files (renames count as both
  paths) are used only for incomplete coverage.

| Result of the comparison | This check |
| --- | --- |
| A drift message that the base report does not have as often | Fails |
| A drift message that the base report has as often | Warns |
| Drift, and no usable base report (not installed, missing, unreadable, exit 1, 2, 3 or unknown, wrong shape) | Fails: the drift could not be attributed |
| Coverage gap (6), also behind exit 7 or 5 | Fails |
| Incomplete coverage (9) with any reason from the checked-out code (no call sites, unresolved call sites, census gaps or orphans, blind surfaces), or with an unknown reason | Fails |
| Incomplete coverage only from the deployed spec, at a call in a file the change edits | Fails, and names the call |
| Incomplete coverage only from the deployed spec, in files the change does not edit | Warns that those calls were not checked |
| Tooling failure (1), usage error (2), unknown code, unreadable report, empty diff | Fails |
| Calls the deployed backend refuses (7, 5) | Warns. `main` and the release decide |
| No usable live spec (3) | Warns that nothing was checked |
| A deploy starts during the run, or the check for one fails | A failed comparison and coverage that the checked-out code causes still fail. Every other result becomes a warning that nothing was checked |

## Limits

- A deployed validator that the comparison cannot read would otherwise block
  every change, also the change that repairs it. So the report carries
  `coverageReasons`, and only a reason from the deployed spec can warn. The
  repair must not edit the client file of that call, or the check fails it.
  `main` and the release still refuse exit 9.
- A deployed break that cannot be classified (`unclassifiable`) is treated as a
  reason from the deployed spec. It needs a current spec, which this job does
  not supply.
- The `locate` step ends with 0 and "nothing was checked" when the GitHub API
  answers with an error or a request times out (30 seconds each). The download
  step cannot fail the job. Both have `timeout-minutes: 5`. If `locate` reaches
  that limit through many slow but successful requests, the step fails and
  `type-check` is red.
- Exit 3 also covers a crash inside the comparator. It only warns, so a change
  that crashes the detector passes this step. The detector's tests are the guard.
- A drift message names the client file, call site, function, path and kind, and
  the cause, fingerprint and count that were reviewed and that are found now. So
  a change that replaces one difference at a call with another has a new message
  and fails. It also fails when it corrects only part of a wrong entry.
- Where the base's baseline cannot be loaded, that one message hides all other
  drift of the base. A change that leaves the baseline unloadable only warns. A
  change that repairs it gets the hidden drift as new messages, and fails.
- Drift that already exists and that the change moves (another file or call
  site), recounts, or renumbers (`entry #N` of a malformed entry) has a new
  message, and fails that change.
- What the comparator does not record, this check cannot see. An argument that
  goes from `unknown` to `any` has the same cause and fingerprint, so there is no
  drift.
- A base that cannot be installed or compared fails a change that has drift. A
  change that adds a comparator argument which the base does not accept is one
  such case.
- The base comparison runs the base's detector. A change to the detector that
  reports more drift fails this check until the baseline covers it.
- The step checks for a new deploy once, after both comparisons. After a deploy
  during the run, `prVerdict.mjs` withdraws the verdict only when both
  comparisons gave usable reports. A failed comparison stays a failure, and so
  does incomplete coverage that the checked-out code causes.
- A call to a function that is not deployed yet is a proven break (7), not an
  unproven path. Its baseline entry is checked only after the deploy.
- With no usable live spec (no release, expired artifact, deploy in progress),
  drift can still reach `main`, where the monitor finds it.
- The step compares the change with the change's own copy of the detector, like
  the other checks in `test.yml`. Gate review covers edits to it.

## Alternatives

- A new required job: rejected. It adds a check name to branch protection and a
  second dependency install.
- Rendering the current spec, as the monitor does: rejected. It only decides
  whether a deploy would fix a break, which this check does not judge.

## Sources

- [Events that trigger workflows](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows):
  on `pull_request`, `GITHUB_SHA` is the merge commit; `merge_group` sends
  `checks_requested`; a fork's pull request gets a read-only `GITHUB_TOKEN`.
- [Workflow syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax),
  `jobs.<job_id>.permissions`: unlisted permissions are `none`.
- [`actions/download-artifact` v4](https://github.com/actions/download-artifact/blob/v4/README.md):
  another run's artifact needs `run-id` and a `github-token` with
  `actions: read`.
- [`merge_group.checks_requested` webhook schema](https://raw.githubusercontent.com/octokit/webhooks/main/payload-schemas/api.github.com/merge_group/checks_requested.schema.json):
  `base_sha` is the SHA of the merge group's parent commit.
- [`git worktree`](https://git-scm.com/docs/git-worktree): `add --detach` checks
  out a commit in a new working tree without creating a branch.
- [pnpm workspaces](https://pnpm.io/workspaces): workspace dependencies are
  symlinked into `node_modules`.
