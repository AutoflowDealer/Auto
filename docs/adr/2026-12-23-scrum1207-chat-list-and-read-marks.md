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
3. A mark made with a seen message does not cover a later message, and a mark never moves back. Two messages sent in the same
   millisecond are the exception for the unread badge: seeing the first can clear it for both.

## Who may see what

No change. The dealership's lists need `requireTenantAuth`. One conversation is opened through `openConversation`
(`2026-12-23-scrum1238-conversation-membership.md`): a current member of its dealership who is listed in it.

The list shows the names of everyone in `memberIds`, including past colleagues. Who can be put there is limited to current
members when the chat is created (SCRUM-1238).

Tests, in `convex/directMessagesList.test.ts`:

- A person whose membership ended is refused: "a person whose membership ended lists and marks nothing".
- A person outside the dealership is refused: "someone outside the dealership is refused".
- A person outside the conversation marks nothing: "someone outside the conversation marks nothing".
- Only current members can be put in a new chat: `convex/directMessagesMembership.test.ts`, "is not started by ... with a
  person ..., and nothing is written".

## Decision

- The member's conversations are read from their `dmParticipantState` rows (existing `by_user` index). Every member gets a row
  when a conversation is created (`convex/directMessages.ts`: `getOrCreateDm` lines 266-275, `createGroup` lines 316-323),
  and nothing takes a person out of a conversation, so no new index and no backfill are needed. A feature that takes a person
  out must delete that row too. A row counts only if its conversation lists the person and belongs to the dealership asked
  for (test: "newest activity comes first, other dealerships and rows without membership stay out").
- At most 300 rows are used, across the member's dealerships. Going through them also stops near the transaction read limit. In both
  cases the dealership's newest 100 conversations are read as well, so a chat with recent activity is still first among those
  read, `hasMore` is true, `unreadIsExact` is false and the count is a lower bound. `hasMore` can therefore stay true at a
  `limit` of 300, where asking for more shows nothing new, so the page stops there. Tests: "past the read limit the count is not called exact and the newest activity is
  still first"; "with no read headroom left the list is not called complete and still has the newest chats".
- `listConversations` (up to 100) and `getUnreadCount` keep their arguments and shapes, so neither says when the count is a
  lower bound. `listMyConversations` adds the number to show (`limit`, 50 by default, at most 300), `hasMore`, `unreadCount`
  and `unreadIsExact`.
- `markRead` and `markDelivered` take an optional `seenMessageId`. A removed message, or one of another conversation, is
  refused. `markDelivered` returns before that check when the caller sent the newest message, because it has nothing to mark.
  Without `seenMessageId` both mark up to the newest message as before, for tabs and phones that are already open. In both cases
  the stored mark does not move back.
  - The mark never moves back, and a later message stays unmarked: "read: a later message stays unread, and the mark never
    moves back"; "delivered: a later message stays sent, and the mark never moves back".
  - Refusals: "a message of another conversation is refused and changes nothing"; "a removed message is refused and changes
    nothing".
  - Old callers: "a caller that sends no seen message still marks up to the newest one".
  - Reading an earlier message keeps a later delivered mark: "reading an earlier message leaves a later delivered one delivered".

## Consequences

Clients start sending `seenMessageId` and using `listMyConversations` with the new messages screen.

Conversations past the limit that are also outside the dealership's newest 100 cannot be listed. Reaching 300 takes many
hundreds of colleagues or groups; a member index ordered by activity would need a backfill and is left until then.

## Rollback

Revert the change. No stored data changes shape.
