/**
 * The pages of cash and banks and of the cash count inside the real side bar and top bar, in both languages and every
 * state (SCRUM-1207). The answers are synthetic. With CASH_VISUAL_FIXTURE_DIR set, each page is also written out for a picture.
 */
import { cleanup, fireEvent } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { capture, drawInBars, saidByPage } from "./__fixtures__/bars";
import {
  account, ACCOUNTANT, ACCOUNTS, APPROVER, at, book, BOOKKEEPER, BOOKS, BOXES, countedBox, december, DEPOSIT_BANKS, liquidity, LOOKS_ONLY, MONEY, move, MOVES, NOW, offer,
  OFFERS, OPENING, OWN_CURRENCY, SECOND, server, session, transfer, TRANSFERS, usualDay,
} from "./__fixtures__/cashServer";

const state = vi.hoisted(() => ({ locale: "en" as "en" | "ar", part: "cash" }));
vi.mock("convex/react", async () => (await import("./__fixtures__/cashServer")).convexReact());
vi.mock("next/navigation", () => ({
  useParams: () => ({ orgId: "org-a" }),
  usePathname: () => `/org-a/accounting/${state.part}`,
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  redirect: vi.fn(),
  notFound: vi.fn(),
}));
vi.mock("@clerk/nextjs", () => ({
  UserButton: () => <span className="size-9 rounded-full bg-(--show-idle)" />,
  useUser: () => ({ user: null, isLoaded: true }),
  useClerk: () => ({ signOut: vi.fn() }),
  useAuth: () => ({ isSignedIn: true, isLoaded: true }),
}));

/** Stored words are in the dealership's own language: the sample's follow the page's, so a text left untranslated shows. */
const say = (en: string, ar: string) => (state.locale === "ar" ? ar : en);
const main = () => say("Main account", "الحساب الرئيسي");
const savings = () => say("Savings", "حساب التوفير");
const latin = { accountNumber: "0099-12", iban: undefined, currency: "JOD" };
const bank = () => say("Sample Bank", "بنك النموذج");
const DAY = 86_400_000;

function sample() {
  usualDay();
  server.answers[BOOKS] = [book({ name: main() }), book({ bankAccountId: SECOND, name: savings(), balanceMinor: 950_250 })];
  server.answers[ACCOUNTS] = [
    account({ ...latin, name: main(), bankName: bank() }),
    account({ ...latin, _id: SECOND, name: savings(), bankName: bank(), isReconciliationTarget: false }),
  ];
  server.answers[MONEY] = liquidity(2_380_000, 7_070_750);
  server.answers[BOXES] = [session()];
  server.answers[TRANSFERS] = {
    transfers: [
      transfer({ toBankName: main(), reference: "88-1204" }),
      transfer({ eventId: "move-2" as never, fromBankName: main(), toBankName: savings(), amountMinor: 700_500, reference: "", accountingDate: december(14) }),
      transfer({ eventId: "move-3" as never, fromBankName: savings(), toBankName: null, amountMinor: 45_000, reference: "", accountingDate: december(9), reversed: true }),
    ],
    nextCursor: "more",
  };
  server.answers[DEPOSIT_BANKS] = { banks: [{ _id: "bank-main", name: main(), currency: "JOD" }], truncated: false };
  server.answers[MOVES] = [
    move("HANDOVER", 300_000, { occurredAt: at(9, 40), notes: say("From the sales desk", "من مكتب المبيعات") }),
    move("SALE", 348_000, { occurredAt: at(10, 15) }),
    move("PAYOUT", 29_000, { occurredAt: at(10, 50), notes: say("Coffee and water for guests", "قهوة ومي للضيوف") }),
  ];
}
const firstDay = () => ({
  status: "OK", currency: "JOD", asOfDate: null, controlOpeningMinor: 4_000_000, bankLinesTotalMinor: 4_000_000, unattributedOpeningMinor: 12_000,
  banks: [
    { bankAccountId: "a", name: main(), currency: "JOD", openingLineMinor: 4_000_000, referenceOpeningMinor: 4_000_001, differenceMinor: 1 },
    { bankAccountId: "b", name: savings(), currency: "JOD", openingLineMinor: null, referenceOpeningMinor: 250_000, differenceMinor: null },
  ],
  unexplainedOpeningDifference: {
    label: { en: "Unexplained opening-balance reconciliation difference", ar: "فرق أرصدة افتتاحية غير مفسر قيد المطابقة" },
    currencies: [{ currency: "JOD", differenceMinor: 1, absoluteDifferenceMinor: 1 }],
  },
});
const earlier = () =>
  [[1, -2_000], [2, 0], [3, 5_500], [4, 0]].map(([days, varianceMinor]) =>
    countedBox({ _id: `day-${days}`, status: "APPROVED", openedAt: at(9) - days * DAY, closedAt: at(18) - days * DAY, closingCountMinor: 640_000 + days * 1_250, varianceMinor } as never));

/** Opens closed rows by where they stand, whatever the language. */
const open = (...places: string[]) => {
  for (const place of places) {
    const row = document.querySelector<HTMLDetailsElement>(place)!;
    row.open = true;
    fireEvent(row, new Event("toggle"));
  }
};
const press = (place: string) => fireEvent.click(document.querySelector(place)!);
const write = (place: string, value: string) => fireEvent.change(document.querySelector(place)!, { target: { value } });
const FIRST_ROW = "main details";
const TOP_BUTTON = 'section:has(> #drawer-status) button, section:has(#drawer-status) button';

