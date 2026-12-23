# An approval excess on a consigned car posts as dealership income (SCRUM-1229)

Status: proposed, 2026-12-23. Replaces the consigned part of the SCRUM-1202 decision.

## Context

A is the value the finance company approved, F the financing it approved, P the customer's first payment, H the deposit
the dealership holds, S the supplier's entitlement after any concession, R what the customer still owes the dealership
and K = A + R. When F + P is above A, the excess is E = F + P - A.

On a car the dealership owns, E posts as revenue (SCRUM-613). On a consigned car, `approvalExcessRefusal` refuses the
payment to the finance company, the handover and the close, because the consigned posting has no line for E and the
entry would be out of balance by E. The owner ruled on 2026-12-23 (SCRUM-1229 comment 27606) that the excess is the
dealership's income, needs no review, and that this includes consigned cars.

## Decision

Invariant: on a consigned deal with an excess, the journal recognises exactly K - S + E less any contra-revenue; the
supplier is owed or claimed exactly what he would be without E; the finance company is owed H - E; and every screen and
report that shows the deal's net revenue reads that same figure.

1. **Posting.** The consigned branch of the sale posting adds one credit line of E, labelled "Approval excess", on both
   settlement routes. No other line changes, because the plan already reduces the finance company payable to H - E.

   | | Through the dealership | Direct to the supplier |
   |---|---|---|
   | Debit | finance receivable A, deposit H, customer R | supplier claim A - S, deposit H, customer R |
   | Credit | finance payable H - E, supplier S, commission K - S, excess E | finance payable H - E, commission K - S, excess E |

2. **Account.** The line goes to 4170 (consignment commission revenue), not to 4100 (vehicle sales). 4100 is kept free of
   agency sales so that turnover can leave out cars the dealership never owned, and `sourcedAgentImpact.ts` reads any
   4100 credit on a consigned sale as one posted on the wrong basis. The separate line keeps E apart from the commission.
3. **Frozen figures.** `sale.financedNetRevenue.minor` includes E, as on an owned car. A new optional field
   `financedNetRevenue.approvalExcessMinor` holds E when it is above zero. No existing consigned sale needs it: until now
   every one with an excess was refused.
4. **Commission.** E does not raise the salesperson's commission (SCRUM-613 comment 26026). The completion compares its
   commission base with the frozen net revenue less E, and the later recalculation subtracts the frozen E. A frozen E
   that is not a whole number above zero, or that is in a currency other than the organisation's, refuses the
   recalculation with the existing code.
5. **Refusals.** `approvalExcessRefusal` stops refusing a consigned car and the direct route. It still refuses a manual
   finance company, missing approved figures, a missing vehicle, a first payment that is not proven, an excess above the
   held deposit, and a direct payment above the unfunded part. On the direct route there is no first-payment evidence, so
   P must be wholly held by the dealership.

A manual finance company stays out: its amount above the sale price already posts through K (ADR 2026-11-30, decision 7).

## Who may do what

No permission changes. The same people may record the payment, hand over the car and close the deal. E is hidden wherever
the consigned net revenue is hidden today, because together with the approval it reveals the supplier's price.

## What was checked and does not change

- The financed sale plan, its fingerprint and the payment to the finance company already carry E on both routes.
- The supplier claim, the supplier's entitlement ceiling and `consignedMarginMinor` are worked out from K and S.
- Management profit already adds E as its own line for both kinds of car.
- Unwinding reverses the sale entry line by line, so E is reversed with it. Its existing limits stay.
- No data migration. A consigned deal refused before this change can continue once it is deployed.

## Consequences

- The scenario `excess-on-a-consigned-deal-is-refused-at-handover` is retired under comment 27606, which must be on main
  first. New scenarios record the two routes, the commission base and the recalculation.
- Checks that compare 4170 with K - S must add E when a deal has one. The rehearsal and browser oracles have no such deal
  today.
- The deal page says that the excess is the dealership's income in a later change, after this one is deployed.
- A company that sends only the financed part is SCRUM-1119.
