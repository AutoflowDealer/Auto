# A read returns only what the caller's role may see

Status: accepted for SCRUM-728 and SCRUM-31 (one pull request). SCRUM-501 deferred; SCRUM-526 and SCRUM-525 held.
ADR required before a permission PR by SCRUM-760 c24361. Tests: `convex/financeReadLimits.scrum728.test.ts`.

## Invariant

A query, notification or refusal returns only the fields the caller's role may see. No public query returns raw rows that hold
restricted fields. This follows OWASP API3:2023 (check the caller's right to each returned property, do not serialize whole
objects, return the minimum) and the Convex rule that every public function is callable by anyone and checks access itself.
A screen that does not show a field is not a boundary.

Precedents in this repo: `projectFinanceApplication` (SCRUM-117), `projectSaleRow` with `canReadVehicleCost` (SCRUM-886),
`failedEventSummary` / `listFailedEvents` (SCRUM-226), `redactClosingReason` (SCRUM-414), `STATEMENT_PERMISSIONS` (SCRUM-902).
The shared cause: the decision is made on the server, from the role, at the door that serves the value.

## Decision

**SCRUM-728.** `accountingOutbox.listPending` requires `view:finance`, `view:cost_price` and `manage:finance`, and returns an explicit
field list, never the stored row. `payload` and `lastError` stay for that audience (the ruled SCRUM-902 scenario expects the
payload). Every current caller outside the app (rehearsal harness, explorer scripts, browser ledger helper) signs in as an owner.

**SCRUM-31.** Notification types and recipients are unchanged. A money `amount` in notification data is served only to a
recipient who may read that figure on its own screen. One rule (`notificationDataForRole`) is applied twice: when the row is
written (so email, WhatsApp and push carry the same answer) and when it is read (so stored rows are covered without a
migration). A type that is not classified loses its amount. No new notification type.

| Amount in | Screen query that shows the figure today | Served to a recipient holding |
|---|---|---|
| `application.created` (disbursement confirmed) | none: its sentence prints no amount | nobody; the writer no longer stores it |
| `collection.approval_requested` | `collections.listApprovals` (`approve:requests`); `collections.listReceivables` (`view:finance`) | any of `view:finance`, `approve:requests` |
| `collection.reconciliation_submitted` | `collections.listReconciliations` (`view:finance`); the review mutation takes `approve:requests` but no query serves it the figure | `view:finance` |
| `collection.cheque_returned` (also `financeReturn.ts`) | `collections.listCheques` (`view:finance`) | `view:finance` |
| `collection.payment_recorded` | `collections.listPayments` (`view:finance`) | `view:finance` |
| `collection.receivable_created`, `plan_created` | `collections.listReceivables` (`view:finance`) | `view:finance` |
| `transaction.recorded` (no writer today) | `transactions.list` (`view:finance`) | `view:finance` |
| `deposit.created` / `released` / `expired` | `deposits.listByVehicle` (`view:vehicles`); quote allocation (`view:sales`) | any of `view:sales`, `view:vehicles` |
| `expense.created` | `expenses.list` (`view:expenses`; vehicle-linked rows also need `view:cost_price`) | all of `view:expenses`, `view:cost_price` |
| `depositRequest.*`, `collection.approval_responded`, `accounting.prepaidCorrectionRequested`, supplier obligations | chosen by the writer | unchanged |

Default MANAGER therefore keeps every notice. It keeps the amount on approval requests, deposits and expenses, and loses it on the
other collection notices, including finance-company cheques. A redacted notice uses a `_MessageNoAmount` sentence (precedent: SCRUM-901).

Limits of this rule.

- A request raised without `requestedAmount` (allowed for every type except a refund) sends the receivable's outstanding balance,
  which `listApprovals` does not show an approver. This is unchanged from `main`, kept so that an approver knows the size of what
  they are asked to cancel or reschedule, and it awaits an owner ruling.
- The deal cockpit shows the amount still due from a finance company to `confirm:finance_disbursement`; the returned-cheque notice
  stays on `view:finance` because it shares its type with customer cheques.
- "chosen by the writer" types are not cut again after a later demotion, on read or otherwise.
- A queued email, WhatsApp or push keeps the decision made when the notice was sent.
- A member being offboarded is still a recipient where the writer included them, but is sent no amount.

A fan-out passes the role it already read into `dispatch`, so the rule adds no query per recipient.

## What is left of SCRUM-31

The disbursement notice still uses the `application.created` sentence ("submitted a new finance application for {customerName}"),
which is wrong, and it passes no customer name. This pull request does not fix that, so SCRUM-31 stays open.

## Deferred and held

- **SCRUM-501:** deferred. It affects legacy retired-mode deals only, returns a status code only and discloses no money. SCRUM-414 R1
  already points to the fix (`redactClosingReason`).
- **SCRUM-526, SCRUM-525:** held since 2026-10-01 (SCRUM-525 comment 21547) until an owner rules the tiers. SCRUM-886 has since
  moved `commissionBase` to FINANCE and margin and entitlement to COST; `consignedSupplierGrossReceiptMinor` is still `PUBLIC_LEGACY`.

## Needs an owner ruling

1. Which tier sees each sale economics value (margin, supplier entitlement, gross receipt, approved amount, contribution)?
2. Are fees, commission, profit rate, instalment and financed amount on a quote visible to sales staff?
3. Which live finance-company rules may sales staff see?
4. Does `manage:finance` imply `view:finance`? (Affects the last table row for a custom role with manage and without view.)
5. May an approver be told the receivable's outstanding balance when a request names no amount? Today they are, as on `main`.

The fix for 526 must close these doors together with `quotes.get` and `listQuotesByCustomer`: `customers.getRelations`,
`applications.get` and `finance.listCompanies`.

## What could break

- The website follows `main`, the backend is deployed by hand. No new function or type, so either order is safe.
- A build without the `_MessageNoAmount` sentences shows the literal `{amount}` to a recipient whose amount was withheld.
  `application.created` never printed an amount, so no build changes there.
- A caller of `listPending` without `manage:finance` is now refused.

## Five ways this could be wrong

1. Money can still travel in another key or in free text (a reason, a title, a legacy `title`/`message` row).
2. The permission chosen for a type may be wider than the screen that shows the figure (a vehicle expense also needs cost access
   on the vehicle screen).
3. A role change after sending does not recall an email or push already delivered.
4. An older mobile build shows `{amount}` for a withheld value.
5. A `listPending` caller outside this repository may use a field that is no longer returned.