type Look = Readonly<{ set?: () => void; then?: () => void }>;
const CASH: Record<string, Look> = {
  main: {},
  opened: { then: () => open(FIRST_ROW) },
  owner: { set: () => { server.answers[OFFERS] = [offer({ name: savings() })]; server.answers[OPENING] = firstDay(); }, then: () => open("main details:last-of-type") },
  blocked: { set: () => { server.answers[OFFERS] = [offer({ name: savings(), canPostLateOpening: false, blockedReason: "LATE_OPENING_PERIOD_CLOSED" } as never)]; } },
  part: { set: () => { server.answers[BOOKS] = [book({ name: main() }), book({ bankAccountId: SECOND, name: savings(), balanceMinor: null, status: "BALANCE_HISTORY_INCOMPLETE" } as never)]; } },
  failed: { set: () => { for (const read of [BOOKS, MONEY, TRANSFERS, OPENING]) server.answers[read] = new Error("synthetic"); } },
  loading: { set: () => { for (const read of [BOOKS, ACCOUNTS, MONEY, TRANSFERS, OPENING, OFFERS, BOXES]) server.answers[read] = undefined; } },
  empty: { set: () => { Object.assign(server.answers, { [BOOKS]: [], [ACCOUNTS]: [], [MONEY]: liquidity(0, 0), [BOXES]: [], [TRANSFERS]: { transfers: [], nextCursor: null } }); } },
  view: { set: () => { server.permissions = LOOKS_ONLY; } },
  add: { then: () => press('main button[aria-haspopup="dialog"]') },
};
const DRAWER: Record<string, Look> = {
  none: { set: () => { server.answers[BOXES] = earlier(); } },
  first: { set: () => { server.answers[BOXES] = []; } },
  open: { set: () => { server.answers[BOXES] = [session(), ...earlier()]; } },
  counting: { set: () => { server.answers[BOXES] = [session({ status: "COUNTING" })]; } },
  short: { set: () => { server.permissions = APPROVER; server.answers[BOXES] = [countedBox(), ...earlier()]; } },
  right: { set: () => { server.permissions = APPROVER; server.answers[BOXES] = [countedBox({ closingCountMinor: 819_000, varianceMinor: 0 })]; } },
  mine: { set: () => { server.answers[BOXES] = [countedBox({ closedBy: "me" }), ...earlier()]; } },
  done: { set: () => { server.answers[BOXES] = [countedBox({ status: "APPROVED" }), ...earlier()]; } },
  others: {
    set: () => { server.answers[BOXES] = [session(), countedBox({ _id: "late", openedAt: at(9) - DAY, closedAt: at(18) - DAY } as never), ...earlier().slice(1)]; },
    then: () => open('[aria-labelledby="drawer-others"] details'),
  },
  capped: { set: () => { server.answers[BOXES] = Array.from({ length: 200 }, (_, day) => ({ ...earlier()[day % 4]!, _id: `day-${day}` })); } },
  undated: { set: () => { server.permissions = BOOKKEEPER; server.answers[BOXES] = earlier(); } },
  "window-no-currency": { set: () => { server.permissions = BOOKKEEPER; server.answers[BOXES] = []; server.answers[OWN_CURRENCY] = new Error("synthetic"); }, then: () => press(TOP_BUTTON) },
  moves: { then: () => open(FIRST_ROW) },
  failed: { set: () => { server.answers[BOXES] = new Error("synthetic"); } },
  loading: { set: () => { server.answers[BOXES] = undefined; } },
  "moves-failed": { set: () => { server.answers[MOVES] = new Error("synthetic"); }, then: () => open(FIRST_ROW) },
  view: { set: () => { server.permissions = LOOKS_ONLY; } },
  "window-open": { set: () => { server.answers[BOXES] = []; }, then: () => { press(TOP_BUTTON); write('[role="dialog"] input', "200"); } },
  "window-write": { set: () => { server.answers[BOXES] = [session({ status: "COUNTING" })]; }, then: () => { press(TOP_BUTTON); write('[role="dialog"] input', "809"); } },
  "window-move": { then: () => fireEvent.click(document.querySelectorAll(TOP_BUTTON)[1]) },
  "window-approve": { set: () => { server.permissions = APPROVER; server.answers[BOXES] = [countedBox()]; }, then: () => press(TOP_BUTTON) },
};
const LOOKS: Record<string, Record<string, Look>> = { cash: CASH, drawer: DRAWER };

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.hasPointerCapture ??= () => false;
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.stubGlobal("localStorage", { getItem: (key: string) => (key === "autoflow-locale" ? state.locale : null), setItem: vi.fn() });
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const CASES = (["en", "ar"] as const).flatMap((locale) =>
  Object.entries(LOOKS).flatMap(([part, looks]) => Object.keys(looks).map((name) => [locale, part, name] as const)));

test.each(CASES)("%s %s %s is whole: every text exists, in its own language", async (locale, part, name) => {
  Object.assign(state, { locale, part });
  sample();
  server.permissions = ACCOUNTANT;
  LOOKS[part][name].set?.();
  await drawInBars(part);
  LOOKS[part][name].then?.();
  capture(`${part}-${name}-${locale}`);
  const said = saidByPage();
  // A missing text shows its key, and a place that was not filled shows its braces.
  expect(said).not.toMatch(/CashPage|Box[A-Z]|Books_|BooksL|WorkRetry|CashDrawer|OpeningBank|ServerError|[{}[\]]|undefined|NaN/);
  if (locale === "ar") expect(said.replace(/JOD|IBAN/g, "")).not.toMatch(/[A-Za-z]/);
  else expect(said).not.toMatch(/[\u0621-\u064a]/);
});
