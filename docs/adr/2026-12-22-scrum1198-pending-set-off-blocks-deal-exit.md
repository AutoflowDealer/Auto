# SCRUM-1198: a waiting set-off request blocks cancelling or unwinding the deal

Status: built, awaiting review. Risk: HIGH (money). Related: SCRUM-1068 (ADR 2026-12-08), SCRUM-693, SCRUM-974.

## Invariant

A set-off request is never pending, and never becomes approved, on a deal that is cancelled or being unwound. A refusal writes nothing.

## Finding (reproduced in convex-test on 5076d1d55)

A closed deal with a PENDING request could be cancelled: the sale was reversed and the request stayed pending. Approval was already refused there (`FORWARD_SET_OFF_NOT_CLOSED`, `DEAL_UNWIND_ACTIVE`); the missing half was the exit side.

## Doors

| Door | Decision |
|---|---|
| `applications.cancelApplication`, CLOSED | Refuses `DEAL_EXIT_SET_OFF_PENDING`, after the authority and manager checks. |
| `dealUnwind.startDealUnwind` | Same refusal; `unwindStatus.canStart` shares the function. |
| `dealUnwind.finishDealUnwind` | Same refusal, for a request left from before the unwind; `canFinish` shares it. |
| `recordDealUnwindForwardReturn`, `abandonDealUnwind` | Unchanged: neither ends the deal. |
| `cancelApplication`, any other status | Unchanged: a request is created only on a CLOSED deal, and CLOSED is left only by cancel or unwind. |
| `sales.update` to CANCELLED, `sales.softDelete` | Unchanged: they already refuse a financed or completed sale. |
| Request | Unchanged: refuses a deal that is not CLOSED or is being unwound. |
| Approve | Unchanged: re-judges the deal at the instant of approval. |
| Withdraw (`cancelFinanceCompanyForwardSetOffRequest`, also how a request is rejected) | Unchanged: no deal-state check, so nothing gets stuck. |

There is no reject door, no expiry and no automatic decision. Organization reset and purge delete the rows with the deal.

## Role policy

No permission changes. The refusal runs after the existing checks, so a caller without cancel or unwind authority learns nothing new. A caller with that authority but without View Finance learns that a request is waiting, never its amount or text.

## Screen

Backend only. No page file changes: the deal page is being rebuilt under SCRUM-1200.

- The cockpit's `mayCancelFinalized` is false while a request waits, so the current page hides Cancel once the backend is deployed. Its hint then reads the general forward-payment or manager sentence, not one about set-off.
- A cancel or unwind refusal already shows by its code in the viewer's language (`getLocalizedErrorMessage`, `ServerError_<code>`).
- For SCRUM-1200: do not offer Cancel while `pendingForwardSetOff` is served, and say the request has to be approved, rejected or withdrawn first.

## Concurrency

Convex mutations are transactions: a thrown error commits none of the writes (https://docs.convex.dev/functions/mutation-functions), and optimistic concurrency control is serializable, retrying a mutation whose read set changed (https://docs.convex.dev/database/advanced/occ). The exit reads the PENDING index range and writes the application; the request reads the application and inserts into that range. That a concurrent pair conflicts is inferred from those two statements; convex-test serialises and cannot prove it.

## Limits

- No data repair. A request already stranded stays PENDING until a person withdraws it.
- "Approve" is not possible on a paid deal (`FORWARD_SET_OFF_DISBURSED`); withdrawing is the way out there.
- Approving a request on an unpaid closed deal leads to the existing live-set-off refusals.
- The cash payment door still does not refuse while a request waits (SCRUM-1122 hides it on screen only).

## Five ways this could be wrong

1. A door ends a deal without going through cancel or unwind (searched: writers of CANCELLED on applications and sales).
2. Two PENDING rows exist and `.first()` hides one; harmless, any one row refuses.
3. A PENDING row carries another organization's id; the index is keyed by the deal's own organization, as the cockpit read is.
4. A deal cancelled between request and approval by a data repair; approval re-reads the status and refuses.
5. A caller relies on the old cancel succeeding with a request waiting; it now gets a coded refusal.
