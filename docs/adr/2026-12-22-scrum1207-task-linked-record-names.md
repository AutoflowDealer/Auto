# A task names a linked record only to a person who may open it

Status: proposed with the redesigned tasks page (SCRUM-1207). ADR required before a permission PR by SCRUM-760 c24361.
Tests: `convex/tasksBoard.test.ts`. Same invariant as `2026-12-22-scrum526-role-limited-reads.md`.

## Invariant

A task read returns the name of a linked customer or car, or says a linked lead can be opened, only when the caller's role
holds that record's view permission and the record is in the same organisation and not deleted. Otherwise the field is
`null` or `false`. Before this change `tasks.list` gave the customer's name to every holder of `view:tasks`.

## Who may read what

Every row below also needs `view:tasks` and membership of the organisation. The system owner role holds all of them.
Default roles with `view:tasks` (OWNER, MANAGER, SALES) hold all three record permissions, so only a custom role sees less.

| Value | Also needs |
|---|---|
| task row, assignee name, `tasks.dueSummary` counts, `tasks.finished` | nothing more (unchanged audience) |
| `customerName` | `view:customers` |
| `vehicleName` (year, make, model) | `view:vehicles` |
| `canOpenLead` | `view:leads` |

Who sees whose tasks is unchanged: a holder of `view:tasks` reads the whole team's. `assignedTo` is a filter, not a boundary.
`tasks.list` without `byDue` reads no car or lead: `vehicleName` is `null` and `canOpenLead` `false` there for every role.

A task's own title and description are free text and may hold a name.
