# A script writes which skills ran (SCRUM-1151)

Status: accepted, 2026-12-23. Part of SCRUM-1151 step 4: a repeated correction becomes a check.

## Context

The `skill-evidence` check judged two typed fields, "Skills run" and "/simplify output". A merged PR listed skills
that had not run, and the check could not tell.

## Decision

Invariant: the skill names and the `/simplify` text that a PR body claims come from the session transcripts, and
`/simplify` ran before every signed seat report.

`skillRecord.mjs` writes a "### Skill record" block from the transcripts: one line for each skill with session, agent,
call id and time, the worktree folder name, then the reports of the agents that `/simplify` started. In the reports it
replaces listed worktree folders, the home folder of any user (names without spaces), this machine's user name where
it is a whole word, and e-mail addresses. It prints nothing when a report matches one of the key patterns in the script.
It does not recognise other secrets. It counts a skill only when:

- the call succeeded at or after the branch's first reflog entry
- the loaded text is the `SKILL.md` of `origin/main` or of the recorded commit, followed by nothing but the harness's
  arguments, from a folder that is not personal. After a compaction, a repeated call can say only that the skill was
  loaded earlier. The script then judges the text in the transcript's latest list of invoked skills before that call. It
  stops unless that list has exactly one text for the skill. When the same skill was loaded again after the list, the
  script judges the last text that arrived instead, and stops when the call of that text failed or has no result. A
  `SKILL.md` that the compaction cut short does not count. A repeated `/simplify`
  counts only when its entry names the built-in
- a tool call of the same transcript names a folder with this worktree's name, so that another lane of the session does
  not count

`--verify` applies the same folder rule with the name that the record states.

The check, for a PR opened from `RECORD_REQUIRED_FROM` on, requires a line for each needed skill and for `simplify`, a
`generated-at` commit of the PR, the report text, and a `/simplify` time earlier than each signed seat report comment.
The typed fields no longer count for such a PR. An older PR keeps them, and the certificate carry is unchanged.

`RECORD_REQUIRED_FROM` is 2026-12-23 12:00 UTC, some hours after the expected merge, so that open work can finish in
the old form.

## What CI cannot enforce

CI cannot read a transcript on a developer's machine, so a hand-written block that parses passes the check. A seat
proves the lines with `--verify`, under the rule in `.claude/skills/README.md`.

## Limits

- The transcript format is internal to Claude Code and can change
  ([sessions](https://code.claude.com/docs/en/sessions)). The script stops on a shape it does not know. Retention
  follows `cleanupPeriodDays` ([the .claude directory](https://code.claude.com/docs/en/claude-directory)).
- The record takes the earliest run of each skill since the branch was created. When one transcript works on two
  changes in one worktree, the run can belong to the other change.
- A lane that never names the worktree folder in a tool call is not counted. A lane that only reads a file there is
  counted, and so is work in another checkout whose folder has the same name.
- When `/simplify` starts agents over several turns, only the first turn's reports are recorded.
- The worktree folder name is published as it is, so it must not name a person. A user name of digits alone is removed
  only from home folders.
- A record inside a code fence counts, for the check and for `--verify` alike, and a second record in a fence is refused.
- A deliberate forger on the same machine can edit a transcript, or state another worktree folder in the record, and
  `--verify` then accepts it. The seat sees the stated folder.
- A record shows that a skill ran, not that it was followed. The red run stays a typed field.
