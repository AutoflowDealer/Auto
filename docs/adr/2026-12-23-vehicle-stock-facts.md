# Vehicle stock facts for the redesigned Cars page

SCRUM-1207, build-order row 1.6, slice 1. Read only: `convex/vehicleStock.ts`.

## Invariant

- Every row and every count belongs to the caller's organisation and needs `view:vehicles`. A car is
  answered only if `vehicles.list` would show it (not deleted).
- No cost, minimum profit, profit or commission is in either answer, for any role. A waiting edit
  request contributes its asked selling price and status only; the rest of its payload never leaves.
- A figure that could not be counted in full carries `complete: false` or `waitingComplete: false`.
  An asked car that was not read is named in `notRead`, so it is never taken for deleted.
- A date that is not stored is not estimated.

## Who sees what

| | `view:vehicles` | approver (`edit:vehicles` or system owner) |
|---|---|---|
| stock age, last recorded price change, counts | yes | yes |
| waiting status requests | the newest per car (the one `vehicles.list` shows) and own requests | all |
| that a car has a waiting edit request | yes | yes |
| who asked, when, and the price or status an edit asks for | own requests only | all |
| `newCarRequests` | absent | yes |

The requester's name is given only when that person has an active membership in the organisation: a
membership with an `offboardingStatus` gives `null`.

`vehicleEdits.getHistory` already returns edit requesters and asked prices to any member. This
module does not rely on that wider reader and keeps the rule of the two `listPending` queries.

## Definitions

- **On order:** `sourceType` `SOURCED`, no `arrivedAt`, and the status, or the status a hold took it
  from, is `SOURCING`.
- **In stock:** not deleted, not `SOLD` or `ARCHIVED`, and not on order.
- **Since:** `arrivedAt` (basis `ARRIVED`), else `createdAt`, else `_creationTime` (basis `ADDED`).
- **Days:** calendar days in the organisation's time zone.
- **Long in stock:** `AGED_STOCK_DAYS` (60) or more, over all cars in stock.
- **Reserved:** status `RESERVED`, on order or not, like the list's filter. A deal that holds a car
  is answered by `vehicleAvailability.pickerAvailability`, not repeated here.
- **Waiting cars:** cars in stock or on order with a waiting request.
- **Last price change:** the newest history row. `UNKNOWN` when its new price is not the car's
  current selling price. `null` when there is no history row.

## Reads per call

Reads are one at a time and stop before the transaction's read limit
(`utils/transactionReadHeadroom.ts`), as well as at these caps.

- `rows` (at most 100 ids, more is refused): settings, one vehicle and one price-history row per id,
  up to 201 pending status requests and 201 pending edits (newest first), then one membership and one
  user per distinct requester shown.
- `counts`: settings, at most 2,001 vehicle documents, and the same two pending reads. A dealership
  with 50 cars reads about 50 documents plus its pending requests.

## What the data cannot tell

- When a car added by hand or import actually reached the showroom. `ADDED` is the day it was
  entered.
- Whether a returned or restored car left stock in between. Its age runs from the first date.
- Price changes made before `vehiclePriceHistory` existed. `null` means no change is recorded.
- The dashboard's ageing card (`dashboardShowroom.agingStock`) counts `AVAILABLE` cars only, by
  `createdAt` in 24-hour steps. Its number can differ from `longInStock`.

## Follow-up

- The admin data editor (`convex/adminData.ts`) changes a selling price without writing
  `vehiclePriceHistory`. It should use the history writer; until then such a change reads as
  `UNKNOWN`, or as `null` on a car with no history.
