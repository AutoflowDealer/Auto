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
5. While the page stays open, a correction that was sent is held until it has a clear answer. While the answer is awaited,
   no other correction of that cost is sent. When no clear answer comes, it can only go out again exactly as it was sent,
   with the same retry identity. Another correction of that cost starts only when the person asks for one, after a line
   that says what to check. Leaving or reloading the page ends this. Counting a failed month again, sending to the books
   and deciding a waiting request are separate commands and stay available: the server decides each on its own.
6. A window checks the newest answer when its button is pressed. If what it showed has changed, or cannot be read,
   nothing is sent and it says so. Only a correction that is sent again skips this check: the server decides on that one.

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
- **"Nothing was needed when we last read the figures"** is said only to someone for whom the costs, the waiting
  corrections and the comparison were all read, with nothing unavailable, unanswered, awaited, on its way or different
  from the books. It speaks of the last read because the server's answer has no date: the page cannot know whether a new month
  began since, nor whether anything was ever counted.
- **A share that is on its way to the books** is a line, not a headline: nobody has to act yet. Its row can send it again.
- **The missing amount is what the server says is due less what it counted**, also for a cost whose last try failed. The month is not named, because the server
  names months only for a failure.
- **"Count now" is offered when a share is due.** With nothing due the same command is a quiet "Check for months that
  are due". It stays because the server works out what is due in a cached read, which can be behind when a month begins:
  a monthly run that stops at a cost can leave no new record. The command itself uses the server's present time.
- **What is left is said without a time**, for the same reason: a part of it may have fallen due since the read.
- **"Everything has been counted" is not said when a cost was stopped.** What it had left came back or was written off.
- **The difference from the books that is said is the one nobody explained**, after the entries written by hand. The open
  row shows both sides and those entries. It is also said when there is no cost at all.
- **The strip of counted months is green**, the colour of what is done on the other pages.
- **One cost is open at a time**, through the browser's own group of `details` elements.
- **"Try again" at the top and in the row are one command** for a cost: while one runs, the other cannot start it. Why the
  last try was refused is kept beside them, so closing the row does not lose it. The next try clears it.
- **The window for a correction** shows what is left and the months counted. It has three check boxes (money came back, no
  longer useful, the term changed) that can be combined, as before. A part that is not checked is not sent.
- **Its figures do not change under someone who is typing.** If they changed by the time the button is pressed, the window
  shows the new ones and asks to press again.
- **The amount that came back is without its tax**, and the tax is a second amount, because the server takes them so.
- **The page holds exactly what was sent from before the send**, the bank account and the retry identity included. After a
  lost answer the window shows it without fields. Sending the same again uses that content and identity, and no figure or
  list on the page stops it: the first may have been recorded, and then the cost is already smaller. If it was recorded
  by the same command, the server gives back its stored answer before it looks at the limits.
- **A window closes when the right to manage is withdrawn**, also during a send, and does not come back by itself. When the
  right is given back before the answer, the top says that the correction was sent and is not answered yet, and the page is
  not called calm. The cost opens what was sent, with no button that sends, also when it finished meanwhile. The late
  answer changes only the correction it belongs to, and does not close a window that was opened since. That window then
  shows the cost as it is now.
- **A correction that is held is shown whenever the costs are read**, to someone who may correct. The rows and the line
  about it do not wait for the waiting corrections or the comparison. The top sentence does wait for the waiting
  corrections, because one of them can come before everything else it could say.
- **The form of a correction opens only from a row that was read now.** After a late answer the window may have none: it
  says that the costs are being read or could not be loaded, and has no fields and no button that sends. It takes the
  row once, when it is read, and then keeps to it. A cost that is finished, stopped, gone or not checked gets no form.
- **A write-off is not sent again when the person's role has changed** between owner and not owner since it was sent. It
  would go out as the other command, where its identity is unknown. The window says so and asks to look at the
  corrections first; starting a new one stays possible. A refund or a new term alone is the same command for everyone.
- **The content is held and not only the identity**, because the server keeps identities apart for each command. A
  correction recorded at once and one that waits for approval are two commands, so an edited second try could become both.
- **Starting a new one** drops the content and the identity. Before the button, the window says to look at the corrections
  of the cost and at those that wait. The page also says at the top which cost has an unanswered correction.
- **A correction that the server refused at the first try** was not recorded. Its fields stay as they were written, with the
  reason and the same identity.
- **What the server totals is called "the whole amount"**, not "we paid": a refund or a write-off lowers it.
- **The part that moves an opening balance to a staff advance** is the same component as before, in the open row.

## Left out, and why

- The monthly share and the date of the next one: the server does not send them, and dividing here could differ from it.
- A reason for refusing a correction: the old screen did not send one.
- An unanswered correction after the page is left or reloaded. The old window forgot it as soon as it was closed. Keeping
  it longer belongs to every window that moves money, not to this page alone.
- The name of the refund's bank account for the person who approves: the server sends its id only.
- The word of the server on a failed month stays as the server wrote it.

## Five ways this could be wrong, and the test that catches each

1. A failed or partial read shown as calm or as a full total: `PrepaidPage.test.tsx`, "nothing is called calm while a
   read is missing", "a cost that could not be checked is left out of the total in words". `CorrectCost.test.tsx`, "a
   correction that is held, whatever the reads do": every combination of the three reads, of what is held and of the right.
2. A counted month taken for a posted one: "an amount that did not enter the books is said apart from a month that was
   not counted".
3. A correction sent twice, or lost: `CorrectCost.test.tsx`, "it cannot be changed: a refund goes out again as it was,
   with no write-off added", "a bank account closed meanwhile does not stop the same one from going out again", "the same
   cost shows what was sent, and nothing can be sent until the answer comes", "a write-off is not sent again by someone
   who became the owner since", "one press sends one correction, also when the button is pressed again before the answer,
   and going back sends none", "a late answer while the costs are being read opens no form until they are read, and then
   keeps to that row".
4. Other arguments than before: "a refund by card sends what the old window sent", "the three can be combined".
5. A person decides on their own request, or on one that is gone: `PrepaidWindows.test.tsx`, "one's own request can only
   be taken back", "a request decided meanwhile is sent nothing", "while the waiting corrections cannot be read, nothing
   is sent".

## Sources

- React: Preserving and Resetting State; You Might Not Need an Effect. react.dev/learn
- Next.js: Lazy Loading. nextjs.org/docs/app/guides/lazy-loading
- Convex: `useQueries`, and errors in queries and actions. docs.convex.dev/client/react
- WAI-ARIA Authoring Practices: dialog, disclosure and checkbox. w3.org/WAI/ARIA/apg
- HTML Standard: `details` elements that share a `name`. html.spec.whatwg.org
- IFRS Conceptual Framework, accrual basis: a cost belongs to the months it serves. ifrs.org
- ISO 4217 minor units, as `lib/moneyDisplay.ts` applies them.
