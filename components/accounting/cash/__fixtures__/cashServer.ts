/**
 * A synthetic dealership with a cash box and banks, and its server. Test-only. It loads no component: a test replaces
 * convex/react with it, and a component would ask for convex/react while that is being made.
 */
import { vi } from "vitest";
import type { Id } from "@/convex/_generated/dataModel";
import { DEFAULT_ROLE_TEMPLATES } from "@/convex/utils/permissions";
import type { Movement, Session } from "../../drawer/useDrawerReads";
import type { Account, BookBalance, Offer, Opening, Transfer } from "../useCashReads";

/** Noon in Amman on 24 December 2026. */
export const NOW = Date.UTC(2026, 11, 24, 9);
/** Midnight UTC of a day of December 2026, as calendar days are kept. */
export const december = (day: number) => Date.UTC(2026, 11, day);

export const MAIN = "bank-main" as Id<"bankAccounts">;
export const SECOND = "bank-second" as Id<"bankAccounts">;
export const book = (more: Partial<BookBalance> = {}): BookBalance => ({
  bankAccountId: MAIN, name: "Main account", currency: "JOD", asOf: NOW, status: "OK", balanceMinor: 6_120_500, unmatchedMinor: 0,
  unattributedLineCount: 0, isDeleted: false, ...more,
}) as BookBalance;
export const account = (more: Partial<Account> = {}): Account => ({
  _id: MAIN, _creationTime: NOW, orgId: "org-a", name: "Main account", bankName: "Sample Bank", accountNumber: "0099-12", iban: "JO00SAMPLE",
  currency: "JOD", openingBalanceMinor: 4_000_000, openingBalanceDate: december(1), isActive: true, isReconciliationTarget: true, ...more,
}) as Account;
export const liquidity = (cash: number, banks: number, currency = "JOD") => ({
  cash: [{ currency, balanceMinor: cash }],
  banks: [],
  bankTotals: [{ currency, balanceMinor: banks }],
  cashAndBankTotals: [{ currency, balanceMinor: cash + banks }],
});
export const transfer = (more: Partial<Transfer> = {}): Transfer => ({
  eventId: "move-1" as Transfer["eventId"], currency: "JOD", accountingDate: december(20) + 9 * 3_600_000, amountMinor: 1_500_000, reference: "Slip 88",
  fromBankName: null, toBankName: "Main account", reversed: false, ...more,
});
export const offer = (more: Partial<Offer> = {}): Offer => ({
  bankAccountId: SECOND, name: "Savings", currency: "JOD", amountMinor: 250_000, openingBalanceDate: december(5), canPostLateOpening: true, ...more,
}) as Offer;
/** An hour of 24 December in Amman, which is three hours ahead of UTC. */
export const at = (hour: number, minute = 0) => Date.UTC(2026, 11, 24, hour - 3, minute);
/** The person looking is "me"; someone else opened and counted. */
export const session = (more: Partial<Session> | { closedBy?: string } = {}): Session => ({
  _id: "box-1", _creationTime: at(9), orgId: "org-a", openingFloatMinor: 200_000, currency: "JOD", openedBy: "someone", openedAt: at(9),
  status: "OPEN", ...more,
}) as Session;
/** Counted ten dinars short of 819.000. */
export const countedBox = (more: Partial<Session> | { closedBy?: string } = {}) =>
  session({ status: "CLOSED", closingCountMinor: 809_000, varianceMinor: -10_000, closedBy: "someone" as Id<"users">, closedAt: at(11, 30), ...more });
export const move = (type: Movement["type"], amountMinor: number, more: Partial<Movement> = {}): Movement => ({
  _id: `${type}-${amountMinor}`, _creationTime: at(10), orgId: "org-a", sessionId: "box-1", type, amountMinor, occurredAt: at(10), actorId: "someone",
  idempotencyKey: `${type}-${amountMinor}`, ...more,
}) as Movement;
export const NO_OPENING = { status: "NO_OPENING" } as Opening;

const roleOf = (name: string) => [...DEFAULT_ROLE_TEMPLATES.find((role) => role.name === name)!.permissions] as string[];
/** The accountant as a dealership gets the role: the settings, with the currency and the time zone, are not theirs to read. */
export const BOOKKEEPER = roleOf("ACCOUNTANT");
/** One who was also given the settings. */
export const ACCOUNTANT = [...BOOKKEEPER, "view:settings"];
export const LOOKS_ONLY = ACCOUNTANT.filter((permission) => !/^(manage|confirm|approve):/.test(permission));
/** Approves a count, and records no money. */
export const APPROVER = [...LOOKS_ONLY, "approve:requests"];

