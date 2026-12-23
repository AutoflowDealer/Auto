# The server decides the deal page's next step (SCRUM-1206)

Status: accepted, 2026-12-22. Part of the deal page redesign (SCRUM-1200). Revised after an independent design review.

## Context

The browser decides what to do next on a deal. `dealEarlyWorkflow.ts`, `financedDealWorkflow.ts` and
`dealClosingWorkflow.ts` hold the order of the steps and restate the conditions of the commands. The restatements have
drifted: the screen offers handover while the server would refuse it for a waiting deposit request, an incomplete first
payment, an unapproved cash balance or an excess the close cannot post.

`dealUnwind.unwindStatus` already avoids this for one flow: its flags run the command's own refusal helpers as a dry
run. The working part is that the screen and the command share one check. Its evidence fields, step names and
permissions belong to unwinding and are not copied.

## Decision

Invariant: the deal page offers a step only when the command behind it, asked by the same person, would accept it given
the deal's recorded state and that person's permissions. When a check cannot be answered, the page says so and offers
nothing as ready.

What the person types in the dialog (dates, amounts, a bank account) is outside the invariant. The command judges it.

### One stage authority

`deriveDealStages` stays the only place that decides where a deal is. The deals list uses it too. The new query reads it
through `readCockpitWorkflow` and never derives a stage of its own. The four steps on the page are a fixed grouping of
its stages. "Finished" means that no stage is outstanding, not that the status is `CLOSED`. A sale cancelled from the
sales side is stopped, as it is there.

On a cash deal the rail has no approval stage, so the query reads the recorded status for it.

### One check per command

The refusals a command makes from recorded state move into an ordered generator beside it. Each entry has a code and the
exact error thrown today. The command takes the first entry and throws it. The query reads the entries. A check that
only makes sense after an earlier one has passed is not run when that one refused, so no blocker is reported from
evidence that was never valid.

Handover has two groups, because the check of the figures the person had on screen sits between them:

1. status, already handed over, dealer figures, currency
2. waiting deposit request, first payment, cash balance, approval excess

Group 2 runs only when group 1 is clear. The excess is judged only when the first payment is not refused.

Closing readiness is not the whole close. `finalizeDeal` also refuses on the supplier route, a waiting deposit request,
the expected payment, the live cheque, the quote, the papers and cost access. The close therefore gets its own generator
from `finalizeDeal`, which calls the readiness evaluator as one of its entries.

The close's first group (`closeRefusals.ts`) is its own workflow: approval, deal mode, deposit request, handover,
expected payment, registered cheque and dealer figures; a deal that is not approved gets that entry only. An
`UNAVAILABLE` shortfall is recorded state the person can fix, so it is listed, as at handover. The later groups follow.

The second group covers the closing inputs, supplier route, quote and documents, redacted per entry. A list stops at a
quote that is not the application's, and a missing quote is thrown.

The third group covers the closing plan, the unpaid forward, the recognition date and the period of a refund or
forfeiture. `resolveFinancedSalePlan` throws the same kind of error for an unmet condition and for some evidence it
cannot read; the command shows both to the person, so both are listed, under the readiness code where there is one and
`CLOSING_PLAN_REFUSED` otherwise. A plain error is thrown. Nothing further is judged without a plan.

### The close answer

The close is the step once the handover and the expected payment are recorded on an approved, active deal. It comes
before the papers: a paper still outstanding then is the close's blocker (`DOCUMENTS_OUTSTANDING`, waiting on
`CUSTOMER`), because the close command is what refuses it, and `COMPLETE_PAPERS` is offered beside it to a person who can
move that paper. A waiting deposit request waits on `APPROVER` with the time it was asked for, and every other blocker on
`ACCOUNTING`. Someone without the
command's permission, or without cost access on a sourced car, gets one fixed wait. Otherwise the three lists run in the
command's order, each only when the one before it is clear, with no deposit treatment, because the page sends none. The
command reports the first refusal of a list and the query shows the whole list, so one visit is enough to fix them all.
That is on purpose and discloses nothing new: each entry is what the command tells this same person once the ones before
it are fixed, redacted for them. A cash
deal holding more deposit than it bills gets `DEPOSIT_TREATMENT_REQUIRED`. Unlike the handover, the close's blockers
(`closeBlockers`) carry the command's own text, which can name the supplier or a document; it is redacted for the person
as the command redacts it.

`completeSale` makes these refusals itself, so the page offers the close and shows the command's error if one comes:

- the car is gone, sold, archived, awaiting inspection or repair, or committed or claimed by another deal
- the customer, salesperson or supplier record is incomplete, or the sale and the application disagree
- the minimum-profit approval, or a cash balance approval that no longer matches
- a financed direct sale's supplier amount, concession basis or currency
- a held deposit that cannot be resolved without a stated treatment on a sourced car, or is shared between cars
- the supplier-cost check, or a customer balance or cash invoice left unpaid

A status change has three groups, because the permission checks sit between them: the transition itself, the rejection,
and the approval. The rule on approving one's own deal belongs to the approval group, since it depends on the person and
the recorded deal, not only on a permission.

### What the query returns

- `mode`: `ACTIVE`, `STOPPED`, `UNWINDING`, `FINISHED`
- `journey`: the four steps and their states
- `now`: one shape per `kind`, so an impossible combination does not type-check.
  - `DO`: `action` (`SEND`, `START_REVIEW`, `APPROVE`, `COMPLETE_PAPERS`, `HAND_OVER` or `CLOSE`), and
    `waitingOn: FINANCE_COMPANY` where the finance company decides and this person may record its answer.
  - `WAIT`: `action`, `waitingOn` and `since`. `since` is when the thing waited for was asked for, today a pending deposit
    request or a pending cash balance approval. Otherwise it is null.
  - `UNKNOWN`: `action`.
  - `NOT_COVERED`: nothing else.
