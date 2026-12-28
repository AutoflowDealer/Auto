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
4. A command sends exactly what the old screen sent, to the same function.
5. A command whose answer was lost is sent again with the same key while its partner, direction, amount, method and bank
   are the same. Notes are left out of that identity, because the server leaves them out as well.
6. Before anything is recorded, a second step says the amount, the place, the new share, and that there is no undo.
7. When the button is pressed the partner is read again. If the share changed, is not verified any more or cannot be
   read, nothing is sent and the window says so.
8. The settlement from before the opening is shown as a view of management only. Its preparer is not offered its approval.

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
- **"Before these movements"** is the verified share less the movements, and is shown only when all were read in one currency.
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
