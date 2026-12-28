# SCRUM-1207: the pages of cash and banks, and of the cash drawer count

Status: accepted, 2026-12-28. Screens only: no server function, schema or permission changes.
Risk: HIGH, because both pages show balances and start commands that move money.

## Problem

`/accounting/cash` was a table of bank records over four panels. It never said how much money there is, where it is, or
what is needed next. The drawer count was one tab of the collections screen, with its stored states and types in English
capitals, and the four steps of one day (open, count, record, approve) as a row of equal buttons.

## Invariants

1. A balance is the server's own figure, in the bank's own currency, in minor units. The page never makes one up.
2. A figure for everything (box and banks) is the server's `cashAndBankTotals`. Where the server gives none, the page
   says which place is missing. It adds only verified balances of one currency, as whole minor units, and names what the
   sum leaves out. Two currencies are never added or compared.
3. A place that is loading, failed or unproved is said in words. It is never zero, never "none", never in a total.
4. Each action sends what the old screen sent, to the same function, with the same retry identity after a lost answer.
5. Whoever counted a drawer is not offered its approval. The server refuses it as well (four eyes).
6. The expected cash and the difference are said only once the server has worked them out, after the count.
7. A dialog acts on the row it was opened from. The state is read again when its button is pressed. If it has moved,
   nothing is sent and the window says so.

## Who sees what

| Person | Sees |
|---|---|
| `view:finance` | Balances, bank details, transfers, first-day balances, drawer sessions and movements |
| The above and `manage:finance` | Add a bank, move money, undo a transfer, choose the matched account, stop an account, open, count, add or take cash |
| The above and `approve:requests` (without `manage:finance` too) | Approve a counted drawer, unless they counted it |
| Whom the server offers a late opening balance | That panel, and its button when the server says it can be recorded |

The server decides every action again. The page only leaves out buttons that cannot apply.

## Decisions

- **The top sentence has five forms**: the total and where most of it is (one currency), each currency on its own (more
  than one), the sum without the place that could not be checked, only the banks when the server gives this person no
  figure for the box, and "could not check". The prototype said "at least" for the third. A bank with an unproved history
  may be overdrawn, so "at least" would be a claim. The page says "without" and names it.
- **Bars** compare places of one currency only, and only balances above zero.
- **A bank added after the opening entry** says that its balance starts to count after the late opening is recorded.
- **The drawer page follows one session**: the open or counting one, else the oldest one waiting for approval, else a
  new one. Any other unfinished session keeps its own line and its own next step, so none is hidden by a newer one.
- **`HANDOVER` adds cash to the drawer** on the server. The window says "cash handed in", and its summary says it adds.
- **One step, not two**: as soon as the amount is valid, the window says in one sentence what will be recorded, above
  the one button that records it. A second screen would repeat the same sentence.
- **The box and the banks are read at one time.** `listBookBalances` reads at the server's present time, so `liquidity`
  is asked without a time of the page's own. With two times, cash paid into the bank would stand in both places.
- **A bank keeps its row and its controls when its balance does not come.** The rows come from the balances and from
  the bank records together, and a balance that is missing is said in words.
- **The server sends the latest 200 boxes.** When 200 came, an older one may still be open. The page then says neither
  "done for today" nor that no box is open.
- **Movements are asked for after a press**, as before, because the server sends all of a box's movements at once.
- **`view:settings` is not part of the accountant's role**, and the server then answers `null` for the settings. The page
  does not take that for a known time zone or currency. It says no "today", and writes hours in the zone of the person's
  own device, as the drawer did before. The currency of a new box and of a new bank then comes from
  `getManualJournalOrgCurrency`, which needs `view:finance` only and reads the same row, with the same default, as
  `cashDrawer.open` does. While that is read, or when it fails, the page says so and does not fill one in: a box is not
  opened, and a bank is added only once the person wrote its currency.
- **Matching gets an address of its own**, `/accounting/match`, reached from the cash page. In this change it holds the
  screen that was there. Its redesign is the next change, so that each stays small enough to review.

## What moves where

The list of every old control is kept with the change: bank screen and drawer. In short: `BankAccountsTab` becomes
`cash/`, the drawer panel leaves `CollectionsTab` for `drawer/`, and `ReconciliationPanel` moves behind its own address.
`#bank-transfers` keeps working, because the dashboard links to it.

## Left out, and why

- **The box figure for someone who may see finance but not the dashboard's liquidity**: the server answers `null`.
- **The last statement date and the bank's own closing balance**: the server does not keep them.
- **"Send back to count again" and a note on a count**: no such command or field.
- **Who recorded a transfer, and how many there are in all**: not in what the server sends.

## Raised in review, and decided

- **The currency of the newest box can be out of date, and an accountant could not open the very first box.** Both fixed:
  the currency is the dealership's own, from the settings or from the read above. No box is a source for a new one.
- **The currency can change between writing an amount and sending it.** Fixed in both windows: an amount belongs to the
  currency that was shown when somebody began to write it. After a change the first press sends nothing and says so; the
  next one sends the amount in the new currency. A bank's currency that somebody wrote is left alone.
- **The currency can also change between sending and the server's write.** Fixed with the server
  (`2026-12-28-scrum1298-drawer-currency-as-written.md`): the window sends the currency that was shown as
  `expectedCurrency`, and the server refuses the amount when it would be stored in another one. The window keeps what was
  written and says why: `DrawerWindows.test.tsx`, "an amount the server refuses, because the currency changed on the way,
  stays in the window with the reason". A bank does not have this gap, because its currency is sent with its balance.
- **A time was written in Amman's zone without saying so** when the settings cannot be read. Fixed: the device's zone.
- **The statement upload rounds extra decimals, and a box's movements are read without a limit.** Declined here: both are
  as before.

## Five ways this could be wrong, and the test that catches each

1. An unproved or failed balance shown as zero or inside a total: `CashPage.test.tsx`, "a bank whose history is not
   complete is said in words, and the sum names it", "a read that failed is not a zero".
2. Two currencies added: "two currencies are said one by one and never added".
3. A repeated press or a lost answer records twice: `CashWindows.test.tsx`, "a lost answer keeps its key" (transfer,
   undo, late opening); `DrawerWindows.test.tsx`, "a movement sent again keeps its key".
4. The person who counted is offered the approval: `DrawerPage.test.tsx`, "whoever counted is told someone else approves".
5. A window acts on a state that has moved: `DrawerWindows.test.tsx`, "a drawer counted by someone else meanwhile is
   sent nothing"; `CashWindows.test.tsx`, "a transfer undone meanwhile is sent nothing".

The reads that the first review found wrong (two times, missing rows, a capped list, an unknown zone or currency) are in
`CashPageReads.test.tsx` and `DrawerPageReads.test.tsx`.

## Sources

- React: You Might Not Need an Effect; Preserving and Resetting State (keys on windows). react.dev/learn
- Next.js: Lazy Loading (literal `dynamic` options). nextjs.org/docs/app/guides/lazy-loading
- Convex: `useQueries` for a changing set of reads, and errors in queries. docs.convex.dev/client/react
- WAI-ARIA Authoring Practices: dialog, disclosure and `aria-current` step. w3.org/WAI/ARIA/apg
- ISO 4217 minor units, as `lib/moneyDisplay.ts` applies them.
