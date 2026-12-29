# SCRUM-1207: the page that matches a bank statement with our own movements

Status: accepted, 2026-12-28. Screens only: no server function, schema or permission changes.
Risk: HIGH, because a wrong match hides a real difference with the bank. Matching changes no balance.

## Problem

Matching was a table under the list of banks, with a switch between two lists. It never said how many lines are left or
whose turn it is. With several possible movements it showed only the one with the nearest date, with a button to confirm
it. When two were equally near, the line could not be matched at all. A skipped line disappeared with its reason.

## Invariants

1. The page never decides that two movements are the same. It offers only the server's own candidates, and a person
   chooses. With more than one candidate, none is chosen in advance.
2. "None found" is said only when the server has looked and found none that is free to match. It does not say that our
   records have none: the server leaves out movements that are matched already and those with no bank. While it looks,
   or when it could not, the page says that instead. The server returns five at most, so five are "5 or more".
3. "Nothing is needed" is said only when the statement was read and no line is left.
4. Amounts are the server's minor units in the bank's own currency, sign included. No figure is added up here.
5. Each action sends what the old screen sent, to the same function.
6. A window acts on the line it was opened from. When the button is pressed, match, skip and undo compare that line with
   the latest answer the page received. If it has moved, or is matched with another movement by then, nothing is sent and
   the window says so. While the statement cannot be read there is nothing to compare with: undo then sends nothing,
   because the server does not check which movement is undone, and match and skip leave the check to the server. So do
   the two refund windows, always. An upload goes to the bank that its window names, or nowhere.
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
- **The server's suggestion is not used, on purpose.** It names the nearest date, which is not proof that two movements
  are the same. The nearest one is first in the list, and a person chooses.
- **Candidates that look the same are numbered**, and the window says that nothing here tells them apart. The server
  sends no reference for them. Runs of spaces are compared as one space, because the browser shows them as one.
- **A column that a file does not have is not chosen.** This holds for the usual columns and for those chosen for the
  file before. Nothing is read or sent until the date, the description and the amount are all chosen. A guess could take
  a reference number for an amount.
- **The preview shows what was read, not the text of the cell**, for the first eight rows, with counts for all of them. A
  date such as 05/12/2026 is read month first, as before. The preview now says "12 May 2026", so a wrong reading is seen
  before it is saved.
- **An empty amount is still sent as 0**, as before, so that this change moves no figure. The window now counts such
  lines and says so, because a bank that keeps money in and money out in two columns leaves one of them empty.
- **An amount whose rounded whole units are not a safe integer** counts as unread and is not sent.
- **A repeated upload**: the server does not recognise a file it already has. The window counts the lines that are
  already here, and after a lost answer it says to look at the list first.
- **One step, not two**: each window shows what it will do above the one button that does it.

## Left out, and why

- **The bank's closing balance and the difference with ours**: the server does not keep the statement's balance.
- **Recording a bank fee from a line, and a search in our movements**: no such command or read.
- **Bringing a skipped line back**: the old screen did not offer it.
- **A check inside the server that an undo is for the match the window showed**: a change made in another session in the
  same instant is caught by the server for match, not for undo. That needs a server change.

## Five ways this could be wrong, and the test that catches each

1. A line is matched with a movement nobody chose: `MatchWindows.test.tsx`, "with several found, nothing is sent until
   one is chosen".
2. "None found" or "nothing is needed" while a read is pending or failed: `MatchPage.test.tsx`, "what was not
   looked for is not said to be missing", "nothing is said before the statement is read".
3. A line that moved meanwhile is matched, skipped or undone: `MatchWindows.test.tsx`, "a line that moved meanwhile is
   sent nothing", "a line that was undone and matched again with another movement is not undone from the old window",
   "nothing is undone, because the server does not check the movement".
4. An upload goes to another bank, or the same file twice without a word: `MatchWindows.test.tsx`, "an upload does not
   follow a change of bank", "lines that are already here are counted before uploading".
5. A line of the file is left out silently, or its amount changes: `statementFile.test.ts`, and `MatchWindows.test.tsx`,
   "an upload sends exact rows and says what it leaves out", "a new file keeps the chosen columns, and one it does not
   have is not guessed: it is chosen first".

## Sources

- React: Preserving and Resetting State; You Might Not Need an Effect. react.dev/learn
- Convex: `useQueries`, and errors in queries. docs.convex.dev/client/react
- WAI-ARIA Authoring Practices: dialog, radio group, disclosure. w3.org/WAI/ARIA/apg
- ECMAScript `Date` parsing, which reads other formats as each browser does. tc39.es/ecma262
