# SCRUM-1207: one approvals feed and one count

Date: 2026-12-23. Status: proposed with the redesigned Approvals page. Read-only. Amended 2026-12-24
with the history of decided requests (last section).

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
- A salesperson's "my requests" view.

## Amendment 2026-12-24: decided requests

`approvalFeed.decided` lists past decisions, newest first. It only reads. A name in *italics* below is a test in
`convex/approvalFeed.decided.test.ts`, unless another file is given; `%s` in a name stands for a kind.

### Invariant

1. `openDesk` decides who sees a kind here too: whoever may decide a kind now may read its past decisions, and nobody
   else (*%s: a role without that permission does not see it*; *an impersonated session is not shown what it may not
   decide; no accounting plan hides manual entries*; *another dealership's rows never appear, and its members are
   refused*). What a kind keeps from a person while it waits stays kept after the decision, and `withheld` says so
   (*%s: the holder of its deciding permission sees the answer, without what waiting keeps*).
2. A row is listed only if somebody answered a request (*waiting rows are not listed*; *%s closed without an answer
   (%o) is not listed*). It carries the time of the answer, the answer, and the name of the person who gave it (rule 5
   above). Not listed: a withdrawn deposit, and a car that a person with the permission saved directly (*a direct car
   save is not listed; a request someone answered himself later is*). A direct save is a `vehicleEdits` row whose
   requester is its resolver and whose two times are equal, because one mutation writes both.
3. The answer shown is the answer given, not what happened to the request later. A cash balance or a refund that was
   approved and then used, replaced or cancelled is shown as approved (*%s moved on to %o is still shown as approved*).
   One cancelled before any answer has no decision time and is not listed.
4. Nothing on a decided row says it can still be decided: `approvalBlocked` and `declarationVersion` are not returned
   (*nothing on any decided row says it can still be decided*).
5. Pages lose no decision of the kinds that were read (*walking the pages gives every decision once, newest first*). A
   kind whose read fails is named in `unreadKinds`. That list belongs to its page: the cursor moves past the failed
   kind, and only the same page asked again can list what it lacks (*the cursor passes an unread kind; the same page
   asked again lists its decision*).

### Kinds

| Kind | Time of the answer | Refused when | Answered by | Note of the decider |
| --- | --- | --- | --- | --- |
| Profit below minimum | `respondedAt` | REJECTED | `approvedBy` | `notes` |
| Deposit to confirm | `resolvedAt`, not WITHDRAWN | REJECTED | `resolvedBy` | `resolutionReason` |
| Car added or changed | `resolvedAt`, not a direct save | REJECTED | `resolvedBy` | none stored |
| Car status | `resolvedAt` | REJECTED | `resolvedBy` | none stored |
| Retained credit refund | `decidedAt` | REJECTED | `decidedBy` | `decisionNotes` |
| Collection change | `decidedAt` | REJECTED | `decidedBy` | `decisionNotes` |
| Cash balance | `decidedAt` | REJECTED | `decidedBy` | `decisionNotes` |
| No costs on a cash deal | `cashNoCostCloseout.confirmation.at` | never, there is only a confirmation | `confirmation.by` | none stored |
| Cash drawer | `reviewedAt` | REJECTED | `reviewedBy` | none stored apart |
| Manual journal | `decidedAt` | REJECTED | `reviewedBy` | `rejectionReason` |
| Payroll run | `approvedAt` | never, a draft is cancelled and not refused | `approvedBy` | none stored |

- **Never refused.** For no costs and payroll, `answer` returns `refused: false` whatever the row holds (`noCosts` in
  `convex/utils/approvalKindsSales.ts`, `payroll` in `convex/utils/approvalKindsMoney.ts`). A cancelled payroll draft is
  not listed (*%s closed without an answer (%o) is not listed*).
