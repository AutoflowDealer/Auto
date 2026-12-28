# SCRUM-1207: the page that matches a bank statement with our own movements

Status: accepted, 2026-12-28. Screens only: no server function, schema or permission changes.
Risk: HIGH, because a wrong match hides a real difference with the bank. Matching changes no balance.

## Problem

Matching was a table under the list of banks, with a switch between two lists. It never said how many lines are left or
whose turn it is. A line with more than one possible movement had no action, and a skipped line disappeared with its
reason.

## Invariants

1. The page never decides that two movements are the same. It offers only the server's own candidates, and a person
   chooses. With more than one candidate, none is chosen in advance.
2. "Not in our records" is said only when the server has looked and found none. While it looks, or when it could not,
   the page says that instead.
3. "Nothing is needed" is said only when the statement was read and no line is left.
4. Amounts are the server's minor units in the bank's own currency, sign included. No figure is added up here.
5. Each action sends what the old screen sent, to the same function.
6. A window acts on the line it was opened from. The line is read again when the button is pressed. If it has moved,
   nothing is sent and the window says so. An upload goes to the bank that its window names, or nowhere.
7. A line is skipped only with a reason, and stays in view with it.

## Who sees what

| Person | Sees |
|---|---|
| `view:finance` | Every line, what was found for it, matched and skipped lines |
| The above and `manage:finance` | Upload, match, skip, undo a match |
| The above and `approve:requests` | Record a returned deposit refund, and refund an archived customer's deposit |

The server decides every action again. The page only leaves out buttons that cannot apply.

## Decisions

- **One bank**: the server's book balance names the one account chosen for matching, and the old screen worked on that
  one. The prototype's several banks side by side need a server change.
- **All lines are read, not only those left**. That is what tells "no statement yet" from "all matched", gives "6 of 9",
  and shows skipped lines. The old screen read the matched lines only when asked, so this page reads one list more when
  it opens. The server collects the same rows for either request.
- **Choosing among candidates** sends the same command with the chosen movement. The server checks the amount, the bank
  and the currency again.
- **The preview shows what was read, not the text of the cell.** A date such as 05/12/2026 is read month first, as
  before. The preview now says "12 May 2026", so a wrong reading is seen before it is saved.
- **An empty amount is still sent as 0**, as before, so that this change moves no figure. The window now counts such
  lines and says so, because a bank that keeps money in and money out in two columns leaves one of them empty.
- **A repeated upload**: the server does not recognise a file it already has. The window counts the lines that are
  already here, and after a lost answer it says to look at the list first.
- **One step, not two**: each window shows what it will do above the one button that does it.

## Left out, and why

- **The bank's closing balance and the difference with ours**: the server does not keep the statement's balance.
- **Recording a bank fee from a line, and a search in our movements**: no such command or read.
- **Bringing a skipped line back**: the old screen did not offer it.

## Five ways this could be wrong, and the test that catches each

1. A line is matched with a movement nobody chose: `MatchWindows.test.tsx`, "with several found, nothing is sent until
   one is chosen".
2. "Not in our records" or "nothing is needed" while a read is pending or failed: `MatchPage.test.tsx`, "what was not
   looked for is not said to be missing", "nothing is said before the statement is read".
3. A line that moved meanwhile is matched, skipped or undone: `MatchWindows.test.tsx`, "a line that moved meanwhile is
   sent nothing".
4. An upload goes to another bank, or the same file twice without a word: `MatchWindows.test.tsx`, "an upload does not
   follow a change of bank", "lines that are already here are counted before uploading".
5. A line of the file is left out silently, or its amount changes: `statementFile.test.ts`, and `MatchWindows.test.tsx`,
   "an upload sends exact rows and says what it leaves out".

## Sources

- React: Preserving and Resetting State; You Might Not Need an Effect. react.dev/learn
- Convex: `useQueries`, and errors in queries. docs.convex.dev/client/react
- WAI-ARIA Authoring Practices: dialog, radio group, disclosure. w3.org/WAI/ARIA/apg
- ECMAScript `Date` parsing, which reads other formats as each browser does. tc39.es/ecma262
