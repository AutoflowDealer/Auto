# SCRUM-1207 · Dealer-directed payroll deductions

[Owner decision](https://autoflowdealer.atlassian.net/browse/SCRUM-1141?focusedCommentId=27887) · SCRUM-486 row `payroll-dealer-directed-advances`

## Decision

An outstanding advance creates no payroll deduction on its own. Only the dealer can choose an installment amount and date. A full payoff takes an explicit instruction. On 300 JOD, a plan of 50 in January, 100 in March and 150 in April yields deductions of 50, 0, 100 and 150. The unpaid balances are 250, 250, 150 and 0. A missing or skipped month has no catch-up effect.

Use UTC calendar days to match existing payroll months. One installment per advance per month, up to 120 rows, keeps the editable plan bounded. An installment authorizes inclusion in that month's payroll only. It cannot post before the chosen day. Actual recovery is recorded when payroll is paid. Saving the plan posts no money. An exact amount greater than gross or the remaining balance requires a dealer correction. Never cap it or replace it with a different debt.

## Controls

- The same read-only projection prepares review and authorization. The dealer checks the exact advance, amount, day and net. Approval compares the review to current inputs. Payment checks the approved allocations again. Changes return the run for review. Existing clients can still use the old salary and commission refresh contract for zero-deduction runs. An older nonzero approval without allocation evidence requires fresh review.
- The owner or a payroll manager can plan repayments. The non-owner self-benefit rule still applies. Revision and recovered balance guard edits. Direct repayments cannot use reserved funds. Clear or reduce the schedule first.
- An ordinary issuance debits Employee Advances and credits cash or bank. Opening advances require the posted opening basis. Payment debits accrued payables and credits Employee Advances once for each payslip's aggregate deduction. Cash or bank carries the net. Individual recovery records explain that aggregate. The outbox verifies them before posting.
- Cancelling a draft consumes nothing. Paid months cannot be replanned. A journal reversal alone cannot restore a consumed installment, reopen payroll, or reverse all connected entries. Refuse that operation in both the ledger and deferral paths. Opening void requires a cleared plan. The pinned one-time close must refuse a planned source. An offboarded beneficiary cannot have a deduction settled. Clear their plan and explicitly review the previously accrued wages without increasing gross pay. A reviewed payment is tied to its exact approval revision.
- Optional schema fields preserve paid history. Deploy backend first. If web rollout fails, retain backend enforcement. Rolling back to automatic recovery while plans exist would authorize amounts the dealer never selected.

[Convex transaction semantics](https://docs.convex.dev/database/advanced/occ) support atomic review and payment checks. [Schema evolution](https://docs.convex.dev/database/schemas) supports additive fields. [WCAG financial error prevention](https://www.w3.org/WAI/WCAG22/Understanding/error-prevention-legal-financial-data.html) informs the review step. The harness covers deterministic sequences and trial balances. It cannot measure production concurrency.
