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
3. an application that is finalized, or neither rejected nor cancelled: ended, `DEAL`
4. marked expired: ended, `CLOSED`
5. only rejected or cancelled applications: ended, `APPLICATION_ENDED`, except a cash quote whose undelivered cash applications were cancelled, which is open again (the rule deposit intake applies)

Otherwise it is open, with one step:

| When | Step | Waiting on | Since |
|---|---|---|---|
| retired deal mode | `CLOSE` | us | not stored |
| deposit request pending | `CONFIRM_DEPOSIT` | accountant | when it was asked |
| DRAFT | `SEND` | us | when the quote was made |
| SHARED | `CUSTOMER_ANSWER` | customer | not stored |
| ACCEPTED, financed | `START_APPLICATION` | us | not stored |
| ACCEPTED, cash | `MAKE_DEAL` | us | not stored |

A cancelled or deleted sale does not end a quote: it shows as open again.

## What the screen design asks for that the data cannot tell

- **Expiry and "expiring soon"**: no quote has an expiry date. Left out.
- **Quote number**: none exists. Left out.
- **"Manager's price approval" as a step**: a price approval request is for a car, a price and a salesperson, not a quote, and a quote below the minimum cannot be saved without one. No saved quote waits for it.
- **"Expired" against "not taken up"**: both are `EXPIRED`, set by hand. One outcome, `CLOSED`.
- **Since when** for sent and accepted quotes: the status change keeps no time.
- A car sold to someone else does not end the quote.

## Who sees what

Both queries need `view:sales` and `view:customers`. Today's quote reads (`quotes.listQuotesByCustomer`, `quotes.get`) need `view:customers` and show every quote of the organisation, with no own or team limit; the board is no wider. `mine: true` narrows to the caller's own quotes. No cost, profit or commission field is returned to anyone. A customer or car of another organisation gives no name and no id.

## Reads

| Query | Reads |
|---|---|
| `quoteBoard.open` | the newest 200 quotes, at most 200 pending deposit requests, and per quote its sales and applications (at most 10 of each), one customer and one car |
| `quoteBoard.older` | one page of at most 50 quotes, and the same per quote |

Every read asks the transaction for room first. `complete: false` means an older open quote, a link or a deposit request may be missing; the counts are of what was read. A page of `older` can hold fewer rows than asked, because open quotes are left out of it.
