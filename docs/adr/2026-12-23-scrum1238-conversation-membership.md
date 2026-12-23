# A team conversation is opened through one membership check

Status: accepted for SCRUM-1238.
ADR required before a permission PR by SCRUM-760 c24361. Tests: `convex/directMessagesMembership.test.ts`.

## Decision

Every public function that takes a `conversationId` opens the conversation through `openConversation`
(`convex/utils/conversationAccess.ts`). It loads the row, runs `requireTenantAuth` on the conversation's own
organization, and then checks `memberIds`. The organization comes from the stored row, never from the caller.

A new message notifies a member only while `isCurrentMember` (`convex/utils/tenancy.ts`) holds for them: a membership
row in that organization that is not being offboarded and, for a support session, whose grant is still open.
Starting a conversation and the list of people to start one with follow the same rule.

## Invariant

A person reads, writes or changes anything in a conversation only while they are a current member of the organization
that owns it and are listed in the conversation. A message creates notifications only for people for whom both hold when
the message is saved.

| Caller | Result in all seven functions |
|---|---|
| Current member of the organization, in the conversation | as before |
| Current member, not in the conversation | as before: `listMessages` and `sendMessage` refuse, `getConversation` returns null, the marks do nothing |
| Listed in the conversation, not a current member of the organization | refused by `requireTenantAuth` |
| Any member of a suspended organization | refused by `requireTenantAuth`, as on every other page |
| Not signed in, or a disabled account | refused, as before |

`memberIds` is not edited when somebody leaves: it says who took part, so the old messages keep their names. Somebody who
is invited again finds their conversations again.

No permission key is involved. Arguments and answers keep their shape, so the web and phone clients do not change.

## Consequences

Each call reads the organization, the caller's membership and the role: three more documents. `listMessages` passes that role
on to the attached-record check instead of reading it again. A new message reads one membership for each other member.

Membership is checked in the transaction that saves the message. The email, WhatsApp and push actions start after it and
do not check again, as for every other notification type. SCRUM-1240 covers that check in the shared sender.

During a support session, `requireTenantAuth` also writes its audit row for each mutation that takes a `conversationId`.
