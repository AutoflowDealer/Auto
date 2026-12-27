# Cash price approval before commitment

[SCRUM-1286](https://autoflowdealer.atlassian.net/browse/SCRUM-1286?focusedCommentId=28068) · 27 December 2026 · Pending enabled-path certification

## Decision

[Item 20](https://autoflowdealer.atlassian.net/browse/SCRUM-1233?focusedCommentId=27567) extends the existing per-vehicle approval to cash.
[Independent approval](2026-12-27-scrum387-independent-price.md) applies even if the only approver owns the dealership.
A business with no second approver can raise the price or leave the transaction pending.
The pilot keeps the earlier cash exemption until separate activation under SCRUM-760.

Use the offered price less the list price, compared with the vehicle's positive minimum. Convert each term to exact currency minor units before subtraction. Equality passes. Zero and unset disable the threshold. Negative or unrepresentable inputs need correction. This measures price uplift. Consignment, earned profit, supplier cost and commission accounting remain separate.

## Authority and lifecycle

- The server authorizes the buyer, request, vehicle and draft in the active dealership. The wizard persists an opaque key per car to resume an intent across steps. It grants no authority. The server-issued request id, exact terms and independent decision bind a price. Replacement supersedes unused approval on that intent. Neither finance nor another cash transaction can spend an already bound request.
- A sale draft may be saved without approval. Its price revision advances on material edits. The existing vehicle trigger advances an independent revision when watched inventory inputs change, including an edit later undone.
- Quote creation binds each grant atomically. New issue, sharing, acceptance and intake recheck the current price. At delivery the application stores the customer, quote, currency and per-car proof. Closing uses that proof after delivery and the live decision before it. Missing delivered evidence stops closing for independent review. It never reprices a delivered sale.
- The completion transaction records the sale reference once. The existing payment, period, commission, deposit, customer refund and supplier restrictions still apply. No new money movement. Expiry, cancellation and reversal do not release a used approval for resale. Keep historical reads available.
- Replaying a successful issuance with the original request id and payload returns the original quote. Reuse of the key with changed input refuses. The original sale idempotency key still owns completion. [Convex transactions](https://docs.convex.dev/database/advanced/occ) keep the command and claim together. [Triggers](https://stack.convex.dev/triggers) apply through the wrapped writers.

## Release boundary

Ship dormant and verify compatible backend before activation. The web uses the existing wizard, shared approval control and design tokens. The local [state identity](https://react.dev/learn/preserving-and-resetting-state) belongs to one buyer and vehicle line. No native rollout.

Before activation, inventory existing rows and all active writers including privileged imports, confirm stale-quote replacement and independent legacy-delivery recovery with accounting, and verify backend and web together. Exercise simultaneous responders, shared and separate tabs, full-size quotes, deposit and period controls, cancellation and resale on an isolated real backend. Verify write and read effects including repeated price changes and vendor-cost edits, the enabled approval desk, handover, print and closing flows. Serial test and static layout evidence cannot establish any of those production properties.
