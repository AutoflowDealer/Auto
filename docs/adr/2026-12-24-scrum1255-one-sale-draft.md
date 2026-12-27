# One sale draft with one price per car (SCRUM-1255)

Status: accepted, 2026-12-24. Part of the system redesign (SCRUM-1207). Revised after an independent design review.

## Context

The new sale wizard keeps the price of a car in two places: a total typed on the form and a list of cars with their own
prices. Typing a price does not change the list, so adding a second car returns the first car to its list price. The
"desired profit" is a second number added to the price at the end. The finance company, the customer and the first
payment live in separate states, each with its own rule for when it is cleared.

A new step order is planned (car and price, how they pay, customer, review). With these states, going back and changing
an answer could leave a figure from the old answer in the quote.

## Decision

Invariant: the price shown for a car is the one selling price of that car for this sale. It is the price checked against
the lowest allowed price, sent for approval, used for the instalments, shown in the review and saved in the quote. For several cars
the server saves the sum of the car prices, whatever total was sent. No draft, resume, link or change of payment type
alters it, drops it, or attaches it to another customer or car without the person seeing it.

### One owner

`components/sales/wizard/saleDraft.ts` holds the draft: a list of cars, each with its price, and the payment answers. The
total is derived from the list. A change of car, price, first payment, years or customer status clears the chosen
finance company, from any step.

### Old drafts

Stored drafts and approval requests hold a price and a desired profit. For one car they are read as one price, their
sum, which is the amount that was approved and quoted. For several cars the stored price of each car is already final and
nothing is added. Reading twice gives the same result as reading once. The stored shape does not change, because the
mobile wizard reads the same row.

### Cash

A cash quote carries no finance company, term, customer status or first payment, whatever was typed before cash was
chosen.

### Customer

The draft holds the customer's id only and the record is read from it. Resuming an approved request starts without a
customer, because the request does not name one. A record that cannot be read (deleted, permission removed or a temporary fault; the screen
cannot tell which) returns the person to the customer step with nobody selected, and the saved draft keeps the stored
id until the person picks a customer.

## Role policy

No permission changes. The server functions, their permissions and their refusals are the same. The screen shows the cost
line only to those who could see it before.

## Not decided here

The lowest allowed price on cash sales is a separate change with its own server rule.

## Amendment for Part C1 — web step order

The web wizard asks for the cars and prices, payment, customer, and review in that order. A cash-only dealership skips
the payment question. A dealership with only instalments goes directly to the finance terms. The recipient name belongs
with the customer information.

The existing sale draft reducer is the precedent for keeping one answer per car. The web wizard applies the same principle
to navigation. `readiness` derives the first unfinished step and the reason for it from the current draft and current
read results. Continue, resume, and Generate use that result. A car or approval result for a different car or price
cannot open a step. A negative first payment has its own message, and zero is allowed when the other terms allow it.
The existing server mutations still enforce their own rules and permissions.

Only an inventory link that omits a price can take the asking price. A stored blank price stays blank. Replacing a
customer clears that customer's eligibility choices and recipient name, and requires a fresh customer lookup before
review. A failed financing read keeps the quote from advancing and shows a message in the wizard. When a quote is
saved and its draft cannot be cleared, the ready page retains the quote and retries only the draft cleanup.
The backend clears a web draft only when its id and save time match the revision the wizard opened or wrote.
If another client saves a newer revision, the ready page keeps it. The unfinished-quote prompt asks before
discarding that newer revision. Existing mobile callers can continue using the legacy draft interface.

While quote generation or a car-sourcing request is pending, the wizard holds navigation until the server
answers. A rejected customer or source-car link lookup leaves the new-sale path available, and a failed
customer search reports the error without closing the page.

Web progress is derived when a draft is opened. The stored shape is shared with the mobile wizard, so the stored
step stays at 1 or 2 and remains at 1 for several cars. A financed draft without a company reopens at the payment
question. A draft spanning several cars also reopens at that question, even though the compatible stored payment type
is cash. A cash draft carries no financing terms.

Evidence for review: `readiness.test.ts` covers stale and unreadable facts, negative first payment, and old draft resume.
`saleDraft.test.ts` and `CarStep.sourcing.test.tsx` cover the price and sourcing transitions. `quotePayload.test.ts`
covers the amount and payment mode sent for quote creation. The signed-in browser checks exercise the sale entry paths.
The saved price, customer replacement and null-read cases are in `SalesWizardOpening.test.tsx`. Financing refusal and
quote cleanup retry are in `SalesWizard.test.tsx`.

[React guidance on consolidating related updates in a reducer](https://react.dev/learn/extracting-state-logic-into-a-reducer)
[Convex transaction semantics](https://docs.convex.dev/database/advanced/occ)