type Args = Record<string, unknown>;
export const BOOKS = "bankAccounts:listBookBalances";
export const ACCOUNTS = "bankAccounts:list";
export const MONEY = "dashboardLiquidity:liquidity";
export const OPENING = "bankAccounts:openingReconciliation";
export const OFFERS = "bankAccounts:lateOpeningOffers";
export const BOXES = "cashDrawer:list";
export const MOVES = "cashDrawer:listMovements";
export const DEPOSIT_BANKS = "cashDrawer:listDepositBankOptions";
export const TRANSFERS = "bankTransfers:recent";
/** The dealership's currency, for someone who may not read the settings. */
export const OWN_CURRENCY = "manualJournalCurrency:getManualJournalOrgCurrency";
export const server = {
  permissions: ACCOUNTANT,
  /** What each read answers: a value, an Error it fails with, undefined while it is read, or a function of what was asked. */
  answers: {} as Record<string, unknown>,
  /** Every read that was asked for, with what it was asked. */
  asked: [] as { name: string; args: Args }[],
  sent: [] as { name: string; args: Args }[],
  /** What a command does. It succeeds unless a test says otherwise. */
  command: vi.fn<(name: string) => Promise<unknown>>(),
};
/** Convex hands back the same object until the answer changes, and so does this. */
const kept = new Map<string, unknown>();
/** Lets the reads that are functions answer again. */
export const forget = () => kept.clear();
function answer(name: string, args: Args) {
  server.asked.push({ name, args });
  const known = server.answers[name];
  if (typeof known !== "function") return known;
  const key = name + JSON.stringify(args);
  if (!kept.has(key)) kept.set(key, known(args));
  return kept.get(key);
}
function orThrow(value: unknown) {
  if (value instanceof Error) throw value;
  return value;
}

/** The symbol is stored as it is by default, so that an amount which takes it for a currency code loses its decimals here too. */
export const SETTINGS = { currency: "JOD", currencySymbol: "د.أ", timezone: "Asia/Amman" };
export async function convexReact() {
  const { getFunctionName } = await import("convex/server");
  const shell: Record<string, unknown> = {
    "organizations:listMine": [{ _id: "org-a", name: "Sample Dealer", role: "OWNER" }],
    "users:getMe": { _id: "me", name: "Sample" },
    "directMessages:listConversations": [],
    "directMessages:getUnreadCount": 2,
    "notifications:unreadCount": 2,
    "approvalFeed:waitingCount": { count: 3, more: false, unread: false },
    "approvals:countPending": 3,
  };
  const read = (ref: never, args: Args) => {
    const name = getFunctionName(ref);
    if (name === "memberships:getMyMembership") return { userId: "me", isSystemOwnerRole: false, permissions: server.permissions };
    if (name === "orgSettings:get") return server.permissions.includes("view:settings") ? SETTINGS : null;
    return name in server.answers ? answer(name, args) : (shell[name] ?? null);
  };
  return {
    useConvexAuth: () => ({ isAuthenticated: true, isLoading: false }),
    useConvex: () => ({ query: vi.fn() }),
    useQuery: (ref: never, args: Args | "skip") => (args === "skip" ? undefined : orThrow(read(ref, args))),
    useQueries: (asked: Record<string, { query: never; args: Args }>) =>
      Object.fromEntries(Object.entries(asked).map(([key, { query, args }]) => [key, read(query, args)])),
    usePaginatedQuery: () => ({ results: [], status: "Exhausted", loadMore: vi.fn() }),
    useMutation: (ref: never) => (args: Args) => {
      server.sent.push({ name: getFunctionName(ref), args });
      return server.command(getFunctionName(ref));
    },
    useAction: () => vi.fn(),
  };
}

/** A usual day: more in the bank than in the box, and one transfer between them. */
export function usualDay() {
  server.permissions = ACCOUNTANT;
  server.asked = [];
  server.sent = [];
  server.command.mockReset().mockResolvedValue("done");
  forget();
  server.answers = {
    [BOOKS]: [book()],
    [ACCOUNTS]: [account()],
    [MONEY]: liquidity(2_380_000, 6_120_500),
    [OPENING]: NO_OPENING,
    [OFFERS]: [],
    [BOXES]: [],
    [MOVES]: [],
    [DEPOSIT_BANKS]: { banks: [{ _id: MAIN, name: "Main account", currency: "JOD" }], truncated: false },
    [TRANSFERS]: { transfers: [transfer()], nextCursor: null },
    [OWN_CURRENCY]: "JOD",
  };
}
export const askedFor = (name: string) => server.asked.filter((one) => one.name === name).map(({ args }) => args);
export const sentTo = (name: string) => server.sent.filter((one) => one.name === name).map(({ args }) => args);
