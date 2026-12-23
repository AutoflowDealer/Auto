# Release path scripts are gate files (SCRUM-1151)

Status: accepted, 2026-12-23. Part of SCRUM-1151 step 4: a repeated correction becomes a check.

## Context

`scripts/skillEnforcement/policy.mjs` decides which paths need skill evidence and two review seats. It named four
script prefixes. PR #1092 changed `scripts/releaseChecks.mjs`, which decides whether production may deploy, and the
`skill-evidence` check answered that no gate path was touched.

## Decision

Invariant: every file under `scripts/` whose code runs in the production release path is a gate file. The release path
is the scripts that `deploy-production.yml` and `trusted-accounting-rehearsal.yml` name, and every script that those
import or start by name. A file that was a gate stays one.

`policy.mjs` keeps a plain list of name prefixes, because the session hook loads it on every commit.
`releasePathCensus.test.ts` derives the release path from the two workflows, the static imports, and the script names
in string literals, and fails while a file in it is not covered. The census has no exception list.
`rehearsalReleaseWorker.mjs` is in the path only by name: the rehearsal starts it as a child process.

A test file that starts with a listed prefix is a gate file, as before. The tests of a release script are what hold its
behaviour, so weakening them needs the same review.

The census also fails on these starts, which it cannot follow: a workflow step that gives an interpreter anything but
a path under `scripts/`, a workflow command run by a relative path, and a file in the release path that is not
JavaScript or TypeScript. These are checks of known forms, not a shell parser.

The rule is by workflow file. The scripts that `trusted-accounting-rehearsal.yml` runs only for pull requests stay
gate files: they decide whether a pull request is rehearsed and against which dependency files. A review proposed
leaving them out, and we rejected it.

`scripts/contractSkew/` is listed file by file. Most of that directory is the pull-request skew check and its evidence
baseline, which many ordinary pull requests renew.

## Limits

The census does not see:

- a script whose name is assembled at run time, or one that a workflow runs with `.` or through a tool that is not an
  interpreter in the census's list
- other spellings of a start, such as an interpreter by its full path or `./x.sh` inside `$( )` or after `if`, and a
  `working-directory` other than the repository root under a `scripts/` path
- a shell command string that a release script builds for a child process
- a release test whose name does not start with a listed prefix, such as `trustedAccountingRehearsalReleasePath.test.ts`
- code in other workflows that produce checks the release requires, such as `sonar-main.yml` and `trusted-main-e2e.yml`
- files outside `scripts/`. The release scripts import two files under `convex/utils/`, which are money files and
  need evidence already.
