/**
 * The page of money customers owe us inside the real side bar and top bar, in both languages and every state
 * (SCRUM-1207). The answers are synthetic. With DUES_VISUAL_FIXTURE_DIR set, each page is also written out for a picture.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ConvexError } from "convex/values";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import AccountingPartPage from "@/app/(dashboard)/[orgId]/accounting/[part]/page";
import { Sidebar } from "@/components/layout/Sidebar";
import { TopNav } from "@/components/layout/TopNav";
import { MessengerProvider } from "@/components/messages/MessengerContext";
import { LanguageProvider } from "@/components/providers/LanguageProvider";
import { OrgProvider } from "@/components/providers/OrgProvider";
import { commonAr, commonEn } from "@/lib/i18n/domains/common";
import {
  DEBTS, debtsOf, december, invoice, item, LOOKS_ONLY, NOW, person, RECORDED, recorded, server, totals, TOTALS, usualDay,
} from "./__fixtures__/duesServer";
import { now, told } from "./__fixtures__/openDues";

const state = vi.hoisted(() => ({ locale: "en" as "en" | "ar" }));
vi.mock("convex/react", async () => (await import("./__fixtures__/duesServer")).convexReact());
vi.mock("next/navigation", () => ({
  useParams: () => ({ orgId: "org-a" }),
  usePathname: () => "/org-a/accounting/dues",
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
const people = () => [
  person(say("Omar Khalil", "عمر خليل"), 3_100, 1_250),
  person(say("Rania Haddad", "رانية حداد"), 600, 600),
  person(say("Aida Nassar", "عايدة نصار"), 9_800),
  person(say("Hani Saleh and Sons Trading Company", "شركة هاني صالح وأولاده للتجارة"), 2_400),
];
const car = () => say("2021 Kia Sportage", "كيا سبورتاج 2021");
const debts = () => [
  item({ title: say("Instalment", "قسط السيارة"), vehicle: car() }),
  item({ receivableId: "b" as never, title: say("Instalment", "قسط السيارة"), dueDate: december(24), outstandingAmount: 850, late: false, installmentNumber: 4, vehicle: car() }),
  item({ receivableId: "c" as never, title: say("Registration fees paid for the customer", "رسوم ترخيص دفعناها عن العميل"), dueDate: Date.UTC(2027, 0, 9), outstandingAmount: 0.5, late: false, installmentNumber: undefined, totalInstallments: undefined, vehicle: null }),
  invoice({ title: "417" }),
];
const list = () => ({
  results: [
    recorded({ customerName: people()[0].name, title: say("Instalment 3 of 12", "قسط 3 من 12"), vehicleLabel: car() }),
    recorded({ _id: "row-paid", status: "PAID", outstandingAmount: 0, dueDate: december(1), customerName: people()[1].name, title: say("Down payment", "دفعة أولى"), vehicleLabel: undefined }),
    recorded({ _id: "row-late", status: "OVERDUE", outstandingAmount: 400, customerName: people()[3].name, title: say("Spare parts", "قطع غيار"), sourceType: "OTHER", vehicleLabel: undefined }),
    recorded({ _id: "row-sale", saleId: "sale-1", customerName: people()[2].name, title: say("Rest of the price", "باقي سعر السيارة"), sourceType: "OTHER", dueDate: december(30), originalAmount: 250, vehicleLabel: car() }),
  ],
  status: "CanLoadMore",
});
const useSample = () => {
  server.answers[TOTALS] = totals({ top: people() });
  server.answers[DEBTS] = () => debtsOf(debts());
  server.answers[RECORDED] = list();
  server.answers["collections:listReceivablesDueBetween"] = [{ ...list().results[0], dueDate: NOW }, { ...list().results[2], dueDate: december(12) }];
};
const crowd = () =>
  Array.from({ length: 50 }, (_, index) => person(`${say("Customer", "عميل")} ${index + 1}`, 9_000 - index * 120, index < 12 ? 2_400 - index * 150 : 0))
    .map((one, index) => ({ ...one, customerId: `crowd-${index}` as never }));

/** Opens rows by where they stand, whatever the language. */
const open = (...rows: string[]) => {
  for (const place of rows) {
    const row = document.querySelector<HTMLDetailsElement>(place)!;
    row.open = true;
    told(row);
  }
};
const person_ = (index: number) => `[id^="owes-"]:nth-child(${index}) details`;
const FIRST = `[aria-labelledby="dues-late"] ${person_(1)}`;
const SECOND = `[aria-labelledby="dues-late"] ${person_(2)}`;

