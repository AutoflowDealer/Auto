# SCRUM-1207: what a customer owes, and their deals, on the redesigned customer screens

Status: accepted (coordinator rulings of 2026-12-23). Risk: MEDIUM (read only; money and permission visibility).

## Invariant

A customer's owed is every amount the customer still owes on the books, each debt once: the open collections rows plus the open balances of their sale invoices. A person without the permission for a fact gets no field for it, never a zero, and a figure that was not read in full says `complete: false`.

## The money rule

Owed is returned as a total and its two parts.

- **Collections part**: `outstandingAmount` over `receivables` in `OPEN`, `PARTIALLY_PAID`, `OVERDUE` and `RESCHEDULED`, the `collections.summary` rule. The statuses come from one constant (`convex/utils/receivableOwed.ts`). Deleted rows are left out; nothing sets `isDeleted` on a receivable today (noted at `convex/utils/chequeLifecycle.ts`).
- **Invoice part**: `receivableDocuments` of a sale (`sourceType "sales"`) that are invoices, payer the customer, `OPEN` or `PARTIALLY_PAID`. The balance is `outstandingFromReceivableDoc` (original minus active allocations; a cancelled document is zero), the same reader the ledger screens use. A posting proof is not required: the balance rule only.
- **Late** is a due date before the start of today in the dealership's time zone, whatever the stored status says. Due today is not late. A due date stored as a moment, not a date key, is read as the dealership's day of that moment.
- An invoice always has a due date. For an ordinary sale it is the sale date, and for an approved unpaid balance the promised date, so a sale with no agreed date reads late from the next day. The aging report reads it the same way.
- A sale recorded without its money receipt reads as owed, because that is what the books say.

### One debt is never in both parts

- A collections row can no longer name a sale: the writers refuse it (`assertNoSaleIdOnNewReceivable`).
- An old row that still names a sale stands for that sale's invoice; the invoice is left out.
- A collections row's own canonical mirror has `sourceType "legacy_receivable"`, which the invoice part does not read.
- A finance company's share is a different document (`payerType FINANCE_COMPANY`, `sourceType financeApplications`) and is never counted as the customer's.

## Who sees what

Every query needs `view:customers` first.

| Fact | Needs | Without it |
|---|---|---|
| Customer count | `view:customers` | refused |
| Owed, late, open debts, owing totals and the top owing names | `view:finance` | field absent |
| Open deal and deal list | `view:sales` | field absent |

This is no wider than the live screens: `collections.summary` and the sales lists ask for the same two permissions.

A stored reference to another organisation's sale, customer or car gives no name and no id. A debt on our books keeps its amount in our totals.

## Deals

One deal is one commercial deal (`dealId`), else one application and its sales, else one sale. `moreVehicles` counts the cars beyond the one named. An application speaks for its deal. Open is an in-flight application (`IN_FLIGHT_FINANCE_STATUSES`) or a pending sale.

## Reads

Reads run one at a time and each asks the transaction for room first (`convex/utils/transactionReadHeadroom.ts`); when there is none, or a cap is passed, the answer says `complete: false`. Overdue rows are read first.

| Query | Caps |
|---|---|
| `customerFacts.forList` (at most 50 customers) | per customer: 100 open collections rows, 25 sales each with its invoice and allocations, 25 applications, one car |
| `customerFacts.forCustomer` | 100 open collections rows, 100 sales each with its invoice and allocations, 100 applications, one car per row |
| `customerFacts.totals` | one aggregate count, 2000 open collections rows, 2000 open receivable documents with their allocations, 50 customer names |

`asOf` chooses the dealership's day. A screen passes a value that stays the same all day, so the query stays cached, and moves it on at midnight.

## Phone search

Stored numbers keep the format they were typed in. Everything the search found before is still found, in the same order. After it, a Jordanian mobile typed as `07...`, `+9627...`, `009627...` or `9627...` is also looked up in the other forms (`convex/utils/phoneForms.ts`), only while the list has room. Another country's number, a number with no prefix and text add nothing. Numbers stored with spaces or dashes are still not matched by an exact lookup.

## Not changed, and follow-ups

- `collections.summary`, the aging report and the dashboard are unchanged. For a debt due **today**, `collections.summary` already counts it overdue, while this rule does not. The dashboard leaves `RESCHEDULED` out of late debts. Both move to the shared rule with their own redesign (dues).
- While the customer aggregate is being rebuilt the customer count is short, the same as on the live dashboard. Follow-up.
- No stored phone format change, no backfill, no joining of duplicate customers. The duplicate check still treats `079...` and `+962...` as different numbers.
- A deal that is finance-closed with pending items is not counted as open.
