# The main dashboard counts cars itself and takes every money figure from an existing authority

Status: Proposed. [SCRUM-1191](https://autoflowdealer.atlassian.net/browse/SCRUM-1191)

The owner chose the "Car by Car" dashboard on 2026-12-22 and asked for all of its capabilities in production. It shows each car sold this calendar month beside last month's, unconfirmed finance payouts, deals to deliver, quiet leads, ageing stock and cash. `convex/dashboardShowroom.ts` adds four read-only queries for the counts. They write nothing.

**Invariant**

A figure on the dashboard cannot disagree with the page that owns it:

- Month revenue is `reports.getSalesAndProfitReport`, called with the month bounds `soldCars` returns. The dashboard never adds up sale prices.
- A deal's price is `dealListRow.figures`, under that query's own permissions.
- "Payout not confirmed" and "ready for handover" are `applicationReason`, now in `lib/deals`, the same function the Deals page runs.
- A quiet lead is `isStaleLead`, now in `lib/leads`, the same function the Leads page runs.
- The one amount the new file returns is the asking total of the ageing cars. It is an exact sum, and it is null when a listed car has no price or the list is incomplete.

Months are calendar months in the organization's time zone. A read that reaches its cap returns `complete: false`.

**Role policy**

| Query | Permission | Why that one |
|---|---|---|
| `soldCars`, `waitingDeals` | `view:sales` | the Deals list serves the same facts |
| `quietLeads` | `view:leads` | the Leads list serves the same facts |
| `agingStock` | `view:vehicles` | the vehicle list serves the asking price |

No permission is added or widened. Customer names, cost and profit are not returned.

## Considered Options

- **Extend `dashboard.stats`.** Rejected. Its month is a rolling 30 days, it re-runs on any change to many tables, and its own revenue logic is already hard to keep aligned with the reports.
- **One combined query.** Rejected. One permission would have to cover four, or the query would return partial shapes, and any lead edit would re-run the sales reads.
- **Count in the browser from the paginated lists.** Rejected. A count of loaded rows is not a count of the organization's rows.

## Consequences

- The queries reach production before the screen that calls them.
- Closed applications only grow. Past 500, unconfirmed payouts are shown as "at least", until an index on the unpaid state replaces the scan.
