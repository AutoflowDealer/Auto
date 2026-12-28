# The Team page and one person's page

Status: proposed for SCRUM-1207. Fixes SCRUM-674 on this page. No server function changes.
Tests: `components/team/Team.test.tsx` (T), `Member.test.tsx` (M), `MemberDialogs.test.tsx` (D), `InviteDialog.test.tsx` (I).

## Problem

One table holds every action on every person. It offers actions the server refuses (SCRUM-674), shows a refusal as a
passing message in the server's words, says "no members" while a page of the list is missing, and has no way to hand
over ownership although the server has one.

## Invariants

1. The server decides. The page offers an action only when the server's rule, worked out from what it sent, allows it.
2. A person is an owner when the server marks them with `isSystemOwnerRole`. Their role's name decides nothing.
3. Someone without `manage:users` sees no action, and no read starts that the server would refuse.
4. A count, "you are the only one" and "not on the team" are said only once the whole list was read.
5. A role or a rate that changed while its dialog was open is not overwritten without telling.
6. One press sends one change. A refusal stays in the dialog, in our words, and what was typed stays.
7. A rate is sent only when it reads as a number from 0 to 100.
8. A dialog stands only while its action is offered and its person is on the team. Then it closes, the page says why, and
   it stays closed. One that waits for an answer closes once the answer has come.

## Who may do what

| Action | Offered to | Not offered |
|---|---|---|
| See the team and a person | `view:users` | |
| Create an account | `manage:users` | roles that hold a permission the caller lacks; the owner role, unless the caller is an owner |
| Change a role | `manage:users` | one's own role; an owner's, unless the caller is an owner; a person whose role was deleted |
| Change a rate, lead distribution | `manage:users` | |
| Remove | `manage:users` | an owner, unless the caller is an owner; an owner's own row |
| Hand over ownership | an owner | oneself, another owner, a person whose role was deleted |
| Roles and permissions | an owner, as before | |

Where an action never applies the page says why in one line, not with a dead button.

## Decisions

- **No invitations are shown.** No public function lists, resends or cancels them. The page says to those who manage the
  team that invitations sent from the phone app are not listed. It never says that nobody is waiting.
- **The main action creates an account**: the person is on the team at once. The dialog says who gets an email. The server
  does not report delivery, so the page does not claim it. A failure without a known reason may come after the account
  was saved, so the page then says to look at the team first.
- **The seat limit** is not shown beforehand: the one read that has it also counts every car. The server refuses past the
  limit, and the dialog says so in our words. The line comes back with a server read that counts seats only.
- **Rates are shown to whoever manages the team, and to the person themselves.** 0 and "not set" are one value to the page.
  It takes as many decimals as the commission settings, fewer than the server; a stored rate left alone goes back exactly.
- **Leads:** the switch is the stored choice to leave someone out. Off promises no leads: the role still decides.
- **A deleted role** is one the roles list has answered without. While that list is not read, the role is "not known yet".
- **An owner's role** is told by the server's own `isSystemOwnerRole`, which knows older ones by name and permissions. Only
  the choice at handing over is more careful: it leaves out every role called OWNER that carries no mark.
- **What someone changed meanwhile.** The page compares right before sending: a press on a changed value only shows it, and
  a second press is needed. A change that arrives while the answer is awaited is told afterwards.
- **Handing over** ends its own offer by succeeding, so its dialog does not close for that.
- **Removal** says: access ends at once; the login is deleted when this is their only dealership; it cannot be undone
  here; their work keeps their name on it and is handed to nobody. A manager may remove themselves, as the server allows.
  The server answers with the job it started, so until that has ended the page says only that access has stopped.
- **A refusal after its dialog has closed**, or is about to, is told as a passing message.
- **Handing over ownership** asks which role the caller takes, with no answer chosen beforehand, and says that only an
  owner can give it back.
- **"Last used"**, never "online": the stored time is when the web workspace was last opened or returned to.
- **An unknown id and one of another dealership** read the same: not on this team.
- **Roles and permissions** moves from a tab to `?tab=roles`, otherwise unchanged. Its redesign is a separate change.

## Five ways this could be wrong

1. The page offers a refused action. M "who is offered what, by the server's own rules"; I "a manager is offered no role
   they could not give"; D "an owner's role from before the server marked them is not a role to go on with".
2. A failed or unfinished list reads as a small team. T "a failed list says so and offers another try, and never that you
   are alone"; T "one person on an unfinished list is not alone, and the rest is asked for".
3. Someone's change is overwritten unseen. D "a role changed meanwhile is told on the press, and only a second press
   replaces it"; D "a rate changed meanwhile is told on the press, and what was typed stays".
4. One press sends twice, or a lost answer is called a refusal. D "pressing twice sends one change, and the window names
   the person and the role now"; I "pressing twice adds one person"; D "an answer that never came is not called refused".
5. A window outlives its permission or its person. D "the %s window closes, the page says why, and it does not come back
   by itself"; D "the %s window closes when someone else removes the person, and the page says they left".

## Known limits, and what is left for the server

Comparing and saving are not one step: that needs an expected value on `updateRole` and `updateCommissionRate`. The end of
a removal's clean-up is not told: no reader sends it. To find an open chat, the server looks through 200 conversations of
the dealership; past that it can start a second one. The server has no seat-only read, no reader for invitations, the
joining date or a person's open leads and deals, no handover of work on removal, no set/not-set rate, and no codes on the
refusals.

Sources: React, "You might not need an effect" and `useRef`; Convex, "Paginated queries" and "Error handling"; WAI-ARIA
Authoring Practices, dialog and switch patterns.
