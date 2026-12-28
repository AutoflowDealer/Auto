/**
 * A synthetic dealership with a journal and manual entries, and its server. Test-only. It loads no component: a test
 * replaces convex/react with it, and a component would ask for convex/react while that is being made.
 */
import { vi } from "vitest";
import { ACCOUNTS as CHART, BANKS as BANK_LIST, pendingDraft, pendingReversal } from "../../__fixtures__/manualJournalScreenKit";
import { DEFAULT_ROLE_TEMPLATES } from "@/convex/utils/permissions";

/** Midnight UTC of a day of December 2026, as the books keep their days. */
export const december = (day: number) => Date.UTC(2026, 11, day);
export const NOW = Date.UTC(2026, 11, 24, 9);

type Args = Record<string, unknown>;
type Status = "LoadingFirstPage" | "CanLoadMore" | "LoadingMore" | "Exhausted";
export const ENTRIES = "accountingLedger:listJournalEntries";
export const ENTRY = "accountingLedger:getJournalEntry";
export const MOVES = "transactions:list";
export const PERIODS = "accountingPeriods:list";
export const ACCOUNTS = "chartOfAccounts:list";
export const BANKS = "bankAccounts:list";
export const DRAFTS = "financialAudit:listPendingManualJournals";
export const REVERSALS = "manualJournalReversal:listPendingManualJournalReversals";
export const ME = "users:getMe";
export const SETTINGS = "orgSettings:get";
export const ORG_CURRENCY = "manualJournalCurrency:getManualJournalOrgCurrency";

export const display = (more: Args = {}) => ({
  sourceFamily: "SALE", eventType: "SALE_COMPLETED", isReversal: false, note: null, transfer: null, reversalOf: null, reversedBy: null, ...more,
});
export const entry = (more: Args = {}) => ({
  _id: "je-sale", journalNumber: "JE-000210", accountingDate: december(22), memo: "Sale of a car", sourceType: "sales", sourceId: "raw-id",
  status: "POSTED", category: "SYSTEM", currency: "JOD", accountingEventId: "event-1", display: display(), ...more,
});
export const line = (more: Args = {}) => ({
  _id: "line-1", lineNumber: 1, accountId: "acc_cash", debitMinor: 316_854, creditMinor: 0, currency: "JOD", scale: 3, display: null, ...more,
});
export const opened = (of: ReturnType<typeof entry>, lines: unknown[]) => ({
  entry: of, event: null, display: of.display, lines,
  period: { _id: "p12", fiscalYear: 2026, periodNumber: 12, startDate: december(1), endDate: december(32) - 1 },
});
export const twoSides = () => [
  line(),
  line({ _id: "line-2", lineNumber: 2, accountId: "acc_sales", debitMinor: 0, creditMinor: 316_854 }),
];
export const manualEntry = () =>
  entry({
    _id: "je-manual", journalNumber: "JE-000198", accountingDate: december(18), memo: "Rent put in the right month", sourceType: "manualJournalDrafts",
    category: "MANUAL",
    display: display({ sourceFamily: "MANUAL_JOURNAL", eventType: "MANUAL_JOURNAL_POSTED", note: "Rent put in the right month" }),
  });
export const move = (more: Args = {}) => ({
  _id: "move-1", type: "IN", amount: 316.854, date: december(22), category: "COLLECTION_PAYMENT", description: "Walk-in receipt", ...more,
});
export const draft = (more: Args = {}) => pendingDraft({ accountingDate: december(20), ...more });
export const reversal = (more: Args = {}) => pendingReversal({ accountingDate: december(18), reversalDate: december(23), ...more });
/** A page of a list, and whether the server has more. */
export const pageOf = (results: unknown[], status: Status = "Exhausted") => ({ results, status, loadMore: server.loadMore });

