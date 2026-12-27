# Who can log and complete a test drive

Accepted by the owner on 27 December 2026, [SCRUM-1218 c28242](https://autoflowdealer.atlassian.net/browse/SCRUM-1218?focusedCommentId=28242).
This supersedes the two test-drive write cells in the SCRUM-1216 vehicle-page decision.

## Decision

Use `manage:test_drives` for both logging and completing a drive. It is independent of sales creation,
editing and deletion. The system owner retains the existing owner authority. MANAGER, SALES and
RECEPTION receive the permission in the default template. Neither accountant template receives it.
A custom role needs an explicit grant. A role bearing the same name does not authorize a request.

The backend checks live membership and the active dealership role on each write. Validate customer,
car and salesperson when creating, and the saved drive when completing. A second completion must
not overwrite history or send another notification. A stored foreign car cannot supply notification
details. Exclude disabled users, temporary support seats, offboarding and invalid roles at assignment
and notification scheduling. Completed history remains available after a colleague leaves. The
notification system cannot recall an email already scheduled. Lead progression on
creation remains unchanged.

The vehicle page uses the existing car relations read. Logging there also requires access to customer
and staff pickers. The staff query has an optional test-drive filter. Completion uses stored references. The separate list and removal endpoints retain
their sales read and delete rules. No new sales access, appointment messaging or native app work.

## Existing dealerships

Use the SCRUM-908 bounded one-time pattern. Only grant the single new key to an active, explicitly
non-owner role matching the exact previous default name and permission set from `c4afeacd9`.
Do not normalize names, guess from partial permissions or reset templates. The schema has no
independent template ID. Leave unmarked legacy roles, changed roles and ambiguous names to the
owner's role editor. Already granted roles, newly seeded roles and owner edits must survive retries.
Record completion once. Role and deployment markers prevent a later release from restoring a revocation.

A role edit carries the original name and ordered permission list. Compare these in the
same transaction that writes the change. Refuse a stale editor, including retries after
template sync or another owner's revocation. Older editors may preserve the drive grant
but must reopen the updated editor to add or remove it.

No historical drive rewrite. Release backend before controls. A rollback must retain the stored
permission vocabulary and migration record, remove the new controls first and preserve all saved drives.
Reverting to broad sales checks would reopen access for unrelated sales roles.

## Evidence

See the SCRUM-486 matrix, `convex/test_drives.test.ts`, `convex/vehiclePageRoleReads.test.ts` and
the migration tests. Harness tests cannot establish concurrent completion or the shape of stored
production roles. Verify deployment counts and exercise two sessions on an isolated backend.

[OWASP authorization](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html)
covers least privilege and per-request checks. [Convex transactions](https://docs.convex.dev/database/advanced/occ)
explain why a completion and its notification can be committed together.
