# A supplier receipt names an account of its own dealership

Status: accepted for SCRUM-776. The same change adds the missing regression test for SCRUM-206.
ADR required before a money PR by SCRUM-760 c24361. Tests: `convex/tenancyStoredLinks.scrum776.test.ts`.

## Problem

`supplierReceivables.recordReceipt` accepts an optional `receiptAccountId` and stores it on the claim without checking
that the account belongs to the caller's organization. No web or mobile screen sends the field, and no report reads it:
the journal takes its account from the receipt method. The harm is a stored link to another dealership's account.

`sourcingPayables.markPaid` and `sourcingPayables.recordPartialPayment` had the same gap for `paymentAccountId`
(SCRUM-775) and now call `requireOwnedRow`.

## Invariant

An id that a caller supplies belongs to the caller's organization before it is stored. A refused receipt leaves the
claim, the journal and the audit log unchanged.

## Decision

Call `requireOwnedRow` for `receiptAccountId` before the claim, the journal or the audit log is written, as the two
payable commands do; the refusal also rolls back the idempotency record.
An account of another organization and an account that does not exist get the same refusal, so the answer does not
reveal that the other account exists.

The receipt's amount, date and account checks sit together in `convex/utils/supplierReceiptInput.ts`, because
`supplierReceivables.ts` is over the source size limit and may not grow. The amount and date checks move unchanged.

SCRUM-206 needs no code. The reservation expiry job already names a vehicle and a customer only when they belong to the
reservation's own organization (`expireReservationRow` in `convex/utils/vehicleReservations.ts`). No test holds that
rule, so this change adds one.

## Who may do what

Nothing changes. `recordReceipt` still needs `manage:finance`, and that check still runs first.

## Considered and left out

- **Removing the field.** A stored row may hold it, and older clients may send it. Removal is a separate change.
- **Teaching `scripts/tenantWriteGuard.ts` to flag every id stored as a field value.** It would judge every command in
  `convex/`, so it is its own change with its own list of findings.