const roleOf = (name: string) => [...DEFAULT_ROLE_TEMPLATES.find((role) => role.name === name)!.permissions] as string[];
export const ACCOUNTANT = [...roleOf("ACCOUNTANT"), "view:settings"];

export const server = {
  permissions: ACCOUNTANT,
  /** What each read answers: a value, an Error it fails with, undefined while it is read, or a function of what was asked. */
  answers: {} as Record<string, unknown>,
  asked: [] as { name: string; args: Args }[],
  sent: [] as { name: string; args: Args }[],
  loadMore: vi.fn<(count: number) => void>(),
  /** What a command does. It succeeds unless a test says otherwise. */
  command: vi.fn<(name: string) => Promise<unknown>>(),
};
export const askedFor = (name: string) => server.asked.filter((one) => one.name === name).map(({ args }) => args);

/** Convex hands back the same object until the answer changes, and so does this. */
const kept = new Map<string, unknown>();
export const forget = () => kept.clear();
function read(name: string, args: Args) {
  if (name === "memberships:getMyMembership") return { userId: "me", isSystemOwnerRole: false, permissions: server.permissions };
  if (name === SETTINGS && !server.permissions.includes("view:settings")) return null;
  server.asked.push({ name, args });
  if (!(name in server.answers)) return null;
  const known = server.answers[name];
  if (known instanceof Error) throw known;
  if (typeof known !== "function") return known;
  const key = name + JSON.stringify(args);
  if (!kept.has(key)) kept.set(key, known(args));
  return kept.get(key);
}

export async function convexReact() {
  const { getFunctionName } = await import("convex/server");
  return {
    useConvexAuth: () => ({ isAuthenticated: true, isLoading: false }),
    useConvex: () => ({ query: vi.fn() }),
    useQuery: (ref: never, args: Args | "skip" = {}) => (args === "skip" ? undefined : read(getFunctionName(ref), args)),
    useQueries: () => ({}),
    usePaginatedQuery: (ref: never, args: Args | "skip") =>
      (args === "skip" ? undefined : read(getFunctionName(ref), args)) ?? { results: [], status: "LoadingFirstPage", loadMore: server.loadMore },
    useMutation: (ref: never) => (args: Args) => {
      server.sent.push({ name: getFunctionName(ref), args });
      return server.command(getFunctionName(ref));
    },
    useAction: () => vi.fn(),
  };
}

/** A usual day: a sale and a manual entry in the journal, and one entry and one reversal that wait for "me". */
export function usualDay() {
  server.permissions = ACCOUNTANT;
  server.asked = [];
  server.sent = [];
  server.loadMore.mockReset();
  server.command.mockReset().mockResolvedValue("done");
  forget();
  server.answers = {
    "organizations:listMine": [{ _id: "org-a", name: "Sample Dealer", role: "ACCOUNTANT" }],
    [ME]: { _id: "me", name: "Sample" },
    "directMessages:listConversations": [],
    "directMessages:getUnreadCount": 0,
    "notifications:unreadCount": 0,
    "approvalFeed:waitingCount": { count: 2, more: false, unread: false },
    "approvals:countPending": 2,
    // The symbol as it is stored by default, which is no currency code.
    [SETTINGS]: { currency: "JOD", currencySymbol: "د.أ", timezone: "Asia/Amman" },
    [ORG_CURRENCY]: "JOD",
    [ACCOUNTS]: CHART,
    [BANKS]: BANK_LIST,
    [PERIODS]: [opened(entry(), []).period],
    [ENTRIES]: pageOf([entry(), manualEntry()]),
    [ENTRY]: ({ journalEntryId }: Args) => opened(journalEntryId === "je-manual" ? manualEntry() : entry(), twoSides()),
    [MOVES]: pageOf([move(), move({ _id: "move-2", type: "OUT", amount: 45, category: "EXPENSE", description: "Fuel" })]),
    [DRAFTS]: [draft()],
    [REVERSALS]: [reversal()],
  };
}
