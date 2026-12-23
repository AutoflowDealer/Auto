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

No change. `requireTenantAuth` for the dealership's lists, and membership (`dmConversations.memberIds`) for one conversation.

## Decision

- The member's conversations are read from their `dmParticipantState` rows (existing `by_user` index). Every member gets a row
  when a conversation is created, and nothing removes a member, so no new index and no backfill are needed. A feature that
  removes a member must delete that row too.
- At most 300 rows are read, across the member's dealerships. Past that, the dealership's newest 100 conversations are read as
  well, so the newest activity is still first, `unreadIsExact` is false and the count is a lower bound.
- `listConversations` (up to 100) and `getUnreadCount` keep their arguments and shapes. `listMyConversations` adds the number
  to show (`limit`, at most 300), `hasMore`, `unreadCount` and `unreadIsExact`.
- `markRead` and `markDelivered` take an optional `seenMessageId`, which must belong to the conversation. Without it they behave
  as before, for tabs and phones that are already open.

## Consequences

Conversations past the limit that are also outside the dealership's newest 100 cannot be listed. Reaching 300 takes many
hundreds of colleagues or groups; a member index ordered by activity would need a backfill and is left until then.

## Rollback

Revert the change. No stored data changes shape.
