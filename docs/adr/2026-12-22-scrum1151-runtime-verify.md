# SCRUM-1151 step 3: one runtime verify command and a feature map

Status: design accepted (option A). The feature map and its census test (split item 1) come with this record; the command does not exist yet. Risk of the whole design: HIGH (CI trust boundary).

## Invariant

For one PR head and its tested merge, `verify` says PASS only if every required cell (route, role, language, viewport, bound scenario) ran against that exact frontend and backend on a disposable seeded backend and showed what the feature map expects. Everything else is red. "Could not run" is a failure with its own code, never a pass or a skip (SCRUM-760 R4).

## What exists (read at 2500962cb and on GitHub Actions, 2026-12-22; nothing run locally)

| Asset | Drives / roles / backend | Evidence; time | State |
|---|---|---|---|
| `playwright.config.ts`, `playwright/tests` | Signed-in app; OWNER plus approver seat | HTML, JSON; trace, video, screenshot on failure; suite 9.6 min | Works |
| Authenticated PR E2E (`browser-attack-swarm.yml` job `trusted-e2e`, `trustedPrE2eGate*`, #1053) | `main`'s tests against the candidate; local Convex (`localConvexBackend.mjs`); egress proxy | Counted verdict bound to head, tested merge, controller; 14 min | Green on most recent PRs (74/74); red for the causes below. Not required |
| `trusted-main-e2e.yml` | Same suite on `main`, local backend | Required `playwright`; 21-27 min | Recent completed runs green |
| `playwright.yml` | PR: static visual fixtures, no sign-in | Screenshots; 10 min | Green |
| `screen-audit.spec.ts`, `role-audit/roles.spec.ts` | 35 routes, navigation only; role audit: 6 roles x EN/AR x phone/desktop | Encrypted role evidence; 11-50 min per role | Nightly red (pilot-role-audit 50753617618; deal-scenarios 50746798603, 2 failed of 147) |
| `regression/scenarios`, `scripts/regression/prRunner.mjs` | 2441 records, 113 browser; PR tier runs backend records only | JSON; nightly 64-96 min | Nightly red (50769764820) |
| Explorer swarm, Jev specs | Model and deterministic missions, candidate build | Reports | Advisory |
| Bombadil, signed out and signed in (#1047, SCRUM-1177) | Random actions; 6 roles; local | `verdict.json` only for signed in | Signed out green on `main`; signed in has never run |
| Release rehearsal (`trusted-accounting-rehearsal.yml`) | Backend cases, seeded local Convex; no browser | Release evidence JSON; 40 min cap | Works |
| Seed: `e2ePreviewBootstrap.mjs` (`--set-role`), #1056 deal seed; sign-in: `auth.setup.ts` | | | Reuse |

**Why authenticated E2E still goes red.** The admission job is fixed. In the last 45 swarm runs:

1. `trusted-e2e`, step "Stage exact candidate backend as data": `stageCandidateBackend.mjs` refuses any difference in `package.json`, lockfile or workspace file between the tested merge and the controller's `main`. Intended for PRs that change them (#1045, #1047, #1051). **False for #1058** (run 50972469650): it changes none, but its tested merge (fe9884c0) was built on 239d79eb4 while the controller was 1a99810dc, after #1047 changed `package.json`.
2. Older runs failed in the full suite (two SCRUM-612 Messages tests, red on `main` until #1044).
3. "Prove the selected sourced deals": `g8-sourced-direct-financed-delivery-screen: TEST_FAILED` (50965511148, 50958741275); cause not diagnosed.
4. Expected refusals of superseded heads, and `authenticated-pr-e2e-start` failures whose reason the CLI hides.

`playwright/agentic` is model-driven against a shared dev deployment, so it is not reused.

**Missing:** a map from changed files to screens and roles; a per-cell verdict; checks of new behaviour (the trusted lane never runs a PR's new tests); a result an agent can read.

## Options

- **A. Extend what exists.** A pure planner and judge over a feature map, one generic Playwright spec, run inside the trusted lane. Reuses its secret boundary, backend, seed, sign-in, egress and `readiness.ts`.
- **B. New standalone harness.** Simpler to read, but duplicates the secret boundary.
- **C. Promote Bombadil or the swarm.** Cannot promise the changed screen was visited.

**Recommendation: A.** Explorers stay hunters; what they find becomes a scenario the map binds.

## Command

No `package.json` script (it would trip refusal 1 on its own PR).

- `node scripts/verify/cli.mjs plan --base <sha> --head <sha>`: no secrets, runs anywhere.
- `... run --plan plan.json --out <dir>`: CI only; refuses any backend but `127.0.0.1:3210`.
- `... report --pr <number>` or `... report --run <id> [--attempt <n>]`: reads what a swarm run published (see The report command).

Inputs: changed files; all six roles; `en`, `ar`; 1440x900, 375x812. Routes come from each map entry's `sources` globs. Shared paths (layout, providers, `components/ui`, schema, `convex/utils`) and any unmapped code file select all routes. Such wide plans run English desktop and Arabic phone only, and the verdict names what was left out; nightly runs the full matrix. Docs-only is `NOT_APPLICABLE`, by the gate's existing scope rule.

Exit: 0 PASS or NOT_APPLICABLE; 1 FAIL; 2 CANNOT_RUN; 3 bad arguments; 4 NOT_PROVEN (see The judge). Folder `verify/<head>/`: `plan.json`, `verdict.json` (verdict, reason, head, tested and controller SHA, map digest, required, executed, cells, notExercised), and per cell `screen.png`, `console.json`, `network.json`; trace on failure. The judge requires required set = executed set.

## Determinism

- **Seed:** fresh backend per job; existing bootstrap and deal seed; one Playwright invocation per role, with `--set-role` between.
- **Clock:** pin `timezoneId` and `locale`. The self-hosted backend's time cannot be controlled ([Convex](https://docs.convex.dev/testing/convex-backend)), so assert structure, not dates. Do not fake the browser clock by default: Clerk session expiry depends on it (our inference). Where a screen needs it, use [`setFixedTime`](https://playwright.dev/docs/clock).
- **Network:** existing egress proxy; wait with `requireReadyScreen`, not sleeps.
- **Animations:** `reducedMotion`; screenshots with animations disabled.
- **Retries:** 0, plus [`--fail-on-flaky-tests`](https://playwright.dev/docs/test-cli) and `--forbid-only`; never `--pass-with-no-tests`. A test that passes on [retry is "flaky"](https://playwright.dev/docs/test-retries); today's gate accepts it (#1056: 74/74, 1 flaky).
- **Could not run:** missing secret, refused stage, failed sign-in, seed, or build, missing cell, or an empty plan for a code change: exit 2 and a red check. A fork gets no run at all (see The workflow job).

## Where it runs, cost, security

A worktree has no Clerk secret by design (SCRUM-701): locally only `plan`. Execution is a new advisory job in the trusted `workflow_run` lane with its own backend, reusing the candidate build. Code and map come from `main`. Letting a candidate's map add cells is not built.

Cost (estimate, unmeasured): about 5 min setup; a two-route PR (48 cells) adds about 4 min; a wide plan (420 cells) about 35 min, to be sharded by role if real.

Security: disposable backend and synthetic seed only; [development-instance Clerk keys](https://clerk.com/docs/guides/development/testing/playwright/overview) and [test addresses](https://clerk.com/docs/guides/development/testing/test-emails-and-phones). Fork PRs never get secrets (CANNOT_RUN). The repo is public and saved auth state [can impersonate the account](https://playwright.dev/docs/auth): publish `verdict.json`, query-free path and status summaries, and screenshots with identity areas masked; never storage state or raw logs; traces only encrypted, as the role audit does. Sign-in is to record nothing (SCRUM-1197, #1062).

## Five ways it could give a false green

1. An allowed role sees Access Denied or a spinner with no error. Require a positive ready marker; denied roles require the denied marker.
2. A Convex error arrives over the websocket, not as HTTP. Check console, error boundary and sync frames (`browserSwarmConvexSyncObserver`).
3. A changed file maps to nothing. Unmapped means all routes; a census test guards the map.
4. The wrong build or backend was tested. Bind head, tested SHA and `localConvexBackend.mjs verify`.
5. The change is in a dialog or action that navigation never opens. A render pass is not behaviour proof: list it in `notExercised`, and require an interaction scenario for money and permission entries.

## Split (each about 200 lines, useful alone)

0. Fix the false refusal: compare the dependency surface against the tested merge's base, or require a fresh merge. Gate change, two seats.
1. **First:** `feat(verify): feature map and route census test`: `regression/feature-map.json` (five entries, every other page listed as `pending`), `scripts/verify/featureMap.mjs`, `featureMap.test.ts` (pilot-door census applies).
2. `plan` command and its tests.
3. Verdict schema, judge, exit codes; a negative test per false green.
4. Generic spec and config.
5. Advisory workflow job. Gate change.
6. Evidence publication (comes with the workflow job) and `report` (see The report command).
7. Fill the map; derive `screenAuditRoutes.ts` from it. The census part of this comes before any new mapping: a mapped screen's `sources` cover the backend modules it names, and the census refuses proof that is switched off or missing (see The feature map).
## The feature map

`regression/feature-map.json` names, for each mapped screen, its route, page file, source globs, entry points, languages, access rule and proof. Every other `app/**/page.tsx` is listed in `pending`. There is no third state.

- **Permission is the source of truth for access.** A dealership can define its own roles. `allowed` and `denied` are only what `DEFAULT_ROLE_TEMPLATES` derives from the rule, kept so that verification knows which default seats to drive.
- **The pending list only shrinks.** A new page is mapped when it is added.
- **A proof names a test file and a test.** A missing test is stated as a `gap`. A money screen, or one whose access rule names an approve, confirm or manage permission, needs a `covers: "interaction"` entry with a test name or with a `gap` that says no interaction scenario exists.
- **Switched-off tests prove nothing.** Besides `.skip`, `.todo` and `.fixme`, [Vitest takes options as the second argument](https://vitest.dev/api/test) of a test or a `describe`. `skip` or `todo` counts as switched off unless it is the literal `false`, and so do options that cannot be read from the syntax. Options as the third argument are refused by Vitest 4, so they do not count either.
- **Sources cover the backend the screen names.** The census reads the page file and every local file it imports (static, re-exported and `import()`, through `@/` too), collects each `api.<module>.<function>`, and requires a source to match `convex/<module>.ts`. `internal` and type positions are ignored. A reference it cannot read (a computed key, the `api` object handed on or re-exported, `anyApi`) is a problem.

**The boundary is the whole import closure.** It does not make every screen depend on everything: the shared shell adds only `memberships`, `organizations` and `orgSettings`, and the screens do read them. **It misses:** what a layout reads, because a page does not import its layout; and what a backend module imports, calls or schedules. For this reason `plan` now treats every file under `convex/` as shared: the screens that list it run all four combinations, and every other mapped screen runs two. Front-end files keep the old rule, so a component that one screen lists and another imports still selects only the first.

**This rule does not scale, and a narrower one did not help enough (measured 2026-12-23 at `e0e8bde2e`).** The narrower rule selects only the screens that reach a `convex/` file through the modules they name, plus static imports and `api.` or `internal.` references, followed transitively. `convex/schema.ts`, `convex/utils` and a file no screen reaches stay wide. The bar was to leave out at least two of the six screens for at least half of the changed files.

| Files under `convex/`, tests and `_generated` excluded | Leaves out at least two screens |
|---|---|
| All 814 tracked | 127 (16%) |
| 405 changed in the last 200 commits on `main` | 71 (18%) |
| The same, counted once for each commit | 147 of 735 (20%) |

Of the 79 commits that touched those files, the narrower rule still selects all six screens for 73. Without the shared rule for `convex/utils` (398 files) it would reach 35%, still under the bar. So the wide rule stays. **The limit:** a wide plan is 12 cells for each mapped screen at the least, so 40 screens need 480 cells or more for most backend changes. The estimate under Where it runs is about 35 minutes for 420 cells, and the drive step of the workflow job (#1095) allows 15. Sharding the run, or a different selection, is needed before the map grows that far.

**Since the second batch, 16 screens are mapped and 62 pages are pending.** A wide plan is at least 192 cells, and a change that touches every mapped screen directly is 384. The 15 minute drive limit has not been measured with this number of screens. A screen lists the front-end files it imports that another screen's sources also cover, so that mapping a screen does not drop a second screen from a change to those files. The census does not check this yet.

**Neither rule sees another screen that writes the same tables.**

`scripts/verify/featureMap.test.ts` checks that pages equal mapped plus pending, the pending ceiling, that sources, entry points, proof files and test names exist, the three rules above, that the role lists equal what the templates derive, and that navigation names the same permission.

## The plan command

`plan` is a pure function of the change list and the feature map, so it needs no secret and gives the same answer anywhere.

- **Change list:** `git diff --raw --no-renames` from base to head, so both sides of a rename count.
- **Not applicable:** the unit tests' own documentation-only rule (`classifyChange`), not a second rule.
- **Selection:** a file selects the screens whose `sources` match it. A shared file (layout, providers, `components/ui`, schema, `convex/utils`) or a file no screen lists adds every other mapped screen, in English desktop and Arabic phone. A screen with a changed source keeps all four combinations. Adding a file to a change never removes a required cell.
- **Any doubt is wide or refused:** an empty change list, a map that leaves a role undecided, or a code change that needs no cell exits 2.
- **What it cannot select:** pending pages have no access rule, so they cannot be driven. A changed pending page is named in `notExercised`; the judge (part 3) ends such a run as `NOT_PROVEN`, never verified, for every pending page and not only money screens (decided 2026-12-22).
- **Map in use:** the one in the checkout that runs the command, identified by `mapDigest`. Letting a candidate's map add cells is not built.

## The judge

A pure function of the plan and the recorded results. It returns one verdict.

| Verdict | Exit | When |
|---|---|---|
| `PASS` | 0 | Every required cell passed at its first attempt, and no changed page is only pending |
| `NOT_APPLICABLE` | 0 | The plan says so, and there is no result |
| `FAIL` | 1 | A required cell failed, or passed only after a retry (as `--fail-on-flaky-tests` does) |
| `CANNOT_RUN` | 2 | The plan or the record cannot be read; the record is for another commit or map digest, or holds a cell that was not required or appears twice; a required cell has no result or was skipped |
| `NOT_PROVEN` | 4 | Every required cell passed, but a changed page is only `pending` |

Order when several apply: a record that cannot be trusted (`CANNOT_RUN`), then `FAIL`, then a missing or skipped cell (`CANNOT_RUN`), then `NOT_PROVEN`. A real failure is not hidden by a cell that did not run.

**Pending pages (decided 2026-12-22):** a changed page that is only pending cannot be driven, so the change is never called verified: `NOT_PROVEN`, with the page named. This holds for every pending page, not only money screens, because the map does not say which pending pages hold money and guessing is not safe. While the job is advisory this blocks nothing; whether it blocks later is a separate decision. Mapping the page is the way out.

A cell is its feature, route, role, language, viewport and expected access; all six must match. A plan that requires the same feature, route, role, language and viewport twice, with any expected access, cannot be judged. Plan and record are judged as a file would hold them.

**What the judge trusts:** that the plan is what main's plan command printed in the same job. It does not detect a plan from which a pending page or a cell was removed, because it has nothing to compare it with; the job makes the plan and judges it with main's code.

## The report command

`report` reads one run of `browser-attack-swarm.yml` with read-only `gh api` calls, from the repository of the checkout. It never says more than the run proved. A published verdict keeps the judge's exit code. Every other answer has its own code, and none is a pass.

**The contract with the screen job.** Every `verdict.json` names `prNumber`, `prHead` (40 hex characters), and `testedSha`, also when the run wrote no verdict of its own. A verdict without one of the three is `UNTRUSTED`.

**From a pull request to its run.** `--pr` reads the pull request's current head, then the [`authenticated-pr-e2e` check](https://docs.github.com/en/rest/checks/runs) on that head. The check's `external_id` is `g5:<pull request>:<run>:<attempt>`. A head can have more than one record. The command takes the newest run. Its `details_url` does not help: on every check read on 2026-12-23, GitHub had set it to the check's own page. The check is a pointer and no proof. The verdict must name the same `prNumber` and `prHead`, or the answer is `OTHER_COMMIT`. Until the swarm starts, the check names the admission run, and the answer is `NOTHING_PUBLISHED`. The command does not search the run list, so a run that no check names is reachable only with `--run`.

| Outcome | Exit | When |
|---|---|---|
| `PASS`, `FAIL`, `CANNOT_RUN`, `NOT_PROVEN` | 0, 1, 2, 4 | The published `verdict.json` |
| `NOT_FINISHED` | 5 | The run attempt is not completed |
| `SKIPPED` | 6 | `verify-screens` was skipped. The report says why: a fork or a push, a failed Playwright run, a failed earlier job, or no selected screen. With `--pr`, also a pull request from a fork |
| `NOTHING_PUBLISHED` | 7 | The job ran and GitHub lists no artifact, or the run has no such job. With `--pr`, no check links the current head to a swarm run |
| `EXPIRED` | 8 | GitHub lists the artifact as expired, or answers the download with 410 |
| `OTHER_COMMIT` | 9 | With `--pr`, the verdict names another pull request or another head |
| `UNTRUSTED` | 10 | The run, the artifact, or `verdict.json` is not what the job makes |
| `GITHUB_UNAVAILABLE` | 11 | GitHub refused the request or could not be reached |

Exit 3 stays bad arguments. A local fault, such as a missing `gh` or `unzip`, is exit 2. A `PASS` also needs sealed evidence in the artifact, because every passed cell leaves a screenshot.

- **Why the jobs are read.** GitHub [reports a skipped job as successful](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-jobs-with-conditions). The [jobs of one attempt](https://docs.github.com/en/rest/actions/workflow-jobs) come from the attempt endpoint, and the report refuses a list that is shorter than its `total_count`.
- **Why the name is not trusted.** Any job of a run can upload an [artifact](https://docs.github.com/en/rest/actions/artifacts) with any name, and the artifact record names no attempt. So the run must be this workflow, from `workflow_run`, on `main` of this repository. The artifact must belong to that run, and GitHub must have created it while `verify-screens` ran. The downloaded bytes must match the listed digest, which is part of the artifact record with its expiry.
- **A candidate that takes the name first.** A second [upload of the same name fails](https://github.com/actions/upload-artifact), so the screen job turns red. The report refuses a `PASS` from a job that is not green.
- **Attempts.** A [re-run of failed jobs](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs) keeps the jobs it does not run again. An attempt that did not run the screen job has no artifact of its own, and the report suggests `--attempt`.
- **The artifact's text is data.** The report removes control and direction characters and cuts long lines. It reads `verdict.json` through a pipe, with a 2 MiB limit, and extracts and decrypts nothing else.

**Names shared with the workflow.** `report.mjs` exports the job names, the artifact prefix, and the two file names as `NAMES`, and `report.test.ts` compares them with the workflow text.
**What it cannot say.** A [`workflow_run`](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflow_run) run carries the default branch's commit. So for a run with no verdict, `--run` does not say which pull request the run was for.

## The browser run

`scripts/verify/cli.mjs run --plan <file> --out <dir>` drives `playwright/verify/verify.spec.ts` once per role and judges the result. It refuses unless it runs in CI (`CI` is `true` or `1`) against `127.0.0.1:3210` with browser egress containment, with an empty output folder and a plan whose names are simple. It states the tested commit from `VERIFY_TESTED_SHA`, never from the plan. It expects a running candidate, a seeded backend and the saved sign-in of the approver seat, made against trusted code before the candidate started; it neither signs in nor starts an app, and Playwright is not given the Clerk secret or the backend admin key. The workflow (part 5) provides all three and runs `localConvexBackend.mjs verify` after.

- **A cell passes when:** its last attempt says `passed`, in the report of the invocation for its role, from a Playwright that ended cleanly or showed a failure; the signed-in membership is the one the role audit's backend check attests for that role (organization, membership id, role id), and the route opened is that organization's; the page has the planned language and direction; an allowed role gets the audit's readiness check and no Access Denied, a refused role gets Access Denied; every sync socket goes to the local backend, at least one delivered a transition, and none holds a refused query or write, an unreadable frame or a transition still in parts; no page error, Convex console error or 5xx.
- **Differs from the text above:** no trace (it holds the signed-in session and nothing encrypts it until part 6). Sync frames are read passively; `ConvexSyncObserver` watches only chosen mutations. The map has no usable `readyMarker` yet, so readiness is the audit's generic check.
- **Evidence:** per cell `screen.png` (identity areas masked), `console.json` (counts and function names), `network.json` (query-free paths and statuses). `<dir>/private/` holds raw reports and everything the seat calls and Playwright print, and is never published. The report's place is set in `PLAYWRIGHT_JSON_OUTPUT_FILE`, so that neither the caller nor a `.env.local` in the checkout can move it.

**Limits of the run (accepted 2026-12-22):**

- It takes the plan file as what main's plan command printed in the same job, so it does not notice sizes swapped in that file. This is the judge's limit too.
- A candidate can fake its own screen: an invisible heading, the DOM language, the console. The run checks a change for mistakes. It is not proof against an author who sets out to deceive it.
- The candidate page receives a signed-in session, which a signed-in screen needs; the role audit does the same. What contains it is the egress proxy and the local backend.

## The workflow job (part 5)

Two jobs in `browser-attack-swarm.yml`, beside `trusted-e2e`: `verify-plan`, which holds no secret, and `verify-screens`, which runs only when the plan selects a screen. Two, because the shared setup steps cannot be skipped one by one, and a change with nothing to verify must start no backend, seed or sign-in. Both are `continue-on-error`, no job needs them, they post no status and are required nowhere. `continue-on-error` keeps a failure out of the run's conclusion, not a cancellation (see **Time**).

- **The two commits:** fetched by full id, as git objects, in a step with no secret in its environment and no kept credential, and never checked out. The plan runs before any step that holds a secret.
- **Trust:** main's code, map, judge and spec. Only the staged backend and the candidate frontend are the candidate's. Letting a candidate's map add cells is not built.
- **What the candidate is given:** its page gets a signed-in test session on the disposable backend, and the seed step passes the test login addresses to the candidate backend, as the role audit does.
- **Published:** `verdict.json`, and one archive of `screen.png`, `console.json` and `network.json` that only the audit recipient can open. Every published `verdict.json`, also for a run that wrote none, carries `prNumber`, `prHead` and `testedSha` from the workflow, not from the run folder; if one of them is missing or malformed, nothing is published, and a verdict that names another tested commit is `CANNOT_RUN`. `private/`, which now also holds Playwright's own output, is never uploaded, not even encrypted.
- **Verdicts:** the drive step continues after a non-zero exit, so the backend check and the publication run after every verdict, and the last step turns the job red for `FAIL`, `CANNOT_RUN` and `NOT_PROVEN`. Only the publisher prints a verdict: what the drive prints goes to a file that is not uploaded. A file that is not one of the judge's verdicts, with its exit code and a bounded list of reasons, is published as `CANNOT_RUN`, and so is a missing one. A `FAIL` or `CANNOT_RUN` is published as written. Any other verdict becomes `CANNOT_RUN` if something besides the drive failed, or if the drive step did not end as the verdict says. A `PASS` also becomes `CANNOT_RUN` unless every cell it lists has its three files and they can be sealed, or if it contradicts itself: a reason, a count that is not the number of cells, or a cell that did not pass at its first attempt. A drive stopped by its time limit has written no verdict, so a cell that had already failed is then reported only as `CANNOT_RUN`.
- **Time:** GitHub cancels a job that reaches its limit ([workflow syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax)). The page does not say what that does under `continue-on-error`: a [public run](https://github.com/camunda/camunda-platform-helm/actions/runs/39785943605/attempts/1) shows a `continue-on-error` job at its 40-minute limit and the run concluded `cancelled`, which the consumers of this run refuse. A step at its limit only fails. So the steps that can hang have their own limits (dependencies 15 minutes, Chromium 30, fetch 5, drive 15), and the job limits sit above their sum: `verify-screens` 80, `verify-plan` 35. The two install limits are on the shared steps, so the role audit and the attack jobs that reuse them get them too. In 57 dependency installs of recent swarm runs the median was 25 seconds and the longest 34 (read 2026-12-23). What remains, as in each job that shares these steps: another step that hangs for a very long time, a lost runner or a manual cancel still cancels the run, and then nothing may be published. A missing verdict proves nothing. The limits are estimates until real runs.
- **Sign-in limits:** this job signs the two test users in while `trusted-e2e`, or the six role audits that start after it, may be signing the same users in. That is untested. There is no wait loop: a refused sign-in fails this advisory job visibly. If role audits turn red because of it, this job moves behind `role-proof`.
- **Waiting consumers:** the scenario completion waits for the whole swarm run, so these two advisory jobs can delay it.
- **Not yet covered:** there are no interaction scenarios, so a `PASS` proves that the screens render, not that their actions work.
- **No verdict at all:** for a fork, for a plan that selects no screen, and when `prepare`, `candidate-build`, `candidate-source` or `verify-plan` fails, `verify-screens` is skipped. A skipped job publishes no verdict. When the controller checkout or the dependency install fails inside the job, nothing is published either, and the job is red. GitHub [reports a skipped job as successful](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-jobs-with-conditions), so only a published `verdict.json` says anything about the screens.
- **First real runs:** red runs caused by the harness are accepted while the job is advisory. Record here what they show, the sign-in limits included.
- **Seen from outside:** a `workflow_run` job does not appear on the pull request; until `report` exists the verdict is read from the run page.