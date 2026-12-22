# SCRUM-1070: the contract-skew monitor checks the self-hosted backend

## Invariant

The monitor's verdict is about the backend that serves users. Without authoritative
evidence for that backend it reports UNAVAILABLE and fails. It never falls back to
Convex Cloud, to source, or to a pass.

## Design

- `deploy-production.yml`, after the rollout, reads `convex function-spec` back from
  the live self-hosted backend with the key the job already holds, and uploads
  `production-function-spec` (spec, commit, instance, run id, timestamp).
- `contract-skew.yml` takes that artifact from the latest successful deploy on `main`.
  It holds no Convex credential and no environment.
- UNAVAILABLE when: no artifact or expired; instance, commit or run id differ;
  malformed spec; or a later or still-running deploy reached the deploy step
  without succeeding.
- The read-back and upload are `continue-on-error` with an error annotation, so they
  cannot turn a completed deploy red and invite a repeat deploy.

`function-spec` carries function identifiers, types, visibility, argument and return
validators, HTTP routes and the backend URL. No data or environment variables. The
writer copies only those fields, because artifacts of a public repository are
downloadable by any signed-in GitHub user.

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
- A run during a deploy, and every run before the first release with this change,
  is UNAVAILABLE.

## Sources

- GitHub Docs, "Store and share data with workflow artifacts" and the
  `actions/download-artifact` README: cross-run download needs a run id and `actions: read`.
- GitHub Docs, artifact and log retention: public repositories, 1 to 90 days.
- `actions/upload-artifact` v4 README: immutable per run, `overwrite`, `retention-days`.
- Convex CLI reference `function-spec`; convex-backend `system-udfs/convex/_system/cli/modules.ts`
  (`apiSpec`) and convex 1.42.1 `cli/lib/functionSpec.ts`.
- convex-backend `self-hosted/README.md`: one admin key.
