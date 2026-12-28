# SCRUM-1207: the special orders page

Status: accepted, 2026-12-28. Screens only: no server function, schema or permission changes.
Risk: HIGH, because the page starts supplier payments and receipts and shows what cars cost.

## Problem

`/sourcing` shows four figures and three wide tables. It does not say which customer waits for which car, what is needed
next, or from whom. Four of the seven payment statuses have no name of their own.

## Invariant

1. Every amount is the one the server sent. What is still owed is `settlementAmountMinor`; when that is null the page says
   it cannot state the amount and offers no payment. A total adds whole minor units of one currency, and is left out when
   one of its amounts is missing. Currencies are never added together.
2. A sourced car is consignment. The page shows what the supplier is to be paid and no profit, and it does not put the
   selling price beside the supplier's price.
3. A read that is loading or failed is said in words. It is never shown as zero, as an empty list, or as "nothing needed".
4. Payment, arrival and receipt send the arguments they send today. A payment keeps its key until the server takes it, also
   when its window is closed and opened again. A receipt that was not answered is kept whole, with its key: until the
   server says what became of it, that same receipt is the only one that can be sent for that cost. What is left on the
   cost decides nothing about it, because a counted receipt changes that amount before its answer is heard. For the same
   reason its button stays on the cost when nothing is left. Only the open page holds this receipt: leaving the page,
   loading it again or changing the dealership forgets it, and the window says so.
5. Pressing the button of a window looks at the line again, as the page last heard it. If it was paid, cancelled, disputed
   or already arrived, nothing is sent and the window says so. If the amount moved, the new amount is shown and the next
   press sends it.
6. Nobody gets a figure they do not have today. Without `view:cost_price` nothing is asked of the server.

## Who may do what

| Person | Sees or does |
|---|---|
| `view:finance` and `view:cost_price` | the page |
| `edit:vehicles` as well | records that a car arrived |
| `manage:finance` as well | pays a supplier, records money a supplier gave back |

The server decides every action again. The page leaves out a button whose answer would be a refusal and says who has it.

## Decisions

- **Whose turn.** A payment that waits comes first, because it is due now; the one that waits longest is on the button.
  Then the car that has been on the list longest and has not arrived, one held for a customer before one that is not.
- **An account that nothing was paid on is due or not by the server's own rule**, `deriveSettlementStatus` in
  `convex/utils/supplierSettlement.ts`, reached through `lib/supplierSettlement.ts`. The stored word is not enough: a cleared
  dispute stores "due" also before the agreed day. Such an account is "not due yet" and is not counted as waiting. A pending
  one can still be paid, as today. The page asks this rule with the clock of the reader's computer. It changes a word and
  the order of the top only; the server decides with its own clock.
- **The day of a receipt is a day of the dealership.** It starts on today there, and what is sent is the middle of the chosen
  day in that time zone, never later than now. The summary shows the day of the moment that is sent.
- **Only some refusals end the wait for an answer.** `orderRefusals.ts` lists each one the server decides on after it looked
  for the same receipt: its own rules, the bank account, the chart of accounts, the month and the posting. They prove that
  the receipt was not recorded, so it can be corrected. A refusal from before that look (the proof of an opening balance,
  for example), one that says an earlier try is still running, and an answer without a reason prove nothing: after those
  the same receipt can still only be sent again. The refusals carry no code, so the page knows them by their sentence.
- **Payment stays on pending accounts only**, as today. Other open accounts say their status and link to the supplier.
- **One read of the accounts instead of two.** Filters work on the list the page already has.
- **The payment window keeps its component and its texts**, because seven permanent scenarios are bound to it. Its state
  moved out of the page, so a list that reloads does not lose what was typed.
- **A receipt is read over before it is recorded**, because its amount is typed. A supplier payment is always the whole
  amount left, so its summary is in the same window, above the fields.
- **Order prices are shown in the dealership's currency**, because the order rows carry none.

## Left out, and why

The expected day, an "on the way" stage, ordering a car from here, the odometer and photo of an arrival, and direct
payment by a finance company: no live read or command has them.

## Seven ways this could be wrong, and the test that catches each

| Mistake | Test in `components/sourcing/orders/` |
|---|---|
| A payment is sent for a line that someone else just paid, or for an old amount | `OrderWindows.test.tsx`: "an account paid while its window was open is sent nothing", "an amount that moved is shown, and sent on the next press" |
| A payment is recorded twice after an answer was lost | "a payment tried again after an error keeps its key", "100 that was counted while its answer was lost is not counted twice", "a receipt without an answer stays the same one until there is an answer, also when the window was closed" |
| A receipt that waits for its answer cannot be sent again, or can be changed too early or never | "a receipt without an answer can be sent again from its row when nothing is left on the cost", "a receipt without an answer can be corrected once the server refused it", "a refusal that does not prove it was not recorded keeps the receipt", "each sentence the page knows is still the server's own" |
| A receipt is recorded on another day than the one shown | "the day that is shown is the dealership's day that is sent" |
| A failed or unfinished read looks like "nothing on order" or "nothing needed" | `SpecialOrders.test.tsx`: "nothing on order is said only after both lists answered", "a list that failed is said, and the rest stays" |
| Totals mix currencies or hide a missing amount | "each list says its own total, per currency, or none" |
| Someone is offered an action the server refuses them | "only someone who records money is offered a payment", "an arrival is offered only to someone who may change cars" |

## Left for the server

An expected day and a stage between ordered and arrived; the currency, supplier and deal of an order; a flag that tells a
price of zero from no price; a code on each refusal of a payment and of a receipt.

## Sources

- Convex, "Error handling": a `ConvexError` carries data meant for the client. docs.convex.dev/functions/error-handling
- Convex React, `useQueries`: several reads whose failures come back as values. docs.convex.dev/api/modules/react
- React, "You might not need an effect": state is reset with a `key`. react.dev/learn/you-might-not-need-an-effect
- W3C ARIA Authoring Practices, "Dialog (Modal) Pattern" and "Button Pattern" (`aria-pressed`). w3.org/WAI/ARIA/apg
- Stripe, "Idempotent requests": one key for every try of one command. docs.stripe.com/api/idempotent_requests
