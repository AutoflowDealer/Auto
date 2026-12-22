# SCRUM-1070: the contract-skew monitor checks the self-hosted backend

## Invariant

The monitor's verdict is about the backend that serves users. Without authoritative
evidence for that backend it reports UNAVAILABLE and fails. It never falls back to
Convex Cloud, to source, or to a pass.

## Design

- `deploy-production.yml`, after the rollout, reads `convex function-spec` back from
  the live self-hosted backend with the key the job already holds, and uploads
  `production-function-spec-<run id>-<attempt>`: spec, commit, instance, run id,
  attempt, capture time, entry count and a SHA-256 of the key-sorted spec.
- `contract-skew.yml` takes that artifact from the latest successful attempt of a
  `workflow_dispatch` run on `main` whose head repository is this one. That filter
  matters: the repository is public, and a fork's pull request from its own `main`
  is listed with the same branch name. The monitor holds no Convex credential and no
  environment.
- UNAVAILABLE when: no artifact or expired; instance, commit, run id or attempt
  differ; captured outside the attempt; entry count or digest differ; the download
  step did not succeed; malformed spec; any deploy run is not completed; a later
  run reached the deploy step without succeeding; or the locator's answer changed
  between the start and the end of the comparison.
- The read-back and upload are `continue-on-error`, limited to 3 minutes each, and
  the job limit grew from 90 to 100 minutes so their cancellation grace cannot cross
  it. A failed or stalled step is annotated and does not change the job's result.
  Accepted: after the rollout they can hold the `deploy-production` concurrency slot
  about 6 minutes longer at most. A runner loss or a manual cancel during them still
  marks the run not successful.
- An active run's jobs change while they are being read, so it is refused without
  reading them; releases take about 6 minutes. Jobs are read only for completed runs.
  The locator's last request re-reads the run list and refuses if a run is active or
  the chosen run or any newer one (id, attempt, conclusion) differs.
- A withdrawn verdict is replaced by UNAVAILABLE in the report and left out of the log.
- The capture logs only a fixed category and exit codes.

The artifact carries function identifiers, types, visibility, argument validators
(including literal values), HTTP routes, the backend origin and instance name, and
the release commit and time. No return validators (the comparison does not read
them), data or environment variables. Artifacts of a public repository are
downloadable by any signed-in GitHub user. The validators themselves are not treated
as secret: they are already public in this repository's source.

## Alternatives

- A self-hosted read key in GitHub secrets: rejected. A self-hosted backend has one
  admin key with full power, so an hourly job would hold production control.
- A release asset (no expiry): rejected. It needs `contents: write` in the deploy job.

## Limits

- A change made outside this workflow after the release (manual `convex deploy` on
  the PC, restored backup) is invisible. No unauthenticated endpoint lists functions,
  so no check is added.
- Artifacts live 90 days at most (public repository). A longer gap between releases
  turns the monitor UNAVAILABLE until the next release.
- The instance name is self-declared: a targeting check, not authentication.
- The count and digest detect an incomplete or altered transfer, not a forger who
  can write the artifact. Provenance rests on the run filter.
- Two false refusals, both failing closed until the next release: a deploy queued
  before an earlier one failed is still refused after it succeeds; and a dispatch
  whose input SHA differs from the run's `head_sha` (main moved in between) is refused.
- A run that starts after the last request is inherently unseen: the verdict
  describes the backend as it was at the time of the recheck.
- While any deploy run is active, including one awaiting approval, and before the
  first release with this change, the monitor is UNAVAILABLE.

## Sources

- GitHub Docs, "Store and share data with workflow artifacts" and the
  `actions/download-artifact` README: cross-run download needs a run id and `actions: read`.
- GitHub Docs, artifact and log retention: public repositories, 1 to 90 days.
- `actions/upload-artifact` v4 README: immutable per run, `overwrite`, `retention-days`.
- Convex CLI reference `function-spec`; convex-backend `system-udfs/convex/_system/cli/modules.ts`
  (`apiSpec`) and convex 1.42.1 `cli/lib/functionSpec.ts`.
- convex-backend `self-hosted/README.md`: one admin key.
