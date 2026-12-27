# The website and dealer network settings pages

Status: accepted for SCRUM-1207, lane D. Screens only: no change in `convex/`, no new permission.

## Problem

Both pages save a whole form that was copied when the page opened, and both promise things the server does not do.

- Every website save sends the address again. The field is filled from the oldest address, so a renamed site goes back to
  its old address on the next save, and a dealer's own domain stops being the main one.
- The page offers email and WhatsApp alerts for website requests. Nothing reads those two settings.
- Pressing Save on the network page before the profile arrives stores "not joined" and empty lists. Pressing it while not
  joined starts the 60 free days.

## Invariants

1. A save changes only what the owner changed. It never writes a value the owner did not see, and never writes before the
   stored values have arrived.
2. A stored value that changed while the owner was editing it is never overwritten in silence.
3. The free days start only when the owner presses Join.
4. Each sentence about visitors, requests or free days describes what the code does today.

## Who may do what

Unchanged. The pages stay owner only (`settings/layout.tsx`). The server keeps its checks: `WEBSITE_VIEW`,
`WEBSITE_MANAGE`, `WEBSITE_PUBLISH` and `WEBSITE_DOMAIN_MANAGE` with the `websiteBuilder` plan feature, and
`MARKETPLACE_SETTINGS` with `marketplace`.

## Decisions: website

| Subject | Rule |
|---|---|
| Not in the plan | The page says so and links to the plans. It does not call the query that refuses. |
| Address | Shown from the main address. Sent only when the owner changed it, after a question that says what happens to a live site until it is published again. |
| Own domain | An existing one is shown and stays the main one when anything else is saved. Buying one is not offered, because no registrar is connected. |
| What visitors see | Only switches that some code reads are shown. Settings that nothing reads stay stored and are listed in the PR. |
| Requests | Every request becomes a lead. The page says who gets it: a person already set for that form, else the next salesperson when automatic distribution is on, else nobody is told. The email and WhatsApp switches are not shown. A task is made only when somebody gets the lead, and the page says that. |
| When a change counts | Most changes reach visitors on publish. The request rules work at once. Finance terms differ by reader: the live site serves its published copy unchanged (`resolveDomain`), so another company, a new fee or a company switched off shows there only after the next publish. The dealer network (`getPublishedSnapshotData`) uses the current fee, and drops the terms at once when their company is no longer the chosen one or is not active; a new company's terms reach it on publish. |
| Typed during a save | The fields stay open. What was typed last stays shown and unsaved, also when it is the value that was stored before the save. After a refused save, that value is no change again, unless somebody else stored another one meanwhile: then the owner chooses. A text emptied during its first save counts as emptied once that save is stored. |
| Publishing | Unsaved changes are saved first. If that save fails nothing is published. Nothing is published either when the main address, as this client has it right before publishing, is not the one the dialog named at the press, or when this client no longer knows it, as after leaving the page during the save. |
| Taking the site down | Asks first. The question also says that the cars leave the dealer network's car search. |
| Figures | Only figures the server sends, under the name of what they count. |

## Decisions: dealer network

| Subject | Rule |
|---|---|
| Joining | A dialog. The first time it says 60 free days. A dealer who joined before sees the days that are left, or that they are over: joining again does not restart them. |
| Leaving | Asks first, keeps the areas, makes and number, and says that the days keep running. |
| Free days over | Still listed. New car requests do not arrive and replies to them are refused; trade-in requests still arrive and can be answered (`marketplaceTradeIns.ts` has no such check). No price is mentioned and nothing is charged. |
| Areas and makes | One on each line; a comma, English or Arabic, also separates. More than the server keeps (20 and 40) is refused on the form, because the server would drop the rest without a word. |
| Request packages and featured dealers | Kept as they are shown today. |

`updateProfile` always takes the whole profile. The page therefore builds it from the newest stored profile plus the
owner's changes, and refuses if a field being changed was changed elsewhere. While the page stays open, a save and
leaving never cross: while one is on its way the other is refused in words, and leaving then sends the profile that the
save stored. Going to another page and coming back during a save makes a new saver that does not know of it, so those two
can cross. Saves from two tabs or two people can still overwrite each other, as today; closing that needs a version check
in the server.

## Left for the server

- Which fields the published data carries (SCRUM-1265).
- Alerts by email, a way to remove a chosen person from a form, forms that are hidden and not only refused, branches per
  site, a "site is closed" page, and a version check on both saves.
- After the address changes, the dealer network links buyers to the new one at once, and it does not open until the site is
  published. Those links should stay on the serving address until then.
- A profile that the old page's plain save first stored as "not joined" already started its 60 days. The server cannot tell
  such a row from a dealer who joined and left, so his first real join gets only the days that remain.
