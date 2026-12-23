# Money on the vehicle details rows is shown to the roles that may read it

Status: accepted for SCRUM-1242. Tests: `convex/vehicleRelationsCostVisibility.scrum1242.test.ts`.

## Invariant

`vehicles.getRelations` returns a money field only to a role that may read that figure on the screen that owns it.
The check is made on the server from the caller's role. A withheld field is absent, never zero, and the row keeps its
non-money facts. This follows OWASP API3:2023 (check the caller's right to each returned property) and the Convex rule
that every public function checks access itself.

## Rules reused

| Money | Owning readers | Needs |
|---|---|---|
| Expense `amount`, `taxAmount`, `capitalizedAmount` | `expenses.list` for a car, `expenses.totalExpensesByVehicle` | `view:expenses` and `view:cost_price` |
| Work order `totalCost`, task `partsCost`, task `laborCost` | `workOrders.list` | `view:cost_price` |

The system owner reads all of them. Calling `getRelations` still needs `view:vehicles`.

`EXPENSE_READ_TIER`, `WORK_ORDER_READ_TIER` and `WORK_ORDER_TASK_READ_TIER` are allowlists over the stored rows, so a new field on an expense, a work order or a work order task is a type error until it is classified.

## Roles

| Role | Expense amounts | Work order costs |
|---|---|---|
| System owner | yes | yes |
| Default ADMIN, MANAGER, ACCOUNTANT, SENIOR_ACCOUNTANT | yes | yes |
| Custom role with `view:cost_price`, without `view:expenses` | no | yes |
| Custom role without `view:cost_price` | no | no |
| Default SALES, RECEPTION | no | no |
| Member of another organization | refused | refused |

A stored role keeps the permissions it was saved with; the table rows for default roles describe the shipped templates.

## Screens

The web dialog and the mobile vehicle screen show an amount, and a total, only when the value is present. The web
dialog opens the work order editor only for a row that carries its costs, because the editor saves every task cost.

## Not decided here

`expenses.list` leaves the whole vehicle-linked row out for a role without cost access, and `workOrders.list` refuses
the whole list. This reader keeps the rows and omits the money. Free text (titles, notes, descriptions) has no existing
read rule and is served as before.
