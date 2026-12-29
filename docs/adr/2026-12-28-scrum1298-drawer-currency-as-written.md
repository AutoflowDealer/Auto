# A cash drawer opens only in the currency its amount was written in (SCRUM-1298)

Status: accepted for review. Surface: `convex/cashDrawer.ts` (`open`), `convex/orgSettings.ts` (`upsert`).

Tests: `convex/cashDrawerCurrency.scrum1298.test.ts` unless another file is named.

## Invariant

The opening amount of a cash drawer is stored only in the currency it was written in.

A caller sends that amount in minor units. The server reads the organization's currency when it writes. If the currency
changes in between, 12.34 written in USD (1234) is stored as 1.234 JOD.

## Decision

1. `cashDrawer.open` takes an optional `expectedCurrency`: the currency that was shown beside the amount. When it is sent and
   is not the organization's currency, the server refuses with the code `CASH_DRAWER_CURRENCY_NOT_AS_ENTERED` and both
   currencies, and stores nothing (test: "12.34 written in ... is refused after a switch"). This follows
   `financialAudit.createManualJournal` (SCRUM-1142) and uses the same comparison, `canonicalCurrency`. As there, a code that
   the product does not support is not a match, even with itself, because its amounts have no known scale (test: "a currency
   the product does not support is not confirmed").
2. A cash drawer session locks the organization's currency, like the other records in `orgSettings.upsert`, with the same
   message. All four statuses count (test: "a session that is ..."). An open session's later movements and count are minor
   units in the session's own currency, and a finished one is still shown. The check reads one row by the existing index
   `cashDrawerSessions.by_org`.

The two parts need each other. The first stops an amount from being written in the wrong currency. The second stops a
dealership that has drawers from changing its currency under them.

`bankAccounts.create` needs no change: the currency is sent with the balance.

## Who may do it

Permissions do not change. Opening a drawer needs `manage:finance`. Changing the currency keeps its present rule.

## What an older client sees

- It does not send `expectedCurrency`, so its drawer opens as today (test: "an older client that sends no currency"). The gap
  stays open for that client until it sends the field.
- A dealership whose only record is a drawer session can no longer change its currency. The web settings page has words for
  the message (`components/settings/serverSentences.ts`). The mobile settings screen shows its general error, as it does for
  the other records in the lock.
- A client that sends the field to an older server is refused by the argument validator. The server therefore goes live first.

## Impact

| Area | Answer |
|---|---|
| Writers | `cashDrawer.open` holds the only insert of a session. `orgSettings.upsert` is the only public door that sets a chosen currency. The other inserts of a settings row (social integrations, commission mode) use the default. |
| Readers | The approval and its list of banks use `session.currency`. The drawer screen shows and sends amounts at the scale of the organization's currency, so it is right only while the two are equal. The lock keeps them equal from now on. The cash transfer check looks at the status only. |
| Rows that exist | Not touched and not converted. A session that was already stored at the wrong scale stays as it is. A dealership whose drawers and settings already differ stays so, and can no longer switch back by itself. |
| States | All four lock. No function deletes a session, so the lock does not end. |
| Reversal | A refused opening leaves nothing to undo. |
| Repeated call | A second opening for the same branch is refused as before, and that check comes first (`convex/accountingPhase15.test.ts`, "cannot open a second session"). |
| Tenancy | Both reads use the organization that the caller was checked for (test: "another dealership's session does not"). |
| Ledger | Opening posts nothing. The approval posts in the session's currency, as before. |
| Audit | The session keeps who opened it and its currency. A refusal is not recorded, as with the other refusals. |
| Financial reset | `convex/orgFinancialReset.ts` already refuses while drawer sessions exist (`cashDrawerStatePresent`), so the lock adds no new dead end there. |
| Screens | None changes here. The drawer page sends the field in a later change, after this one is live. |
| Rollback | Both parts can be taken back without a data change. A client that sends the field must be taken back first. |

## How this could be wrong, and what catches it

| Risk | Caught by |
|---|---|
| The comparison works in one direction only | a switch from JOD to USD, and one from USD to JOD |
| A refused opening leaves something behind | a snapshot of every table before and after |
| The field becomes required, and the live screen stops working | an opening without the field |
| Only an open session locks | a session at each of the four statuses, with no other record in the lock |
| Another dealership's session locks this one | a session in one organization, a switch in the other |

[Convex runs mutations as serializable transactions](https://docs.convex.dev/database/advanced/occ), so an opening and a
currency change behave as if one came first. If the opening is first, the change finds the session. If the change is first,
the opening reads the new currency. The test harness runs calls one after another, so it cannot show this under load.

## Not covered

A dealership that opened its first drawer in the wrong currency must ask for support to change it, as after its first
expense or quote.
