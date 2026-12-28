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
   when its window is closed and opened again. A receipt does the same for as long as the amount left stays the same: when
   it moved, the earlier receipt was counted, and the next one is another command.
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
- **An unpaid account whose day has not come is "not due yet"**, by the rule the supplier's page uses
  (`convex/utils/supplierSettlement.ts`, `isDue`). It is not counted as waiting, and it can still be paid, as today.
- **A receipt starts on today's date in the dealership's time zone**, not in universal time.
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

## Five ways this could be wrong, and the test that catches each

| Mistake | Test in `components/sourcing/orders/` |
|---|---|
| A payment is sent for a line that someone else just paid, or for an old amount | `OrderWindows.test.tsx`: "an account paid while its window was open is sent nothing", "an amount that moved is shown, and sent on the next press" |
| A payment is recorded twice after an answer was lost | "a payment tried again after an error keeps its key", "a receipt that was counted while its answer was lost is not sent again as the next one" |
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
