# One dealer answer per matched marketplace request

SCRUM-1207, Market Requests 4.5. Applies to the reply path before the redesigned screen ships.

## Decision

A member with marketplace:respond can answer a request routed to their dealership once. A pass also uses one lead on a metered plan. Other matched dealerships keep their own turn. Attaching a vehicle requires view:vehicles and an available, undeleted vehicle owned by the dealership at submission. A member without that permission can still pass, offer to source or describe a similar car without a vehicle ID. The reply grants no inventory access and does not reveal the buyer's phone number. Contact access remains a separate buyer action.

The response mutation reads the routed match, the buyer's status and the first existing reply for this request and dealership before it writes. The compound index bounds the lookup to the request and dealership. The list and mutation apply the expiry sweep's strict cutoff to OPEN and MATCHED requests even before the sweep runs. A cached list can outlive that cutoff, so the mutation checks again. A first match is enough even when historical duplicates exist. This follows the pending-offer check in marketplaceTradeIns.makeOffer, with a different scope because several dealers can receive the same buyer request.

An accepted, completed, expired or spam request is closed. Legacy FULFILLED means another dealer may already have responded, like OFFERS_RECEIVED. A sourcing estimate requires finite positive price bounds in ascending or equal order and positive whole days. The server rejects an invalid estimate, a closed request or a repeated response before insert, event, notification, score and quota effects. It preserves prior offers, decisions and charges. No ledger, reversal or historical data change is involved.

## Verification

The server holds the read and write in one [Convex transaction](https://docs.convex.dev/database/advanced/occ). Sequential harness tests cover changed replies after pass or offer, other matched dealers, the two buyer decisions, invalid bounds and delivery times. They do not simulate concurrent platform execution. The existing public argument validators and response shape stay the same. Retrying after a lost confirmation may return already answered. The dealer can check the recorded result on the list.
