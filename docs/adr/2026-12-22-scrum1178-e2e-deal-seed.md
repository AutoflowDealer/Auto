# Seed one cash deal and one financed deal on the disposable E2E backend

Status: Proposed. [SCRUM-1178](https://autoflowdealer.atlassian.net/browse/SCRUM-1178)

## Context

`bootstrapE2EOrganization` seeds people, roles, settings and a chart, and no deals. The signed-in Bombadil explorer (SCRUM-1177) and the role audits therefore cannot open a deal workspace, so their money-visibility checks on that screen are never evaluated.

## Decision

Add a separate, opt-in script, `scripts/e2eDealSeed.mjs`. It creates one CASH deal and one FINANCED deal by calling the same public Convex commands the product calls, as the two seeded E2E people, and writes their ids and page addresses to a JSON file. Both pages are sale pages (`/<org>/sales/<sale>/deal`): the financed deal is finalized, and its application page only redirects there. Nothing is added under `convex/` except a test.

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
| Salesperson commission, set by the OWNER | 100 | 250 |
| Net profit on the deal page | 2,400 | 3,750 |
| End state | sale completed, invoice paid | application closed, finance company owes 15,000 |

The two profits differ so that a screen showing one deal's figure on the other is visible.

The QA organization runs manual commissions, and a completed sale with no recorded commission has its net profit withheld (`CommissionsPending`). The seed therefore records one through `sales:setCommissionAmount`. The amounts are not zero, so gross and net differ, and a check that reads the wrong figure or a role that sees a commission it may not see is detectable.

The read-back asserts `managementNetProfit` from `sales:dealCockpit` for the cash deal and `financialSummary.profit` from `dealOverview:financedDealOverview` for the financed deal. The gross margin alone is not accepted.

The cash deal follows the SCRUM-802 ruling: the full price is held as a deposit before completion. The financed deal stops with the finance company's payment outstanding, so the workspace still has a next step.

### Authentication

Genuine Clerk session tokens for the two test-mode people, through the existing `mintConvexToken`, as the accounting rehearsal does. Convex also supports an admin key acting as an identity. That was rejected: it would exercise a path no user has, and the rehearsal already established the token route.

### Target

All of these must hold before the first write:

1. The process runs in GitHub Actions.
2. `assertRehearsalEnv` resolves to local mode; a cloud preview is refused.
3. `e2eBootstrap:assertE2EBootstrap` confirms the preview marker, deployment class, recorded URL and both seats, and the organization it returns is the one both people belong to.

The third is the real protection. The first is only an environment variable that stops an accidental local run. Both are needed because the loopback address alone does not prove a disposable backend: the self-hosted production backend is published on the same address and port on its own host.

### Repeat and partial runs

The seed runs once per fresh backend. It refuses if the organization already holds a customer, vehicle, sale, application or journal entry. A failure part-way exits non-zero, writes no output file, and is not resumed or cleaned up, because the backend is discarded with the job. It retries only the product's own rate-limit refusal, which happens before the handler writes.

It opens the current UTC month if no accounting period is open, and fails if the month changes while it runs.

Because the job logs are public, a failure prints only the seed's own messages: the stage, the command path and any HTTP status or exit code for a Clerk, bootstrap assertion or product command failure, the fixed label of the check for a read-back mismatch (no value, expected or actual, because the actual one is whatever the backend returned), and `unexpected error` for anything else. An environment failure names the missing variables, never their values. An identity lookup failure names the seat. The HTTP status comes from the response, not from text the server sent. An unexpected currency is not printed.

## Consequences

- `bootstrapE2EOrganization` is unchanged. Workflows that do not opt in, including the accounting rehearsal that needs an empty ledger, see no difference.
- The script must not run on a backend the accounting rehearsal will use.
- The signed-in explorer workflow and the role audit (`pilot-role-audit.yml`) call it and read the output file. The role audit opens both deal pages for every role, locale and viewport (`playwright/role-audit/deal-pages.spec.ts`). The candidate role audit in `browser-attack-swarm.yml` does not seed, and its results say the deal cells are not part of that run.
- Cash on hand ends below zero (21,000 paid out, 12,500 received), as it does in the accounting rehearsal. A later check that treats negative cash as a defect must allow for this.
- No production function, schema, permission or deploy step changes.

## Verification

- A Convex harness test runs the real script sequence through the real public handlers on a bootstrapped organization, first without the commission step to show the withheld profit, then in full. It compares journals, trial balance, receivables and both deal pages with literals written in the test.
- Negative tests cover target refusal, a non-empty organization, a read-back that disagrees, and one person attempting both sides of the approval.
- A role baseline reads both deal page queries as every default role template. OWNER, ACCOUNTANT and SENIOR_ACCOUNTANT, which hold `VIEW_FINANCE`, receive both profits and the cost basis. MANAGER receives the cost basis and no profit. SALES receives neither. RECEPTION is refused both queries. A role template with no stated expectation fails the test.
- The harness is not a Convex platform run. Real-backend proof comes from the first workflow run that calls the script. Until then it is unproven there.
