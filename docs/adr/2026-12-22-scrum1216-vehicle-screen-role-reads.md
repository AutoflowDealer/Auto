# The vehicles screen starts only the reads the caller's role and plan allow

Status: accepted for SCRUM-1216 (PR #1085). ADR required before a permission PR by SCRUM-760 c24361.

## Invariant

For the reads this change gates or adds, the screen does not start one the server refuses for that person. The exception is the
plan read behind the Marketing tab: it may be refused, and a refusal then only hides the tab. The other reads the
vehicle dialogs already made are unchanged, and this record says nothing about them. The server stays the only authority: this
change adds no permission, removes none, and edits no Convex function. A hidden control is a courtesy, not a boundary.

## Cause

`useQuery` throws a server refusal while rendering, so one refused read takes the whole page down. The vehicle details dialog
mounted the hidden Marketing tab for everyone. That tab starts `socialIntegrations.getConnectionStatus`, which requires
`view:settings` and a plan with Social Inbox. Reception, both accountant roles, and every role on a plan without Social Inbox
therefore lost the vehicles page on opening a car.

## Role policy (unchanged on the server, now followed by the screen)

| Part of the screen | Needs |
|---|---|
| Reading the plan, to decide the Marketing tab | membership only |
| Marketing tab | `view:settings`, `view:vehicle_info` and a plan with Social Inbox |
| Log a test drive | `create:sales`, plus `view:customers` and `view:users` for the two lists |
| Complete a test drive | `edit:sales` |
| Bank list on a new bank-paid car | `create:vehicles` |
| Bank list on a consignment buy-out | `edit:vehicles` |

Overview is the landing section and is never left, as before this change: a role without `view:vehicle_info` still sees it, and
with `approve:requests` still refunds or forfeits a held deposit there, although its tab is not offered. Someone who loses any
other tab while it is showing, Marketing included, is moved to the first tab they still have, or to Overview when none is offered.
If the right to log or complete a test drive is withdrawn while its dialog is open, submit is disabled, the dialog says why, and
what was typed stays. A role that may only request a car is told it cannot choose the bank.

The plan read only decides about Marketing, and goes through `useQueries`, which returns a failure as a value. Access to the tab
is allowed, refused (a missing permission, a failed plan read or a plan without Social Inbox) or not known yet (permissions or
plan unanswered, or the dialog closed). Only "refused" takes the tab from someone on it: while it is not known they keep its
button over a loading section that starts no Marketing read, and nobody else is offered it.

Inside the tab, "not connected" is shown only after both the Instagram and the Facebook connection reads have answered. Until then
it shows loading.

## Decision

The conditions live in hooks (`useVehicleMarketingAccess`, `useVehicleDetailsTabs`, `useTestDriveAccess`). One table,
`test-utils/vehiclePageReadRules.ts`, lists the role- or plan-limited calls this change gates and the subscription read it adds. It
is checked against the real server functions and is also the mocked server of the screen tests, so for those calls a screen test
cannot assume an answer the server would not give. It does not list the other reads the dialogs already made.

Rejected: an error boundary around each tab (it hides the refusal and still sends the request), and returning an empty result
from the server (it cannot be told apart from "no data").

## Limits

- A new restricted read added to these dialogs is caught only if it is added to the table, or by the signed-in explorer.
- Default SALES holds only `create:sales:request`, so the screen offers it no test drive controls. Whether SALES may log test drives waits for the owner (SCRUM-1218).
- Harness evidence only until the deployed page is opened as Reception.

## Five ways this could be wrong

1. A read in a child component is missed because it starts only after a click.
2. The table drifts from a server rule for a custom role it does not list.
3. Permissions still loading are read as "not allowed", so a tab appears late.
4. The plan check on the screen differs from the server's plan check.
5. A person with a saved test drive loses the names when a list is not available to them.
