# The Team page and one person's page

Status: proposed for SCRUM-1207. Fixes SCRUM-674 on this page. No server function changes.
Tests: `components/team/Team.test.tsx`, `Member.test.tsx`, `MemberDialogs.test.tsx`, `InviteDialog.test.tsx`.

## Problem

One table holds every action on every person. It offers actions the server refuses (SCRUM-674), shows a refusal as a
passing message in the server's words, says "no members" while a page of the list is missing, and has no way to hand
over ownership although the server has one.

## Invariants

1. The server decides. The page offers an action only when the server's rule, worked out from what it sent, allows it.
2. An owner is who the server marks with `isSystemOwnerRole`. A role's name decides nothing.
3. Someone without `manage:users` sees no action, and no read starts that the server would refuse.
4. A count, "you are the only one" and "not on the team" are said only once the whole list was read.
5. A role or a rate that changed while its dialog was open is not overwritten without telling.
6. One press sends one change. A refusal stays in the dialog, in our words, and what was typed stays.
7. A rate is sent only when it reads as a number from 0 to 100.

## Who may do what

| Action | Offered to | Not offered |
|---|---|---|
| See the team and a person | `view:users` | |
| Create an account | `manage:users` | roles that hold a permission the caller lacks; the owner role, unless the caller is an owner |
| Change a role | `manage:users` | one's own role; an owner's, unless the caller is an owner; a person whose role was deleted |
| Change a rate, lead distribution | `manage:users`, for anyone, as the server allows | |
| Remove | `manage:users` | an owner, unless the caller is an owner; an owner's own row |
| Hand over ownership | an owner | himself, another owner, a person whose role was deleted |
| Roles and permissions | an owner, as before | |

Where an action never applies the page says why in one line, not with a dead button.

## Decisions

- **No invitations are shown.** No public function lists, resends or cancels them. The page says to those who manage the
  team that invitations sent from the phone app are not listed. It never says that nobody is waiting.
- **The main action creates an account**, as today: the person is on the team at once. The dialog says who gets an email
  and that its link works once, for seven days. The server does not report delivery, so the page does not claim it.
- **The seat limit** comes from `subscriptions.getUsageStats`, read beside the list; failing, it is left out. When the
  team is full the dialog says so before any field. The server still decides.
- **Rates are shown to `manage:users` and to the person himself.** Before, everyone with `view:users` saw all of them.
  The server still sends them.
- **0 and "not set" are one value to the page**: "no commission is worked out from a rate".
- **What someone changed meanwhile.** The server takes no expected value, so the page compares right before sending: a
  press on a changed value only shows it, and a second press is needed. Nothing is awaited between comparing and
  sending. A change that arrives while the answer is awaited is told afterwards. Two writes in the same moment can
  still cross; only the server can close that.
- **Removal** says: access ends at once; the login is deleted when this is their only dealership; it cannot be undone
  here; their work keeps their name on it and is handed to nobody.
- **A manager may remove himself**, as the server allows. The dialog then says it is his own access.
- **Handing over ownership** asks which role the caller takes, with no answer chosen beforehand, and says that only an
  owner can give it back.
- **"Last used"**, never "online": the stored time is when the web workspace was last opened or returned to.
- **Open work** shows tasks only, for `view:tasks`. No reader counts a person's leads or deals.
- **What a role can do** is worked out from its permissions, so it also holds for a dealership's own roles.
- **An unknown id and one of another dealership** read the same: not on this team.
- **Roles and permissions** moves from a tab to `?tab=roles`, otherwise unchanged. Its redesign is a separate change.

## Left for the server

Reading, resending and cancelling invitations · handing over open work on removal · an expected value on
`updateRole` and `updateCommissionRate` · rates only to those who may see them · a set/not-set rate · the joining date ·
counts of a person's open leads and deals · a mark on support sessions in `memberships.list` · codes on the refusals.

## Sources

React, "You might not need an effect" and `useRef`; Convex, "Paginated queries" (`Exhausted` is the end of the list) and
"Error handling"; WAI-ARIA Authoring Practices, dialog and switch patterns.
