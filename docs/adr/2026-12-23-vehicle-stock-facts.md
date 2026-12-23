# Vehicle stock facts for the redesigned Cars page

SCRUM-1207, build-order row 1.6, slice 1. Read only: `convex/vehicleStock.ts`.

## Invariant

- Every row and every count belongs to the caller's organisation and needs `view:vehicles`. A car is
  answered only if `vehicles.list` would show it (not deleted).
- No cost, minimum profit, profit or commission is in either answer, for any role. A waiting edit
  request contributes its asked selling price and status only; the rest of its payload never leaves.
- A figure that could not be counted in full carries `complete: false` or `waitingComplete: false`.
- A date that is not stored is not estimated.

## Who sees what

| | `view:vehicles` | approver (`edit:vehicles` or system owner) |
|---|---|---|
| stock age, last recorded price change, counts | yes | yes |
| that a car has a waiting request, and its kind | yes | yes |
| status asked by a status request (already on `vehicles.list`) | yes | yes |
| who asked, when, and the price or status an edit asks for | own requests only | all |
| `newCarRequests` | absent | yes |

The requester's name is given only when that person has a membership in the organisation.

`vehicleEdits.getHistory` already returns edit requesters and asked prices to any member. This
module does not rely on that wider reader and keeps the rule of the two `listPending` queries.

## Definitions

- **In stock:** not deleted, not `SOLD` or `ARCHIVED`, and not on order. A sourced car is on order
  while it has no `arrivedAt` and its status, or the status a hold took it from, is `SOURCING`.
- **Since:** `arrivedAt` (basis `ARRIVED`), else `createdAt`, else `_creationTime` (basis `ADDED`).
- **Days:** calendar days in the organisation's time zone.
- **Long in stock:** `AGED_STOCK_DAYS` (60) or more, over all cars in stock.
- **Reserved:** status `RESERVED`. A deal that holds a car is answered by
  `vehicleAvailability.pickerAvailability`, not repeated here.

## Reads per call

- `rows` (at most 100 ids, more is refused): settings, up to 201 pending status requests, up to 201
  pending edits, then one vehicle and one price-history row per id, plus one membership and one user
  per distinct requester shown.
- `counts`: settings, at most 2,001 vehicle documents, and the same two pending reads. A dealership
  with 50 cars reads about 50 documents plus its pending requests.

## What the data cannot tell

- When a car added by hand or import actually reached the showroom. `ADDED` is the day it was
  entered.
- Whether a returned or restored car left stock in between. Its age runs from the first date.
- Price changes made before `vehiclePriceHistory` existed, or by the admin data editor. `null` means
  no change is recorded, not that the price never changed.
- The dashboard's ageing card (`dashboardShowroom.agingStock`) counts `AVAILABLE` cars only, by
  `createdAt` in 24-hour steps. Its number can differ from `longInStock`.
