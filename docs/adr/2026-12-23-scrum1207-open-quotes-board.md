# SCRUM-1207: the open quotes board on the redesigned "New sale and quotes" screen

Status: accepted (coordinator task of 2026-12-23). Risk: MEDIUM (read only; who sees which quotes).

## What is stored

| Fact | Where | Written by |
|---|---|---|
| `status` DRAFT, SHARED, ACCEPTED, EXPIRED | `quotes` | `quotes.saveQuote` (DRAFT), `quotes.updateQuoteStatus` (the rest, no time kept) |
| `supersededAt` | `quotes` | a newer quote on the same deal |
| `expiresAt` | `quotes` | nothing writes it |
| application | `financeApplications` by quote | the deal |
| sale | `sales` by quote | the deal |
| deposit waiting | `depositRequests` PENDING | `depositRequests`, with `requestedAt` |

## One rule (`convex/utils/quoteStep.ts`)

In this order, the first that applies:

1. replaced on its deal: ended, `REPLACED`
2. a pending or completed sale that is not deleted: ended, `DEAL`
3. an application that is neither rejected nor cancelled: ended, `DEAL`
4. marked expired: ended, `CLOSED`
5. only rejected or cancelled applications: ended, `APPLICATION_ENDED`, except a cash quote whose cash applications were cancelled before delivery and before any sale was made, which is open again (the rule deposit intake applies)

A rejected or cancelled application is over even when it keeps `finalizedSaleId`: a cancelled sale leaves that value behind.

Otherwise it is open, with one step, the first that applies:

| When | Step | Waiting on | Since |
|---|---|---|---|
| deposit request pending | `CONFIRM_DEPOSIT` | accountant | when the oldest pending request of this organisation was asked |
| retired deal mode | `CLOSE` | us | not stored |
| a car of the quote is missing, deleted, another organisation's, sold or archived | `CLOSE` | us | not stored |
| SHARED | `CUSTOMER_ANSWER` | customer | not stored |
| DRAFT | `SEND` | us | not stored: a quote can go back to draft |
| ACCEPTED, financed | `START_APPLICATION` | us | not stored |
| ACCEPTED, cash, none of the below | `MAKE_DEAL` | us | not stored |
| ACCEPTED, cash, with any application, more than one line or a consigned (`SOURCED`) car | `DIRECT_SALE` | us | not stored |

A pending deposit request comes first because closing the quote is refused while one waits (`quotes.updateQuoteStatus`). A sale of a deleted, sold or archived car is refused (`saleCompletion`). Sending or accepting a quote is refused only for a missing, foreign or deleted car; for a sold or archived one the board still says close, because no sale can follow. `DIRECT_SALE` exists because a cash deal needs a quote with no application, exactly one line and a car that is not consigned (`applications.createFromQuote`, `quoteIntake`), while `sales.completeFromQuote` and a deposit request are still allowed. The car rules call the same guards the writes call (`assertQuotableVehicle`, `refuseCashDealOnSourcedVehicle`). The step is a hint, not a promise: a car held by another deal, or in inspection or repair, still gets a sale step and the write refuses it. A cash sale is also refused until confirmed deposits cover its price or a balance is approved (`assertCashPayFirstBeforeWrites` in `saleCompletion`), and the board does not read what was paid: `DIRECT_SALE` names the way to sell, not that the money is in.

A cancelled or deleted sale does not end a quote: it shows as open again.

## What the screen design asks for that the data cannot tell

- **Expiry and "expiring soon"**: no quote has an expiry date. Left out.
- **Quote number**: none exists. Left out.
- **"Manager's price approval" as a step**: a price approval request is for a car, a price and a salesperson, not a quote, and a quote below the minimum cannot be saved without one. No saved quote waits for it.
- **"Expired" against "not taken up"**: both are `EXPIRED`, set by hand. One outcome, `CLOSED`.
- **Since when** for sent and accepted quotes: the status change keeps no time.
- A car sold to someone else does not end the quote.

## Who sees what

| Permissions held | Sees |
|---|---|
| without `view:sales` or without `view:customers` | refused |
| `view:sales` and `view:customers` | the quotes, the customer name, the quoted price and the step; `vehicle` is null and nothing else about the car is returned |
| the two above and `view:vehicles` | also the car's year, make and model, and how many more cars |
| system owner | everything above |

Today's quote reads (`quotes.listQuotesByCustomer`, `quotes.get`) need `view:customers` and show every quote of the organisation, with no own or team limit; the board is no wider. `mine: true` narrows to the caller's own quotes. No cost, profit or commission field is returned to anyone. A customer who is deleted or of another organisation gives no name and no id; a car of another organisation gives neither either. The step `CLOSE` for a car that is gone is given without `view:vehicles` too. That a car is consigned, or that the quote has more than one car, is not: without `view:vehicles` such a quote gets `MAKE_DEAL` like any other, and opening the cash deal refuses it.

## Reads

| Query | Reads |
|---|---|
| `quoteBoard.open` | the newest 200 quotes, or with `mine` the caller's own (`quotes.by_org_createdBy`, the index this change adds). Per quote: its sales (`sales.by_quote`) and applications (`financeApplications.by_org_quote`), each only up to the first row that settles the answer; and for an open quote its oldest pending deposit request of this organisation (`depositRequests.by_quote_status`, ascending, up to the first own row), each car on it once, one customer and, with `view:vehicles`, the first car for the label |
| `quoteBoard.older` | one page of at most 50 quotes (at most 100 rows and 4 MiB to find them), with the same `mine` choice, and per quote its sales and applications, one customer and one car as above |

There is no fixed number of sales or applications per quote. Every read of a quote's history asks the transaction for room first. In `open`, `complete: false` means an older quote, or a quote that could not be read, is missing; the counts are of what was read.

`older` takes only `cursor` and `numItems` (1 to 50) from the caller, beside `mine`. A page can hold fewer rows than asked, because open quotes are left out of it. When the budget ends before a quote is classified, the answer holds the rows classified so far, `complete: false`, `isDone: false` and the caller's own cursor: the screen asks again from it with a smaller page and replaces those rows, so no quote is skipped. The screen must page `older` with `useQuery` and the cursor, not with `usePaginatedQuery`, which cannot repeat a cursor; for the same reason `pageStatus` and `splitCursor` are not returned. Convex marks a page `SplitRequired` when it read so much that the page [might be incomplete](https://docs.convex.dev/api/interfaces/server.PaginationResult), and does not say that going on from its `continueCursor` loses nothing, so such a page is answered the same way: `complete: false` and the caller's own cursor. A smaller page always moves on: 50 quotes are under the row limit, and one quote (at most 1 MiB) is under the byte limit. A single quote whose own history is larger than one transaction can read (about 13 MiB) would stop the list at that quote with `complete: false`; no real history is near that.