/** The window of a payment, opened from the first debt of the first person. */
async function pay() {
  open(FIRST);
  fireEvent.click(document.querySelector(`${FIRST} li button`)!);
  const window = await screen.findByRole("dialog");
  fireEvent.change(window.querySelector('input[type="number"]')!, { target: { value: "120" } });
  return window;
}
/** The same window after its button was pressed and it had something to say about the payment. */
async function paid() {
  const window = await pay();
  fireEvent.click(within(window).getAllByRole("button").find((button) => button.textContent === say(commonEn.Record, commonAr.Record))!);
  await within(window).findByRole("alert");
}
const CALM = () => totals({ late: 0, amount: 12_200, customers: 2, top: people().slice(2) });
/** The total is asked for again and has not answered yet. */
function askAgain() {
  server.answers[TOTALS] = undefined;
  for (const value of ["zzz", ""]) fireEvent.change(document.querySelector("main input[type=search]")!, { target: { value } });
  expect(now()!.textContent).toContain(say("Reading it again now", "عم نقرأها من جديد"));
}

const STATES: Record<string, { set?: () => void; then?: () => unknown }> = {
  main: { then: () => open(FIRST) },
  closed: {},
  part: {
    set: () => {
      server.answers[TOTALS] = totals({ top: people(), complete: false });
      server.answers[DEBTS] = () => debtsOf(debts().slice(0, 2), { complete: false });
    },
    then: () => open(FIRST),
  },
  failed: { set: () => (server.answers[TOTALS] = new Error("synthetic")) },
  "one-failed": {
    set: () => {
      server.answers[DEBTS] = ({ customerId }: { customerId: string }) =>
        customerId === people()[1].customerId ? new ConvexError("Customer not found in this organization.") : new Error("synthetic");
    },
    then: () => open(FIRST, SECOND),
  },
  loading: { set: () => (server.answers[TOTALS] = undefined) },
  "row-loading": { set: () => (server.answers[DEBTS] = undefined), then: () => open(FIRST) },
  empty: { set: () => (server.answers[TOTALS] = totals({ amount: 0, late: 0, count: 0, customers: 0, top: [] })) },
  calm: { set: () => (server.answers[TOTALS] = CALM()) },
  // The answers of `calm` and of `closed`, kept while a newer one is on its way.
  again: { set: () => (server.answers[TOTALS] = CALM()), then: askAgain },
  "again-late": { then: askAgain },
  view: { set: () => (server.permissions = LOOKS_ONLY), then: () => open(FIRST) },
  "no-customers": { set: () => (server.permissions = server.permissions.filter((permission) => permission !== "view:customers")) },
  many: { set: () => (server.answers[TOTALS] = totals({ amount: 312_450.75, late: 18_900, customers: 63, top: crowd() })) },
  recorded: { then: () => open("#dues-recorded details") },
  month: { then: () => open("#dues-recorded + details") },
  payment: { then: pay },
  "payment-sent-before": {
    set: () => server.command.mockRejectedValue(new ConvexError("Idempotency key reused with different request content. Use a new key for a different operation.")),
    then: paid,
  },
  "payment-unheard": { set: () => server.command.mockRejectedValue(new TypeError("Failed to fetch")), then: paid },
  search: { then: () => fireEvent.change(document.querySelector("main input[type=search]")!, { target: { value: "zzz" } }) },
};

function capture(name: string) {
  const dir = process.env.DUES_VISUAL_FIXTURE_DIR;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  writeFileSync(resolve(dir, `${name}-${state.locale}.html`), document.body.innerHTML);
}

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
});
beforeEach(() => {
  usualDay();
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

const CASES = (["en", "ar"] as const).flatMap((locale) => Object.keys(STATES).map((name) => [locale, name] as const));

test.each(CASES)("%s %s is whole: every text exists, in its own language", async (locale, name) => {
  state.locale = locale;
  useSample();
  STATES[name].set?.();
  const page = await AccountingPartPage({ params: Promise.resolve({ orgId: "org-a", part: "dues" }) });
  // The wrapper markup is that of app/(dashboard)/[orgId]/layout.tsx.
  render(
    <LanguageProvider>
      <OrgProvider>
        <MessengerProvider>
          <div className="flex h-screen w-full overflow-hidden bg-slate-50 dark:bg-zinc-950/40">
            <Sidebar />
            <div className="flex flex-col flex-1 w-full overflow-hidden">
              <TopNav />
              <main className="flex-1 overflow-y-auto p-3 sm:p-4 md:p-6 lg:p-8 relative pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:pb-8">{page}</main>
            </div>
          </div>
        </MessengerProvider>
      </OrgProvider>
    </LanguageProvider>,
  );
  await waitFor(() => expect(document.querySelector("main h1")).toBeTruthy(), { timeout: 20_000 });
  await STATES[name].then?.();
  capture(name);
  const said = document.querySelector("main")!.textContent!;
  // A missing text shows its key, and a place that was not filled shows its braces.
  expect(said).not.toMatch(/Dues|Books|OneFolk|Folk|WorkRetry|CollectionLabel|ServerError|[{}[\]]|undefined|NaN/);
  if (locale === "ar") expect(said.replace(/zzz/g, "")).not.toMatch(/[A-Za-z]/);
  else expect(said).not.toMatch(/[\u0621-\u064a]/);
});
