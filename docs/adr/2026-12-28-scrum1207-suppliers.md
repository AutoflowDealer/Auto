# The suppliers list and one supplier's page

Status: accepted, 2026-12-28 (SCRUM-1207). Risk: high, because the pages show and pay money. Screens only: nothing under `convex/` changes.

## Problem

The list showed names without money, and the money was on another address, five suppliers at a time. One supplier's page opened with totals, tabs and a form of details, and did not say whether anything had to be done. Paying a supplier meant leaving for the Sourcing screen.

## Invariants

1. What the dealership owes and what a supplier owes it are two amounts. They are never added, and one is never taken off the other.
2. Currencies are never added. Within one currency the pages work out two amounts from the server's own: a sum of a supplier's open rows, when all of them were read, and in the list the late amount less the amount in dispute.
3. An account that is loading, failed, only partly read or not checked is never shown as zero, as "nothing needed" or with a total.
4. "No supplier has an open amount we owe" is said only after every supplier's account was read whole, and never as "we owe nothing": older records without a supplier are not in these accounts, and the page says so beside it (SCRUM-879).
5. A consigned (sourced) car is owed only by the server's statement. The page derives nothing from a sale price or a cost.
6. A payment sends the amount the reader saw. The form is there only on a current and whole answer, and only if that answer still says this amount.
7. One press, one payment: a second press while the first is on its way sends nothing, and the same key is sent again until the payment is recorded or the window is closed.
8. An answer from before a new hour keeps its own date. It never supports a sentence about all suppliers, or a payment.
9. The server sends the day of the oldest part, not of the amount. The two are said apart.

## Who sees and does what

| | Needs |
|---|---|
| The three addresses, names and details | `view:finance`, as before |
| Every amount, late mark and account | `view:finance`, `view:cost_price` and the accounting plan, as before |
| Add, edit, other names, stop, start again | `manage:finance`, as before |
| Pay one amount in full | all of the above |

Without them the reads are not sent, and the page says who has the amounts. The server keeps its own checks.

## Decisions

- **The list carries the money.** Accounts are checked in five reads of five suppliers, the next one starting from the cursor the last one returned. "Check the next ones" moves on by 25. A supplier outside the checked ones says that their account was not checked here. The count that was checked is written with every sentence about more than one of them, and while some are not read the sentence itself says that it is about the accounts that were.
- **The supplier who has waited longest leads.** The server's oldest due day covers both sides, so days late are said only where that currency has nothing on the other side. Otherwise the line says "late" without days, and comes after the late ones whose day is known; among those, in one currency, the larger late amount comes first. The filter "We are late" covers our side only; what a supplier is late with stands under "They owe us".
- **The page says no more than the server sent.** On one supplier's page nobody is called next to pay while a due day is missing, and "we are not late" is said only when every amount has a recorded due date. The list calls nobody next: a row does not say whether an amount without a day stands beside the oldest one, so it names the earliest recorded day among the accounts read, with that limit.
- **At the top of both pages an amount in dispute is named apart and is never the late amount.** The figures on one supplier's page keep the server's late and disputed totals beside each other, because an amount can be both. In the list the server's late amount includes what is in dispute, without saying how much. At most all of the dispute is late, so when the late amount is larger, at least the difference is late and can be paid: the supplier is late, with "at least". A total beyond the safe integers can be rounded; then no difference is said, only that a late or disputed amount is there. When it is not larger, that currency is not called late, and the filter "We are late" says so by currency.
- **`/suppliers/balances` stays** and opens the same list on "We owe", because notices link to it.
- **One supplier's page opens with one answer**: pay this, wait, nothing needed, or we could not read it all. Then one figure for each side, the open accounts, and closed rows that read only when opened.
- **A full payment can be made from the page.** It is the same `sourcingPayables.markPaid` call as on the Sourcing screen. The window asks for the payable itself first and refuses what the server refuses: paid, cancelled or disputed. The rest of a partly paid amount can be paid, because `markPaid` settles what is left; the window says that a part was paid before. The amount is compared again at the press: if it moved, the window says so and sends nothing.
- **An amount without a sale can be paid.** The amount for a consigned car is recorded only when its sale completes. The other two sources, a car bought on account and an opening balance, are owed without a sale, so a rule "no sale, no payment" would stop them wrongly.
- **No partial payment.** See below.
- **Correcting a recorded payment stays off** for the pilot, and the page says so beside the payments.
- **The net figure is gone.** The agreed design pays each side by itself.

## Left for the server

- A partial payment that names the balance the reader saw (`expectedOutstandingMinor` on `recordPartialPayment`), checked in the same transaction and refused with `SUPPLIER_PAYMENT_CHANGED`.
- One answer for "what do we owe all suppliers", per currency, with the oldest due day of each side.
- The side in the link of a due notice. Every notice opens the list on "We owe", also one about what a supplier owes us.
- A printable statement, how many cars a supplier has with us, our orders with them, and a history of the account.

## Five ways this could be wrong, and the test that catches each

1. A partly read account shows an amount or a calm line: "an account read only in part shows no total and no calm line".
2. "We owe nobody" while accounts are unread, or from yesterday's answers: "nothing is said about all suppliers until every account was read", "until its accounts are read, yesterday's say nothing about all suppliers".
3. The two sides are joined: "what we owe and what they owe us stay two amounts".
4. A payment goes out for an amount that has changed, or on an old or cut answer: "an amount that moved while the window was open is said, and nothing is sent", "while the account is read again there is no form, and what was typed is still there after it", "an account that could be read only in part has no form, even when it holds this amount".
5. Someone without the permission sees an amount or the button: "without the cost permission no balance is asked for", "without manage finance there is nothing to pay with".

## Sources

- Convex: [`useQueries`](https://docs.convex.dev/api/modules/react#usequeries), [pagination](https://docs.convex.dev/database/pagination)
- W3C: [dialog pattern](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/), [status messages](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html)
- React: [preserving and resetting state](https://react.dev/learn/preserving-and-resetting-state)
- Earlier records: `2026-11-03-supplier-statement-outstanding-query.md`, `2026-12-27-scrum1207-market-replies.md`