- **Car cost.** The history shows the cost the request asked for, from the request itself (the tests under *the car cost
  the request asked for*), with one exception. The waiting list compares the
  request with the car as it is now, which after the decision would hide or change the figure. A request without a source
  type is read from its own figures, not from the car: an update that carries `sourceCost` is consignment, and anything
  else is owned.
  The exception is a request for a new car that came without an ownership decision, where the approver sets the ownership
  while approving. `vehicleEdits.resolve` then replaces the ownership fields on the request, the cost among them. The
  history shows the approver's figure, and the figure that was asked is no longer stored. The query does not mark such a
  row, so a screen must name the figure in a way that is true in both cases, such as "Cost on the request when it was
  decided" (*the cost of a decided car is named so that it is true whoever set it*,
  `components/approvals/DecidedRequests.test.tsx`).
- **Cash drawer.** The row holds one note. The reviewer's note replaces the cashier's, and the row does not say whose it
  is. It is returned as `reason` with view:finance, as today, and a screen must not name its author
  (*the note of a cash count is not given to anybody*, `components/approvals/DecidedRequests.test.tsx`).
- **Payroll.** A decided run shows the net total frozen at approval (`approvedNetMinor`) to a person with view:payroll,
  who can read it on the payroll page. Without that permission: `withheld`. An older run without a frozen total shows
  none. A run that needs approval again keeps its last approval in the history and also waits. A second approval replaces
  the first one's time, person and total on the run, so only the last approval of a run is in the history
  (*a payroll run approved again is listed once, with its last approval*).
- **No costs.** A new declaration replaces the old one with its confirmation, so only the last confirmation of a deal is
  in the history. A confirmation that a later cost invalidated was still given, and stays.
- **Collection change and cash balance.** A decided row stays listed when its receivable or application is gone.
  The application id is given only after the application was checked to be the dealership's own.

### Pages

The cursor is a time. Each kind has an index on organisation and time of the answer, and reads newest first from
`before`. A kind stops when it has enough answers, or after 200 rows (direct car saves are read and passed over).
Withdrawn deposits are passed over too and count towards the same 200 rows. It
always finishes the instant it is in, so decisions of one instant are never split (*newest first; equal times stay on one
page, in kind then id order*; *more than 200 direct car saves at one instant do not hide a decision of that instant*). A
page reaches back only as far as
every kind that stopped early has read. `olderThan` is the cursor of the next page, or null when nothing older is left.
A page can be empty and still have an `olderThan` (*more than 200 direct car saves in front of a real decision lose
nothing*).

Finishing the instant is acceptable because the time is the server's and one deciding mutation writes one row of a kind,
so an instant holds few rows.

On the screen a new decision moves the end of the page that holds it. The screen reads one more page for the gap this
leaves, and the older pages keep their cursor; they are asked once more, because the list of questions is keyed by
place. What was on the screen stays until every page of the new list has
answered (*a new answer takes nothing away*, `components/approvals/useDecidedPages.test.tsx`), and the new list reaches
at least as far back (*new answers over %s reach as far back as before*). Until then a line above the list says that
decisions are updating. A partial history cannot reliably distinguish a newly decided item from one recovered after a retry.
Pages can overlap. A decision stands once, on the last page that starts after it and could be read, so the whole list is
newest first even where a page does not know its end (*a gap that lacks a kind which the older page has*, *a page that
does not know where it ends*). A page that cannot be read says so in its place and can be asked again (*a gap that
cannot be read is said in its place*). An answer the person gave in this visit stays above the list until the history
has the same request with the same or a later `askedAt`: a deal whose costs were declared again keeps its id, and both
times are the server's (*a new confirmation of a deal stays until the history shows it*,
`components/approvals/DecidedRequests.test.tsx`).

A page has 20 decisions by default and at most 30, plus the rest of its last instant. For an owner (11 kinds) the worst
usual cost is about 340 rows of the kinds, up to 200 more for the car edits and as many for the deposits, and for each listed decision its car, its
customer, its application and two names.
