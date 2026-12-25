# SCRUM-1207: the redesigned finance companies page

Status: accepted (lane D, 2026-12-24). Risk: HIGH (the terms here price every financed quote). Screen only: no function in `convex/` changes.

## Invariant

What the owner saves is exactly what the owner saw and changed. A term the owner did not touch is sent back as it is stored, a term nobody has answered stays unanswered (never 0, 100 or "no"), and no save lands on terms that changed after the form was opened.

## Who may do what (unchanged)

| Act | Server function | Allowed |
|---|---|---|
| See companies | `finance.listCompanies` | `view:vehicles` |
| Add, edit, stop, bring back a company | `finance.createCompany`, `updateCompany`, `deleteCompany` | owner |
| See papers | `documents.listRules` | `view:settings` or `view:finance_applications` |
| Add, remove a paper | `documents.addRule`, `removeRule` | owner |
| See kinds of work | `orgCustomerStatuses.list` | `view:settings` |
| Add, rename, move, hide, delete a kind of work | `orgCustomerStatuses.*` | owner |

The page stays behind the owner-only guard of `settings/layout.tsx`. The guard is for the reader; the server decides.

## Readiness: two different gaps

| Gap | What the server does | What the page says |
|---|---|---|
| `adminFees` not set | `quotes.saveQuote` refuses the quote (`requireConfiguredExecutionFees`) | it blocks quotes |
| `defaultLtvPercent` not set, or `customerFirstPaymentOffsetsUnfinancedShare` not answered | the customer quote is saved; the deal's submitted amount cannot be calculated (`resolveAppliedLtv`, `computeSubmittedQuotation`), but can be written by hand | quotes can be saved, and the deal later needs the answer to work out the amount |

The second gap stops the calculated amount, not a manual one. With the offset question unanswered, the amount can still be recorded by hand (`MANUAL_ENTRY`). Without a default share it can too, once somebody who sees the finance figures and may approve writes the share on the deal itself (`mayEstablishAppliedLtv`).

A fee of 0 is an answer ("no fee"). An empty fee is not. The page never says a gap blocks quotes when only the deal's calculated amount is missing.

## Rules the screen keeps

1. **Optimistic lock.** The edit revision is frozen with the form when it opens and sent on save. After a refusal the form keeps what was typed and offers to load the latest terms.
2. **Stored values that cannot be cleared.** An omitted term means "leave it alone" on the server, so blanking a stored one is refused on the form, never reported as saved.
3. **Unset stays unset.** The old form turned an unset insurance rate, commission and highest share into 0, 0 and 100 on any save. The new form omits them unless the owner writes them.
4. **Who is accepted.** An empty list means everyone. A company the server stopped because its last kind of work was hidden also has an empty list, so bringing it back would silently accept everyone. Bringing back a company asks who it accepts first. Kinds of work are sent only once they are loaded, and only the ones shown now. A chosen kind that is no longer shown is never dropped in silence: that press sends nothing, takes it out of the choice and says so, and the next press saves what is shown. Somebody who changes only another term is not asked, because the list is then not sent.
5. **Stop is not delete.** `deleteCompany` marks the company inactive. Earlier quotes and deals keep their terms (each application keeps its own snapshot). The word on the page is "stop". One exception: an old configured quote without a rule snapshot takes the company's live rules when it becomes an application (`resolveCreationRuleSnapshot` in `convex/utils/creationEconomics.ts`).
6. **Stopping is checked on the page.** `deleteCompany` takes no revision. When the company's live revision is no longer the one the stop dialog opened with, the page sends nothing, says it changed and shows how it is now; only the next press stops it. A company somebody else already stopped is not stopped again.
7. **An amount keeps its currency.** The page shows no amount and opens no dialog until the dealership's settings have answered (`useOrgSettings` is `undefined` until then, and `useCurrency` says JOD meanwhile). A dialog keeps the currency it opened with; when the dealership's currency changes under it, the page refuses to save and keeps what was typed.
8. **The worked example** uses the same calculation as the quote (`calculateUnifiedMurabaha`), is labelled an example, and gives no figure for a company that cannot be quoted, or when the calculation gives an amount that is not finite, which the server refuses too (`assertFinancedMurabahaResultValid`). It does not apply the valuation limit, and says so.
9. **"Ready" means the configuration checks.** The company has the settings a quote and its deal need. It does not promise that every amount will be accepted: the server judges the amounts of each quote. The readiness line and the example share one answer (`readinessOf`). Besides the fee, `quotes.saveQuote` needs a kind of work that is shown now and that the company accepts, so the page asks the same function as the server (`matchingCustomerEligibilityStatusIds`) about the kinds shown now. No kind shown, or a restricted list with none of them left, means no quote. While the kinds load or cannot be loaded, the company is neither ready nor given a figure.
10. **The companies a change stopped are named, not opened.** The server returns names only, two companies may share one, and a name can pass to another company after a rename. The lead sources page looks no company up by name: it says which ones stopped or lost the kind, with one link to the companies page, where a stopped company is brought back from its own row.

## What moves

Kinds of work ("customer statuses") move to the lead sources page, as in the agreed design. Hiding or deleting one names beforehand the companies that would be left with nobody and so be stopped, and shows afterwards the names the server returns.

## Left out because the server does not send it

Open quotes and unfinished deals per company, who changed the terms and when, editing a paper in place, and a reason for stopping. They go to the lane's server ticket (SCRUM-1254). No figure or placeholder is shown for them.

## Accepted limits, for SCRUM-1254

- **A kind of work hidden in the same moment.** If somebody else hides or deletes a chosen kind just as the owner saves, the server saves the remaining kinds, or stops the company when none is left, without saying so. The page then shows the company as it is, but the message has already said it was saved.
- **Checks the server does not repeat.** Rules 6 and 7 compare with what the page has received. A change still on its way is not seen: `deleteCompany` compares no revision, and `createCompany` and `updateCompany` ignore `expectedCurrency`.
- **The phone app** has no "not answered" for the profit on commission. It opens an unanswered one as `includesCommissionInDebt: false` and stores that on any save, which this page then reads as the answer "yes". Quotes do not change by it, since they treat an unanswered one the same way, but the open question is lost (`apps/mobile/src/features/workspace/modules/financeCompanies.tsx`).
