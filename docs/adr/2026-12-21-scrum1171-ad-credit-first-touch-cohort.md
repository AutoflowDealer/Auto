# Ad credit is first-touch through the sale's linked lead, judged on a mature cohort against an owner target

Status: Proposed. [SCRUM-1171](https://autoflowdealer.atlassian.net/browse/SCRUM-1171)

The ads dashboard judges campaigns by cost per sold car ([SCRUM-1171](https://autoflowdealer.atlassian.net/browse/SCRUM-1171) D3–D5 and D13–D15, owner 2026-12-21).

**How a sale is credited to an ad**
- A sale is credited only through `sales.leadId`.
- The lead must carry a Meta ad id that was captured automatically: from a Lead Ads `leadgen` webhook, a Messenger or Instagram referral, or a click-to-WhatsApp referral.
- When a customer touched several ads, the first one gets the credit. Merged and duplicate leads count as one customer for this. A repeat customer's new lead starts its own first touch.
- A sale with no linked lead, or whose lead has no known ad, is credited to no campaign. The dashboard counts these sales openly rather than guessing.

**How spend is matched**
- Spend in a period is matched to the leads created in that period. Later sales from those leads count back to that period.

**When a budget recommendation appears**

Budget recommendations are judged only on the mature cohort: ad leads created 30–60 days ago. The rules:
- **"Review campaign"**: spend is at least 2× the owner's target cost per sold car, and cost per sold car is above the target. Zero sales counts as above the target.
- **"Worth more budget"**: at least 3 credited sales, and cost per sold car is below 75% of the target.
- **No budget advice at all** when fewer than 70% of the cohort's sales are linked to a lead.

## Considered Options

- **Credit by sale date** (this month's spend ÷ this month's sales). Rejected. It mixes old and new campaigns, and it punishes a new campaign whose sales have not landed yet.
- **Infer credit by matching customer + vehicle.** This is the fallback `closeLeadsAsWon` uses. Rejected for ad credit: a wrong guess moves cost per sold car, and can make a dealer stop a campaign that works.
- **Meta's own attribution** (1-day and 7-day click windows). Rejected as the headline. Meta sees clicks and form fills, not a car sold weeks later in the showroom.
- **Judge on the displayed rolling period.** Rejected after the Astra 6.3 review. A rolling 30-day window always holds leads younger than 30 days, so a stop rule tied to it could never fire.
- **Judge against profit margin.** Deferred. It would tie the "Ad performance" permission to `VIEW_COST_PRICE`.

## Consequences

- Cost per sold car is overstated while staff create sales without a linked lead, because spend is divided by fewer sales. The coverage gate and the "N sales not linked to a lead" line put pressure on staff to fix that habit.
- Small dealers often see "Not enough sales to judge yet". That is intended.
- The constants 2×, 3, 75% and 70% are fixed in v1. They are reviewed after two months of Bloom Cars use.

## Permission

Viewing the dashboard needs the new permission `view:ads_performance` (`PERMISSIONS.VIEW_ADS_PERFORMANCE`), checked on the server by every ads read (SCRUM-1171 D7, owner 2026-12-21).
- **Default holders:** the owner role (implicit, it holds every permission) and the default MANAGER template. No other default template holds it.
- **Grantable:** the owner may add it to any role through the existing role editor (`roles.create` and `roles.update`), like any other stored permission. It is not owner-locked.
- **Not coupled to cost access:** it does not imply or require `view:cost_price`. The first slice exposes no vehicle cost; a later margin-based judgment would have to revisit this (see the deferred option above).
- **Existing organizations:** a template change reaches only organizations seeded after it. Roles that already exist get the permission when the owner syncs a role to its template, or through a backfill that a later slice may add.
- Connecting and disconnecting a Meta ad account is a separate, owner-only authority (`requireOwner`), not this permission.
