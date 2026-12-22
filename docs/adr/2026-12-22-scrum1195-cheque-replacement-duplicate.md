# SCRUM-1195: a replacement cheque cannot reuse another cheque's bank and number

## Invariant

At most one live row per organisation, bank and cheque number, whichever door creates it.

## Decisions

1. **One shared check.** `hasActiveDuplicateCheque` (in `collections/chequeLifecycle.ts`) is the lookup registration already made: organisation, trimmed bank, trimmed number; deleted and cancelled rows do not count. Registration keeps its refusal unchanged.
2. **Re-dating the same cheque stays allowed.** A replacement ignores the row being replaced and that row's predecessors (rows whose `replacementChequeId` chain ends at it). Those are `REPLACED`, which is terminal (`chequeLifecycle.ts`, status guard), so none can be cleared and the invariant holds. The walk excuses only the row being replaced and `REPLACED` rows of its organisation and customer that lead to it (a replacement copies the customer and no writer changes it); a live row, a foreign link, a broken link or a loop refuses. Each row is read at most once per check. This covers A to A' to A'' with one number, and a return to an earlier paper of the same chain. Every other row, including a `REPLACED` row of another chain, still refuses, as registration does.
3. **Doors that insert `postDatedCheques`** (search: `insert("postDatedCheques"` in non-test `convex/`):
   - `registerChequeInTransaction`: `collections.registerCheque`, `applications.registerExpectedPayment` and `collections.registerSaleInvoiceCheque` all go through it. Checked.
   - `replaceChequeHandler`: `collections.replaceCheque`. Checked by this change.
   - The admin raw editor excludes the table (`utils/financialGuards.ts`).
4. **Matching is exact after trim.** Unchanged.
5. **Refusal.** The registration message is a plain English string (an Arabic user sees the generic error). Replacement throws the coded `CHEQUE_DUPLICATE_BANK_NUMBER` with the same English text and an EN/AR entry. The website deploys first and only gains an unused translation; an old website shows the English text, or the generic Arabic error as it does today.

## Follow-ups (not in this change)

- Case, inner spaces and Arabic-Indic digits are different strings to the check.
- `replaceChequeHandler` does not refuse a blank bank or number (registration does); only the dialog stops an empty field.
- Registration still refuses with an unlocalised string.
- A replaced row written without `replacementChequeId` would refuse its own re-date (refusal, never a duplicate).

## Five ways this could be wrong

1. The exclusion follows the chain the wrong way and lets another cheque through.
2. The exclusion is too narrow and refuses the second re-date.
3. Input is compared untrimmed, so a padded number slips through.
4. Registration's behaviour changes with the shared helper.
5. The lookup crosses organisations and refuses another dealer's number.
