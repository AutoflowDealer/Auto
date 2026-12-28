# SCRUM-1207: the page of cheques

Status: accepted, 2026-12-25. Screens only: no server function, schema or permission changes.
Risk: HIGH, because the page shows cheques and starts deposits, clearings, returns and replacements.

## Problem

`/accounting/cheques` shows one table of every cheque ever recorded, oldest first, with all the other collections screens in
tabs beside it. It does not say which cheque goes to the bank today, which ones the bank still holds, or which came back.

## Invariant

1. Every cheque on the page is a row that `collections.listCheques` returned, under the status the server stored. The page
   works out no status of its own.
2. A count or a total covers only rows that were read. When the list behind it has more rows, it reads "at least". When a
   list failed, was refused or is still loading, that is said in words, never as "no cheques" or "nothing today". Amounts of
   two currencies are never added, and a face that is not known is never counted as an amount.
3. "Today" and "its day has passed" are worked out from the date on the cheque and the dealership's calendar day.
4. An action is sent for the cheque it was opened from, with the state that the person saw (`reviewedChequeRow`). What was
   typed for one cheque never reaches another. A clearing that is tried again after a lost answer keeps its command identity.
5. Nobody sees a cheque or gets an action that they do not have today.

## Reads

`listCheques` is asked by status: `HELD`, `DEPOSITED` and `RETURNED`. Each list comes with the earliest date first, so the
cheques due today or earlier are always in the first pages of `HELD`. A day of the coming week shows an amount only when the
held list was read past that day. A day is called the next one only when no unread cheque can be of a day before it. If one
can, the page says that it is the earliest date read so far. Every other status is in a closed row at the end, read when someone opens it.

## Actions

| Stored status | Offered with `manage:finance` |
|---|---|
| `HELD` | deposited, cleared, came back, replaced |
| `DEPOSITED` | cleared, came back, replaced |
| `RETURNED` | replaced, and a link to the page of all debts, in words that say so: that page cannot open at one customer |
| `CLEARED` | none. The return of a cleared cheque is blocked during the pilot, and the reason is said once |
| `REPLACED`, `CANCELLED` | none |

These are the actions that the old screen offers, except replacing a cheque that was already replaced: the server always
answers that it was replaced before (`convex/collections/chequeReplacement.ts`), so the page does not offer it. A finance
company cheque keeps today's rule: deposited and came back only, with a line and a link to its deal, where the rest is done.

A held cheque whose sale was cancelled keeps today's sentence about the customer's credit. The page never names it as the
one to deposit next, and leaves it out of the count and the sum that go to the bank.

Without a connection an answer can take as long as it likes, so a window can be left while it saves. The page then keeps the
actions of that one cheque off, and its row says that the last step is not confirmed yet, until the answer comes. The answer
is said on the page. Whoever reloads the page, or leaves it for another one and comes back, finds the actions on again: the
page does not remember this, and the server checks the state of the cheque again.

The amount of a replacement steps by the smallest part of its currency: the one recorded on the cheque, or else the
dealership's. It is not sent when it rounds to zero in that currency, or in the dealership's, which is the one the server
rounds a customer's cheque in. The dealership's currency comes from `manualJournalCurrency.getManualJournalOrgCurrency`,
because it needs `view:finance` only and accountants may not read the settings. Until it is known, nothing can be sent. When
it cannot be read, the window says so and offers another try; what was typed stays, and so does the page behind it. The
dealership's currency stands beside the amount, because the server records the replacement in it. When it changes from the
one that stood there, the amount is emptied and typed again.

A cheque has no action of its own to register one: it always pays for a debt. "We got a cheque" opens the dues page, where
each debt has that button.

## Five ways this could be wrong, and the test that catches each

`ChequesPage.test.tsx` and `ChequesWindows.test.tsx` in `components/accounting/cheques/` open the real address.

1. A failed or unfinished list reads as "no cheques" or "nothing today": "the cheques in hand: failed" and "loading",
   "counts and sums say at least, and a day that was not reached is not known".
2. A sum adds two currencies, or counts a face that nobody confirmed: "two currencies are never added", "a face that nobody
   confirmed is not an amount, and is not counted as one". Or the last fils is rounded away, because the currency's symbol
   is taken for its code: "the fils are kept in every amount and total".
3. A cheque of today is put on the wrong day near midnight: "just after midnight", "just before midnight",
   "a date that was stored as a moment is the day it was here", "west of UTC, the next date is the earliest day".
4. A command goes out for another cheque, with another state than the person saw, or twice after a lost answer: "each action
   is sent for the cheque it was opened from", "the state that was seen is sent", "a clearing whose answer was lost is sent
   again as the same command", "a window can be left while it saves, and its cheque is not sent again without an answer",
   "an answer that comes after the window was left is said, and leaves the next window alone".
5. The page starts with the cheque of a cancelled sale, or offers an action that the table above does not: "says so on its
   row, and is never the one to start with", "exactly the actions of the decision record".

## Left out, and why

- **"I gave the cheque back".** No server command records it.
- **What is still owed behind a cheque that came back.** `listCheques` does not return it. The page does not say that the
  money is still owed, because it may have been paid another way since.
- **The bank and day of a deposit.** The server takes only the day, and the old screen sends none. A server part adds both.
- **The time zone, for someone who may not read the settings.** Amman, as on the other pages, until SCRUM-1294 sends it.
- **Sums above 9,007,199,254,740,991 minor units.** Not an amount that is reached.
- **An event stored at exactly midnight UTC, read west of UTC.** It shows the day of UTC. Not changed here.
