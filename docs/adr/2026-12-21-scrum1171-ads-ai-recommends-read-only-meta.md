# The ads dashboard reads Meta and never writes to it; AI recommends, the dealer acts

Status: Proposed. [SCRUM-1171](https://autoflowdealer.atlassian.net/browse/SCRUM-1171)

AutoFlow connects to a dealer's Meta ad accounts read-only (`ads_read`, and `leads_retrieval` when lead attribution needs it; `pages_manage_ads` was dropped by [the S2 ADR](2026-12-21-scrum1171-s2-meta-ads-token-connection.md)). It never pauses a campaign, changes a budget or creates an ad ([SCRUM-1171](https://autoflowdealer.atlassian.net/browse/SCRUM-1171) D2, owner 2026-12-21). The daily ads summary is an AI draft. The server computes every figure first, and the model only words at most three recommendations around those figures. Its action buttons act inside AutoFlow only: they open the uncontacted-leads list or draft a car's ad text. The dashboard is a management tool and posts nothing to accounting. Real ad spend is still entered as an expense (D6).

## Considered Options

- **Let AI pause campaigns or move budget automatically.** Rejected for two reasons. A wrong automated change spends the dealer's money. It would also need `ads_management`, which is a harder App Review and a bigger token blast radius.
- **Let the model read raw insights and compute figures itself.** Rejected because a model can invent or miscompute a number, and these numbers drive spending decisions.

## Consequences

- A future "act on Meta" feature is a new ADR plus a new App Review, not a flag.
- The connection uses a Facebook Login for Business system-user token. It is stored encrypted with the `domains/ai/keyCrypto.ts` pattern, not in plain text on `orgSettings` the way the existing Page tokens are.
- Reading other dealerships' ad accounts needs Meta Business Verification and Advanced Access. Until then only Bloom Cars runs, on Standard Access (D8).
