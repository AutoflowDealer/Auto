# SCRUM-387 · A different person approves a vehicle price

The [owner decision of 27 December](https://autoflowdealer.atlassian.net/browse/SCRUM-387?focusedCommentId=28195)
supersedes the profit row in the [approvals feed decision](2026-12-23-scrum1207-approval-feed.md).

## Rule and roles

A price below the configured minimum requires an approver whose user ID differs from the requester.
This applies even to a sole owner. A person with only their own request can change the price, ask a
different authorized person, refuse the request or withdraw it. No role gains decision authority.

The server retains the existing request and decision permissions. It verifies the dealership and
pending status, then the vehicle and the two actors before recording approval or notifying the requester.
The feed marks only approval as blocked. Refusal remains actionable and counted. The existing unavailable
vehicle message takes precedence. Historical decisions have no live action flags.

This follows the [separation of duties control](https://csrc.nist.gov/pubs/sp/800/53/r5/upd1/final)
and [Convex guidance on server checks](https://docs.convex.dev/understanding/best-practices).
The precedent is the distinct user check in financialGuards. The shared function here also answers
readers and handles old decisions without a recorded approver. The separate cash-balance rule about the
deal salesperson does not apply to a price request.

## Existing requests and recovery

Preserve the recorded decision. A missing or matching approver cannot authorize a fresh quote or
sale, appear as current approval, or provide a resume shortcut. Re-request from the current terms.
A different person can answer a pending request. A repeated response encounters a resolved request.
Past journal entries, posted sales, cancellations, reversal commands and their retries are unchanged.
This decision alone does not enable cash pricing. SCRUM-1286 owns transaction and revision binding.

## Verification

* `convex/profitApprovalEnforcement.test.ts` covers the only owner, no approval write, withdrawal,
  rejected quote, old self and absent decisions, and recovery through independent approval.
* `convex/approvalFeed.test.ts` covers the count, requester and other approver.
* `convex/approvals.test.ts` covers decision permission, foreign rows, already decided and missing vehicles.
* `components/approvals/ApprovalsView.test.tsx` covers the explanation, hidden approval and working refusal.
* `convex/approvalFeed.decided.test.ts` checks past decisions and protected fields.

Run the permission checks against a real isolated backend before pilot certification. Local harness
tests cannot establish concurrent behavior.
