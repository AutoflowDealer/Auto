# Each test file runs once per Tests run

Date: 2026-12-23. Ticket: SCRUM-1151 step 2 (SCRUM-1149, phase 3 of `2026-12-17-scrum1149-affected-unit-tests.md`).

## Problem

Every full Tests run executes most test files twice. The `unit` pass runs all of them and measures the 17 files that `vitest.config.ts` names. The `sonar` pass then runs every file whose path contains `convex`, `scripts` or `quality` again, and measures `convex/`, `scripts/` and two `quality/` directories.

Measured on Tests run 51350390371 from its `coverage-timings-*` artifacts:

| Pass | Processes | Test files | Process minutes |
| --- | --- | --- | --- |
| unit | 261 | 1,455 | 145.8 |
| sonar | 149 | 1,070 | 129.6 |

All 1,070 files of the `sonar` pass are also in the `unit` pass. The unit batches that hold only those files take 123.0 process minutes. Two processes run at a time on each slice, so the repeat costs about 60 runner-minutes per run.

## Why there were two passes

Vitest fixes the coverage scope when a process collects coverage, not when reports are merged. The phase 1 ADR measured that `vitest --merge-reports` cannot narrow a wide report to the 17 files, so the thresholds needed a pass of their own.

That reason is gone. Since `2026-12-17-scrum1149-lcov-aggregate.md`, `scripts/ci/coverageMaps.mjs` writes each slice's coverage per file, and `checkThresholds` applies the thresholds of `vitest.config.ts` to the merged map. Our own code can therefore choose the files of each map.

## Decision

In the `run` phase one invocation runs each test file once.

- Files of the Sonar census, and the authority suite, run in the Sonar batches. Their coverage scope is the Sonar scope plus the 17 files of `vitest.config.ts`.
- All other files run in unit batches with the unit scope, as before.
- Each slice still writes two slice maps. The unit map holds the 17 files from all of the slice's processes. The Sonar map holds the files of the Sonar scope from the Sonar processes only.
- The `merge` phase, the artifact names and layout, the thresholds, the 24 slices and the required checks do not change.
- Slice 1 still runs the authority suite once more on its own, before the coverage run (`pnpm test:unified-deal-authority` in `test.yml`). That release-critical step is older than this change and stays.
- The `all` phase (`pnpm test:coverage`, `pnpm test:coverage:sonar`) keeps its two separate local runs.

The 17 paths live in `scripts/ci/coverageInclude.mjs`, which `vitest.config.ts` and the runner both import. There is one list, so the runner cannot drift from the config, and a change to it is a change under `scripts/ci/`, which runs the full suite.

## Invariants

1. The run phase plans every file of the census exactly once, over all slices.
2. The unit map contains exactly the files of the `vitest.config.ts` include list, from every process that measured them.
3. The Sonar map contains no file outside the Sonar scope. The seven `lib/` files of the unit list must not reach it, because the trusted LCOV validator on `main` refuses them.
4. A missing, extra or empty blob still stops the slice, and a missing slice map still stops the merge.

## Evidence

One local comparison used two test files (one in `convex/`, one in `scripts/`), Vitest 4.1.9, and three runs: unit scope, Sonar scope, and both scopes together.

- All 17 unit files have identical records in the combined run.
- Of 1,127 Sonar files, 1,076 are identical. The other 51 differ only in the column of import statements on line 1, in files no test executed. Their statement, function and branch counts and hits are equal.
- Two runs with the same Sonar scope differ in 56 files. The 51 are therefore variation that exists today, not an effect of the combined scope.

The pull request compares the `coverage-report` artifact of its own Tests run with one from `main`.

## What we lose

A test file that fails only sometimes now has one chance to fail in a run instead of two. The second pass was never a flake check, and the merge queue still runs the whole suite again on the merged commit.

## Rejected

- **Drop the unit pass and give every file the Sonar scope.** The 385 other files would each pay for coverage of about 1,100 files, and their hits would enter the Sonar report, which changes what Sonar measures.
- **Fewer slices in the same change.** It is the next saving, but it needs timings from the new plan first.
