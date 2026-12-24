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
  counts only when that text is the built-in's
- a tool call of the same transcript names a folder with this worktree's name, so that another lane of the session does
  not count

`--verify` applies the same folder rule with the name that the record states.

## Repeated calls, and two changes in one session (SCRUM-1239)

Each test named here is in `scripts/skillEnforcement/skillRecordRuns.test.ts`.

A repeated `Skill` call can link one of three sentences instead of the skill text: "loaded earlier" after a compaction,
"Re-invocation of", or "is already loaded above". The script then judges a text that the session already had. After a
compaction that is the latest list of invoked skills, or a newer load of the same name. Without a compaction it is the
last load of that name earlier in the same transcript. The built-in `/simplify` names no folder, so the script knows it
by the start of the first text that the call links. That text names the call's own arguments exactly, if it has any, and
then a line starts with `/simplify →`. A copy names a folder. On 2026-12-24 the transcripts on the author's machine held
261 real calls of the built-in. The 148 first calls each linked that text. The other 113 linked a repeat sentence: 111
"Re-invocation of", 1 "loaded earlier" and 1 "is already loaded above". Of all these calls, 259 linked the built-in's
text, alone or after the sentence, and each text named the arguments of its own call.

- The script refuses a `/simplify` call that links neither: test "a first /simplify call that links no text of the
  built-in is refused".
- The script refuses a call whose text does not name exactly its own arguments: test "of a copy of /simplify is refused
  when its text does not name exactly the call's own arguments".
- A built-in that was loaded after a compaction counts when it is called again: test "of the built-in /simplify counts
  when it was loaded after the reminder".
- The script refuses a repeated call that has no such text, or whose load failed or has no result: test "is refused when
  no earlier call of that name loaded a text that succeeded" and test "of /simplify is refused when the first call linked
  nothing, failed or is not there".
- Claude Code 2.1.354 can write a second list after the list of invoked skills. The second list names the skills whose
  text the compaction dropped, and it holds no text that counts. Its `parentUuid` names the first list, and the first
  list still decides: test "the parent reminder of a reload list still holds its texts". Without that parent the second
  list decides alone, and it holds nothing: test "a reload list without its parent reminder holds nothing".
- The first list decides only when it is the direct parent of the second one: test "a reload list does not bring back a
  reminder that a newer one replaced". When a text was loaded between the two lists, the second list holds nothing, so a
  repeated call stops the record: test "a reload list after a loaded text holds nothing". The second list must have at
  least one name, and each name must be text without a space: test "a reload list with a name that is not text holds
  nothing". The letter case of a name does not matter: test "a reload list names a skill in any letter case".
- A skill that the second list names is not held, even when the first list holds a text of it: tests "a text that is on
  the reload list is not held" and "a skill that both the reminder and the reload list name is not held". In the 39 real
  cases read on 2026-12-24, that text was cut short.
- A `Skill` call for a dropped text answers "Reload of … nothing was run", with the text after it. The script does not
  count that call as a run: test "a reload is not a run and does not stop the record". A later repeated call is judged by
  that text: test "a repeated call after a reload is judged by the text that the reload brought back". The script refuses
  a repeated call after a reload whose text names no folder, also of the built-in `/simplify`: test "a repeated call of
  /%s after a reload whose text names no folder is refused". No transcript read so far has that case.
- For a repeated call the script reads only the call's own parent path: the record that its `parentUuid` names, that
  record's parent, and so on (`scripts/skillEnforcement/recordPath.mjs`). Claude Code sends the model the records of that
  path, so a text on another branch was not held. The nearest list on the path decides, and only calls between it and the
  repeated call can have loaded a newer text. A link counts only when exactly one earlier record of the same session and
  the same side chain has the id. A path with one bad link holds nothing. The path must end at a record that names no
  parent, as all real ones do: tests "a link that no earlier record, or more than one record, answers holds nothing", "is
  empty unless every link holds" and "a reminder or a reload with %s belongs to another chain".
- One answer can start several calls, and Claude Code then puts the text of all but one call beside the path. The links do
  not prove that the calls ran together, so a text beside the path stops the record, although the session may have held
  it: tests "the text of a %s on another branch is refused, also when the call's answer goes on beside it" and "two newer
  loads that ran together stop a repeated call, in either order". This rule stops the script on 3 of the 460 real calls
  read on 2026-12-24, all in one session. To make a record there, invoke the skills in a new session.
