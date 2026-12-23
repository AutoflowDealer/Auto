# SCRUM-1234: the required type-check job compares a change's calls with the deployed backend

## Context

On 2026-12-23, pull requests #1102 and #1111 merged with green checks. The
contract-skew monitor then failed on `main` with exit 10: ten new client calls
had no entry in `scripts/contractSkew/needs-evidence-baseline/`. A release was
postponed. Pull request CI checked the baseline's identities and renewal
evidence, but did not compare the change's calls with the live spec.

## Invariant

A change does not merge with evidence drift in a client file or a baseline shard
that it edits. A comparison that did not run is never reported as a pass.

## Design

- The `type-check` job in `test.yml` runs the monitor's comparison on
  `pull_request` and `merge_group`. The job is already required, so no new check
  name is needed. The job gains `actions: read`.
- The live spec is the artifact of the last successful production release, taken
  as `contract-skew.yml` takes it (SCRUM-1070). No Convex credential.
- `scripts/contractSkew/prVerdict.mjs` decides from the exit code, the report,
  and the files the change edits. The report now carries `baseline.details`, the
  drift messages as data.
- The edited files are the diff against the first parent of the pull request's
  merge commit, or against `merge_group.base_sha`. Renames count as both paths.

| Result of the comparison | This check |
| --- | --- |
| A new, stale, or recounted entry whose client file or shard the change edits | Fails |
| A malformed, duplicate, or refused baseline, and the change edits a shard | Fails |
| Coverage gap (6), also behind exit 7 or 5 | Fails |
| Incomplete coverage (9) with any reason from the checked-out code (no call sites, unresolved call sites, census gaps or orphans, blind surfaces), or with an unknown reason | Fails |
| Incomplete coverage only from the deployed spec, at a call in a file the change edits | Fails, and names the call |
| Incomplete coverage only from the deployed spec, in files the change does not edit | Warns that those calls were not checked |
| Tooling failure (1), usage error (2), unknown code, unreadable report, empty diff | Fails |
| Drift that the change does not cause, expired entries, changed contracts | Warns |
| Calls the deployed backend refuses (7, 5) | Warns. `main` and the release decide |
| No usable live spec, or a verdict withdrawn by a deploy (3) | Warns that nothing was checked |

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
- "Contract changed" also covers an entry whose recorded cause no longer matches,
  which a client edit can do. It only warns, so that drift can still reach
  `main`.
- A file that already has drift, caused by someone else, fails the next change
  that edits it.
- A change to a shared type or hook can cause drift in a client file that it
  does not edit. The check only warns, and the drift can reach `main`.
- After a deploy during the run, only a verdict about the spec (0, 5, 6, 7, 9,
  10) is withdrawn. A failed comparator stays a failure.
- A call to a function that is not deployed yet is a proven break (7), not an
  unproven path. Its baseline entry is checked only after the deploy.
- With no usable live spec (no release, expired artifact, deploy in progress),
  drift can still reach `main`, where the monitor finds it.
- The step runs the change's own copy of the detector, like the other checks in
  `test.yml`. Gate review covers edits to it.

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
