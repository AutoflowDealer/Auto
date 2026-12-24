# SCRUM-1151 step 5: which pull requests may merge without a review seat

Status: proposed. Until this record merges, every pull request keeps the seats it has today. When it merges, only class A below opens. Risk: HIGH (merge policy). This record changes no code and no check.

## Why

The owner's plan says: seats only for money, permission and gate changes; everything else merges on deterministic checks plus evidence. This record says what "evidence" must be before a seat goes, and opens classes in the order in which the evidence supports them.

Today a pull request that touches no money, permission or gate path needs one seat. That is a working rule only. `scripts/skillEnforcement/checkPrSkillEvidence.mjs` passes such a pull request with "not required", so no check enforces the seat.

## What was measured (2026-12-24)

The last 250 merged pull requests, 2026-11-28 to 2026-12-24, sorted with `classifyPaths` from `scripts/skillEnforcement/policy.mjs`:

| Class | Pull requests |
|---|---|
| Gate paths | 79 |
| Backend (`convex/`), no gate path | 72 |
| 100 files or more, not sorted | 4 |
| Screens and their code, no gate or backend path | 54 |
| Everything else: tests, test support, tools, dependencies, documents | 41 |

So step 5 can remove a seat from at most 95 of 250 (38%). The other 151 sorted pull requests keep theirs under the plan itself.

**What the seats found.** Of the 24 latest screen pull requests (#1101 to #1184), a seat blocked 14 at least once, by their own records. Examples of what was fixed before merge:

- #1164: private messages could stay after sign-out or a change of account.
- #1140: a retry showed a different customer from the one it used.
- #1168: an untouched rename overwrote a colleague's rename.
- #1179: new wording changed who affirms what on a sale contract.
- #1184: a dealer on a stopped paid plan could no longer ask for the free one.

**The screen check does not find these.** `verify-screens` opens each planned screen for each role and says whether it renders. For #1140, #1160, #1164 and #1174 its verdict on the merged head is PASS, and a seat had blocked each one earlier. Whether it also said PASS on the blocked heads was not checked. The runtime verify record already states the limit: a render pass is not behaviour proof.

**The check is red for a wrong reason now.** Since #1171 it says FAIL on nearly every pull request (SCRUM-1263).

**Size.** All 14 blocked screen pull requests changed 1,691 lines or more. Over the 250, seven screen pull requests changed 200 lines or fewer, and none of them records a block. Two of the five between 201 and 400 do (#930, #1069). Seven is a small sample: no block in seven is compatible with a true rate of about one in three. Size may also only count chances to go wrong, so cutting a large redesign into small pieces does not make its defects disappear.

**Test support is not safe by its name.** Three of the 25 other pull requests of 200 lines or fewer were blocked: #959, #1080 and #1089. All three changed shared test tools or the role audit, where a loose rule hides later defects.

## Invariant

A pull request merges without a seat only if every changed file is in an open class and every required check is green on the exact head that merges. A file, a verdict or a state that no rule names keeps the seat.

## Decision

**Always a seat, or two as today:** gate paths, everything under `convex/`, `regression/rulings.json`, and `docs/adr/`.

**Class A, documents. Opens when this record merges.** Every changed file is a Markdown file under `docs/`, outside `docs/adr/`, and is neither an instruction to agents nor text that a script or a test reads. This is rare (none of the 250 qualifies: the two that changed only documents, #1026 and #1049, both change an ADR), so it saves almost nothing. It is opened because there is nothing for a seat to protect.

**Class B, small screen changes. Trial first; the seat stays during the trial.** All of these hold:

1. At most 200 changed lines, tests included, and it is not one piece of a larger change split to fit.
2. Only screen files, their own tests and their dictionary entries.
3. None of these is touched: providers; access guards; code that holds a draft, a retry, a session or a chosen customer; the arguments sent to a server function; printed papers; words that state money, a contract term or a permission; shared test tools; dependencies.
4. `node scripts/verify/cli.mjs report --pr <n>` says PASS for the exact head. FAIL, CANNOT_RUN, NOT_PROVEN, a pending screen or no verdict keeps the seat.
5. Each changed action has a test that performs it and fails on the old code. A render is not enough.

**Everything else keeps its seat:** large screen changes, test support, existing tests that are edited, tools, and dependencies. A class is added only by a change to this record with its own measurement.

## The trial for class B

- It starts when SCRUM-1263 is fixed and a deterministic classifier for rules 1 to 3 is on `main`. The classifier runs from `main`'s code, never from the pull request's, and refuses what it does not know. It lives on a gate path, so it takes two seats.
- For each pull request that the classifier accepts, the seat reviews as today. The classifier's answer and the seat's result are recorded next to each other.
- Class B opens after 60 accepted pull requests in a row with no confirmed blocking finding. No finding in 60 puts the true rate below about 5% with 95% confidence.
- A confirmed blocking finding sets the count to zero. It counts again when a rule or a check catches that kind of finding without a seat. This is how step 4 (a correction becomes a rule) feeds this step.
- Opening is its own gate pull request with two seats and the trial's list in it. That change also makes the rule a check, so that a class that is not open cannot merge without a seat.

**It closes again** when a merged class B pull request is reverted or causes a confirmed defect. It stays closed until a check catches that defect.

## How this differs from the plan's words

The plan opens everything outside money, permission and gate changes at once. This record is stricter, because the measurement shows seats stopping real defects there that no check sees. It lifts no rule of the owner. At the present rate, at most seven such pull requests in 26 days (one of them, #985, was a dependency pin), 60 would take months. Small pull requests (step 6) are what make the trial fast, so step 6 should not wait for step 5.

## Considered and not chosen

- **Open all 95 now.** Most of the 14 blocked screen changes would have merged with their defects.
- **Open on PASS alone.** PASS does not cover actions.
- **Review a random part.** The unreviewed part would carry the same defects.
- **Open by size alone.** Seven pull requests do not support it, and #1089 was blocked at 18 lines.

## What is left to CI, and limits

- Nothing here is enforced yet. Until the opening change, the person who merges applies the rule.
- "Blocked" was read from pull request bodies and comments. A block that nobody wrote down is not counted, and not every block was checked again for being right.
- The counts come from one 26-day period with a large redesign in it.
