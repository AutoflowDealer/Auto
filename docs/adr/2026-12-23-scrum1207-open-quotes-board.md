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
| retired deal mode | `CLOSE` | us | not stored |
| deposit request pending | `CONFIRM_DEPOSIT` | accountant | when it was asked |
| SHARED | `CUSTOMER_ANSWER` | customer | not stored |
| a car of the quote is missing, deleted or another organisation's | `CLOSE` | us | not stored |
| DRAFT | `SEND` | us | not stored: a quote can go back to draft |
| ACCEPTED, financed | `START_APPLICATION` | us | not stored |
| ACCEPTED, cash, no application | `MAKE_DEAL` | us | not stored |
| ACCEPTED, cash, after a cancelled cash application | `DIRECT_SALE` | us | not stored |

The car rule is the one sending and accepting apply (`quoteVehicleForStatusChange`). `DIRECT_SALE` exists because a cash deal cannot be opened on a quote that has any application (`quoteIntake`), while `sales.completeFromQuote` and a deposit request are still allowed.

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

Today's quote reads (`quotes.listQuotesByCustomer`, `quotes.get`) need `view:customers` and show every quote of the organisation, with no own or team limit; the board is no wider. `mine: true` narrows to the caller's own quotes. No cost, profit or commission field is returned to anyone. A customer or car of another organisation gives no name and no id. The step `CLOSE` for a car that is gone is given without `view:vehicles` too.

## Reads

| Query | Reads |
|---|---|
| `quoteBoard.open` | the newest 200 quotes. Per quote: its sales (`sales.by_quote`) and applications (`financeApplications.by_org_quote`), each only up to the first row that settles the answer; and for an open quote its pending deposit request (`depositRequests.by_quote_status`), every car on it, one customer and, with `view:vehicles`, the first car for the label |
| `quoteBoard.older` | one page of at most 50 quotes (at most 100 rows and 4 MiB to find them), and per quote its sales and applications, one customer and one car as above |

There is no fixed number of sales or applications per quote. Every read of a quote's history asks the transaction for room first. In `open`, `complete: false` means an older quote, or a quote that could not be read, is missing; the counts are of what was read.

`older` takes only `cursor` and `numItems` (1 to 50) from the caller. A page can hold fewer rows than asked, because open quotes are left out of it. When the budget ends before a quote is classified, the answer holds the rows classified so far, `complete: false`, `isDone: false` and the caller's own cursor: the screen asks again from it with a smaller page and replaces those rows, so no quote is skipped. The screen must page `older` with `useQuery` and the cursor, not with `usePaginatedQuery`, which cannot repeat a cursor; for the same reason `pageStatus` and `splitCursor` are not returned. A single quote whose own history is larger than one transaction can read (about 13 MiB) would stop the list at that quote with `complete: false`; no real history is near that.
