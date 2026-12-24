# A push needs a passing quick preflight (SCRUM-1151 step 4)

Status: accepted, 2026-12-23.

## Why

Of the last 40 red `Tests` runs on pull requests, 9 had a red `lint` job, all of them guardrail failures, and most red unit slices were registry or pin tests. A local run shows those in minutes. `scripts/preflight/preflight.mjs` already ran them, but nothing made a session run it before a push.

## Decision

A Claude session cannot `git push` code that has no passing preflight record.

- `preflight.mjs --quick` runs every check except `typecheck` and `sonar-lint`, and reports those two as `NOT RUN`.
- Each run writes `autoflow-preflight.json` in the worktree's own git directory, with the HEAD sha, passed or not, quick or full, and the time. A pass needs every check that ran to pass, no changed tracked file, and HEAD unmoved. A run first empties the older record, without git, and fails if it cannot. It then writes "not passed", so a run that is killed leaves no pass.
- The push gate (`scripts/skillEnforcement/pushPreflight.mjs`, called by `skillGate.mjs`) judges a push by the record only when the whole command is a plain push: `[cd <path> &&] git [-C <path>] [-c <key=value>] push <arguments>`, with redirections, and at most one pipe to `tail`, `head` or `grep`. Plain means literal words: no `$`, backtick, `#`, `;`, `&`, parentheses, expanding braces, `~`, unquoted glob (`*`, `?`, `[`) or second line. Paths and values may be quoted. With `CDPATH` set, a relative `cd` target that does not start with `.` or `..` is not plain.
- Any other command that starts with a push, or in which the gate's scan sees a push that is not a mention, is refused, with the advice to run `git push` on its own with literal values. This covers a push after a commit, in documentation too, and `git -C "$REPO" push`. Reading the many ways to write a shell command let mistakes through in review; one accepted form does not.
- A plain push of a branch that changes more than documentation since `origin/main` needs a record that says passed for the HEAD of the pushed repository. Without `origin/main`, or when git fails, a record is needed. When git takes over 3 seconds for a call, the push is refused and the message says to run it again.
- Documentation is a Markdown file anywhere, or a document or image under `docs/` (`.txt`, `.png`, `.jpg`, `.jpeg`, `.gif`, `.svg`, `.webp`, `.pdf`).
- A plain push needs no record when it only deletes remote branches, or is a dry run or help request, and every option is one the gate knows. Any other option needs a record, because `--no-dry-run` undoes a dry run and `-o` takes the next word as its value.
- A push that is only mentioned (quoted text of `echo`, `grep`, `sed`, `gh`, `git log` and the like) is not a push. In a command with a comment nothing is a mention, and comments are removed before the scan, because an apostrophe in a comment reads as an open quote.
- `scripts/preflight/` is now gate code in `policy.mjs`, because the gate trusts what it records.

A step the hook cannot read and `gh pr create` carry no requirement. Refusing them would refuse harmless commands.

## What is left to CI

`typecheck` and `sonar-lint`. One full run took 683 seconds, of which `typecheck` took 453 and `sonar-lint` 64, at below-normal priority on a busy machine. That is too long to require before every push. CI still runs the typechecks and the Sonar scan.

## Limits

This is a guard on mistakes, not a boundary.

- A push from another tool (the PowerShell tool, a terminal, a script that runs git), or from a session that did not load this repository's `.claude/settings.json`, is not checked.
- The record can be written by hand. `--base HEAD` also makes a run see no change.
- The gate judges the checked-out branch and HEAD. It does not read which ref the push sends, so pushing another branch from `main` or from a docs-only branch needs no record.
- A push the scan cannot read at all is not checked, for example `"git" push`, `$x push` or `echo "git push" | bash`.
- `CDPATH` is read from the hook's environment, so one set only inside the shell is not seen.
- `-nv` and other bundled short options are unknown options, so they need a record.
- `git grep -O"git push"` runs its argument but counts as a mention.
- On Windows, a program that holds the record open and shares only reading makes `preflight.mjs` fail, and the older record stays.
- Git Bash `/tmp/...` paths are not resolved as the shell resolves them.
- Two runs at the same time in one worktree can overwrite each other's record.
- A run does not see HEAD switched away and back while it runs.
- A push of another repository from a session in this one needs a record too.
- A heredoc body is not read, so a push fed to a shell through a heredoc needs no record.
- A branch that does not have `--quick` yet must merge `main` before a session on the new hook can push it.

