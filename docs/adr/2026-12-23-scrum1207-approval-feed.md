# SCRUM-1207: one approvals feed and one count

Date: 2026-12-23. Status: proposed with the redesigned Approvals page. Read-only. The history of past decisions is a
later change with its own cursor and outcome design.

## Invariant

1. A request of a kind reaches a person only if that person holds the permission the kind's own approve mutation
   requires (the system owner holds all). One function, `openDesk` in `convex/approvalFeed.ts`, decides this for
   both the list and the count.
2. The count is the number of listed requests the person can answer, from the same rows. It includes those that can
   only be refused right now (`approvalBlocked`).
3. A request whose mutation would take neither answer from anyone is not listed.
4. No figure or free text reaches a person who cannot read it in that kind's live screen. A kept field is absent,
   and `withheld` says so. It is never zero.
5. A requester is named only with an active membership in the dealership, never by email. A customer, car or application id
   comes only from a row checked to be the dealership's own.
6. Nothing here decides a request. Every decision goes through the kind's own mutation, which judges again.

## Kinds

| Kind | Rows | Waiting state | Permission | Waits for someone else | Kept without |
| --- | --- | --- | --- | --- | --- |
| Profit below minimum | `profitApprovalRequests` | PENDING | approve:requests | no rule | both profit figures: view:cost_price |
| Deposit to confirm | `depositRequests` | PENDING | confirm:finance_disbursement | no rule | nothing |
| Car added or changed | `vehicleEdits` | PENDING | edit:vehicles | no rule | cost and minimum profit: view:cost_price |
| Car status | `vehicleStatusRequests` | PENDING | edit:vehicles | no rule | nothing |
| Retained credit refund | `retainedCreditRefundRequests` | PENDING | approve:requests | requester | nothing |
| Collection change | `collectionApprovalRequests` | PENDING, receivable is the dealership's | approve:requests | requester | nothing |
| Cash balance | `cashSaleBalanceApprovals` | PENDING, application is the dealership's | approve:requests, not impersonated | requester or salesperson, owner excepted | nothing |
| No costs on a cash deal | `financeApplications` | APPROVED, declared, not confirmed, and `requireNoCosts` passes | approve:requests, not impersonated | salesperson (owner excepted), or an own deal he holds custody on; a custodian of another's deal is not asked | everything but the deal number and the declaration version |
| Cash drawer | `cashierReconciliations` | SUBMITTED | approve:requests | cashier | the figures and note: view:finance |
| Manual journal | `manualJournalDrafts` | PENDING_APPROVAL | manage:finance, not impersonated, accounting plan | creator | amount and currency when the draft has no valid saved currency |
| Payroll run | `payrollRuns` | DRAFT, NEEDS_REAPPROVAL | manage:payroll | a non-owner paid by the run | reason: view:payroll |

A payroll run is listed without a total for everyone. Approval works the pay out again, so the stored total can differ
from what approving records. A car edit is marked `approvalBlocked` when it changes who owns the car, which approval
refuses, and when its two costs disagree. Only a person who may see costs is told about the second.

Who asked and since when is shown for every kind, including the drawer and "no costs", whose live queues show less.

## Reads

At most 200 request rows are shared evenly between the kinds the person decides, at most 100 for one kind, oldest
first, plus one row per kind to see whether it was cut. A cut kind is named. A kind that fails is named and the rest
still answer.

`waitingCount` loads no names, cars or customers. For an owner (11 kinds, 18 rows each) its worst case is about:

- 190 rows of the kinds, plus 18 more payroll rows for the second state;
- one application for each cash balance (19) and one receivable for each collection change (19);
- for a non-owner, one indexed lookup per payroll run (that person's payslip in that run);
- "no costs": up to 101 declared applications, and for each of 100 its quote, vehicle, custody records (at most 101)
  and live cost lines (at most 501). A deal normally has a handful of these. The bound is far above that and would
  exceed a query's read limit only if most declared deals carried hundreds of cost lines.

## Not included

- Cash drawer sessions waiting for `cashDrawer.approveVariance`.
- Manual journal reversals (no status index), prepaid and opening-balance corrections.
- A person's own cash-balance request shows as waiting for someone else, although the asker may still refuse it.
- No continuation past the cap.
- A salesperson's "my requests" view, and the history of past decisions.
