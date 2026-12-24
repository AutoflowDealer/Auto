# A stored due date or cheque date is always a real date

Status: accepted for SCRUM-1210, server part 1 (stored records). The report boundaries and the screens follow separately.
ADR required before a money PR by SCRUM-760 c24361. Tests: `convex/collectionsStoredDates.scrum1210.test.ts`.

## Problem

An emptied date input reaches the server as NaN, and `v.number()` accepts NaN, Infinity and values no `Date` can hold.
`NaN < now` is false, so a debt stored with such a date is born OPEN, never becomes overdue and falls out of every list
that reads a date range. Its journal is posted all the same, because it is dated with the current time. Replacing a
cheque is worse: the old cheque is marked REPLACED and the new one has no date.

## Invariant

`receivables.dueDate`, `postDatedCheques.chequeDate` and the new due date of a reschedule request are whole milliseconds
inside the range a `Date` can hold. The server refuses anything else before its first write, so a refused command leaves
no row, no journal, no notification and no stored command.

## Decision

Reuse `assertValidAccountingDate` (`convex/utils/accountingDate.ts`), as recording a payment, clearing a cheque and
applying a credit already do. No second rule is written.

| Writer | Where it is checked |
|---|---|
| `collections.createReceivable` | after the permission check, before the idempotency claim |
| `collections.createInstallmentPlan` | the same place, for the first due date **and** the last one it computes |
| `collections.registerCheque`, a sale-invoice cheque, a finance company's expected cheque | in `registerChequeInTransaction`, which all of them use |
| `collections.replaceCheque` | after the permission check, before the old cheque is changed |
| `collections.requestApproval` (reschedule) | with the existing "new due date is required" check |
| `collections.respondToApproval` (approve a reschedule) | before the receivable is changed, for a request stored before this rule |

Rejecting a stored request stays possible whatever its date is, so a bad request can always be closed.

## Who may do what

Nothing changes. Every writer keeps its permission check, and that check runs first: a caller without the permission gets
the permission refusal, whatever date they send.

## Considered and left out

- **A narrower business range** (for example "not before 2000"). It would refuse dates that dealers may really hold, and
  nobody has ruled on a limit.
- **Replacing a bad date with today.** It would store a date that nobody chose.
- **Correcting rows already stored.** SCRUM-1210 asks for a count first; any correction is a separate decision.

## Consequences

- A retry of an old command that carried an invalid date is now refused instead of getting its stored result back. The
  row it created stays as it is.
- Arguments and answers keep their shape, so installed web and phone clients do not change. No extra read or write.
- Until the screen part ships, a user who clears the date sees the server's refusal instead of a false success.
