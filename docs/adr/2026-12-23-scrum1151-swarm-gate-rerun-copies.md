# SCRUM-1151: a workflow re-run no longer blocks the authenticated gate of a pull request head

## Context

`authenticated-pr-e2e` is a check run that our trusted scripts create through the
REST API. GitHub files it in the check suite of some workflow run on that head.
We cannot choose which one: on eight pull requests of 22 and 23 December it was
in the suite of Tests, Accounting Cloud Rehearsal, Skill Evidence, E2E Tests
(Playwright), Trusted scenario completion or the admission workflow.

When somebody re-runs all jobs of that workflow run, GitHub copies every check
run in the suite into the new attempt, also the ones that our scripts created.
The copy has a new id and the same name, `external_id`, conclusion and output.

- Seen: #1129, head `e11d7be63`. Playwright run 51346773998 was re-run. A second
  record, 158658640760, appeared when attempt 2 ended.
- Reproduced on 2026-12-23: run 51309851528 of the merged #1123 was re-run. Record
  158508156580 (success) got a copy, 158741626285 (success), one second after
  the last job of attempt 2 ended.
- GitHub's documentation does not describe the copy.

`publishPrE2eCheck` refuses a head with more than one record, for good, and
`scenarioCompletionState.mjs` does the same. So one re-run makes a head
impossible to certify, and only a new commit helps.

The second problem is a swarm that starts after its pull request head has moved.
The start job cannot find a pull request at that head and fails. Of 12 failed
start jobs that were read, 11 failed in this way, or most likely so: they print
only the generic message.

## Invariant

1. A head has a success only if a trusted `finish` wrote that success, for the
   evidence of its own run, to every same-name record that it could see. The one
   exception is not new: admission certifies a documentation-only change itself.
2. Copies never add authority. A reader accepts several records only when they
   say the same thing. If they differ, the reader refuses.
3. "Superseded" is a positive finding. After an unreadable, incomplete or empty
   answer the swarm runs as it does today.

## Design

**Copies.** `publishPrE2eCheck` handles all same-name `github-actions` records of
the head as one record. It first changes every one that is not already a failure
to a failure, and then writes the same body to every one. A single record is
already handled in this way: its content is never trusted, only replaced. That
argument does not depend on the number of records, so no test for "is this a
copy" is needed, and none is made.

- If a write fails, the function throws. Some records may then show the new
  verdict and others a failure. Readers refuse such a set, and the next
  invocation rewrites all of them.
- The listing must be about this head only. If it contains a record of another
  head, the publisher revokes the records of its own head, writes nothing to the
  other one, and throws.
- It creates a record only when there is none.
- A copy that the listing did not show yet keeps the old content. If that is a
  success, `armed` stops the jobs that ask it, readers see records that differ,
  and `finish` lists again.
- The readers `scenarioCompletionState.mjs`, `scenarioCompletionContext.mjs`,
  `scenarioCompletionEvidence.mjs` and `trustedBrowserSource.mjs` accept several
  records only when `head_sha`, `external_id`, `status`, `conclusion` and
  `output.summary` are equal and every id is different. They then use the record
  with the lowest id. Otherwise they refuse, as before.
- `scripts/verify/report.mjs` uses the records only to find the newest run. It
  takes no conclusion from them and checks that run's own verdict.

**Superseded head.** The start job asks GitHub for the pull requests into `main`
from the branch of the triggering run, in every state. The run is superseded when
there is at least one, and none of them has the triggering commit as its head.
Then the job ends green, sets the output `superseded`, and writes no check. The
plan job and the publishing job do not start, so the rest is skipped.

- A closed or merged pull request whose head is still that commit is not
  superseded. Its swarm runs as it does today, because a merge does not wait for
  the swarm and its evidence is still wanted.
- An error, a status other than 200, a full page, a link to another page, a
  malformed entry or an empty list is not "superseded". The job continues as
  today and fails if the identity is missing.
- No record is written for the old head, so an earlier success can stay there.
  It was earned at that commit. If the branch returns to it, the admission
  workflow revokes the success before anything else.

## Alternatives

- Accept only proven copies (same suite and `external_id`): rejected. A run that
  writes while the copy is being made leaves different `external_id` values, and
  the head would be blocked for good again.
- Delete the copies: not possible. The API cannot delete a check run.
- Choose the check suite: not possible. The API has no such parameter.
- Cancel the swarm of an old head when a new commit is pushed: rejected. It needs
  `actions: write` in a `pull_request_target` workflow.

## Limits

- A head that moves after the start job is still refused by the later freshness
  steps, and that run is red. It concerns only the old head.
- A swarm for an old head still joins the concurrency group of its pull request
  before the start job looks at the head. A late re-run for an old head can
  therefore cancel the running swarm of the current head, as it can today. The
  cancelled swarm has written no success, so that swarm must be re-run.
- A re-run copies a success as a success. Until the next invocation, the copy
  says what the original says.
- Any workflow with `checks: write` can still change these records. That risk was
  accepted before and does not change.

## Sources

- GitHub Docs, REST API endpoints for check runs: create has no suite parameter
  and there is no delete endpoint.
- GitHub Docs, "Re-running workflows and jobs": says nothing about check runs
  that were created through the API.
- GitHub Community discussion 24616: a check run created with `GITHUB_TOKEN`
  lands in a suite that the caller cannot choose.
