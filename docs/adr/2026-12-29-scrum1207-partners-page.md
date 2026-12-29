# SCRUM-1207: the partners page

Status: accepted, 2026-12-29. Screens only: no server function, schema or permission changes.
Risk: HIGH, because the page shows what each partner has in the business and starts commands that post to the ledger.

## Problem

`/accounting/partners` was a table under a separate management panel. It never said what the partners have in the business.
A movement was recorded from one form with a method chosen beforehand, and nothing said that it cannot be undone.

## Invariants

1. A share is the server's `balanceMinor`, in minor units of the row's own currency, and only when `balanceStatus` is
   `VERIFIED`. Any other share is said in words, never as a figure, and never as part of a sum.
2. A sum is said only when every partner was read, every share is verified, and all are in one currency.
3. A share that is not verified offers no movement.
4. A command sends what the old screen sent, to the same function. The one difference is the reference of an old
   settlement: it goes without spaces at its ends, as the server keeps it.
5. A command whose answer was lost is sent again with the same key while what it asks for is the same and the page stays
   open. For a movement that is its partner, direction, amount, method and bank. Notes are left out, because the server
   leaves them out as well. For an old settlement it is its opening, amount, first month and trimmed reference, and
   which old settlements were refused: once the lost one was refused, the next is a new command. The keys and what was
   typed are kept above all the windows for as long as the page stays open. Opening another window loses neither, and
   neither does a right that is withdrawn and given back. Every command whose answer was lost is remembered until
   the server says that it is recorded, so two of them can each be sent again with their own key. A refusal does not end
   that, because it can come before the server looks at the key: the command is still said to be a repeat, with the
   refusal beside it.
   A draft keeps the key it was last sent with, and any change to it drops that key. A success empties the draft only when
   that key is its own, so what was changed, typed again or sent as a new command since stays, also when it asks for the
   same. An answer marks only its own command, and does not retire a key minted since.
   A review belongs to the command it was written for: its key, and whether it was called a repeat. When either is
   different, the window goes back to the figures and sends nothing. That is checked when it is drawn, and at the press
   against what is known at that moment, also when the page has not been drawn again since the last answer.
   A settlement has no review, so its window says that a press is a repeat only while it is one.
   These rules are in `lateAnswer.ts` for all three windows. `everyOrder.test.ts` walks every order of their events, up to
   14 events for money and 11 for a settlement with at most four sends, against a server that replays by key.
6. Before partner money or a new partner is recorded, a second step says what is recorded and that there is no undo. For
   money it also says the amount, the place and the new share by the latest figure the page has.
7. When the button is pressed, the share in the review is compared with the newest list of partners that the page has
   received. If that list shows another share, a share that is not verified, or no answer, nothing is sent and the window
   says so. A movement by another person that has not reached the page yet is not noticed. The server takes no expected
   share, so the new share in the review is not a promise.
8. The settlement from before the opening is shown as a view of management only. Its preparer is not offered its approval.
   Until the page knows who is looking, it offers no approval, and does not tell a person who may decide that somebody else
   is awaited. A person without the right to decide is told so at once, because it is true for them.
9. The seven parts and their months are shown to everyone who sees the settlement that waits. The page does not promise
   that each is taken off in its own month: on approval the server takes the later of the part's month and the month of
   approval. If the books cannot take that month, because its period is closed or not set up, the part goes to the first
   later month they can take, which is one whose period is open or still to come.

## Who sees what

| Person | Sees |
|---|---|
| `view:finance` | Shares, notes, movements, the settlement that waits |
| The above and `manage:finance` | Add a partner, put money in, take money out, record, approve or refuse a settlement |
| `view:finance` and `view:cost_price` | The report of profit after the settlement |

The server decides every action again.

## Decisions

- **One person records.** The present rule stays: there is no second approval and no undo, and the window says so.
- **The sum is made on the page.** The server sends none. It is an addition of whole verified minor units, checked to be a
  safe integer.
- **Movements are read when a row is opened.** `listTransactions` reads every movement of a partner, so reading it for each
  closed row would cost a full history each time the page opens. The closed row has no "last movement" for that reason.
  The partner rows are one group, so in a browser that supports grouped details opening one closes the other, and
  one history is read at a time. Another browser keeps every opened row open.
- **"Before these movements"** is the verified share less the movements, and is shown only when all were read in one
  currency. As on the server, only money taken out lowers a share: profit shared out in the past raised it.
- **The report of profit** is asked for up to the time the report is shown, and never up to a time before the approval. That
  time stays while the report is shown. In a row that was opened before the approval, the report is shown on approval.
  The day shown is the one in the server's answer.
- **The first month** of an old settlement is any month from the opening's own, which is what the server takes.
- **Nothing is chosen for anyone**: not the method, not the bank, not whether a new partner puts money in.
- **After an answer that was lost**, the same command may be sent again although the share changed, since the change can be
  that command itself. The server gives back its first result for the same key.
- **Sharing out profit** stays off by its pilot switch. The page shows the refusal sentence from the capability manifest.
- **Which bank is needed** follows the server's own rule through `lib/partnerEquityBank.ts`, so there is one rule.

## What moves where

`PartnerEquityTab.tsx`, `partnerEquity.schema.ts` and `OpeningManagementSettlementPanel.tsx` are removed.
`components/accounting/partners/` takes their place.

## Left out and why

- A movement carries no expected currency, because the server's command has no such argument. The page checks its own.
- A last movement in the closed row, and a name for the bank of a past movement: the list does not send them.
- Changing or removing a partner: the old screen had neither.
- An expected share in the command, so that the server itself refuses a stale review. It needs a server change (SCRUM-1300).
- After a lost answer, a second movement that is meant to be the same as the first cannot be told from a repeat. It goes
  with the same key, and the server gives back the first result.
- A refusal by somebody else that has not reached the page when the same settlement is sent again after a lost answer: the
  server gives back its first answer. The page shows the refused state once it arrives.
- A bank account that is closed after a lost answer cannot be chosen again, so that command cannot be repeated as it was.

## Five ways this could be wrong, and the test that catches each

1. An uncertain share enters the sum. `PartnersPage.test.tsx`: "one share that is not certain leaves no sum anywhere".
2. A cut list is summed. `PartnersPage.test.tsx`: "while there are more partners no sum is said".
3. A lost answer records twice. `PartnerWindows.test.tsx`: "a lost answer keeps the key and what was typed, through another partner and back".
4. A stale share is confirmed. `PartnerWindows.test.tsx`: "a share that changed under the review sends nothing and is shown again".
5. A draw cheque goes out without its bank. `PartnerWindows.test.tsx`: "asks for a bank exactly when the server does".

## Sources

- React, [Preserving and resetting state](https://react.dev/learn/preserving-and-resetting-state)
- Next.js, [Lazy loading](https://nextjs.org/docs/app/guides/lazy-loading)
- Convex, [Paginated queries](https://docs.convex.dev/database/pagination)
- W3C, [Error prevention for legal and financial commitments](https://www.w3.org/WAI/WCAG22/Understanding/error-prevention-legal-financial-data.html)
- W3C, [Modal dialog pattern](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/)
- SIX, [ISO 4217](https://www.six-group.com/en/products-services/financial-information/data-standards.html): the decimals follow from the code
