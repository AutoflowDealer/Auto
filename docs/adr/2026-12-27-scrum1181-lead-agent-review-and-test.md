# Review shadow replies beside customer messages and test the lead agent in the app

Status: proposed for SCRUM-1181. This supersedes the separate-inbox and verdict-only decisions in [the shadow rating ADR](2026-12-23-scrum1181-shadow-reply-rating.md) when released.

## Shadow replies

Only super admins can list or rate shadow replies. To show the customer's message inline, the same admin must have a live, audited impersonation grant for the dealership, with permission to view leads and an active Social Inbox entitlement. Reviewers can start a 30-minute session from the review page using the existing reason and audit flow. The original message comes from the dealership's event on the recorded platform with the matching external message ID and customer. New reply records store the length of the sender's text when it is a verified prefix of that event. The stored message is labeled as possible context when this boundary is unavailable. If the linked customer or event is unavailable, the UI shows that state.

The review groups the loaded pages by the verified customer ID across platforms. Each reply keeps its own verdict and associated message. An optional correction belongs to a wrong-reply verdict and is capped at 2,000 characters. Reading, saving, or clearing a correction requires the active review session because a proposed reply can contain customer details. A change of verdict clears the correction when the reviewer has that access. The original assistant output stays available for evaluation. The correction is a proposed answer that reviewers can use when improving approved wording and tests. Existing lead agent prompts and approved sentences do not consume it.

## Test chat

The platform AI switch, eligible dealership and configured provider key govern test calls. Super admins and dealership members with lead-editing access and the Social Inbox entitlement may test. Using vehicle context as a dealership member also requires inventory-view permission and a same-dealership vehicle. Test calls use a separate per-dealership daily limit. They use the production classifier and approved reply decision with a selected vehicle, if any, and the first-reply context. The transcript lives in the open browser view. The action writes no customer, conversation, shadow reply, or appointment and sends no social message.

## Rollout and verification

Deploy the backward-compatible Convex contract before enabling the new web routes and controls. The previous frontend and saved ratings remain compatible with the backend. Exercise permission refusal, expiry, same-dealership message lookup, correction saves, and the provider and social egress boundaries. Verify the deployed backend separately from the frontend. [Convex authentication](https://docs.convex.dev/auth/functions-auth), [Convex pagination](https://docs.convex.dev/database/pagination), [Convex actions](https://docs.convex.dev/functions/actions).
