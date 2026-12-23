# A script writes which skills ran (SCRUM-1151)

Status: accepted, 2026-12-23. Part of SCRUM-1151 step 4: a repeated correction becomes a check.

## Context

The `skill-evidence` check judged two typed fields, "Skills run" and "/simplify output". A merged PR listed skills
that had not run, and the check could not tell.

## Decision

Invariant: the skill names and the `/simplify` text that a PR body claims come from the session transcripts, and
`/simplify` ran before every signed seat report.

`skillRecord.mjs` writes a "### Skill record" block from the transcripts: one line for each skill with session, agent,
call id and time, then the reports of the agents that `/simplify` started. It redacts paths, user names and addresses,
and prints nothing when a report holds a key-like string. It counts a skill only when:

- the call succeeded at or after the branch's first reflog entry
- the loaded text is the `SKILL.md` of `origin/main` or of the recorded commit, from a folder that is not personal
- a tool call of the same transcript names this worktree's folder, so that another lane of the session does not count

The check, for a PR opened from `RECORD_REQUIRED_FROM` on, requires a line for each needed skill and for `simplify`, a
`generated-at` commit of the PR, the report text, and a `/simplify` time earlier than each signed seat report comment.
The typed fields no longer count for such a PR. An older PR keeps them, and the certificate carry is unchanged.

`RECORD_REQUIRED_FROM` is 2026-12-23 12:00 UTC, some hours after the expected merge, so that open work can finish in
the old form.

## What CI cannot enforce

CI cannot read a transcript on a developer's machine, so a hand-written block that parses passes the check. A seat
proves the lines with `--verify`, under the rule in `.claude/skills/README.md`. A forger on the same machine can also
edit a transcript.

## Limits

- The transcript format is internal to Claude Code and can change
  ([sessions](https://code.claude.com/docs/en/sessions)). The script stops on a shape it does not know. Retention
  follows `cleanupPeriodDays` ([the .claude directory](https://code.claude.com/docs/en/claude-directory)).
- The record takes the earliest run of each skill since the branch was created. When one transcript works on two
  changes in one worktree, the run can belong to the other change.
- A lane that never names the worktree folder in a tool call is not counted. A lane that only reads a file there is
  counted.
- A record shows that a skill ran, not that it was followed. The red run stays a typed field.