- `blockers`: codes, for approval and handover. Always empty for the close.
- `closeBlockers`: present for the close only. Each has the code, the command's own message and, where the person may
  read them, its params.
- `also`: other actions this person can take now: `REJECT` and `COMPLETE_PAPERS`. A refused one is left out without a
  reason, and so is one whose evidence cannot be read, because the step beside it was read and stands.

`DONE` and `reason` (why this step, such as a returned cheque) are added when something returns them. `NOT_COVERED`
means the current page still answers for this situation. It is never shown as finished.

The rejection list includes a car whose commitment is unclear (more than one open commitment root).
A pending cash balance approval counts as waiting only while it can still be approved.

The query returns no amount, name, reference or free text, except in the close's blockers (below).

Before approval the recorded status decides the step: `DRAFT` is `SEND`, `PENDING_DOCS` is `START_REVIEW`,
`UNDER_REVIEW` is `APPROVE`. On a financed deal the rail must also show the application or the credit decision as the
live stage. Otherwise the answer is `NOT_COVERED`. Without the permission the wait is `SALES`, `REVIEWER`, and for the
approval `FINANCE_COMPANY` on a financed deal or `APPROVER` on a cash deal.

Moving a deal from review back to documents is not offered. No screen offers it today, and its permission is an open
question.

### The required papers

`COMPLETE_PAPERS` is offered only when a document command would accept this person on a required paper still
outstanding: one that applies to the deal and is neither verified nor waived, a rule with no row included. The approval
check and the query share that list.

- A missing or rejected paper takes `create:finance_application` or `verify:finance_documents`; an uploaded one only the
  second. A new file on an uploaded paper moves it nowhere, so it is not counted. A rule with no row also needs the
  deal's quote.
- Before approval it joins `also` and `now` does not change. On an approved deal whose live stage is the papers it is
  `now`, unless the close is the step (above), where it joins `also`.
- A person who holds a papers permission and cannot move one is told `DOCUMENT_VERIFIER` when every outstanding paper is
  uploaded, otherwise `CUSTOMER`. Anyone else is told `CUSTOMER`, and nothing is evaluated for them.
- Without the deal's own quote the lender's papers cannot be known: a paper this person can move is still `DO`,
  otherwise the answer is `UNKNOWN`.
- A cash deal owes no papers. A stopped deal and a closed one are not offered them.

## Who may do what

Reading needs `view:sales` and ownership by the caller's organisation, as the deal page does today. In this query a
refusal code is shown only to someone who holds the command's permission, because the command already tells them the
same code when they try it. Anyone else gets one fixed wait, and no refusal is evaluated for them, because a partial
list of only the codes they may read elsewhere would let the hidden refusals be inferred.

That wait names the kind of work, not a role name, because roles are customisable. The rules on the deal's own
salesperson, on the second person and on impersonated sessions come from each command.

## Time and limits

A cash balance approval can expire at the end of a day. A query does not rerun because time passed, so the page passes
the current day as an argument and the answer is recomputed when it changes. The server uses its own clock for the
judgement. Recorded times are returned, not "days ago".

Each section catches any error, not only a `ConvexError`, logs it and becomes `UNKNOWN`, because offering nothing is
the safe answer. Evidence is read only for the step the deal has reached. `UNKNOWN` is shown only to a person who may
perform the step's command. For handover that is a person who may hand over.

## Limits of the query today

- The day the page passes must be the organisation's day, with a refresh just after its midnight. Settle this before
  delivery step 6.
- A failure to read the stages themselves fails the query, as `dealCockpit` does. The page's error boundary handles it.
- Paperwork required after approval keeps the deal on the papers step, so the query answers `COMPLETE_PAPERS` and does
  not offer the handover, although that command would accept.
- On an approved deal whose live stage comes before the papers, they are not offered although the commands accept them.
- The document commands do not refuse a rejected deal. It is stopped, so the query offers it nothing.
- When the cash terms cannot be worked out on a cash deal, or on a deal whose mode is unknown, the handover command still
  accepts it. The query answers `UNKNOWN`, which is stricter than the command, until the command's check covers it
  (SCRUM-1214).

## Delivery, one PR each

1. Handover generator, no change in behaviour.
2. The query and its contract, answering the handover step for financed and cash deals. Everything else returns
   `NOT_COVERED`.
3. The agreement steps, from sending the application to the approved amount.
4. Close generator and the closing step.
5. Collection, stopped deals with money held, reversal and corrections.
6. The new page, once 1 to 5 are deployed.

The current page keeps its own rules until step 6. Old sales without an application keep their own page. Employee
custody is not offered as an action. A deal with open custody still reports the blocker the command raises.

## Changes to the approved screens

- "Sent to accounting" is not something the system records. The screen shows the wait for the accountant without a send
  button.
- If the customer's payment was sent on to the finance company, getting it back is its own reversal step and comes first
  (`recordDealUnwindForwardReturn`). The end of a reversal is one command (`finishDealUnwind`), so returning the
  finance company's money, taking the car back and settling the customer's payment is one step.
- "Money must be returned before this correction" is the command's answer in the dialog, not a state of the deal.

## How it is proven

For each action, fixture and actor: the query offers the action if and only if the command accepts it, and a named
blocker equals the code of the command's refusal. Actors are a permitted person, one without the permission, the deal's
own salesperson and another organisation. An unexplained `UNKNOWN` fails the test. Legacy rows are inserted directly. A
caller with only `view:sales` gets an identical answer when only finance facts differ. Two controls must fail the suite:
dropping one check from the query's side, and always withholding the action.
