# A notification asks for action only while its record is waiting for this reader

Date: 2026-12-22. SCRUM-1207.

## Context

The redesigned notifications page splits rows into "needs action" and "just so you know". A request is
often settled by someone else, so a flag stored on the notification would go stale.

## Decision

A notification that asks for something stores which record it asks about (`relatedRequestId`, or the
existing `relatedTaskId`). `notifications.listPage` reads that record and answers `needsAction`.

Invariant: `needsAction` is `true` only when the record belongs to this organization, is still waiting,
and the reader could settle it now. Deciding it reads the record and hands none of its fields out.

| Notification | `true` while | Reader needs |
| --- | --- | --- |
| `approval.requested` | the profit request is `PENDING` | `approve:requests` |
| `collection.approval_requested` | the request is `PENDING` and someone else raised it | `approve:requests` |
| `depositRequest.created` | the request is `PENDING` | `confirm:finance_disbursement` |
| `vehicle.status_request_created`, `vehicle.create_requested`, `vehicle.update_requested` | the request is `PENDING` | `edit:vehicles` |
| `task.assigned`, `task.due_soon` | the task is `PENDING`, not removed, and assigned to the reader | `view:tasks` and `edit:tasks` |

A system owner holds every permission. The field is absent, not `false`, when the reader lacks the
permission, when the record is another organization's, when the row predates the reference (except
tasks, whose reference already existed) and on every row that only informs. A deleted record gives
`false`.

## Consequences

Neither query hands out `relatedRequestId`. The bell query (`notifications.list`) reads nothing more,
so no extra reads run in every open window. The page reads at most one record per asking row, once per
distinct record, and none for archived rows, which carry no `needsAction`. The stored sentence of an
old notification is not changed by this decision.
