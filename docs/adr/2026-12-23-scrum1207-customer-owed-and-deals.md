# SCRUM-1207: what a customer owes, and their deals, on the redesigned customer screens

Status: accepted (coordinator rulings of 2026-12-23). Risk: MEDIUM (read only; money and permission visibility).

## Invariant

A customer's owed is what the books can show they still owe on open collections rows and on the invoices of their sales, each debt once. A person without the permission for a fact gets no field for it, never a zero, and a figure that was not read in full says `complete: false`.

## The money rule

Owed is returned as a total and its two parts.

- **Collections part**: `outstandingAmount` over `receivables` in `OPEN`, `PARTIALLY_PAID`, `OVERDUE` and `RESCHEDULED`, the `collections.summary` rule. The statuses come from one constant (`convex/utils/receivableOwed.ts`). Deleted rows are left out; nothing sets `isDeleted` on a receivable today (noted at `convex/utils/chequeLifecycle.ts`).
- **Invoice part**: `receivableDocuments` of a sale (`sourceType "sales"`) that are invoices, payer the customer, `OPEN` or `PARTIALLY_PAID`. The balance is `outstandingFromReceivableDoc` (original minus active allocations; a cancelled document is zero), the same reader the ledger screens use. A posting proof is not required: the balance rule only.
- **Late** is a due date before the start of today in the dealership's time zone, whatever the stored status says. Due today is not late. A due date stored as a moment, not a date key, is read as the dealership's day of that moment.
- An invoice always has a due date. For an ordinary sale it is the sale date, and for an approved unpaid balance the promised date, so a sale with no agreed date reads late from the next day. The aging report reads it the same way.
- A sale recorded without its money receipt reads as owed, because that is what the books say.
- All three queries decide a sale's invoice with one check. The document counts only when its sale exists, belongs to the dealership and has the document's customer. A document that names no such sale is not added and the figure is `complete: false`.
- The invoice a sale points to (`canonicalReceivableDocumentId`) is the one that counts, before any status is looked at. If it is that sale's own invoice and it is paid, the sale owes nothing and another open document of it is a stale copy. If it was cancelled, reversed or written off, or is not that sale's invoice, no open document counts and the figure is `complete: false`.
- A sale that points to nothing is owed by its only open invoice. If it has several, none counts and the figure is `complete: false`.

### One debt is never in both parts

- A collections row can no longer name a sale: the writers refuse it (`assertNoSaleIdOnNewReceivable`).
- The open invoice is the books' authority. An old row that names the sale of an open invoice of the same customer is left out and the invoice counts; if the two amounts differ, the figure is `complete: false`. This holds when the invoice's amount cannot be given (another currency, too many allocations, no room left, or two invoices and no pointer): the old row stays out and the invoice adds nothing. A row that names another customer's sale hides nothing.
- A collections row's own canonical mirror has `sourceType "legacy_receivable"`, which the invoice part does not read.
- A finance company's share is a different document (`payerType FINANCE_COMPANY`, `sourceType finance_application`) and is never counted as the customer's.
- Only an allocation of the dealership, in the invoice's currency, pays an invoice.

### What `complete: false` can mean

The amount shown is what could be added honestly, and is not the whole figure when:

- a cap was passed or the transaction had no room left (debts, sales, invoices, allocations, a customer or a car);
- an invoice is in another currency than the dealership's: it is not summed;
- an invoice has more than 200 allocations: it gives no amount;
- an old row marked `REFUNDED` still shows money open: whether it is owed cannot be told, so it is not added;
- an old row and the invoice of the same sale disagree;
- an invoice names no sale of its customer, or a sale has an open invoice that cannot be told to be its own (several and no pointer, or a pointer to something else), or more than 20 receivable documents.

`customerFacts.forList` also carries a `complete` flag for the list. When there is no room to check every id asked for, the unchecked ids have no row and the flag is false. An id is never returned before its customer is read and found to be the dealership's.

### Not counted

A standalone older receivable document that belongs to no sale (the former `subledger.createReceivable`) is not counted and does not mark the figure incomplete.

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
| `customerFacts.forList` (at most 50 customers) | per customer: 100 open collections rows, 25 sales each with up to 20 receivable documents and its invoice's allocations, 25 applications, one car |
| `customerFacts.forCustomer` | 100 open collections rows, 100 sales each with up to 20 receivable documents and its invoice's allocations, 100 applications, one car per row |
| `customerFacts.totals` | one aggregate count, 2000 open collections rows, 2000 open receivable documents with their sales and allocations, 50 customer names |

`asOf` chooses the dealership's day. A screen passes a value that stays the same all day, so the query stays cached, and moves it on at midnight.

## Phone search

Stored numbers keep the format they were typed in. Everything the search found before is still found, in the same order. After it, a Jordanian mobile typed as `07...`, `+9627...`, `009627...` or `9627...` is also looked up in the other forms (`convex/utils/phoneForms.ts`), only while the list has room. Another country's number, a number with no prefix and text add nothing. Numbers stored with spaces or dashes are still not matched by an exact lookup.

## Not changed, and follow-ups

- `collections.summary`, the aging report and the dashboard are unchanged. For a debt due **today**, `collections.summary` already counts it overdue, while this rule does not. The dashboard leaves `RESCHEDULED` out of late debts. Both move to the shared rule with their own redesign (dues).
- While the customer aggregate is being rebuilt the customer count is short, the same as on the live dashboard. Follow-up.
- No stored phone format change, no backfill, no joining of duplicate customers. The duplicate check still treats `079...` and `+962...` as different numbers.
- A deal that is finance-closed with pending items is not counted as open.
