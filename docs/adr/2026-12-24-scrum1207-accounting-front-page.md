# SCRUM-1207: the accounting front page, and an address for each accounting page

Status: accepted, 2026-12-24. Screens only: no server function, schema or permission changes.
Risk: HIGH, because the page shows money and decides which figures a person sees.

## Problem

`/accounting` opens on a list of setup problems and shows no money. Its eight sections and their inner tabs live in one
page, so most of them have no address: nobody can link to the cheques or to the manual entries.

## Invariant

1. Every figure on the front page is one that a live query returned for this person. The page adds figures only when they
   are bank balances of one currency and every one of them is verified.
2. A figure that was not read, was refused, or was read in part is said in words. It is never shown as zero, and a
   partial figure is never shown as the whole.
3. The page never adds what customers owe to what finance companies owe, and never adds two currencies.
4. Nobody sees a figure, or reaches a page, that they could not reach before.

## Where each figure comes from

| Figure | Query | Needs | Whole only when |
|---|---|---|---|
| Customers owe us, and how much of it is late | `customerFacts.totals` | `view:customers` and `view:finance` | `owing.complete` |
| Finance companies owe us | `claims.financeCompanyReceivableTotals` | `view:finance` | the query answers; it refuses instead of cutting |
| In the banks | `bankAccounts.listBookBalances` | `view:finance` | every account the query returns is `OK` |
| Requests waiting for this person | `approvalFeed.waitingCount` | decided by the query | neither `more` nor `unread` |
| Cheques dated within a week | `collections.summary` | `view:finance` | `incomplete.upcomingCheques` is false |
| Setup problems and entries not posted yet | `accountingSetup.status` | `view:finance` | `hasMorePendingEvents` is false |
| Entries that failed to post | `accountingSetup.listFailedEvents` | `manage:finance` | the first page is the last |

A deleted bank account that still has money, or cannot be verified, is counted: the query returns it for that reason,
and leaves out only a deleted account that holds nothing.

Only failed entries the server marks `retryable` are counted. A retired one stays in that list for good, with nothing to
do about it. When the first page holds only retired ones and there are more, the page says it could not check.

`collections.summary.totalOutstanding` is not used for what customers owe. It does not count the open invoices of sales.
Its `overdueOutstanding` counts a debt due today as late, and `customerFacts.totals` does not.

`dashboardLiquidity.liquidity` is not used. It answers only an owner, or a manager who reads reports, so an accountant
would see nothing.

## Addresses

- `/accounting` is the front page. `/accounting/<part>` is one page for each part. An unknown part is "not found".
- An old link, `/accounting?section=<name>`, goes to the page that now holds that section. Links inside the app point at
  the new address, so that a place on the page, such as `#bank-transfers`, is kept.
- Both routes keep the `view:finance` guard. What a person may do on each page is still decided by the same components and
  the same server checks.
- The existing screens are hosted unchanged at their new addresses. Each one is redesigned in its own change, and its
  address stays the same.

## Left out, and why

- **The cash box and what we owe.** No live query gives an accountant either figure. The page says "in the banks", not
  "we have". A server part adds both later.
- **One total for "owed to us".** Customers, finance companies and suppliers are three reads with three rules.
- **Hiding a door by its last value.** A door is always there. Only the line under it depends on what was read.

## Consequences

- The front page makes up to seven reads. A failed one marks its own part and leaves the rest standing.
- Opening one part no longer loads the other parts' code.
