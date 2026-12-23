# The lead agent sends its replies without a person, and code still writes every word

Status: accepted (owner, 2026-12-22, [SCRUM-1179](https://autoflowdealer.atlassian.net/browse/SCRUM-1179)). It changes one part of `2026-11-23-ai-output-is-draft-only.md`, for the lead agent only.

## Context

The owner wants more leads from Instagram and Messenger private messages. A customer who waits hours for an answer usually goes elsewhere, and the Bloom Cars inbox held no staff-written reply at all on 2026-11-23 (SCRUM-979). So the owner ruled that a lead agent answers customers at once, around the clock, with no person pressing send. The 2026-11-23 ADR says a staff member sends every AI reply. That rule stays for the Social Inbox draft button. This ADR records the exception and the limits that come with it.

## Decision

- **The lead agent sends replies itself.** This applies only to Instagram and Messenger private messages of a dealership whose lead agent switch is on. Its first message says it is an automated assistant. Everywhere else, AI output is still a draft.
- **Kept from the 2026-11-23 ADR:** the model only reads and chooses. Its structured answer has an intent, a vehicle reference, and the customer's name, phone and preferred day and time. It has no text field and no tools. Code writes every word, from the approved sentences in `docs/lead-agent/reply-sentences.md`, and fills their slots from the database and from validated fields. Code picks the language: polite Jordanian Arabic, or English when the customer writes English.
- **No money in any reply.** The agent never states a price, discount, financing figure or any other amount. It does not even send the listed price that a Social Inbox draft may contain. Price, financing, discount, trade-in, complaints, an intent it did not understand, and a request for a person all go to the handover sentence and to a salesperson.
- **Stored text is checked, not guaranteed.** A reply repeats a few values that dealership staff typed: the dealership name, address, opening hours, make, model, colour and transmission. Code uses a value only when it consists of plain Arabic or Latin letters, digits and ordinary punctuation. It drops one that names a supported currency, holds a number with a thousands separator such as 8,500, or asks a question, and treats a dealership name with a currency and a digit as missing. This catches typing mistakes. No word list catches every way to write an amount, such as "half a dinar" in a name or "8500" with no currency. So before live sending is switched on for a dealership, a person confirms its stored name, address, hours and vehicle text as a customer will see them.
- **A booking is a request.** The agent records the preferred day and time. A salesperson confirms it, and only then does the agent send the confirmation. Nothing is written to `test_drives` before that confirmation.
- **The agent goes silent after a handover.** It stays silent in that conversation until a salesperson hands it back, or until 24 hours pass with no staff reply.
- **The agent sends only inside Meta's 24-hour window.** Meta refuses automated messages more than 24 hours after the customer's last message. Any later follow-up is a draft that a salesperson sends.
- **It starts in shadow mode.** At first the agent only records what it would send. Live sending is a separate switch for each dealership.

## Alternatives

- **The model writes free text and a filter checks it.** Rejected for the same reason as on 2026-11-23: three review rounds found money wording that passed every filter, and with no person in the loop a miss reaches the customer.
- **The agent keeps drafting and a person sends.** Rejected by the owner: it is today's behaviour, and replies arrive too late to win the customer.
- **The agent books straight into `test_drives`.** Rejected because no calendar knows when the car and a salesperson are free.

## Consequences

- Replies sound like fixed sentences rather than a person. A Jordanian dialect speaker must approve the sentences before go-live. A new kind of answer needs a new sentence, added through review.
- A wrong vehicle fact would reach the customer with no person to stop it. So availability and specification answers need the conversation's car to be known (SCRUM-1051), and shadow mode must show zero wrong facts before live sending starts.
- Every customer message makes one Claude Haiku 5.5 call, under a daily cap for each dealership. At the cap, or on any provider failure, the agent sends nothing and the inbox works as it does today.
