# Seed one cash deal and one financed deal on the disposable E2E backend

Status: Proposed. [SCRUM-1178](https://autoflowdealer.atlassian.net/browse/SCRUM-1178)

## Context

`bootstrapE2EOrganization` seeds people, roles, settings and a chart, and no deals. The signed-in Bombadil explorer (SCRUM-1177) and the role audits therefore cannot open a deal workspace, so their money-visibility checks on that screen are never evaluated.

## Decision

Add a separate, opt-in script, `scripts/e2eDealSeed.mjs`. It creates one CASH deal and one FINANCED deal by calling the same public Convex commands the product calls, as the two seeded E2E people, and writes their ids to a JSON file. Nothing is added under `convex/` except a test.

**Invariant.** Every economic row of a seeded deal is written by a public product command, run as an authenticated member with that command's own permission, separation-of-duties, idempotency and posting rules. The seed reports success only after the public accounting and deal queries return the literal expected figures. It can run only against the disposable runner-local backend.

**Role policy.** The primary seat (OWNER) prepares both deals. The approver seat (MANAGER, before any role reset) gives the financed approvals. No permission is added, widened or bypassed. The seed must run before the approver seat is moved to the role under audit.

### Figures (JOD, three decimals)

| | Cash | Financed |
|---|---|---|
| Purchase price, paid in cash | 10,000 | 11,000 |
| Sale price / approved purchase amount | 12,500 | 15,000 |
| Customer money | 12,500 deposit, applied | none |
| Dealer contribution, fees | none | none (zero fee reconciled) |
| Gross profit | 2,500 | 4,000 |
| End state | sale completed, invoice paid | application closed, finance company owes 15,000 |

The two profits differ so that a screen showing one deal's figure on the other is visible. The cash deal follows the SCRUM-802 ruling: the full price is held as a deposit before completion. The financed deal stops with the finance company's payment outstanding, so the workspace still has a next step.

### Authentication

Genuine Clerk session tokens for the two test-mode people, through the existing `mintConvexToken`, as the accounting rehearsal does. Convex also supports an admin key acting as an identity. That was rejected: it would exercise a path no user has, and the rehearsal already established the token route.

### Target

All of these must hold before the first write:

1. The process runs in GitHub Actions.
2. `assertRehearsalEnv` resolves to local mode; a cloud preview is refused.
3. `e2eBootstrap:assertE2EBootstrap` confirms the preview marker, deployment class, recorded URL and both seats.

The first and third matter because the loopback address alone does not prove a disposable backend: the self-hosted production backend is published on the same address and port on its own host.

### Repeat and partial runs

The seed runs once per fresh backend. It refuses if the organization already holds a vehicle, sale, application or journal entry. A failure part-way exits non-zero, writes no output file, and is not resumed or cleaned up, because the backend is discarded with the job. It retries only the product's own rate-limit refusal, which happens before the handler writes.

It opens the current UTC month if no accounting period is open, and fails if the month changes while it runs.

## Consequences

- `bootstrapE2EOrganization` is unchanged. Workflows that do not opt in, including the accounting rehearsal that needs an empty ledger, see no difference.
- The script must not run on a backend the accounting rehearsal will use.
- The explorer and role-audit workflows need a later change to call it and to read the output file.
- No production function, schema, permission or deploy step changes.

## Verification

- A Convex harness test runs the real script sequence through the real public handlers on a bootstrapped organization, and compares journals, trial balance, receivables and both deal pages with literals written in the test.
- Negative tests cover target refusal, a non-empty organization, a read-back that disagrees, and one person attempting both sides of the approval.
- The harness is not a Convex platform run. Real-backend proof comes from the first workflow run that calls the script. Until then it is unproven there.
