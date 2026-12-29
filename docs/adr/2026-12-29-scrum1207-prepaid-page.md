# SCRUM-1207: the page of costs paid in advance

Status: accepted, 2026-12-29. Screens only: no server function, schema or permission changes.
Risk: HIGH, because the page starts commands that post expenses, refunds and write-offs.

## Problem

`/accounting/prepaid` was a table of seven columns under a reconciliation card. It did not say whether a month's share
was missing, had failed or waited for a decision, nor who had to act. A person had to read a badge on every row.

## Invariants

1. The page reports what the server holds, and sends each command that existed before with the same arguments.
2. A month that was counted is not proof that it entered the books. The two are said apart, from two server figures.
3. An amount is in whole minor units of its cost's own currency. Sums are exact, and currencies are never added.
4. A total names what it leaves out. A read that is loading or failed is never zero, "none" or "nothing is needed".
5. A lost answer does not record a correction twice: its retry identity stays until the server has answered.
6. A window checks the newest row when its button is pressed. If the row has moved, nothing is sent and it says so.

## Who sees what

| Person | Sees |
|---|---|
| `view:finance` | Every cost, its months and amounts, failures, corrections, and the comparison with the books |
| The above and `manage:finance` | Count now, try again, send again, correct, and the corrections that wait for approval |
| The same, on their own request | "Take it back", and a line that somebody else approves it |
| The owner | A write-off is recorded at once. Anyone else's goes for approval, and the window says so before |

The server decides every action again. The page only leaves out buttons that cannot apply.

## Decisions

- **The top sentence takes the first that is true**: something failed, a correction waits, a share is missing, or what is
  still to be counted. The others follow as lines in the same panel, so none is hidden.
- **Whose turn it is** stands over it: the reader's when they can act, the accountant's for someone who only looks, and
  somebody else's when every waiting correction is the reader's own.
- **"Nothing is needed now"** is said only to someone for whom the costs, the waiting corrections and the comparison were
  all read, with nothing unavailable, on its way or different from the books.
- **A share that is on its way to the books** is a line, not a headline: nobody has to act yet. Its row can send it again.
- **The missing amount is what the server says is due less what it counted.** The month is not named, because the server
  names months only for a failure.
- **"Count now" is offered when a share is due.** With nothing due the same command is a quiet "Check for months that
  are due". It stays because the server works out what is due in a cached read, which can be behind when a month begins:
  a monthly run that stops at a cost can leave no new record. The command itself uses the server's present time.
- **With nothing due, what is left is said to be for the coming months**, so that it does not read as late work.
- **The strip of counted months is green**, the colour of what is done on the other pages.
- **The window for a correction** has three buttons (money came back, no longer useful, the term changed) that can be
  combined, as before. A part that is closed is not sent.
- **The amount that came back is without its tax**, and the tax is a second amount, because the server takes them so.
- **A correction keeps one retry identity per cost** until the server records it, also when the window is closed and
  opened. If the server says that the identity was used with other content, the earlier correction was recorded. The page
  then says that and drops the identity, so that the person can check before sending again.
- **After a lost answer the page's own limits are not applied to the next try.** The first may have been recorded, and
  then the amount left is already smaller. The server replays the stored answer before it checks the limits.
- **What the server totals is called "the whole amount"**, not "we paid": a refund or a write-off lowers it.
- **The part that moves an opening balance to a staff advance** is the same component as before, in the open row.

## Left out, and why

- The monthly share and the date of the next one: the server does not send them, and dividing here could differ from it.
- A reason for refusing a correction: the old screen did not send one.
- The word of the server on a failed month stays as the server wrote it.

## Five ways this could be wrong, and the test that catches each

1. A failed or partial read shown as calm or as a full total: `PrepaidPage.test.tsx`, "nothing is called calm while a
   read is missing", "a cost that could not be checked is left out of the total in words".
2. A counted month taken for a posted one: "an amount that did not enter the books is said apart from a month that was
   not counted".
3. A correction sent twice, or lost: `CorrectCost.test.tsx`, "a lost answer keeps its key and what was typed", "a key
   that was used says that the earlier correction was recorded", "one press sends one correction, also when the button is
   pressed again before the answer, and going back sends none".
4. Other arguments than before: "a refund by card sends what the old window sent", "the three can be combined".
5. A person decides on their own request, or on one that is gone: `PrepaidWindows.test.tsx`, "one's own request can only
   be taken back", "a request decided meanwhile is sent nothing".

## Sources

- React: Preserving and Resetting State; You Might Not Need an Effect. react.dev/learn
- Next.js: Lazy Loading. nextjs.org/docs/app/guides/lazy-loading
- Convex: `useQueries`, and errors in queries and actions. docs.convex.dev/client/react
- WAI-ARIA Authoring Practices: dialog, disclosure, and buttons with `aria-pressed`. w3.org/WAI/ARIA/apg
- IFRS Conceptual Framework, accrual basis: a cost belongs to the months it serves. ifrs.org
- ISO 4217 minor units, as `lib/moneyDisplay.ts` applies them.
