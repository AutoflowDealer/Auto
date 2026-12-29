/**
 * The words of the expenses screen before and after its new design (SCRUM-1207).
 *
 * The trusted browser runs take their scripts from main, and meet pull requests that still have the old screen as well
 * as the one that brings the new one, so they know both. Every name is matched whole: a screen that has neither name
 * fails where the control is looked for. The old names go once the new screen is on main.
 */
export const EXPENSE_SCREEN = {
  open: /^(Record Expense|Record an expense)$/,
  submit: /^(Record Expense|Record it)$/,
  recorded: /^(Expense recorded successfully!|The expense is recorded\.)$/,
  cancel: /^(Cancel|Go back)$/,
  save: /^(Save Changes|Save)$/,
  // A field's label can end in a mark or a hint, and carries the organization's currency.
  what: /^(Title \/ Description|What was it for\?)/,
  amount: /^(Amount|How much\?) \(/,
  search: /^Search (expenses\.\.\.|by name, car, kind or who was paid)$/,
  remove: /^(Delete Permanently|Delete it)$/,
  reverse: /^(Reverse & Delete|Undo it)$/,
} as const;

/** How the new screen words the server's "Expense not found.", the answer to undoing an expense that is already undone. */
export const EXPENSE_ALREADY_GONE = /^This expense was already deleted\.$/;

/**
 * The new screen compares an expense with the list again before it sends. When the expense moved, it sends nothing and
 * says one of these. They are claims of the screen: whoever reads them still has to see that nothing was sent.
 */
export const EXPENSE_WITHHELD = {
  changed: /^This expense changed after you opened it\. Nothing was sent\. Close this and open it again\.$/,
  gone: /^This expense is no longer in the list\. Nothing was sent\.$/,
} as const;
