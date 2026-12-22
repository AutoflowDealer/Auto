# Handover refuses an approval excess the close cannot post (SCRUM-1202)

Status: accepted, 2026-12-22. Part of the deal page redesign (SCRUM-1200).

## Context

When the finance company's approved financing F plus the customer's first payment P is above the approved value A, the
excess E = F + P - A is dealer income (SCRUM-613, owner rulings 25968 and 25987). `approvalExcessRefusal` decides which
deals with an excess can be posted. The payment to the finance company and `finalizeDeal` both ask it. Vehicle handover
does not, and handover seals the deal's figures. A deal with an excess that cannot be posted can therefore lose its car
and then be refused at every later step.

## Decision

Invariant: a financed deal's car is not handed over while the approval excess on it is one that the finance-company
payment and the close would refuse.

- `executeRegisterVehicleHandover` calls `approvalExcessRefusal` after the first-payment and cash-balance checks and
  before its only write.
- It passes the first-payment evidence it has just read. `readDeliveredFirstPaymentEvidence` answers only for a
  delivered deal, so without this a customer payment confirmed before handover would be refused as unproven.
- The refusal at handover has its own code, `HANDOVER_APPROVAL_FIGURES_UNPOSTABLE`, with English and Arabic text. The
  close's own texts talk about finalizing and are not translated by the handover screen.
- Nothing changes for a deal without an excess, for a cash deal, or for a deal already handed over. There is no schema
  change, no data migration and no new posting.

After a READY first payment only two of the refusal's reasons can still occur at handover: an unsupported deal shape and
an excess above the held deposit. The unproven-payment reason is already refused earlier by the first-payment check.

## Who may do what

`register:vehicle_handover` stays the only permission for the action. The excess is a finance figure, so the handover
message is one sentence for every caller: the approved figures need the accountant's review. It does not mention an
excess or an amount. A caller with finance access sees a reason in the deal's closing readiness. Before handover that
reason can be wrong when part of the first payment was paid directly to the finance company: readiness reads the payment
evidence only for a delivered deal, so it reports the payment as unproven. That fault is older than this change and is
tracked separately.

## Consequences

- The way out is to reopen the approval and record it again with corrected figures, before handover. That needs the
  approval permission.
- A consigned car whose finance company really approved an excess has no posting yet, so the car stays until the approval
  or the first payment changes. Posting a consigned excess would be a separate decision.
- Two corrections made after handover can still create such an excess. They are tracked separately and not covered here.
