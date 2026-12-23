# Waiting leads, lost reasons and bringing a lead back (SCRUM-1207, BUILD-ORDER 1.3)

## Invariants

1. `leadReplies.waiting` returns times and counts only, never message text, and
   only for open, non-removed leads of the caller's organisation. It is under
   `view:leads`, as `leads.customerMessages` already is (no `socialInbox` plan
   gate). It does not narrow by salesperson: no role does that today.
2. A message waits when a person has not answered it. An automatic reply is not
   an answer. A chat is one sender on one platform. A direct-message reply answers
   the message that carries it and everything before it in that chat, so a message
   that arrived while the reply was being sent still waits. A comment reply answers
   only that comment. A message without text can carry a reply but never waits.
   `customerMessages.waitingCount` and the list use the same function
   (`lib/leads/waitingForReply.ts`). `customerMessages.unansweredCount` keeps its
   earlier meaning (messages without their own reply) for the screen in use today.
3. The list reads chats by customer: the 200 customers whose leads were most
   recently worked, and the 20 newest messages of each platform for each, so at
   most 8,400 messages in one read. It also stops before Convex's per-query read
   limit (`convex/utils/transactionReadHeadroom.ts`), for the open leads as for the
   messages, and says `complete: false`. A lead
   whose customer has more says `capped: true`, and its counts are a lower bound.
   Past 200 customers, past the open-lead cap, or when the messages read hold no
   text but more exist, the answer says `complete: false`.
4. A lost reason is one of four fixed values. A lead that is not lost carries no
   reason and no lost time. An older lost row has neither, and no date is
   invented for it. Marking a lost lead again with the same reason changes nothing.
5. A bought lead cannot be marked lost. A lost lead cannot be brought back when a
   sale that is not cancelled names it, or names no lead and is for its customer
   and car. A lead whose customer was removed cannot be brought back.
6. A lost lead that comes back is `CONTACTED`: an earlier stage such as
   `RESERVED` may no longer be true. A removed lead comes back at its own stage.
   The caller says which step it wants, `restore` or `reopen`, and is refused if the
   lead is no longer in that state. A removed `LOST` lead is restored as `LOST`,
   with its reason and time; reopening it is a second step. Another organisation's
   salesperson or car is cleared at every stage. A salesperson who left or whose
   account was deleted, and a car that was removed, are cleared only from a lead
   that comes back to an open stage. A lead that comes back closed keeps its
   salesperson and cannot be given another. The history records what was cleared,
   and names a salesperson or car only when it belongs to this organisation.

## Who may do what

| Action | Permission | OWNER, MANAGER | SALES, RECEPTION | ACCOUNTANT |
| --- | --- | --- | --- | --- |
| See who is waiting | `view:leads` | yes | yes | no |
| Mark a lead lost with a reason | `edit:leads` | yes | yes | no |
| Bring back a lost lead | `edit:leads` | yes | yes | no |
| Bring back a removed lead | `edit:leads` and `delete:leads` | yes | no | no |

Custom roles follow the permissions, not the role name.
