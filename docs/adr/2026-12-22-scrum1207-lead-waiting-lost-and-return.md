# Waiting leads, lost reasons and bringing a lead back (SCRUM-1207, BUILD-ORDER 1.3)

## Invariants

1. `leadReplies.waiting` returns times and counts only, never message text, and
   only for open, non-removed leads of the caller's organisation. It is under
   `view:leads`, as `leads.customerMessages` already is (no `socialInbox` plan
   gate). It does not narrow by salesperson: no role does that today.
2. A message waits when a person has not answered it. An automatic reply is not
   an answer. A direct-message reply answers every message of that chat received
   before it; a comment reply answers only that comment. `customerMessages` and
   the list use the same function (`lib/leads/waitingForReply.ts`).
3. Past 1,000 newest messages per platform, or past the open-lead cap, the answer
   says `complete: false`. It never looks complete when it is not.
4. A lost reason is one of four fixed values. A lead that is not lost carries no
   reason and no lost time. An older lost row has neither, and no date is
   invented for it.
5. A bought lead cannot be marked lost. A lost lead with a sale that is not
   cancelled cannot be brought back. A lead whose customer was removed cannot be
   brought back.
6. A lost lead that comes back is `CONTACTED`: an earlier stage such as
   `RESERVED` may no longer be true. A removed lead comes back at its own stage.

## Who may do what

| Action | Permission | OWNER, MANAGER | SALES, RECEPTION | ACCOUNTANT |
| --- | --- | --- | --- | --- |
| See who is waiting | `view:leads` | yes | yes | no |
| Mark a lead lost with a reason | `edit:leads` | yes | yes | no |
| Bring back a lost lead | `edit:leads` | yes | yes | no |
| Bring back a removed lead | `edit:leads` and `delete:leads` | yes | no | no |

Custom roles follow the permissions, not the role name.
