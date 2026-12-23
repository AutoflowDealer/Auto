# A super admin reads and rates the lead agent's shadow replies

Status: accepted for SCRUM-1181, under epic ruling 12 of SCRUM-1179 (shadow mode comes first). An ADR is required before a permission PR by SCRUM-760 c24361.

## Context

Shadow mode records the reply the lead agent would have sent. Live sending may start only after a week of shadow replies at one dealership with zero wrong availability or specification. Someone has to judge each reply and record a verdict.

Judging whether a reply answers the message needs the customer's message. Today a super admin opens a dealership's conversations through an impersonation session (`convex/adminImpersonation.ts`): it needs a reason, lasts 30 minutes, and its start and end are audited. The impersonated member's role must be allowed to view leads. The admin data browser does not list the Instagram and Facebook message tables. It does list leads, and a lead created from a direct message keeps the first 200 characters of that message in its notes. That exposure is older than this change, which neither uses it nor adds to it.

## Invariant

- Only a super admin can read or rate a shadow reply. The server checks this on every call.
- The list never returns the customer's message, and it is not a new way to read one.
- A returned customer name always belongs to the row's own organization. Otherwise, or when the customer was deleted, the reply is listed without a name.
- Rating changes the verdict and nothing else. It sends nothing, and it does not change the reply, the customer or any switch.
- Only a recorded reply can be rated. A failed row has no reply to judge. Rating is refused while the organization is being deleted.

## Decision

| Operation | Who | What it does |
|---|---|---|
| Read a dealership's AI settings | super admin | Also returns the shadow switch, which reads as off when it was never set |
| List shadow replies | super admin | One dealership, newest first, at most 50 for a fresh page. An optional filter shows only unrated replies or only one verdict |
| Rate a shadow reply | super admin | Stores one verdict, who gave it and when. A new verdict replaces the old one, and each change is audited |

There are three verdicts:

- `correct`: the reply could have been sent.
- `wrong_fact`: the reply states a wrong availability, specification or other fact. One of these blocks live sending.
- `wrong_reply`: the facts are right, but the reply does not answer the message.

Each listed reply shows the time, platform, customer name, car label, what the model understood, and the reply text, with any handover, visit request, failure reason and verdict. A reply about a car also shows the facts it used, and the rater checks them against the real car. To check a reply against the message, the rater opens the conversation through an impersonation session.

## Alternatives

- **Return the customer's message in the list.** Rejected. It would give super admins standing access to every message the agent answers, without the reason and time limit of an impersonation session. It needs its own owner ruling.
- **Let dealership staff rate.** Rejected for now. The agent is not yet a dealership feature, and a new permission would have to be added to every role.
- **A free-text note with each verdict.** Rejected. A note could hold customer details, and the go-live decision needs only the verdict.

- **Limit a pinned page to a fixed number of rows.** Rejected. When a request carries an end cursor, or Convex refreshes an open page, Convex reads the whole range and ignores `maximumRowsRead`, so that pages have no gaps ([source](https://github.com/get-convex/convex-backend/blob/72ce13c379fe6dbdfc305bc8ad699c5663c68c2a/crates/database/src/query/index_range.rs#L168-L170)). Refusing end cursors would break page splitting in the Convex client. Only a super admin can send one, and they may read all of those rows. Convex's transaction limits still apply.

## Consequences

- Rating takes one more step when the message matters. If that proves too slow, the owner can rule on showing the message.
- From this change on, each recorded reply about a car keeps the facts the decision saw: status, mileage, colour, transmission and whether the inspection was passed, plus the car's VIN when it has one. The list returns them. So the rater judges the reply against the car as it was at that moment, even if it was sold or edited later. The facts are plain values, not a link to the vehicle, because the financial reset deletes vehicles.
- The stored facts show what the agent saw, not whether the vehicle record was right. The rater still compares them with the real car.
- Two similar cars without a VIN can be told apart only by their mileage and colour, and not at all when those match.
- Replies recorded before this change have no stored facts.
- The dealership name and address that a reply can state are not stored with it.
- An empty `wrong_fact` list proves nothing by itself: the unrated list must be empty too.
- The screen in `/admin` is a separate change. It can ship only after these functions are deployed.
