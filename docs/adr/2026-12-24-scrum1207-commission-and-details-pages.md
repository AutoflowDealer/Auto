# SCRUM-1207: the redesigned commission rule and dealership details pages

Status: accepted (lane D, 2026-12-24). Risk: HIGH (what salespeople are paid; tax, currency and the approval limit). Screen only: no function in `convex/` changes.

## Invariant

A save sends only what the owner changed on this screen, and never replaces a value that changed elsewhere after the form opened, as far as the screen can see it. A blank is never turned into a zero, and a value the server keeps is never reported as removed.

## Who may do what (unchanged)

| Act | Server function | Allowed |
|---|---|---|
| Read the settings | `orgSettings.get` | `view:settings` |
| Commission method | `orgSettings.setCommissionMode` (audited; the only door) | owner |
| Commission steps, dealership details, selling rules | `orgSettings.upsert` | owner |
| Upload a logo | `orgSettings.generateLogoUploadUrl`, then `upsert` | owner |

The pages stay behind the owner-only guard of `settings/layout.tsx`. The guard is for the reader; the server decides.

## Commission rules the screen keeps

1. **The method shown is the one the ledger runs**, through `effectiveCommissionMode`: unset means by hand. While settings load, no method is shown.
2. **Changing the method asks first**, in a dialog that names the present and the new method. Today one press changes it.
3. **The steps are one list on the server**, replaced as a whole. Before sending, the stored list is compared with the one the dialog opened on; if it changed, nothing is sent and the owner sees the new list. Two saves in the same moment can still overwrite each other: closing that needs the server.
4. **The example uses the server's own calculation** (`calculateCommissionFromTiers`), so a loss or zero profit gives no commission. The share is of the whole profit. Below the lowest step there is no commission, and the page says so when the lowest step is above zero.
5. **A step needs a share above 0 and up to 100, a limit of 0 or more, and no other step at the same limit.** The server does not check these today; the form does, and the server check goes to SCRUM-1254.
6. **The refusal to switch to typing by hand** (commissions not yet paid, or amounts that need review) appears in the dialog in plain words with a link to the commissions page. No count or total: the server does not send one.

## Dealership details rules the screen keeps

1. **No form before the settings arrive.** Today the form shows defaults while loading, and saving then writes them.
2. **Only changed fields are sent.** Currency is sent only when it was changed, with its own symbol.
3. **`upsert` ignores an omitted field**, so blanking a text field sends an empty text and blanking a number the server cannot clear is refused on the form. Today both report success and keep the old value.
4. **Currency locks on the first financial record.** The server gives no flag, so the page does not claim it is locked or free: it says it cannot change once amounts are recorded, asks before changing it, and shows the refusal.
5. **Unknown stored values stay.** A country, time zone or colour outside the offered list is shown as stored and sent only if the owner picks another. Choosing a country proposes its time zone.
6. **At least one way to sell** (cash, finance or both).

## Left out because the server does not send it

Who changed the rule last and when, how many commissions block a change and their total, whether the currency is locked.
