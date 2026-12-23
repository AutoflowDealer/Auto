# A member's chat list follows membership, and a read mark stops at what was seen (SCRUM-1207)

## Status

Accepted, 2026-12-23.

## Context

The chat list and the unread badge took the dealership's newest 100 conversations and only then kept the member's own. A
member of a busy dealership could see an empty list and no unread chat while one was waiting.

`markRead` and `markDelivered` advanced to the newest message on the server, so a message that arrived after the person looked
was marked as read or delivered too.

## Invariant

1. A member's list and unread count are built from that member's conversations, whatever other people's conversations do.
2. A number that could be short is not called exact.
3. A mark made with a seen message does not cover a later message, and a mark never moves back.

## Who may see what

No change. The dealership's lists need `requireTenantAuth`. One conversation is opened through `openConversation`
(`2026-12-23-scrum1238-conversation-membership.md`): a current member of its dealership who is listed in it. A person whose
membership ended is refused. Tests: `convex/directMessagesList.test.ts`.

## Decision

- The member's conversations are read from their `dmParticipantState` rows (existing `by_user` index). Every member gets a row
  when a conversation is created, and nothing takes a person out of a conversation, so no new index and no backfill are needed.
  A feature that takes a person out must delete that row too. A row counts only if its conversation lists the person and
  belongs to the dealership asked for.
- At most 300 rows are read, across the member's dealerships. Reading also stops if the transaction is close to its read
  limit. In both cases the dealership's newest 100 conversations are read as well, so the newest activity is still first,
  `unreadIsExact` is false and the count is a lower bound.
- `listConversations` (up to 100) and `getUnreadCount` keep their arguments and shapes, so neither says when the count is a
  lower bound. `listMyConversations` adds the number to show (`limit`, 50 by default, at most 300), `hasMore`, `unreadCount`
  and `unreadIsExact`.
- `markRead` and `markDelivered` take an optional `seenMessageId`. A removed message, or one of another conversation, is
  refused. Without it they mark up to the newest message as before, for tabs and phones that are already open. In both cases
  the stored mark does not move back.

## Consequences

Conversations past the limit that are also outside the dealership's newest 100 cannot be listed. Reaching 300 takes many
hundreds of colleagues or groups; a member index ordered by activity would need a backfill and is left until then.

## Rollback

Revert the change. No stored data changes shape.
