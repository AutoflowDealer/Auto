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
