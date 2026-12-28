/**
 * The journal and the manual entries inside the real side bar and top bar, in both languages and every state
 * (SCRUM-1207). The answers are synthetic. With BOOKS_VISUAL_FIXTURE_DIR set, each page is also written out for a picture.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import AccountingPartPage from "@/app/(dashboard)/[orgId]/accounting/[part]/page";
import { Sidebar } from "@/components/layout/Sidebar";
import { TopNav } from "@/components/layout/TopNav";
import { MessengerProvider } from "@/components/messages/MessengerContext";
import { LanguageProvider } from "@/components/providers/LanguageProvider";
import { OrgProvider } from "@/components/providers/OrgProvider";
import { installPointerStubs } from "../__fixtures__/manualJournalScreenKit";
import {
  ACCOUNTS, BANKS, december, display, draft, DRAFTS, ENTRIES, ENTRY, entry, line, manualEntry, MOVES, move, NOW, opened, pageOf, PERIODS, reversal,
  REVERSALS, server, twoSides, usualDay,
} from "./__fixtures__/booksServer";
import { openEntry, press, type } from "./__fixtures__/openBooks";

const state = vi.hoisted(() => ({ locale: "en" as "en" | "ar", part: "journal" }));
vi.mock("convex/react", async () => (await import("./__fixtures__/booksServer")).convexReact());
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
const rent = () => say("November's rent went on the wrong account", "إيجار شهر 11 انسجّل على حساب غلط");
const bank = () => say("Sample Bank", "بنك النموذج");
const numbered = (number: string, day: number, more: Record<string, unknown>) =>
  entry({ _id: number, journalNumber: `000${number}`, accountingDate: december(day), memo: rent(), ...more });
const written = (more: Record<string, unknown> = {}) => ({
  ...manualEntry(), journalNumber: "000198", memo: rent(),
  display: display({ sourceFamily: "MANUAL_JOURNAL", eventType: "MANUAL_JOURNAL_POSTED", note: rent() }), ...more,
});
const reversed = { journalEntryId: "je-back", journalNumber: "000205" };

function sample() {
  usualDay();
  server.permissions = [...server.permissions];
  server.answers[ACCOUNTS] = [
    { _id: "acc_cash", name: "Cash on hand", nameAr: "الصندوق", code: "1100", allowManualPosting: true, active: true },
    { _id: "acc_bank", name: "Bank accounts", nameAr: "حسابات البنوك", code: "1110", allowManualPosting: true, systemKey: "BANK_ACCOUNT", active: true },
    { _id: "acc_sales", name: "Vehicle sales", nameAr: "مبيعات السيارات", code: "4000", allowManualPosting: false, active: true },
    { _id: "acc_rent", name: "Showroom rent", nameAr: "إيجار المعرض", code: "6100", allowManualPosting: true, active: true },
  ];
  server.answers[BANKS] = [{ _id: "bank_jod", name: bank(), bankName: bank(), currency: "JOD", isActive: true }];
  server.answers[ENTRIES] = pageOf([
    entry({ journalNumber: "000210" }),
    numbered("209", 22, { display: display({ sourceFamily: "COLLECTION", eventType: "COLLECTION_PAYMENT" }) }),
    numbered("207", 21, { display: display({
      sourceFamily: "TREASURY_TRANSFER", eventType: "TREASURY_TRANSFER",
      transfer: { from: { kind: "CASH" }, to: { kind: "BANK", bankName: bank() } },
    }) }),
    numbered("203", 21, { status: "REVERSED", display: display({ sourceFamily: "EXPENSE", eventType: "EXPENSE_POSTED", reversedBy: reversed }) }),
    written(),
  ], "CanLoadMore");
  server.answers[ENTRY] = ({ journalEntryId }: Record<string, unknown>) =>
    journalEntryId === "je-manual"
      ? opened(written() as never, [line({ accountId: "acc_rent" }), line({ _id: "line-2", accountId: "acc_bank", debitMinor: 0, creditMinor: 316_854, bankAccountId: "bank_jod", display: { bankName: bank(), transferLeg: null, description: null, isReversalLine: false } })])
      : opened(entry({ journalNumber: "000210", memo: say("Sale of a car", "بيع سيارة") }), twoSides());
  server.answers[PERIODS] = [opened(entry(), []).period];
  server.answers[MOVES] = pageOf([
    move({ description: say("Collection payment", "دفعة تحصيل") }),
    move({ _id: "move-2", type: "OUT", amount: 45, category: "EXPENSE", description: say("Showroom water and coffee", "مي وقهوة للمعرض") }),
    move({ _id: "move-3", amount: 12_500, date: december(20), category: "VEHICLE_SALE", description: "", vehicleLabel: say("Kia Sportage 2022", "كيا سبورتاج 2022"), customerName: say("Sample Buyer", "مشتري نموذج") }),
  ], "CanLoadMore");
  server.answers[DRAFTS] = [
    draft({
      memo: rent(), creatorName: say("Sample Accountant", "محاسب النموذج"),
      lines: [{ accountId: "acc_rent", debitMinor: 316_854, creditMinor: 0 }, { accountId: "acc_bank", bankAccountId: "bank_jod", debitMinor: 0, creditMinor: 316_854 }],
    }),
    draft({ _id: "draft_2", createdBy: "me", creatorName: say("Sample", "نموذج"), memo: say("Fuel was recorded twice", "البنزين انسجّل مرتين"), accountingDate: december(21) }),
  ];
  server.answers[REVERSALS] = [
    reversal({ journalNumber: "000198", journalMemo: rent(), reason: say("It was right the first time", "كان صح من أول مرة"), requesterName: say("Second Accountant", "محاسب ثاني") }),
  ];
}

const openLines = async (id: string) => {
  const row = openEntry(id);
  await waitFor(() => expect(row.querySelector('[role="table"], table')).toBeTruthy());
};
const secondList = () => fireEvent.click(document.querySelectorAll('main [role="group"] button')[1]);
const failed = () => new Error("synthetic");

type Look = Readonly<{ set?: () => void; then?: () => void | Promise<void> }>;
const JOURNAL: Record<string, Look> = {
  main: {},
  opened: { then: () => openLines("je-sale") },
  manual: { then: () => openLines("je-manual") },
  moves: { then: secondList },
  dates: { then: () => { secondList(); fireEvent.click(document.querySelector('main button[aria-pressed="false"]:not([role="group"] button)')!); } },
  loading: { set: () => { server.answers[ENTRIES] = undefined; } },
  empty: { set: () => { server.answers[ENTRIES] = pageOf([]); } },
  older: { set: () => { server.answers[ENTRIES] = pageOf([], "CanLoadMore"); } },
  failed: { set: () => { server.answers[ENTRIES] = failed(); server.answers[PERIODS] = failed(); } },
  "entry-failed": { set: () => { server.answers[ENTRY] = failed(); }, then: () => void openEntry("je-sale") },
  "no-cost": { set: () => { server.permissions = ["view:finance"]; } },
  ask: {
    then: async () => {
      await openLines("je-manual");
      press("request-manual-reversal-btn");
      press("submit-reversal-request-btn");
    },
  },
};
const MANUAL: Record<string, Look> = {
  main: {},
  own: { set: () => { server.answers[DRAFTS] = [draft({ createdBy: "me", creatorName: say("Sample", "نموذج"), memo: rent() })]; server.answers[REVERSALS] = []; } },
  blocked: {
    set: () => {
      server.answers[DRAFTS] = [
        draft({ memo: rent(), creatorName: say("Sample Accountant", "محاسب النموذج"), currency: undefined }),
        draft({ _id: "draft_2", memo: rent(), creatorName: say("Sample Accountant", "محاسب النموذج"), accountingDate: undefined }),
      ];
    },
  },
  none: { set: () => { server.answers[DRAFTS] = []; server.answers[REVERSALS] = []; } },
  loading: { set: () => { server.answers[DRAFTS] = undefined; server.answers[REVERSALS] = undefined; } },
  failed: { set: () => { server.answers[DRAFTS] = failed(); server.answers[REVERSALS] = failed(); } },
  "not-yours": { set: () => { server.permissions = ["view:finance"]; } },
  approve: { then: () => press("approve-draft-btn", screen.getAllByTestId("manual-journal-draft-card")[0]) },
  refuse: {
    then: () => {
      press("reject-draft-btn", screen.getAllByTestId("manual-journal-draft-card")[0]);
      press("decide-btn");
    },
  },
  reverse: { then: () => press("approve-reversal-btn") },
  write: { then: () => press("new-manual-journal-btn") },
};
const LOOKS: Record<string, Record<string, Look>> = { journal: JOURNAL, manual: MANUAL };

beforeAll(installPointerStubs);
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

/** Draws a page. The wrapper markup is that of app/(dashboard)/[orgId]/layout.tsx. */
async function drawInBars(part: string) {
  const address = await AccountingPartPage({ params: Promise.resolve({ orgId: "org-a", part }) });
  render(
    <LanguageProvider>
      <OrgProvider>
        <MessengerProvider>
          <div className="flex h-screen w-full overflow-hidden bg-slate-50 dark:bg-zinc-950/40">
            <Sidebar />
            <div className="flex flex-col flex-1 w-full overflow-hidden">
              <TopNav />
              <main className="flex-1 overflow-y-auto p-3 sm:p-4 md:p-6 lg:p-8 relative pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:pb-8">{address}</main>
            </div>
          </div>
        </MessengerProvider>
      </OrgProvider>
    </LanguageProvider>,
  );
  await waitFor(() => expect(document.querySelector("main h1")).toBeTruthy(), { timeout: 20_000 });
}
function capture(name: string) {
  const dir = process.env.BOOKS_VISUAL_FIXTURE_DIR;
  if (!dir) return;
  // What was typed lives in the field, not in the markup that is written out.
  for (const field of document.querySelectorAll("input")) field.setAttribute("value", field.value);
  mkdirSync(dir, { recursive: true });
  writeFileSync(resolve(dir, `${name}.html`), document.body.innerHTML);
}

