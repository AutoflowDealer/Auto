# SCRUM-974 (+520, 518, 823): a cheque action applies only to what the operator reviewed

Status: accepted after a design attack. PR A, B, B2 and C (#1102) merged; PR D (the server requires the fields) is split below into D1 and D2; the design is accepted. Risk: CRITICAL (reverses a receipt).

## Invariant

An action on a cheque applies only to the exact cheque, in the exact state, that the operator reviewed. If either changed it is refused with a clear message and nothing is recorded. A deleted cheque accepts no action. An exact retry (same key, same arguments) returns the first success and never acts twice.

## Findings (reproduced in convex-test / jsdom on 6c6df0f9c; backend failing tests are kept for PR B on claude/scrum974-cheque-identity)

- Screen reads the target at submit, not at open: cheque return (`useDealDisbursementActions.ts`, 974), face attestation (`useExpectedPaymentActions.ts`), forward void / report-returned (`useDealForwardActions.ts`).
- `confirmDisbursement` names no cheque (520). `correctExpectedPayment` has the same shape.
- No `isDeleted` refusal: `returnCheque` (518), `replaceCheque` (823), `returnClearedCheque` (no ticket).
- No production writer soft-deletes a cheque today (searched `isDeleted: true` under `convex/`), so the deleted cases guard data repairs and future writers.

## Impact map

| Area | Answer |
|---|---|
| Writers of `postDatedCheques` | register, deposit, clear (two callers), return, replace, cleared return, finance return, face attest, correct expected payment, cancellation teardown, confirm version stamp. None moves an existing row back to HELD. |
| Readers | collections list, sale-invoice cheque list, cockpit projection, reminders, upcoming report, lineage audit, receivable-cancel guard. |
| Old rows | No schema change, no migration. Absent `isDeleted` means live. |
| State transitions | Unchanged; only new refusals. |
| Reversal | Finance return and cleared return keep their chain checks; no new reversal. |
| Idempotency | Comparison runs inside the idempotent body, so a replay returns before it. Expected fields join the fingerprint only when sent, so old keys still match. |
| Permissions / tenancy | Unchanged. The comparison follows the existing org-ownership check, so foreign ids disclose nothing. |
| Ledger | No new posting. Refusals precede the first write. |
| Audit trail | A refusal records nothing. |
| UI EN/AR | One new coded error `CHEQUE_CHANGED_SINCE_REVIEW`; deleted rows reuse `CHEQUE_NOT_FOUND`. Dialogs close with that message when the target moves. |
| Reports | No change. |
| Release | Backend first (below). |
| E2E | Failing tests listed above; concurrency itself is not testable in convex-test. |

**Receivable cancel stays as it is.** The guard in `collections/approvals.ts` keeps counting a deleted HELD/DEPOSITED cheque: an unresolved instrument blocks a write-off. After PR B such a row has no door, so it needs an audited repair. No writer can create one today.

## Options

**A. Compare the reviewed state: id, status, and the attested face (amount and currency, or "not attested") (chosen).** Status alone is not enough: attestation writes the face while the cheque stays HELD or DEPOSITED. Precedents: `expectedDisbursementVersion` (SCRUM-239), `expectedSettlementAmountMinor` (sourcingPayables), `forwardId` on forward doors. No revision counter is needed because the compared fields cannot change and change back: bank, number and date are written only at insert; no writer returns a row to HELD; the face has one post-insert writer (`domains/deal/expectedPayment.ts` `executeAttestChequeFace`), which refuses when `amountMinor` exists, and no writer clears it. A new editable field breaks this and needs a counter.

**B. Revision counter on the cheque.** Covers any future edit. Every writer must bump it; a missed one passes silently. Old rows need "absent = 0". More surface for no present gain.

**C. `updatedAt` as the token.** No schema change, but the confirm's version stamp does not touch it and a timestamp is a weak validator. Rejected.

## Design and order

- **PR A, screens only (no new backend arguments).** The cheque return, face attestation and forward void / report-returned dialogs capture their target at open, submit exactly that, and keep it with the retry key. A dialog closes itself only when loaded data shows its record moved (an unread deal, version, pre-finalize or unwind status is not a change), never while its request is in flight (Escape, outside click and Cancel do nothing then), and a deal switch drops the capture. One EN/AR notice, true whatever happened to earlier sends: the record changed, check the deal history before trying again. A server refusal inside a closing attest dialog is also shown as a toast. A request that never settles keeps its dialog until the page is reloaded: closing it would let the operator reopen under an outstanding command and read its success as someone else's change. The return target is the cheque id and disbursement version; the forward target is the payment id (a confirmed transfer also closes a void).
- **PR B, backend.** Optional `expectedStatus` and expected face on deposit, clear, return, replace, attest; optional `expectedChequeId: id | null` plus state on confirm and correct (`null` = "I saw no cheque"). Correct cancels every HELD row, so it refuses when more than one live HELD cheque exists. Deleted refusals in return, replace and cleared return; coded `CHEQUE_CHANGED_SINCE_REVIEW`. Comparisons run inside the idempotent body so a replay returns first; new fields join the fingerprint only when sent. Tests assert the refusal code, a matching guarded success, and unchanged cheque, application, receivable, receipt, allocation, accounting-event, journal, idempotency and notification rows.
- **PR C, screens send the fields**, frozen with the retry key (the clear dialog's frozen attempt holds them with the bank).
- **PR D, the server requires them** for fresh calls, once the screens have been live long enough. Exact replays of older keys still succeed.

Until PR D an old tab is unprotected on the server. `returnCheque` and `replaceCheque` have no key: a retry after a lost response is refused and never acts twice. Mobile calls no cheque door; there is no direct cancel or delete door.

## PR B as built (backend)

- **Face proof.** A type-checker enumeration of every `db.patch`/`db.replace` call found one post-insert writer of `amountMinor`/`currency` (`executeAttestChequeFace`, which refuses when a face exists), and no writer that clears it or returns a row to `HELD`. The admin raw editor excludes the table. No revision counter.
- The helpers are in `utils/fcCheque.ts`. Deposit, return, replace and attest compare straight after the row, organisation and deleted checks; clear compares inside its idempotent body; confirm compares after the already-confirmed refusal, so a swapped cheque is reported as a change.
- On confirm and correct, status and face are compared only for a named cheque: sent without `expectedChequeId`, or with `null`, the call is refused as invalid (`VALIDATION_FAILED`).
- Replace runs the reviewed-state check first, before the SCRUM-1195 duplicate check: a stale screen is reported as stale whatever the new bank and number are.
- Read side for PR C: the deal cockpit serves `fcCheque.live` as `NONE`, `ONE` (id, status, face), `MANY`, or `HIDDEN` for a viewer without finance access, from the same live-row rule the commands compare against and the cheques the cockpit already reads. `listSaleCustomerCheques` rows carry `face`.
- The cheques of an application are the rows of its own organization (`chequesForApplication`), so the screen and every command read the same set; the lineage audit reads by index itself and is unchanged.
- `expectedPaymentCorrectable` is false while two cheques are held, by the same predicate the command refuses on. Returning one in Collections brings the action back.
- `returnClearedCheque` takes no reviewed state: it acts only on a `CLEARED` row and keeps its own chain checks.
- Correct refuses two live `HELD` rows with `FINANCE_CONFIRM_MULTIPLE_LIVE_CHEQUES`, for every caller.

## PR B2: the confirm-only role

**Invariant.** Whoever may open the deal and confirm its disbursement is served enough to name the cheque they confirm, and never an amount they may not see.

`CONFIRM_FINANCE_DISBURSEMENT` without `VIEW_FINANCE` is the default MANAGER role. After PR B that role was served `HIDDEN`, so its screen could name no cheque.

**Served shape.** `fcCheque.live` is `HIDDEN` only for a viewer with neither permission. `ONE` carries `id`, `status`, `bank`, `chequeNumber` (SCRUM-520: the dialog names the paper) and `face`: the face, `null` when none is recorded, or `"NOT_SHOWN"`. The other candidate was a `faceShown` flag beside an optional face; it permits a hidden face that is still present and lets a client read an absent face as none recorded.

**Attack on the design.**
- *Guessing through a refusal.* A face sent by a caller without `VIEW_FINANCE` would be compared, and accept or refuse would answer the guess. Every compare now takes the caller's role as a required argument, decides finance visibility itself (`canViewFinance`, `utils/permissions.ts`) and refuses `CHEQUE_FACE_NOT_SHOWN` before it looks at the row, with the same answer for a right face, a wrong one and `null`. This covers deposit, clear, return, replace, attest, correct and confirm; a census test reads every public function's `exportArgs()` and fails when one takes `expectedFace` without a case here.
- *Replaying a key.* Confirm and clear answer an exact retry from the stored fingerprint, which holds `expectedFace`, without reaching the compare. The function that builds the reviewed fingerprint takes the role and refuses there, so after finance access is removed a retry with the same face, another face or `null` gets the same refusal, and no idempotent command can fingerprint a face without the guard.
- *Echoing the marker.* `"NOT_SHOWN"` is not a valid `expectedFace`: the argument validator rejects it. It is never read as `null`.
- *Confirm's own amount rules.* The confirm holder is already served `financeReceiptDueMinor`, the amount they send. The existing face-equals-receipt rule still tells them whether the face matches that figure, as a fixed message with no number. Unchanged here.

**What PR D will require from this role.** `expectedChequeId` and `expectedStatus`, never `expectedFace`. A face is required only from a caller who holds `VIEW_FINANCE`.

**Not covered.** A custom role with `CONFIRM_FINANCE_DISBURSEMENT` and without `VIEW_SALES` cannot open the cockpit, so it is served no cheque. This is older than this change, and such a role cannot open the deal page where the confirm button is. Once PR D requires `expectedChequeId`, such a role can no longer confirm by calling the API directly.

**Where the new refusal can be seen.** Only when finance access is removed while a dialog holding a face is open; it has English and Arabic text. The `VALIDATION_FAILED` refusal for a status or face sent with no named cheque is not reachable from a screen (screens send all of them or none), so it keeps its English text; a dictionary entry for that shared code would replace the messages of every other use of it.

## PR C as built (screens)

Merges only after PR B and PR B2 are deployed and checked against the function spec.

- **What a screen sends** (`lib/reviewedCheque.ts`). The deal dialogs capture `fcCheque.live` when they open. One cheque: its id (confirm and correct), status, and face unless it is `"NOT_SHOWN"`. No cheque: `expectedChequeId: null`. Two or more, or hidden: nothing. Attestation sends the status and face only when the live cheque is the one being attested.
- **A window opened on two cheques sends no command that names none.** Confirm and correct are disabled and their handlers refuse, because returning one cheque does not move the disbursement version (`collections/chequeLifecycle.ts`, `returnChequeHandler` patches the cheque only) and the server would then compare nothing and act on the other one. Attestation is unchanged: it names its cheque and the person types the face read off the instrument. A hidden or unloaded cheque disables nothing, because that would block legitimate roles; the server's own refusal speaks there.
- **What is shown is what is sent.** A Collections row and an invoice receipts row show the recorded face in its own currency, and the display `amount` only when no face is recorded. The confirm window shows the captured face beside the bank and number.
- **List rows** (Collections and the invoice receipts panel) are read only with `VIEW_FINANCE`, so they send the status and face of the row that was pressed.
- **Retries.** A clearance keeps the reviewed state with its bank and key. A confirmation key is bound to the bank and the reviewed state: a different review is a new command.
- **On `CHEQUE_CHANGED_SINCE_REVIEW`** the dialog closes and says why; the fresh deal or row is already on screen.
- **Not sent.** The cheque return from the deal takes no reviewed state (PR A captures its target), nor does the return of a cleared cheque.

## PR D design: a fresh command must say what was reviewed (accepted)

Read on `ae8a8d0b2`. Nothing here was executed.

### Invariant

No cheque command named below acts unless it states the cheque state its operator reviewed, by argument or because the command acts on exactly one state.

Replay: an exact retry of a completed confirm or clear still returns its first result, exactly as it does today. The other five commands have no idempotency key. D1 and D2 change no replay behaviour.

### Impact map

| Caller | Finding | Search |
| --- | --- | --- |
| Web | deposit `CollectionsTab.tsx:200`, `DealInvoiceReceiptsPanel.tsx:257`; clear `ClearChequeBankDialog.tsx:52` (callers `CollectionsTab.tsx:666`, `DealInvoiceReceiptsPanel.tsx:421`); return `CollectionsTab.tsx:1277`; replace `CollectionsTab.tsx:1373`; confirm `useDealDisbursementActions.ts:346`; attest and correct `useExpectedPaymentActions.ts:70,74`. All send the reviewed values. | `git grep -w` for the seven names and `returnClearedCheque` over tracked files; `graft callers --depth all` |
| Deal-page return | `useDealDisbursementActions.ts:240` calls `returnFinanceDisbursementCheque` (not one of the seven) | as above |
| Cleared return | `CollectionsTab.tsx:1265` | as above |
| `apps/mobile`, `dealer-worker`, crons, `http.ts`, `load-tests`, `bombadil` | no caller. Mobile's only `applications:` references are `list` and `createFromQuote` | `git grep` of the seven names and of `"(applications\|collections):` in those paths |
| Internal calls | handlers are reached only from `applications.ts:449,472,576` and `collections.ts:382-422`. No `ctx.runMutation` of them found. `markChequeClearedCore` moves the cheque inside confirm and clear, after their checks | `git grep` of handler and `execute*` names and `(applications\|collections)\.<name>` under `convex/` |
| Scripts (real backend) | deposit `accountingRehearsalCases.mjs:1482`, clear `:1509`, confirm `:3056,3072,3093`, `accountingUnwindRehearsal.mjs:195`. All send nothing. `:3026` stops at the validator | `git grep "collections:\|applications:"` in `scripts` |
| Playwright / e2e | through the screens only (`playwright/fixtures/dealScenarios.ts:597`) | `graft callers confirmDisbursement` |
| Tests | 49 files under `convex/` and `test-utils/`, 227 matching lines | `git grep -l "api\.(applications\|collections)\.<name>"` |
| Scenario records | 31 use these actions, 17 of them carry no `expected*` field | `git grep -l '"action": ...' regression/scenarios` |

### The two paths that send nothing need no new argument

`returnFinanceDisbursementCheque` (`applications.ts:616-623`) and `returnClearedCheque` (`collections.ts:430-437`) accept no reviewed values. Each names the cheque and acts only on `CLEARED` (`domains/deal/financeReturn.ts:120`, `collections/chequeClearedReturns.ts:76`), so the command already states the reviewed status. No writer brings a cheque back to `CLEARED` (clearing takes only `HELD` or `DEPOSITED`, `collections/chequeLifecycle.ts:358`), and a face cannot be written on a cleared row (`domains/deal/expectedPayment.ts:347`). The deal return is further bound to the application's version, instant and amount (`financeReturn.ts:127-139`). An added `expectedStatus: "CLEARED"` would refuse nothing that is accepted today.

### What each command must be given

"Face required" means: required from a caller for whom `canViewFinance` is true (`null` = none recorded); never sent by anyone else.

| Command (permission) | Required | No live cheque / wrong state | Two live | Served `HIDDEN` | No recorded face |
| --- | --- | --- | --- | --- | --- |
| deposit, clear, return, replace (`MANAGE_FINANCE`) | status; face | the named row's own status refusal | not relevant, the row is named | rows need `VIEW_FINANCE` (`collectionReads.ts:326`, `invoiceReceipts.ts:111`) | finance viewer sends `null` |
| attest (`MANAGE_FINANCE`) | status; face | existing refusals | the screen reads the target's own state, see D1 | same | the only case it serves |
| confirm (`CONFIRM_FINANCE_DISBURSEMENT`) | `expectedChequeId` (id or `null`); with an id, status and face | `null` accepted only when no live row | already refused (`financeReceipt.ts:200-209,296-298`) | cannot be served to this permission (`fcCheque.ts:343`) | `FINANCE_CONFIRM_CHEQUE_FACE_UNRECORDED` |
| correct (`MANAGE_FINANCE`) | as confirm | as confirm | already refused (`expectedPayment.ts:261-268`) | **can happen**, see D1 | finance viewer sends `null` |

Two gaps that D1 closes. A custom role with `MANAGE_FINANCE` but neither `VIEW_FINANCE` nor `CONFIRM_FINANCE_DISBURSEMENT` was served `HIDDEN`, so D2 would have ended its correct and attest actions. And attestation names a target cheque, while the cockpit served the state of a cheque only when exactly one was live. No default template is such a role (`utils/permissions.ts` ACCOUNTANT and SENIOR_ACCOUNTANT hold both). Production roles were not read.
### Where the check goes

Inside `assertChequeAsReviewed` and `assertLiveChequeAsReviewed` (`utils/fcCheque.ts:296-310,352-371`), which every one of the seven reaches. Only confirm and clear have idempotency keys; both reach the check inside the idempotent body (`applications.ts:593-612` then `financeReceipt.ts:153`; `chequeClearing.ts:54-83`), and a completed key returns at `utils/idempotency.ts:165-199` before the body runs. Never put it in `reviewedFingerprint`, a validator, or before `runWithIdempotency`. Legacy fingerprints are unchanged because only sent fields join them.

The other five have no key: a retry after a lost response is refused today by state and will be refused by D2 too. Nothing acts twice.

The gates that already run before the replay lookup are unchanged (follow-ups below).

### Validators stay optional, the handler refuses

| | Optional + handler refusal (recommended) | Required validators |
| --- | --- | --- |
| Old tab reads | a coded `ConvexError` | an argument validation error, not application data: production redacts it to "Server Error" (https://docs.convex.dev/functions/error-handling/ describes the redaction; it does not name validator errors) |
| Deal confirm window | treated as answered, nothing committed | not a `ConvexError`, so reported as outcome unknown (`useDealDisbursementActions.ts:380-383`) |
| Exact replay of an old key | works | breaks: validation runs before the handler |
| Role-dependent face | expressible | not expressible |
| Contract skew check | sees no change; a census test must guard it | would report the omitting calls |

Code: new `CHEQUE_REVIEW_REQUIRED`, "This page is out of date. Nothing has been changed. Reload and review the cheque again.", with its Arabic text in `lib/i18n/domains/sales/settlementErrors.ts`. Reusing `CHEQUE_CHANGED_SINCE_REVIEW` would reach older tabs in Arabic but would say something untrue and invite a retry that can never pass.

### Pull requests

- **D1, everything that must be live first (server and screen, no new command argument).**
  1. The cockpit serves the attestation target's own reviewed state (id, bank, number, status; the face only to `VIEW_FINANCE`, else `NOT_SHOWN`) to whoever may attest, also while two cheques are live. Attest stays available with two live cheques: a `MANAGE_FINANCE` holder without `VIEW_FINANCE` cannot see the other cheque in Collections and would be stuck.
  2. A `MANAGE_FINANCE` holder without `VIEW_FINANCE` is served the live cheque (face `NOT_SHOWN`) only while attest or correct is available on that deal. Everyone who was served it before still is. This is a permission change.
  3. The attest and correct windows show the cheque they captured (bank, number, status, face when permitted), or say that there is no open cheque. The confirm window also shows the status.
  4. The rehearsal scripts send the reviewed values. The live backend accepts them today. This must be on `main` before D2, because the trusted rehearsal runs `main`'s harness.
  5. The new error code and its EN/AR text, not yet thrown.
  The screen works against a backend that does not yet serve the target.- **D2, the requirement.** The check in the two helpers, tests, scenario records, matrix rows. No screen change. It takes effect at the backend deploy, not at merge, and merging it puts it in the next release, so it is not merged before the wait below ends.

A screens-only PR is not needed: no new argument is sent.

### Old tabs and how long to wait

A tab loaded before #1102 reached the web sends nothing. After D2 is deployed a fresh command from it is refused. An exact retry of a completed confirm or clear behaves as it does today. A tab from #1102 or later sends everything it needs, except attest while two cheques are live, until it has loaded D1's screen. `UpdateBanner.tsx` checks every 15 minutes and on tab focus and offers a reload; it can be dismissed and forces nothing. An old tab lacks the new dictionary key: Collections shows Arabic users the generic error (`collectionActionErrorMessage.ts:16`), the deal windows show the English server text.

Decision: deploy D2 no earlier than 72 hours after both #1102 and D1 are verified live on web and backend, including one dealer working day. The cost of an old tab is one refused click and a reload.

### Failing-first tests

D1: what the cockpit serves for each mix of `MANAGE_FINANCE`, `VIEW_FINANCE` and `CONFIRM_FINANCE_DISBURSEMENT`; the attest window sends the captured target's state; the windows show it; each rehearsal call carries the reviewed values.

D2, red before the change:
1. A table over all seven: a call with no reviewed field gets `CHEQUE_REVIEW_REQUIRED` and the full snapshot is unchanged.
2. A finance viewer sending status without face is refused; a non-viewer sending the same is accepted (control).
3. Confirm and correct without `expectedChequeId` are refused; `null` with no live cheque is accepted (control).
4. A census over `exportArgs()` (as `chequeReviewedState.test.ts:530`): every public function taking `expectedStatus` has a refusal case.

Guard, green today and proved by mutation (move the check before the wrapper): a completed confirm and clear with a legacy fingerprint, seeded as a stored row, still replay.

Existing tests that assert an old client succeeds change (`chequeReviewedState.test.ts:148-154,183-193,230-236,261`). The other callers in the 49 files get the values from one test helper that reads the row; staleness tests must not use it.

### Scenario records and matrix

- New records: a command that reviewed nothing is refused (money); an older completed confirm or clear still replays (money); whoever may correct is served the cheque without its face (permission).
- The 17 records without `expected*` fields are read one by one; a step that expects success gains them.
- `docs/architecture/scrum486-certification-oracle.md`: new rows under `SCRUM974-reviewed-cheque` for refusal and replay, and under `SCRUM974-withheld-face` for the `MANAGE_FINANCE` reader.

### Five ways this design could be wrong

1. Some role and deal state still sends nothing. Find out: drive each command in jsdom for every permission combination of `VIEW_FINANCE`, `MANAGE_FINANCE`, `CONFIRM_FINANCE_DISBURSEMENT`; read production roles before D2.
2. A retry is refused instead of replayed. Find out: the mutation above, including a version 2 confirm, whose version gate runs before the lookup (`financeReceipt.ts:58-66`).
3. A caller outside the repository or missed by text search exists (operator script, computed function name). Find out: the trusted rehearsal and nightly explorers on D2; ask before the deploy whether any operator script calls these.
4. A cheque door skips the two helpers. Find out: the census, plus a type-checker enumeration of `db.patch`/`db.replace` on `postDatedCheques`. Teardown (`domains/deal/cancellation.ts:165`, `dealUnwind.ts:715`) does move cheques on a person's command without a reviewed state; it is the follow-up below, so the invariant is stated for cheque commands only.
5. "`CLEARED` needs no argument" is wrong because a writer edits a cleared row. Find out: the same enumeration, asserting the only exit from `CLEARED` is `RETURNED`.

## Rollout

The site deploys on merge; Convex deploys by hand and rejects unknown arguments. PR A is safe on merge. PR B deploys and is checked against the function spec before PR C merges.

## Follow-ups (not in this work; each read in the code at 6c6df0f9c)

- Confirm: the version gate refuses an old confirm before its replay lookup (`domains/deal/financeReceipt.ts`).
- Clear: a request that names no bank is refused before the replay lookup.
- Correct: a repeated correction, sent again after a new registration, acts again.
- Deal cancel and unwind move cheques without a reviewed state.
- Gates that refuse before the replay lookup: `collections/chequeClearing.ts:37-47`, `domains/deal/financeReceipt.ts:55-61` (deliberate, SCRUM-239), `collections/chequeClearedReturns.ts:33-35` (pilot, SCRUM-760).
- Indirect commands pick the cheque at execution time: `domains/deal/cancellation.ts:165`, `dealUnwind.ts:716`; set-off approval compares only face and amount, `domains/deal/financeSetOff.ts:97-101,128`.
- `collections/chequeReplacement.ts:136` inserts without the bank-and-number duplicate check of `collections/chequeLifecycle.ts:128-136`. Reachable today from the Replace dialog. **Next after this work.**
- Linked rows without an org check: `collections/chequeLifecycle.ts:351-353`, `utils/fcCheque.ts:46-54`.
- `collections/reminders.ts:362-366` does not recheck HELD at send; `collections/collectionReads.ts:419` counts deleted cheques.

## Five ways this could still be wrong

1. A screen sends the live status on retry, turning a replay into a key conflict.
2. A caller omits the optional field and is silently unprotected.
3. A dialog captures on render or on submit instead of on open, or reports its own success or a reload as a change.
4. A later door or editable field skips the comparison; nothing enumerates cheque doors.
5. The race between two commands rests on Convex serializability, which no local test exercises.

## Practice followed

- Check the reviewed state inside the write transaction (HTTP `If-Match`, RFC 9110 section 13.1.1; section cited, text not re-read this session).
- Same key and same parameters replays the result; different parameters errors (https://docs.stripe.com/api/idempotent_requests).
- A handler sees the render it came from; capture the target at open (https://react.dev/learn/state-as-a-snapshot).
- Convex mutations are serializable, so compare-then-write in one mutation is atomic (https://docs.convex.dev/database/advanced/occ).
