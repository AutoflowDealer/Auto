# A quote with a live deal cannot be closed

Status: accepted for SCRUM-1247. Tests: `convex/quoteBoard.test.ts`, "closing a quote that a deal was opened on".

## Invariant

`quotes.updateQuoteStatus` does not set a quote to `EXPIRED` while a sale or a finance application made from it is live.

A quote with the status `EXPIRED` takes no further deposit (`readQuoteDepositIntake` in `convex/utils/depositRequestGuards.ts`). Closing the quote under a running deal would therefore stop the deal's next deposit request. The check runs in the same transaction as the write, so a deal opened at the same moment is either seen by it or makes Convex run the write again.

## What counts as live

The rule is the one the quotes board already uses to say how a quote ended (`convex/utils/quoteStep.ts`), read by the same function (`linksOf` in `convex/utils/quoteLinks.ts`).

| Row made from the quote | Live |
|---|---|
| Sale that is neither cancelled nor deleted | yes |
| Application that is neither rejected nor cancelled | yes |
| Row of another organization | not counted |

When the history is too long to read in one transaction, the change is refused, because the quote was not shown to be free of a live deal.

## What stays the same

- The caller still needs `view:sales`, and the quote must belong to the caller's organization.
- A pending deposit request still refuses the change, and that refusal comes first.
- `DRAFT`, `SHARED` and `ACCEPTED` are not affected.
- A quote whose deals are all over can be closed.
- Quotes that were closed earlier are not changed.

The refusal has the code `QUOTE_HAS_LIVE_DEAL`, with English and Arabic text in `lib/i18n/domains/cashBalanceApprovalErrors.ts`.
