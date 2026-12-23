# SCRUM-1207: what a customer owes, and their deals, on the redesigned customer screens

Status: accepted (coordinator rulings of 2026-12-23). Risk: MEDIUM (read only; money and permission visibility).

## Invariant

A customer's owed equals the sum of the same rows that make up `collections.summary` for that customer. A person without the permission for a fact gets no field for it, never a zero, and a figure that was not read in full says `complete: false`.

## The money rule (`convex/utils/receivableOwed.ts`)

- **Owed** is the sum of `outstandingAmount` over `receivables` in `OPEN`, `PARTIALLY_PAID`, `OVERDUE` and `RESCHEDULED`, the collections rule. The statuses come from one constant.
- **Late** is `dueDate` before the start of today in the dealership's time zone, whatever the stored status says. An instalment due today is not late. `RESCHEDULED` rows count once their new date has passed.
- **Deleted rows are left out.** Nothing sets `isDeleted` on a receivable today (noted at `convex/utils/chequeLifecycle.ts`), so no figure on a live screen differs because of it.

## Who sees what

Every query needs `view:customers` first.

| Fact | Needs | Without it |
|---|---|---|
| Customer count | `view:customers` | refused |
| Owed, late, open debts, owing totals and the top owing names | `view:finance` | field absent |
| Open deal and deal list | `view:sales` | field absent |

This is no wider than the live screens: `collections.summary` and the sales lists ask for the same two permissions.

## Reads

| Query | Reads |
|---|---|
| `customerFacts.forList` (at most 50 customers) | per customer: at most 101 open debts (one allowance across the four statuses, index `by_org_customer_status`), 26 applications, 26 sales, one vehicle |
| `customerFacts.forCustomer` | at most 101 open debts, 101 applications, 101 sales, one vehicle per row |
| `customerFacts.totals` | one aggregate count, at most 2001 open debts, 50 customer names |

Past a cap the figure is what was read, marked `complete: false`. The screen must say so rather than show it as the total.

## Phone search

Stored numbers keep the format they were typed in. A Jordanian mobile typed any of its four ways is looked up in all four (`convex/utils/phoneForms.ts`), so old rows are found without a backfill. Numbers stored with spaces or dashes are still not matched by an exact lookup.

## Not changed, and follow-ups

- `collections.summary`, the aging report and the dashboard are unchanged. For a debt due **today**, `collections.summary` already counts it overdue (`dueDate < now`, and the calendar key is that day's UTC midnight), while this rule does not. The dashboard leaves `RESCHEDULED` out of late debts. Both move to the shared rule with their own redesign (dues).
- No stored phone format change, no backfill, no joining of duplicate customers. The duplicate check still treats `079...` and `+962...` as different numbers.
- A deal that is finance-closed with pending items is not counted as open.
