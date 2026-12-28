# SCRUM-1207: the pages of the journal and of the manual entries

Status: accepted, 2026-12-28. Screens only: no server function, schema or permission changes.
Risk: HIGH, because one page shows the books and the other starts and approves corrections to them.

## Problem

`/accounting/journal` was a table of numbers and codes, with the plain meaning in a small column and the debit and
credit in a window. Under it, a register added up only the rows loaded so far and showed that as a total.
`/accounting/manual` listed drafts and reversal requests without saying how many wait or who has to decide.

## Invariants

1. An amount is the server's own minor-unit figure, in the line's own currency and scale. Nothing is added on the client.
2. A cut list never carries a sum or a count for the whole. "All loaded" and "nothing here" are said only once the
   server says the list has ended. The server looks at the newest 500 reversal requests, sends at most 100 of the
   waiting ones and does not say when it left some out. So the manual page says what was found, that an older one may
   still wait, and "at least" at 100. It never says that nothing waits.
3. A read that is loading or failed is said as that. It is never "none".
4. Journal entries are asked for only with both `view:finance` and `view:cost_price`.
5. Each action sends what the old screen sent, to the same function.
6. Whoever wrote an entry, or asked for a reversal, is not offered its approval. The server refuses it as well.
7. A window that decides on an entry, or asks for its reversal, reads that entry itself for as long as it is open. While
   there is no good read its button is off and the window offers to read again. If the entry is gone or changed when the
   button is pressed, nothing is sent and the window says so.

## Who sees what

| Person | Sees |
|---|---|
| `view:finance` | The list "In and out" |
| The above and `view:cost_price` | The journal entries with their debit and credit |
| `manage:finance` | The manual entries: write, approve or refuse those of others, decide on reversals, ask for a reversal |
| Anyone else on the manual page | A sentence that accountants write and approve these |

The server decides every action again. The page only leaves out buttons that cannot apply.

## Decisions

- **What happened comes first.** A row is one sentence, under the day it belongs to. Its number and source stay small.
  Opening the row asks for its lines and shows account, debit and credit in three columns.
- **Days are the ledger's own days (UTC)**, the same as its periods and its date filter. Each day stands once over all
  rows loaded so far, the newest first, because the server sends a period's entries in the order they were written.
  Showing more can therefore add rows to a day already on the page, and the page never says that a day is complete.
- **Two lists behind one switch**, "Entries" and "In and out", because they are two different server lists
  with different permissions. Merging them would show one event twice.
- **No totals on this page.** The server gives none for a range, and a sum of loaded rows looks like one.
- **Amounts of money in and out carry the dealership's ISO currency code**, never the symbol from the settings: with a
  symbol such as "د.أ" the display helper cannot know the scale and cuts a dinar to two places. The code comes from
  `getManualJournalOrgCurrency`, which needs `view:finance` like the list itself; the settings need `view:settings`,
  which the accountant role does not have.
- **Decisions get a window** that repeats what is decided, because an approval posts to the books and is undone only by
  another entry. A new entry is repeated with its lines and amounts, a reversal with its number, words and date. What was
  typed stays in the window if the server refuses.
- **A window opens at its title**, not at a button, and the deciding button ignores the second press of a double click.
  A held Enter or a double click on the button that opened the window therefore decides nothing.
- **A retry keeps its key.** While nothing in the form changed after an unanswered send, the same `idempotencyKey` goes
  again, so a lost answer cannot make two entries. The key ends with the window.
- **The window holds what was typed**, the key and the currency the amounts were typed in, above the reads of the
  accounts and the banks. When one of those fails the form goes until it is read again, and then everything is there.
  Nothing can be sent until the chosen accounts and banks have been read again, because they do not answer together:
  `ManualPage.test.tsx`, "an entry on a bank is not sent while the accounts are read again, and then it names its bank".
- **The test files of the manual page keep their names**, because the scenario library points at them.

## Left out, and why

- **Search, totals of a period, a filter by kind of movement**: the server has none, and searching loaded rows would
  answer "not found" for rows not loaded.
- **The amount on a closed journal row, and a link to the sale or payment behind an entry**: the list does not send them.
- **Decided entries and who approved them**: only waiting ones are served.
- **The amount of an entry in a reversal request**: not in what the server sends; the journal shows it.

## Five ways this could be wrong, and the test that catches each

1. A cut list described as whole: `JournalPage.test.tsx`, "nothing found is said only when the list has ended";
   `ManualPage.test.tsx`, "a list at the server's limit is said as at least" and "a few requests are what was found, not
   proof that no older one waits".
2. The journal asked for without the cost permission: `GeneralLedgerTabCurrency.test.tsx`, the no-cost test.
3. An amount shown in the wrong currency or scale: `GeneralLedgerTabCurrency.test.tsx`, JOD, USD and unproved scale;
   `JournalPage.test.tsx`, "an accountant, who may not read the settings, gets the currency the books post in".
4. The writer is offered the approval: `ManualPage.test.tsx`, "whoever wrote it is told someone else approves".
5. A window acts on an entry that has moved, or on an old copy: `ManualPage.test.tsx`, "an entry decided meanwhile is
   sent nothing" and "what can no longer be read is not decided on an old copy, and what was typed stays".

## Sources

- React: Preserving and Resetting State; You Might Not Need an Effect. react.dev/learn
- Next.js: Lazy Loading (literal `dynamic` options). nextjs.org/docs/app/guides/lazy-loading
- Convex: Paginated Queries (`status` tells an ended list from a short page), and `"skip"`. docs.convex.dev
- WAI-ARIA Authoring Practices: dialog and disclosure. w3.org/WAI/ARIA/apg
