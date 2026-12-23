# SCRUM-1207: one approvals feed, one count, one history

Date: 2026-12-23. Status: proposed with the redesigned Approvals page. Read-only.

## Invariant

1. A request of a kind reaches a person only if that person holds the permission the kind's own approve mutation
   requires (the system owner holds all). One function, `openDesk` in `convex/approvalFeed.ts`, decides this for
   the list, the count and the history.
2. The count is the length of the list the person can decide, from the same reads.
3. No figure or free text reaches a person who cannot read it in that kind's live screen. A kept field is absent,
   and `withheld` says so. It is never zero.
4. Nothing here decides a request. Every decision goes through the kind's own mutation, which judges again.

## Kinds

| Kind | Rows | Waiting state | Permission | Own request | Kept without |
| --- | --- | --- | --- | --- | --- |
| Profit below minimum | `profitApprovalRequests` | PENDING | approve:requests | no rule | both profit figures and the manager's note: view:cost_price |
| Deposit to confirm | `depositRequests` | PENDING | confirm:finance_disbursement | no rule | nothing |
| Car added or changed | `vehicleEdits` | PENDING | edit:vehicles | no rule | cost and minimum profit: view:cost_price |
| Car status | `vehicleStatusRequests` | PENDING | edit:vehicles | no rule | nothing |
| Retained credit refund | `retainedCreditRefundRequests` | PENDING | approve:requests | requester waits | nothing |
| Collection change | `collectionApprovalRequests` | PENDING | approve:requests | requester waits | nothing |
| Cash balance | `cashSaleBalanceApprovals` | PENDING | approve:requests, not impersonated | requester or salesperson waits, owner excepted | nothing |
| No costs on a cash deal | `financeApplications` | APPROVED with an unconfirmed declaration | approve:requests, not impersonated | salesperson waits, owner excepted | everything but the deal number: not in the live queue |
| Cash drawer | `cashierReconciliations` | SUBMITTED | approve:requests | cashier waits | the figures and note: view:finance |
| Manual journal | `manualJournalDrafts` | PENDING_APPROVAL | manage:finance, not impersonated, accounting plan | creator waits | nothing |
| Payroll run | `payrollRuns` | DRAFT, NEEDS_REAPPROVAL | manage:payroll | a non-owner paid by the run waits | total and reason: view:payroll |

Who asked and since when is shown for every kind, including the drawer and "no costs", whose live queues show less.

## Reads

Waiting: at most 200 rows, shared evenly between the kinds the person decides and at most 100 for one kind, oldest
first. A kind that was cut is named. "No costs" looks at the newest 100 approved applications, because there is no
index on the declaration, and says when there were more. A kind that fails is named and the rest still answer.

History: newest decision first, by an index on each table's decision time. A row with no decision time is never
listed; `since` is the oldest time on the page. Decisions made at one instant stay on one page, up to one more row
than the page size for each kind.

The count reads the same rows as the list, on every page that shows the badge.

## Not included

- Manual journal reversals (no status index), prepaid and opening-balance corrections (not on the page).
- A salesperson's "my requests" view.
