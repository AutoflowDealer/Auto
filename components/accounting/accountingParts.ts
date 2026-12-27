/**
 * The pages inside accounting, each at `/accounting/<part>`, grouped as the front page shows them. The name of a
 * part is part of its address: it is in people's links once shipped. Its words are `Books_<part>` and
 * `Books_<part>_hint` in lib/i18n/domains/accountingFront.ts, and its screen is in AccountingPart.tsx.
 */
export const ACCOUNTING_GROUPS = {
  daily: ["dues", "finance-dues", "cheques", "cash", "drawer"],
  month: ["close", "prepaid"],
  books: ["statements", "journal", "manual", "assets", "partners"],
  setup: ["setup"],
} as const;

/** Reached from the page of cash and banks, and not from the front page. Their words are in accountingCash.ts. */
export const CASH_PARTS = ["match"] as const;

export type AccountingGroup = keyof typeof ACCOUNTING_GROUPS;
export type AccountingPart = (typeof ACCOUNTING_GROUPS)[AccountingGroup][number] | (typeof CASH_PARTS)[number];

const PARTS: readonly string[] = [...Object.values(ACCOUNTING_GROUPS).flat(), ...CASH_PARTS];

export const isAccountingPart = (value: string): value is AccountingPart => PARTS.includes(value);

/** What `/accounting?section=<name>` opened before each page had an address (SCRUM-1207). `overview` is the front page. */
const OLD_SECTIONS: ReadonlyMap<unknown, AccountingPart> = new Map([
  ["receivables", "dues"],
  ["cash", "cash"],
  ["journal", "journal"],
  ["reconcile", "close"],
  ["statements", "statements"],
  ["assets", "assets"],
  ["settings", "setup"],
]);

/** The page that now holds an old section, or undefined for the front page. */
export const partOfOldSection = (section: string | string[] | undefined) => OLD_SECTIONS.get(section);

export const accountingHref = (orgId: string, part?: AccountingPart) => `/${orgId}/accounting${part ? `/${part}` : ""}`;
