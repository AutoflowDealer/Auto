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
   reaches another. Trying the same payment again after a lost answer keeps its command identity; a payment for another
   debt never uses it.
5. Nobody sees a figure or gets an action that they do not have today.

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
  A server part adds them.
