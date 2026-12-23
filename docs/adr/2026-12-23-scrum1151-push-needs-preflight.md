# A push needs a passing quick preflight (SCRUM-1151 step 4)

Status: accepted, 2026-12-23.

## Why

Of the last 40 red `Tests` runs on pull requests, 9 had a red `lint` job, all of them guardrail failures, and most red unit slices were registry or pin tests. A local run shows those in minutes. `scripts/preflight/preflight.mjs` already ran them, but nothing made a session run it before a push.

## Decision

A Claude session cannot `git push` code that has no passing preflight record.

- `preflight.mjs --quick` runs every check except `typecheck` and `sonar-lint`, and reports those two as `NOT RUN`.
- Each run writes `autoflow-preflight.json` in the worktree's own git directory, with the HEAD sha, passed or not, quick or full, and the time. A pass needs every check that ran to pass, no changed tracked file, and HEAD unmoved. The run first writes "not passed", so a run that is killed leaves no pass.
- The push gate (`scripts/skillEnforcement/pushPreflight.mjs`, called by `skillGate.mjs`) refuses a push of a branch that changes more than documentation unless the record in the pushed repository says passed for its HEAD. A push that only deletes remote branches needs no record.
- A command that both commits and pushes such files is refused, because no run has seen the commit.
- `scripts/preflight/` is now gate code in `policy.mjs`, because the gate trusts what it records.

A step the hook cannot read, and `gh pr create`, carry no requirement. Refusing them would refuse harmless commands.

## What is left to CI

`typecheck` and `sonar-lint`. One full run took 683 seconds, of which `typecheck` took 453 and `sonar-lint` 64, at below-normal priority on a busy machine. That is too long to require before every push. CI still runs the typechecks and the Sonar scan.

## Limits

This is a guard on mistakes, not a boundary.

- A push from another tool (the PowerShell tool, a terminal, a script that runs git), or from a session that did not load this repository's `.claude/settings.json`, is not checked.
- The record can be written by hand. `--base HEAD` also makes a run see no change.
- The gate judges the checked-out branch and HEAD. It does not read which ref the push sends, so pushing another branch from `main` or from a docs-only branch needs no record.
- A change to `.gitignore` or `.ignore` that the same command commits is not seen, because the agent hook leaves those two files changed in most worktrees.
- A command that moves HEAD before it pushes in another way than `git commit` (`git merge`, `git rebase`, `git checkout`) is judged by the HEAD before the command.
- A push of another repository from a session in this one needs a record too.
- A heredoc body is not read, so a push fed to a shell through a heredoc needs no record.
- A branch that does not have `--quick` yet must merge `main` before a session on the new hook can push it.

## How to undo it

Remove the `pushPreflightProblem` call and its imports from `scripts/skillEnforcement/skillGate.mjs`, and delete `pushPreflight.mjs` and its test. `--quick` and the record can stay, because nothing else reads the record.
