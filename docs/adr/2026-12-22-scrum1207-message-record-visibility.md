# A record attached to a team message is shown only to a reader who may see that record

Date: 2026-12-22. SCRUM-1207.

## Context

The redesigned team chat lets a message point at a car, a customer or a deal. Conversations are shared
between people with different permissions, and a member can lose a permission after the message was sent.

## Decision

`dmMessages.record` stores the kind and id only. The name is read when the message is read.

Invariant: a reader receives anything of the record, its id included, only while the reader is a member
of the organization who holds the permission for that kind, and the record is this organization's and not
removed. Otherwise the message arrives without the field. Attaching needs the same from the sender.

| Kind | Permission to attach and to see | What is served |
| --- | --- | --- |
| Car | `view:vehicles` | id, year, make, model |
| Customer | `view:customers` | id, first and last name |
| Deal (sale or finance application) | `view:sales` | id, deal number |

A system owner holds every permission. The message text is what the sender typed and is not filtered.
The stored conversation preview and the notification carry the text only, never the record.

## Consequences

Each distinct record on a page of messages is read once. A page without records reads nothing more.
