# SCRUM-1207: the expenses page

Status: accepted, 2026-12-28. Screens only: no server function, schema or permission changes.
Risk: HIGH, because the page records, pays, deletes and reverses expenses.

## Problem

`/expenses` is one wide table, oldest first, with every row equal. It does not say what still has to be paid, the newest
expense is the last one, and the form asks fourteen questions at once in accounting words. A refusal of the server is
shown in English to an Arabic reader.

## Invariant

1. The page shows the server's rows and adds up nothing. There is no total by month or by kind, because the server sends
   none, and a sum on the client would be a second source for a money figure.
2. An expense has the two states the server has: not paid yet, and paid. A deleted or reversed expense leaves the list, and
   the page says so. There is no asked, approved or refused state to show.
3. "Nothing is waiting", "no expenses" and a count without "at least" are said only when the list was read to its end.
   Loading, read in part, failed and empty are four different sentences.
4. Recording, editing, paying, deleting and reversing send the arguments they sent before. Two edits are not sent, and the
   window says why. One pays an amount finer than its currency (see below): the page refuses it, while the server would take
   it and book it rounded (`convex/utils/expenses/paidExpensePosting.ts:160`). The other takes an expense paid from a bank
   back to not paid: the old form sent it without its bank, and the server refuses it, as it did before
   (`convex/utils/expenses/expenseUpdatePlan.ts:93`). The server's test of that refusal goes with SCRUM-1296.
   After a lost answer, a second try of Record, Edit or Pay is sent only with the same details. Only Record has a command identity,
   and keeps it for that try. Delete and Undo are calls of their own, without one.
5. A window about one expense compares it at the moment of pressing with the newest row the page holds. If it is gone or
   changed, the page says so and sends nothing.

## Who sees what

| Permission | Has |
|---|---|
| `view:expenses` | the page and its rows. The server leaves car expenses out for a reader without `view:cost_price`; the page says that they are not in the list |
| `create:expenses` | "Record an expense" |
| `edit:expenses` | "Edit" and "Pay it" |
| `delete:expenses` | "Delete" |
| `delete:expenses` and `manage:finance` | reversing, offered as before: after the server answers that the expense went to the books |

The buttons follow the permissions, and a window closes when the one it was opened with is withdrawn. One exception: a window that
already offers Undo can keep showing it until it closes. The server decides every action again in any case.

## Decisions

- **Newest first, by month.** `expenses.list` answers in the order of recording, oldest first, 100 at a time. The page reads on
  by itself up to 500 rows, so that the newest are on it, and shows a skeleton until then. Beyond 500 it says that newer ones
  are not read yet and offers the rest. The old page did the same reading on whenever a search was typed.
- **What waits comes first.** Unpaid expenses are above the list, the oldest first, each with "Pay it".
- **Paying is the same `expenses.update` call as before**, opened with only the questions of a payment: which day, from where, which
  bank. The day matters, because the server records the payment on the day of the expense.
- **One question for "paid or not" and "how"**: cash box, transfer, cheque, card, or not paid yet. The two arguments it stands for are
  sent as before.
- **The form keeps its rules** (`expense.schema.ts`) and its place in the assistant. It now lives in the shared window, whose whole
  cover scrolls, as Radix documents for long dialogs.
- **A typed amount is not guessed at.** It is read as text in either digits, at the currency's scale. Commas that set thousands apart
  are read, as in 1,250.500. One comma before three digits and no decimal mark, 12,345, is 12.345 to one person and 12345 to
  another where the currency has three decimals: the window asks to write it clearly and sends nothing.
- **A stored amount is shown with its own decimals.** The server keeps any number of them, so an amount with more than its currency has
  is shown with all of them up to 20 (`MOST_DECIMALS` in `components/expenses/expenseForm.ts`), in the list and in every window. The
  old list did so up to three.
- **Such an amount is not paid until it is corrected.** The books take a payment at the currency's scale
  (`convex/utils/expenses/paidExpensePosting.ts`), so 1.234 USD would be booked as 1.23. When the amount or its tax is finer than the
  currency, paying it and changing it to paid send nothing: the whole form opens at that field and says to correct it there first.
  The old form sent it. Tests: "is not paid until it is corrected, and the payment window opens where that is done" and "an edit does
  not change it to paid while its amount is that fine" (and its tax). An edit that leaves it not paid, or already paid, is sent as before.
  The exception is a currency that cannot be read (below): then only more than three decimals stop it, and only when it is to be paid.
