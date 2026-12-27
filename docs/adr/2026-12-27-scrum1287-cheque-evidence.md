# SCRUM-1287 · Evidence for returning a cleared customer cheque

[Scope](https://autoflowdealer.atlassian.net/browse/SCRUM-1287?focusedCommentId=28204) ·
[Owner sequence](https://autoflowdealer.atlassian.net/browse/SCRUM-1233?focusedCommentId=27567) ·
[Pilot gate](https://autoflowdealer.atlassian.net/browse/SCRUM-760)

## Decision

A new return can change a balance only when it can identify the matching receipt and every
balance that will reopen. Use the original bank for the receipt reversal. A fee can come from
a different explicitly chosen active bank in the dealership's currency. Use one
[atomic Convex mutation](https://docs.convex.dev/database/advanced/occ). A refusal must escape
so even a late posting failure rolls back the entire command.

* Check finance authority, pilot containment and the existing command fingerprint before a
  fresh read. A completed eligible replay returns the first result. Changes to the cheque,
  fee, fee bank or reason conflict. The separate finance-company route stays separate.
* Follow chequeClearing and mirrorCollectionPaymentToCanonical. Require one posted customer
  payment, the corresponding settled canonical payment, sealed receipt and exact cashflow row.
  Reuse findLegacyLedgerRow from the invoice void. Mark just that entry deleted with actor
  and time. Preserve the original payment, its voiding actor and time, and the cheque reason.
* Match each posted event by source and version and check its journal and amounts. A queued
  forward can be cancelled before it posts. A posted sibling under a historical key still
  reverses even when a queued forward exists. Keep deferred reversal for a closed period.
* Reconcile retained credit, later applications and invoice reservations before cancellation.
  An executed payout or paid commission blocks reopening. Compare the complete active allocation
  set with the plans. Reconcile each legacy debt against its canonical customer document and
  surviving allocations once, including repeated applications. Restore each exact amount with
  the existing due-date logic. A fully unallocated cheque needs no original debt.
* Read bounded histories. The existing 100 combined application cap remains. Refuse an
  ambiguous or oversized payment, allocation or cashflow history beyond the 200-row proofs.
  Verify each leg, buyer, account and bank against the original posting rules. Refuse an
  unexpected pending key or a cancelled target still carrying an active application. No automatic backfill or repair of old data.

## Verification and release

SCRUM-316 and SCRUM-317 describe the original missing mirror and silent debt cases.
The serial lifecycle suite compares 19 tables on refusal, with separate coverage of
cashflow, payment history, original bank, fee bank, invoice cancellation, 2110, surviving
payments and replay. The legacy refund and post-delivery switches are opened only by
existing local fixtures. The production containment suite uses the shipped switch.

Retain the pilot refusal. A deployed guard still needs enabled, isolated backend evidence
for authorization, concurrent calls, posted and queued reversals, frozen periods, bank
reconciliation and fee recovery before separate activation. The protected cloud rehearsal
of the pilot refusal does not supply this evidence. No supplier or invoice receipt activation.