## The hook reads the transcript in parts (SCRUM-1239)

The hook used to read the whole session transcript into one string. Above about 512 MB, Node cannot hold that string. The read failed, and the hook refused commits, pushes and pull requests although the skills had run. The hook now reads the transcript in parts (`transcriptLines.mjs`, also used by `skillRecord.mjs`), and only when a step needs a skill. If an error occurs while the hook reads or judges the transcript, no skill is proven. The hook then refuses the step, names the missing skills, and writes the error to stderr. An error that escaped would crash the hook, and the refusal would then depend on `onFailure: block` in `.claude/settings.json` and would not say what to do. The hook has 30 seconds, so the reader joins the parts of a long line once, when the line ends. One record above the limit still proves nothing, because no string can hold it. `transcriptStream.test.ts` covers these errors, a transcript above the limit and a line that spans many parts.

## Quotes around a git step (SCRUM-1239)

The scan did not know that a backslash escapes a quote in Bash. In `echo \"; git push; echo \"` it took the push for quoted text, and the hook asked for nothing. It also stopped at an option value with quotes inside, such as `credential.helper='!f x'`, and knew only that some push might follow.

- PowerShell does not escape a quote with a backslash. The scan now reads the command both ways, and it takes text as quoted only when both readings do. If the two disagree, a step in that text counts.
- Bash pairs the quotes inside `"$(…)"` on their own. In `echo "$(echo "q"; git push; echo "z")"` the scan took the push for quoted text. From the first quoted text that holds `$(` or a backtick, the scan now takes nothing as quoted text.
- An option value can have quoted parts, and an escaped quote in it does not start one. Before, the time doubled about once for every quoted value or long option, and 27 of them took more than 8 seconds.
- One reading of a value is not enough. In `bash -c "git -C \"/a b\" push"` the text does not show which quote opens the value. `gitStepEnds` in `gitStepReadings.mjs` follows every reading of the option values and gives the steps that any of them reaches. The hook treats a step that the scan did not name as a step in an unknown folder. The push rule sees such a push too, unless it is a mention, and refuses it with the advice to push on its own. It visits each position once, so the number of readings does not multiply the time.
- `git status; git -c credential.helper='!f x' push` is now refused with the advice to push on its own. Before, the hook asked for the skills of a money change instead and gave no such advice.

`gitStepQuotes.test.ts` has the scan's cases, and `pushPreflight.test.ts` has the refusals of the push rule. On 50,206 different git commands from real sessions, the old and the new scan gave the same answer for all but 25.

These limits stay. A command that only names a file or a pattern with the words, such as `ls 'git push'`, still counts as a push, because the scan cannot know every program that runs its arguments. The scan's time also grows with the square of the length for some texts: 100,000 characters of `git push x` took 1.3 seconds. The hook refuses the step if it runs longer than 30 seconds (`timeout` and `onFailure` in `.claude/settings.json`). An escaped space inside a second pair of quotes, as in `bash -c "git --git-dir=/a\\ b push"`, still hides the step. The old scan did not see it either. Neither scan sees `gh pr "create"`, with quotes around a word of the command.

Two things got stricter. After quoted text that holds `$(` or a backtick, the words "git push" in later quotes count as a push, also when single quotes make that text plain. `git -C "" log` counts as a possible step, because an empty value leaves nothing between the options once the quotes are gone.

One step that the old scan refused is now missed: a commit two `bash -c` levels deep, with the word `git` split by a quote. The old scan found it because it misread the quotes around it. To find it on purpose, the scan must parse each inner command as a shell does, which is a larger change than this fix.

## How to undo it

Remove the `pushPreflightProblem` call and its imports from `scripts/skillEnforcement/skillGate.mjs`, and delete `pushPreflight.mjs` and its test. `--quick` and the record can stay, because nothing else reads the record.
