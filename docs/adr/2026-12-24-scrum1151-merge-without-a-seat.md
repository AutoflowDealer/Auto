# SCRUM-1151 step 5: which pull requests may merge without a review seat

Status: proposed. Decision: **none yet**. Every pull request keeps the seats it has today. This record says what must be proven before a class opens. Risk: HIGH (merge policy). It changes no code and no check.

## Why

The owner's plan says: seats only for money, permission and gate changes; everything else merges on deterministic checks plus evidence. This record looks at whether that evidence exists.

Today a pull request that touches no money, permission or gate path needs one seat. That is a working rule only. `scripts/skillEnforcement/checkPrSkillEvidence.mjs` passes such a pull request with "not required", so no check enforces the seat.

## What was measured (2026-12-24)

The last 250 merged pull requests, 2026-11-28 to 2026-12-24, put in groups by their file paths with `classifyPaths` from `scripts/skillEnforcement/policy.mjs`:

| Group | Pull requests |
|---|---|
| Gate paths | 79 |
| Backend (`convex/`, its tests included), no gate path | 72 |
| 100 files or more, not sorted | 4 |
| Screens and their code, no gate or backend path | 54 |
| Everything else: tests, test support, tools, dependencies, documents | 41 |

So at most 95 of 250 (38%) are candidates.

**Seats stop real defects in screen changes.** Of the 24 latest screen pull requests (#1101 to #1184), a seat blocked 15 at least once, by their own records. Fixed before merge, for example:

- #1102: a list row showed one cheque amount and sent another.
- #1164: private messages could stay after sign-out or a change of account.
- #1140: a retry showed a different customer from the one it used.
- #1168: an untouched rename overwrote a colleague's rename.
- #1179: new wording changed who affirms what on a sale contract.

**The screen check does not see them.** `verify-screens` says whether each planned screen renders for each role. For #1140, #1160, #1164 and #1174 its verdict on the last head is PASS, and a seat had blocked each one earlier. Whether it also said PASS on the blocked heads was not checked. The runtime verify record states the limit: a render pass is not behaviour proof. Since #1171 the check also says FAIL on nearly every pull request, for a reason that looks false (SCRUM-1263).

**No simple rule separates the safe ones.** Each of these was considered as a class and failed:

| Class | Why it stays closed |
|---|---|
| Documents | They are not harmless. `docs/financed-sale-workflow-plan.md` and `docs/payroll-module-plan.md` hold production commands that change money data and grant permissions. The repository is public, so a document can also publish a customer's data. Only two of the 250 changed documents alone. |
| Small changes | None of the seven screen pull requests of 200 lines or fewer records a block, but seven prove little, and #1089 was blocked at 18 lines. A small edit to a display formatter can show a wrong price. |
| A PASS from the screen check | It covers no action and no value. |
| Tests and test support | #959, #1080 and #1089 were blocked. A loose shared rule hides later defects. |

## Invariant

A pull request merges without a seat only if a rule that runs from `main` puts every changed file and every kind of edit in it in an open class, and every check of that class is green on the exact tree that merges. Anything the rule does not name keeps the seat.

## Decision

1. **No class opens now.** Seats stay as they are: two for money, permission and gate changes, one for everything else.
2. **A class opens only in its own gate pull request, with two seats**, that shows all of the conditions below.
3. **Work goes first to what makes a class possible:** small pull requests (step 6), a rule for each repeated correction (step 4), a truthful screen check (SCRUM-1263), and checks that perform actions and compare values, not only render.

## Conditions to open a class

**A. A classifier decides, not a person.** It runs from `main`'s code, uses a list of what is allowed, and refuses everything else. It refuses any edit that can change a shown or sent amount, date, status or identity; who sees or may do something; words that state money, a contract term or a permission; a command or runbook; or customer data. A condition that it cannot decide from the change does not count as met.

**B. The replacement checks find what seats found.** They are run on the heads that seats blocked, for the kinds of defect that the class can contain, and turn red on every one. If the class has no such head, defects of those kinds are planted. A check that has not caught a known defect replaces nobody.

**C. The evidence is for the tree that merges.** A verdict for the pull request's head is not enough, because the merge queue can land another tree (seen on #1164). It must come from the queue's tested commit, or from a tree proven equal to it, as in `2026-12-16-merge-queue-readiness.md`. Every one of the class's checks is then a required check.

**D. A fixed trial with the seat still in place.**

- The rules and checks are frozen as a version. The trial is the next 80 pull requests that the class would accept with all its rules and checks, taken at the first head that the seat reads. Each counts once. One that is closed, or that grows out of the class after a finding, still counts.
- The class opens only if the seat blocks none of the 80. A block counts unless a second reviewer rejects it with a reproduction. That reviewer is another model than the first, and is neither the implementer nor the session that opened the pull request. A block still in dispute counts.
- A block ends the version. The next version must change a rule or a check so that this defect is caught, and starts a new count. There are at most three versions. After three, the class stays closed unless the owner decides otherwise.
- Why 80 and three: if a version lets through a blocking finding in 5% or more of its pull requests, a clean run of 80 has a chance of at most 1.7%. Over three versions the chance of opening such a class is at most 5%. This treats pull requests as independent and counts only what a seat can find.
- The opening pull request lists every version, every accepted pull request and every block, the rejected ones too.

**E. It can close.** The opening pull request adds one switch, names who watches reverts and defects, and closes the class on the first revert or confirmed defect of a pull request that merged without a seat. Closing also takes such pull requests out of the queue and turns off their auto-merge. Opening again needs a new version under D.

## How this differs from the plan's words

The plan opens everything outside money, permission and gate changes. This record is stricter: the evidence that the plan asks for does not exist yet, and seats stop real defects there. It lifts no rule of the owner. The cost is one seat on about four of ten pull requests. The seat starts together with CI, so it adds time mainly when it blocks.

## Limits

- "Blocked" was read from pull request bodies and comments. A block that nobody wrote down is not counted, and not every block was checked again for being right.
- The counts come from one 26-day period with a large redesign in it.
- Nothing enforces the one seat today. Making it a check is separate work.