const CASES = (["en", "ar"] as const).flatMap((locale) =>
  Object.entries(LOOKS).flatMap(([part, looks]) => Object.keys(looks).map((name) => [locale, part, name] as const)));

test.each(CASES)("%s %s %s is whole: every text exists, in its own language", async (locale, part, name) => {
  Object.assign(state, { locale, part });
  sample();
  LOOKS[part][name].set?.();
  await drawInBars(part);
  await LOOKS[part][name].then?.();
  capture(`${part}-${name}-${locale}`);
  const said = document.querySelector("main")!.textContent! + (document.querySelector('[role="dialog"]')?.textContent ?? "");
  // A missing text shows its key, and a place that was not filled shows its braces.
  expect(said).not.toMatch(/Jour[A-Z]|Man[A-Z]|ManualJournal|Journal[A-Z]|Books_|BooksB|WorkRetry|TransactionCategory|[{}[\]]|undefined|NaN/);
  // "2026-P12" is the number that the books give a month.
  if (locale === "ar") expect(said.replace(/JOD|\d{4}-P\d+/g, "")).not.toMatch(/[A-Za-z]/);
  else expect(said).not.toMatch(/[\u0621-\u064a]/);
});

test("the window that asks for a reversal keeps what was typed in view", async () => {
  Object.assign(state, { locale: "en", part: "journal" });
  sample();
  await drawInBars("journal");
  await JOURNAL.ask.then?.();
  type("reversal-date", "2026-12-23");
  expect(screen.getByTestId<HTMLInputElement>("reversal-date").value).toBe("2026-12-23");
});
