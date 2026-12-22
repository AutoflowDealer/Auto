# A supplier debt that is still owed is never shown as cancelled (SCRUM-779)

**Status:** accepted for implementation. Screen-only; no backend, data or posting change.

## Invariant

On Special Orders (`/sourcing`), every payable with a remaining balance counts in "Outstanding to Suppliers" at that remaining amount (due minus paid), whatever its status. Only a `CANCELLED` payable is left out and only it reads "Cancelled". The remaining amount comes from `settlementView` (`convex/utils/supplierSettlement.ts`), which the server already uses, so no second balance rule exists.

## Statuses and labels

| Stored status | English | Arabic |
|---|---|---|
| `PENDING` | Pending | معلق |
| `NOT_YET_DUE` | Not yet due | لم يستحق بعد |
| `DUE_ON_SALE` | Due on sale | مستحق عند البيع |
| `PARTIALLY_PAID` | Partially Paid | مدفوع جزئياً |
| `PAID` | Paid | مدفوع |
| `DISPUTED` | Disputed | متنازع عليه |
| `CANCELLED` | Cancelled | ملغى |

The label map is a `Record` over the schema's status union, so a new status fails `pnpm typecheck` until it has a label. A test also reads the status list from the schema. This follows TypeScript's exhaustiveness checking (TypeScript Handbook, "Narrowing").

The count beside the total and "Oldest Outstanding" use the same set of rows as the total.

## Who may see the amounts

Unchanged: `view:finance` together with `view:cost_price` (SCRUM-902).

## Out of scope

- Currency formatting and mixed-currency totals (SCRUM-884).
- Actions on partly paid and disputed rows, and the filter tabs (SCRUM-462).
- What status an undispute writes (SCRUM-651), and whether the server should return the derived status.
- The "Amount Owed" column, which still shows the amount due, not the remaining balance.
- The mobile list, which prints the stored status code and shows no total.