- **The currency is the dealership's own, never one that stands in.** The page and its windows take it from the settings, or, for a
  reader without `view:settings`, from `getManualJournalOrgCurrency`, which needs `view:finance` (`useExpenseMoney.ts`). Until one of
  them is read, and when the second fails, amounts are shown without a currency and as stored, and Record, Edit and Pay say so, quote
  nothing and send nothing. Delete and Undo go on, because they send ids and a reason and no amount. When the read of the
  settings itself fails, the whole page gives way to the error screen, as it did before. The page used to write JOD meanwhile and
  count its three decimals. Tests: "the dealership's own currency" in `ExpenseAmounts.test.tsx`.
- **When the currency cannot be read, a typed amount takes at most two decimals.** That is a reader for whom neither read is open; no
  built-in role that may record an expense is one. No currency is named and nothing is quoted. The server takes any number of
  decimals and books the currency's own, so 1.234 would become 1.23 where the currency has two. The old form's box stepped by 0.01 and
  took no third decimal either. The window says this under its questions and beside the amount. A stored amount that nobody touched
  goes back as it is, and is paid as it is, as before, unless it has more than three decimals: no supported currency has that
  many, so it is corrected first (`components/expenses/expenseForm.ts:193`). Tests: "when neither read is open to this person" in the same file.
- **An expense paid from a bank does not go back to not paid here.** The server refuses it. The window says that, and that nothing was
  changed, and sends nothing.
- **"It was already sent to the books".** The server gives one refusal for an expense that is written in the books and for one that
  still waits to be. Undoing the first writes an opposite entry, undoing the second cancels the waiting one. The window
  cannot know which it is, so its words are true of both and promise nothing about entries.
- **A list a window needs can fail alone.** Cars, people and banks are read each inside a boundary of its own. A failed one is named
  in the window, which keeps what was typed, and the page behind it stays. A bank that is not among the banks to pay from is
  called just that, because the list does not say why.
- **What was chosen stays when its list fails afterwards.** The person who paid and the car are still shown as chosen, and are what is
  sent (`ExpenseChoices.test.tsx`).
- **Refusals in plain words.** The server's sentences are looked up by their exact text; one that is not in the list is shown as before.

## Left out, and why

- Totals by month and kind, the receipt photo, who recorded an expense, and whether it is in the books: `expenses.list` sends none.
- Sorting by the smallest amount, and the sort arrows on column heads: the order is one choice now.

## Five ways this could be wrong

| Way | Test that catches it |
|---|---|
| A list read in part is called calm, empty or a full count | "a list read in part says at least, and is never calm" |
| A window acts on an expense that was paid or deleted meanwhile | "an expense that changed while its window was open is sent nothing, and that is said" |
| Paying sends other arguments than the old form | "paying sends what the old form sent" |
| A button appears for a reader the server refuses | "each button needs its own permission" |
| A second try after a lost answer records twice | "after a lost answer the same details go under the same key, and other details are not sent" |

## Left for the server

Totals by kind and month, one per currency. A list that starts from the newest and can be filtered by state, kind and car. The
receipt photo. Who recorded it. Whether it is in the books, so that "Delete" and "Undo" can be told apart before pressing
(SCRUM-1166). Kept rows for deleted and reversed expenses. A code on each refusal instead of an English sentence.

## Sources

- Convex, "Paginated queries": `usePaginatedQuery` states (`CanLoadMore`, `Exhausted`) decide what may be called whole.
- Convex, "Error handling: application errors" (docs.convex.dev/functions/error-handling/application-errors).
- Stripe, "Idempotent requests" (docs.stripe.com/api/idempotent_requests): the same key goes with the same parameters.
- React, "You might not need an effect" (react.dev/learn/you-might-not-need-an-effect): the window is mounted for one expense instead of being reset.
- W3C WAI-ARIA APG, "Dialog (Modal) Pattern"; HTML Standard, `details` element, for rows that open.
