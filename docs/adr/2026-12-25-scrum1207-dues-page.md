# SCRUM-1207: the page of money customers owe us

Status: accepted, 2026-12-25. Screens only: no server function, schema or permission changes.
Risk: HIGH, because the page shows debts and starts payments, cheques and date changes.

## Problem

`/accounting/dues` shows one table of recorded debts with every other collections screen in tabs beside it. The table does
not hold the open invoices of sales, so its total is lower than the figure the accounting front page links from. It has no
order by person and does not say who is late.

## Invariant

1. The total, the late part and the people on the page come from one answer of `customerFacts.totals`, the same read as the
   front page. The page adds nothing itself.
2. An answer that is partial (`owing.complete` or `owed.complete` is false) reads "at least". One that failed, was refused
   or is still loading is said in words. None of these is shown as zero, as "nobody owes us", or as "nothing is late".
3. One person's debts come from `customerFacts.forCustomer`. If their sum differs from the row for a moment, each figure
   still shows what its own read said. The page does not correct one by the other.
4. A payment, a cheque or a date request is always for the debt it was opened from. What was typed for one debt never
   reaches another. Its fields are closed while it is sent. After a lost answer the only payment the window sends for that debt is the same one, with the same
   details and the same command identity, whatever the page shows as left: the server returns its first result. The identity
   is given up only after a success, so the server records at most one payment under it.
5. Nobody sees a figure or gets an action that they do not have today.
6. Pressing the button of a window looks at the debt again, as the lists of the page last heard it. A debt that was settled or
   left its list sends nothing. A debt with a new amount left says that amount once and sends on the next press. A list is
   compared only with itself, and a partial answer that no longer names a debt proves nothing. The window reads its debt for
   as long as it is open, so a row that moves or leaves the page does not end the check.
7. A refusal says what the server refused, in the reader's language. Where the server sends a sentence without a code, the
   sentence is looked up in `debtRefusals.ts`; one that is not there is shown as before.
8. While a newer answer is on its way, the kept one is shown with words that say so, also when it names a late amount. It
   is never shown as "nobody", "none" or "not late".
9. Amounts are written with the ISO code of the currency. The stored symbol says nothing about the number of decimals.

## Who sees what

| Person | Sees |
|---|---|
| `view:finance` and `view:customers` | the total, the people, each one's debts |
| `view:finance` only | the recorded debts, as today, with a line saying that sale invoices are not in this list. No total |
| `manage:finance` as well | the buttons: record a payment, register a cheque, ask for a new date, record a new debt |

The server decides every action again. The page only leaves out buttons that cannot apply.

## An invoice is not paid here

A debt whose source is `INVOICE` has no `receivableId`. It is collected on the deal page, with its own rules. Its line shows
the amount and the date, and a link to the customer, whose page lists the deals. It has no payment button.

## What moves where

The other tabs of the old screen keep working as they are. Each gets an address, reached from the dues page:
`payments`, `payment-links`, `collection-reports` and `collection-requests`. They are redesigned later. All debts, paid and
cancelled ones too, stay reachable by status at the end of the dues page, because `customerFacts.totals` names at most 50
people. The month calendar stays there as well.

## Left out, and why

- **What is due today, as a part of the total.** `customerFacts.totals` separates only late debts. `collections.summary`
  counts today, but without invoices, so the parts would not add up to the total. Each debt still says when it is due today.
- **A promised payment date, this month's collected total, and the number of requests waiting.** No live read gives them.

## Five ways this could be wrong, and the test that catches each

| Mistake | Test |
|---|---|
| A partial or failed total reads as the whole debt, or as nobody owing | `DuesPage.test.tsx`: "a total read in part says at least, in the sentence and on every row, and draws no split", and the tests after it |
| A payment reaches another debt, or is recorded twice after a lost answer | `DuesWindows.test.tsx`: "the payment is sent with the debt it was opened from", "a payment whose answer was lost is sent again as the same command"; `DuesLive.test.tsx`: "is sent again as it was, whatever is left on the debt now" |
| A settled debt is paid from a window that was left open | `DuesWindows.test.tsx`: "a debt settled while its window was open is sent nothing", and the tests after it |
| Someone sees people or buttons their permissions do not give | `DuesPage.test.tsx`: "without view:customers only the recorded debts show, and no customer read is asked", "without manage:finance there is no button that records anything" |
| The server changes a refusal, and its words here no longer match | `debtRefusals.test.ts`: every sentence must still be in the server's source |

## Left for the server

The three facts above; a code on each refusal, which makes `debtRefusals.ts` unnecessary; and on each debt of
`customerFacts.forCustomer`, whether it belongs to a sale, so that its line can say so before a payment is tried.

## Sources

- Convex, "Error handling: application errors": a `ConvexError` carries data meant for the client. docs.convex.dev/functions/error-handling/application-errors
- Stripe, "Idempotent requests": the same key is kept for the retry of one command, and other details under it are refused. docs.stripe.com/api/idempotent_requests
- W3C, WAI-ARIA Authoring Practices, "Dialog (Modal) Pattern": focus goes back to what opened the window.