- The result of a call must be the direct child of the call, and the loaded text or the repeat note must be the direct
  child of the result. The 267 repeated calls and 1,141 loaded texts read on 2026-12-24 have no exception. A call with two
  results stops the record: tests "a repeated call must have one result, and its result and texts must follow it", "a
  loaded text that does not follow its own call does not decide" and "a reload answer that does not follow its own call is
  refused".
- The script accepts a repeated call only in the form of the 267 real ones read on 2026-12-24. The result is the string
  "Launching skill: " with the name of the skill. The linked sentence is one text, and after it at most the text of the
  built-in may follow. Anything else stops the record, so a reload answer cannot hide in it: tests "a repeat note does
  not hide a reload answer in the call's result or beside the note", "a repeat note counts as Claude Code writes it, as a
  string beside a result that names the skill" and "a second text beside a repeat note is only the built-in /simplify's
  own, without a reload answer in it".
- A copy of `/simplify` that is called again with one of the three sentences does not count as the built-in: test "of a
  copy of /simplify does not count as the built-in". With an unknown sentence the script refuses it, also when the
  built-in's text follows: test "of a copy of /simplify is refused when the sentence differs, with the built-in's text
  after it or in it".
- The script refuses a sentence that names another skill or differs: test "is refused when the sentence names another
  skill or differs", and for `/simplify` test "of /simplify is refused when the sentence names another skill or differs".
- A run from before the branch is not judged, so its form does not stop the record: the tests under "a start before the
  branch". A time that cannot be read refuses the record: test "an unreadable time stops the record whenever the branch
  started".

One session can work on two changes. For each skill the record takes the earliest run whose own arguments name this
worktree folder. If no run's arguments do, it takes the earliest run that names no other worktree of
`git worktree list`.

- A run whose arguments name another worktree and not this one never counts: test "a run that names only another worktree
  never counts". `--write` and `--verify` both refuse it, and both stop when git lists no worktree: test "--write and
  --verify both refuse a run for another worktree, and an empty worktree list". `--verify` accepts any other real run,
  also one that `--write` would not choose. The form and the time of a run for another worktree are not judged: test "a
  run for another worktree with a form that the script does not know does not stop the record" and test "an unreadable
  time stops the record only for a run that is not another worktree's".
- A longer folder name is another worktree. When git lists it, that holds for names with a space, `+`, `(` or `@` too:
  test "a name that only starts the same is another worktree" and the test "the listed worktree %s is not auto-x".
- An unanswered `/simplify` follows the same choice. It refuses the record when it names this worktree and no run that
  names this worktree answered: test "an unanswered /simplify for this worktree refuses, even with an answered run that
  names no worktree".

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
  ([sessions](https://code.claude.com/docs/en/sessions)). The script stops on a shape it does not
  know, except in a run from before the branch or for another worktree, and in a typed command. A `Skill` call without a
  name or an id stops it in every case. A new wording of the built-in `/simplify`, or of a repeat sentence, stops the
  record until the script knows it. Retention
  follows `cleanupPeriodDays` ([the .claude directory](https://code.claude.com/docs/en/claude-directory)).
- When one transcript works on two changes in one worktree, or a run's arguments name no worktree, the run can belong
  to the other change.
- A copy of `/simplify` counts as the built-in when its first linked text names no folder and has the built-in's exact start.
  So does a typed copy whose text the script did not see, when it is typed again.
- A worktree is known by its folder name as a path segment. Arguments that give the name without a slash do not name it.
  A worktree with a common folder name can exclude a run whose arguments hold that segment for another reason. For
  example, `AutoflowDealer/Auto` names the main worktree when its folder is `Auto`, and so does a path to a worktree
  inside it.
- `git worktree list` no longer names a deleted worktree, so a run whose arguments name one is not excluded.
- A lane that never names the worktree folder in a tool call is not counted. A lane that only reads a file there is
  counted, and so is work in another checkout whose folder has the same name.
- When `/simplify` starts agents over several turns, only the first turn's reports are recorded.
- The worktree folder name is published as it is, so it must not name a person. A user name of digits alone is removed
  only from home folders.
- A record inside a code fence counts, for the check and for `--verify` alike, and a second record in a fence is refused.
- A deliberate forger on the same machine can edit a transcript, or state another worktree folder in the record, and
  `--verify` then accepts it. The seat sees the stated folder.
- A record shows that a skill ran, not that it was followed. The red run stays a typed field.
