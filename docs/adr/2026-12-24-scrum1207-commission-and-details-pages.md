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
| List each person's rate (method "each person has a rate") | `memberships.list` | `view:users` |

The pages stay behind the owner-only guard of `settings/layout.tsx`. The guard is for the reader; the server decides.

Who else reads the method, besides the completion of a sale: the Team page (which marks the rates as in use), the commissions page (`utils/saleCommissionPage.ts`: which sales it lists and whether an amount can be typed), `sales.setCommissionAmount` and `sales.recalculateCommission`.

## Commission rules the screen keeps

1. **The method shown is the one the ledger runs**, through `effectiveCommissionMode`: unset means by hand. While settings load, no method is shown.
2. **Changing the method asks first**, in a dialog that names the present and the new method. Today one press changes it.
3. **The steps are one list on the server**, replaced as a whole. Before sending, the stored list is compared with the one the dialog opened on; if it changed, nothing is sent and the owner sees the new list. Two saves in the same moment can still overwrite each other: closing that needs the server.
4. **The example uses the server's own calculation** (`calculateCommissionFromTiers`), so a loss or zero profit gives no commission. The share is of the whole profit. Below the lowest step there is no commission, and the page says so when the lowest step is above zero.
5. **A step needs a share above 0 and up to 100, a limit of 0 or more, and no other step at the same limit.** The server does not check these today; the form does, and the server check goes to SCRUM-1254.
6. **The refusal to switch to typing by hand** (commissions not yet paid, or amounts that need review) appears in the dialog in plain words with a link to the commissions page. No count or total: the server does not send one.
7. **The steps can be prepared before they start.** While another method runs, the same list stands under a heading that says the steps are not used now, and its dialog does not say that a change counts from now on. This matters for money: a sale completed under this method without a step stores a commission of 0 when its car has a recorded cost, and `recalculateCommission` refuses a sale that already has an amount. Without a recorded cost it stores no amount, and can be recalculated once the cost is there. Choosing the method lists the stored steps that will start, or says there are none.
8. **Leaving "by hand" says what it does to completed sales.** `setCommissionAmount` refuses a completed sale in an automatic method, whether it has an amount or not, and a completed sale without an amount can then be recalculated by the method of that day, once its car has a recorded cost. So "from now on" is not the whole truth, and every sentence about when a rule counts says this too.
9. **A limit finer than the currency** (the phone app can store one) is shown exactly as stored. The example on a step uses only a profit that the currency can hold and that is inside the step; when there is none, there is no example.

## Dealership details rules the screen keeps

1. **No form before the settings arrive.** Today the form shows defaults while loading, and saving then writes them.
2. **Only changed fields are sent.** Currency is sent only when it was changed, with its own symbol. Two stored values that a save replaces are not on the form: the currency's symbol, and the limit kept while its approval is off. The check for a change made elsewhere compares them too, and the message shows them in brackets.
3. **`upsert` ignores an omitted field**, so blanking a text field sends an empty text and blanking a number the server cannot clear is refused on the form. Today both report success and keep the old value. The name people know is the one text that cannot be blanked: the public site would show an empty name.
4. **Currency locks on the first financial record.** The server gives no flag, so the page does not claim it is locked or free: it says it cannot change once amounts are recorded, asks before changing it, and shows the refusal. Each press of the question's button, a retry included, reads the changes again from what is stored then. If the stored currency is no longer the one the question named, or another field of the save has moved, nothing is sent, what was typed stays, and the field says what it is now.
5. **Unknown stored values stay.** A country, time zone or colour outside the offered list is shown as stored and sent only if the owner picks another. Choosing a country proposes its time zone; choosing the stored country again brings back the stored time zone.
6. **At least one way to sell** (cash, finance or both).

## Controls taken away

- Free colour: four colours and the stored one, because any other choice could make text unreadable.
- Country as free text: a list, because free text lets one country be stored under many spellings.
- Separate approval switch: an empty percentage is "off", so the two cannot contradict each other.
- A step of 0%: a blank share was saved as 0, and nobody could tell it from a decision.
- Logo size hint ("up to 5 MB"): nothing checks a size.
- WhatsApp list of coming features: nothing in it can be used, so one sentence says it is not ready.

## Limits accepted

- Each step save takes effect alone: while the method runs, a sale completed between two saves uses the list as it is at that moment.
- Two logo uploads at the same time keep the last one to finish, as before. Closing this, like two step saves at once, needs the server to compare (SCRUM-1254).

## Left out because the server does not send it

Who changed the rule last and when, how many commissions block a change and their total, whether the currency is locked.
