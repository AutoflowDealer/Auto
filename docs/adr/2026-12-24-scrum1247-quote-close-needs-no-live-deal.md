# A quote with a live deal cannot be closed

Status: accepted for SCRUM-1247. Tests: `convex/quoteBoard.test.ts`, "closing a quote that a deal was opened on".

## Invariant

`quotes.updateQuoteStatus` does not set a quote to `EXPIRED` while a sale or a finance application made from it is live. The rule applies at the moment the quote is closed.

A quote with the status `EXPIRED` takes no further deposit (`readQuoteDepositIntake` in `convex/utils/depositRequestGuards.ts`). Closing the quote under a running deal would therefore stop the deal's next deposit request. The check runs in the same transaction as the write, so a deal opened at the same moment is either seen by it or makes Convex run the write again. That is a property of Convex transactions. No test shows it, because `convex-test` runs mutations one at a time.

## What counts as live

The quotes board and this check use the same rule (`liveDealOf` in `convex/utils/quoteStep.ts`) and the same read (`linksOf` in `convex/utils/quoteLinks.ts`). `linksOf` reads nothing for a quote that a newer one replaced. `updateQuoteStatus` refuses such a quote earlier, in `assertCurrentQuote`.

| Row made from the quote | Live |
|---|---|
| Sale that is neither cancelled nor deleted | yes |
| Application that is neither rejected nor cancelled | yes |
| Row of another organization | not counted |

When the history is too long to read in one transaction, the change is refused, because the quote was not shown to be free of a live deal.

## What stays the same

- The caller still needs `view:sales`, and the quote must belong to the caller's organization. These are the first two lines of `updateQuoteStatus` in `convex/quotes.ts`, and this change does not touch them.
- A pending deposit request still refuses the change (`convex/depositRequests.test.ts`, "quotes.updateQuoteStatus EXPIRED"). `assertQuoteCanClose` makes that check first.
- `DRAFT`, `SHARED` and `ACCEPTED` are not affected. `updateQuoteStatus` calls the check only for `EXPIRED`.
- A quote whose deals are all over can be closed.
- Quotes that were closed earlier are not changed.

The refusal has the code `QUOTE_HAS_LIVE_DEAL`, with English and Arabic text in `lib/i18n/domains/cashBalanceApprovalErrors.ts`.
