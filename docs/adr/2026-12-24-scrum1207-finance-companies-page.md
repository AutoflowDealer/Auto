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
| `defaultLtvPercent` not set, or `customerFirstPaymentOffsetsUnfinancedShare` not answered | the customer quote is saved; the deal's submitted amount cannot be worked out (`resolveAppliedLtv`, `computeSubmittedQuotation`) | the deal stops later |

A fee of 0 is an answer ("no fee"). An empty fee is not. The page never says a gap blocks quotes when it only stops the deal.

## Rules the screen keeps

1. **Optimistic lock.** The edit revision is frozen with the form when it opens and sent on save. After a refusal the form keeps what was typed and offers to load the latest terms.
2. **Stored values that cannot be cleared.** An omitted term means "leave it alone" on the server, so blanking a stored one is refused on the form, never reported as saved.
3. **Unset stays unset.** The old form turned an unset insurance rate, commission and highest share into 0, 0 and 100 on any save. The new form omits them unless the owner writes them.
4. **Who is accepted.** An empty list means everyone. A company the server stopped because its last kind of work was hidden also has an empty list, so bringing it back would silently accept everyone. Bringing back a company asks who it accepts first. Kinds of work are sent only once they are loaded, and only the ones that still exist.
5. **Stop is not delete.** `deleteCompany` marks the company inactive. Earlier quotes and deals keep their terms (each application keeps its own snapshot). The word on the page is "stop".
6. **The worked example** uses the same calculation as the quote (`calculateUnifiedMurabaha`), is labelled an example, and gives no figure for a company that cannot be quoted. It does not apply the valuation limit, and says so.

## What moves

Kinds of work ("customer statuses") move to the lead sources page, as in the agreed design. Hiding or deleting one names beforehand the companies that would be left with nobody and so be stopped, and shows afterwards the names the server returns.

## Left out because the server does not send it

Open quotes and unfinished deals per company, who changed the terms and when, editing a paper in place, and a reason for stopping. They go to the lane's server ticket (SCRUM-1254). No figure or placeholder is shown for them.
