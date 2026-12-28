/**
 * The expenses page inside the real side bar and top bar, in both languages and every state (SCRUM-1207). The answers
 * are synthetic. With EXPENSES_VISUAL_FIXTURE_DIR set, each page is also written out for a picture.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ConvexError } from "convex/values";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import ExpensesAddress from "@/app/(dashboard)/[orgId]/expenses/page";
import { Sidebar } from "@/components/layout/Sidebar";
import { TopNav } from "@/components/layout/TopNav";
import { MessengerProvider } from "@/components/messages/MessengerContext";
import { LanguageProvider } from "@/components/providers/LanguageProvider";
import { OrgProvider } from "@/components/providers/OrgProvider";
import type { Id } from "@/convex/_generated/dataModel";
import { expensesPageAr, expensesPageEn } from "@/lib/i18n/domains/expensesPage";
import { ACCOUNTANT, BANKS, CARS, CURRENCY, day, many, NOW, ROWS, SENIOR, server, SOURCED, TEAM, usualDay, without } from "./__fixtures__/expensesServer";
import type { Expense } from "./expenseView";

const state = vi.hoisted(() => ({ locale: "en" as "en" | "ar" }));
vi.mock("convex/react", async () => (await import("./__fixtures__/expensesServer")).convexReact());
vi.mock("next/navigation", () => ({
  useParams: () => ({ orgId: "org-a" }),
  usePathname: () => "/org-a/expenses",
  useSearchParams: () => new URLSearchParams(server.search),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("@clerk/nextjs", () => ({
  UserButton: () => <span className="size-9 rounded-full bg-(--show-idle)" />,
  useUser: () => ({ user: null, isLoaded: true }),
  useClerk: () => ({ signOut: vi.fn() }),
  useAuth: () => ({ isSignedIn: true, isLoaded: true }),
}));

/** Stored words are in the dealership's own language: the sample's follow the page's, so a text left untranslated shows. */
const say = (en: string, ar: string) => (state.locale === "ar" ? ar : en);
const word = (key: keyof typeof expensesPageEn) => (state.locale === "ar" ? expensesPageAr : expensesPageEn)[key];
const TELLS: Record<string, () => Partial<Expense>> = {
  rent: () => ({ title: say("Showroom rent for November", "إيجار المعرض لشهر 11"), vendor: say("Building owner", "صاحب العمارة"), payerName: say("Lina", "لينا") }),
  brakes: () => ({
    title: say("Brake pads", "بريكات"), vendor: say("Al-Aman garage", "كراج الأمان"), payerName: say("Sami", "سامي"),
    vehicleSummary: car(), notes: say("Front wheels only.\nWarranty for six months.", "العجال القدّام بس.\nعليها كفالة ست شهور."),
  }),
  power: () => ({ title: say("Electricity", "فاتورة الكهربا"), vendor: say("Power company", "شركة الكهربا") }),
  ads: () => ({ title: say("Website for a year", "موقع المعرض لسنة") }),
  towing: () => ({ title: say("Tow truck from the free zone to the showroom", "ونش من المنطقة الحرة للمعرض"), vehicleSummary: car() }),
};
const car = () => `${say("2021 Kia Sportage", "كيا سبورتاج 2021")} - 7012345`;
const rows = () => ROWS.map((row) => ({ ...row, ...TELLS[row._id]() }));
const supplierBears = (): Expense => ({
  ...rows()[4], _id: "borne" as Id<"expenses">, title: say("Paint work the supplier owes", "دهان على المورّد"), status: "PAID", paymentMethod: "CASH", costBearer: "SUPPLIER",
  vehicleId: "car-9" as Id<"vehicles">, vehicleSummary: `${say("2023 Toyota Camry", "تويوتا كامري 2023")} - 3000009`, amount: 210, date: day(12, 20),
});
const crowd = (count: number) =>
  many(count, (index) => ({
    title: `${say("Expense", "مصروف")} ${index + 1}`, amount: 40 + index * 7.125,
    category: (["REPAIR", "OFFICE", "TRANSPORT", "MARKETING"] as const)[index % 4], date: day(12, 20) - index * 3 * 86_400_000,
    status: index % 6 === 0 ? "PENDING" : "PAID",
  }));

function setSample() {
  server.pages = [rows()];
  server.answers[BANKS] = {
    banks: [
      { _id: "bank-1", name: say("Main bank", "البنك الرئيسي"), currency: "JOD" },
      { _id: "bank-2", name: say("Second bank", "البنك الثاني"), currency: "JOD" },
    ],
    truncated: false,
  };
  server.answers[CARS] = [
    { _id: "car-1", year: 2021, make: say("Kia", "كيا"), model: say("Sportage", "سبورتاج"), vin: "0000007012345", sourceType: "OWNED" },
    { ...SOURCED, make: say("Toyota", "تويوتا"), model: say("Camry", "كامري"), vin: "0000003000009", sourcedFromName: say("Free Zone Cars", "سيارات المنطقة الحرة") },
  ];
  server.answers["memberships:list"] = {
    results: [{ userId: "user-2", userName: say("Sami", "سامي") }, { userId: "user-3", userName: say("Lina", "لينا") }], status: "Exhausted", loadMore: () => {},
  };
  server.answers["suppliers:list"] = { page: [{ _id: "garage-1", displayName: say("Al-Aman garage", "كراج الأمان"), status: "ACTIVE" }] };
}

/** Opens one row, whatever the language. */
async function open(id: string) {
  await waitFor(() => expect(document.getElementById(`row-${id}`)).toBeTruthy());
  const row = document.querySelector<HTMLDetailsElement>(`#row-${id} details`)!;
  row.open = true;
  fireEvent(row, new Event("toggle"));
  return row;
}
const window_ = () => screen.getByRole("dialog");
const press = (place: HTMLElement, key: keyof typeof expensesPageEn) => fireEvent.click(within(place).getByRole("button", { name: word(key) }));
const choose = (key: keyof typeof expensesPageEn) => fireEvent.click(within(window_()).getByLabelText(word(key)));
const type = (place: string, value: string) => fireEvent.change(window_().querySelector(place)!, { target: { value } });

async function act(id: string, key: "SpendEdit" | "SpendPay" | "SpendDelete") {
  press(await open(id), key);
  return screen.findByRole("dialog");
}
async function record() {
  await waitFor(() => expect(document.getElementById("spend-list")).toBeTruthy());
  press(document.querySelector("main")!, "SpendRecord");
  return screen.findByRole("dialog");
}
async function fillIn() {
  await record();
  type('input[type="text"]', say("Oil change", "تغيير زيت"));
  type('input[inputmode="decimal"]', "316.854");
}
async function chooseCar(name: string) {
  const find = window_().querySelector<HTMLInputElement>('input[type="search"], input[role="combobox"]')!;
  fireEvent.focus(find);
  fireEvent.change(find, { target: { value: name } });
  await waitFor(() => expect(window_().querySelector("[data-match]")).toBeTruthy());
  fireEvent.click(window_().querySelector("[data-match]")!);
}
/** The server says that the expense is in the books already. */
const inTheBooks = () => server.command.mockRejectedValue(new ConvexError("Posted expenses cannot be deleted. Use a reversal workflow instead."));
async function refused(id: string) {
  press(await act(id, "SpendDelete"), "SpendDeleteOk");
  await within(window_()).findByRole("status");
}

const STATES: Record<string, { set?: () => void; then?: () => unknown }> = {
  main: { then: () => open("brakes") },
  closed: {},
  "unpaid-row": { then: () => open("towing") },
  "spread-row": { then: () => open("ads") },
  "supplier-row": { set: () => (server.pages = [[...rows(), supplierBears()]]), then: () => open("borne") },
  loading: { set: () => (server.pages = undefined) },
  failed: { set: () => (server.pages = new Error("synthetic")) },
  empty: { set: () => (server.pages = [[]]) },
  "empty-looks-only": {
    set: () => {
      server.pages = [[]];
      server.permissions = without(ACCOUNTANT, "create:expenses", "edit:expenses");
    },
  },
  calm: { set: () => (server.pages = [rows().slice(0, 2)]) },
  part: { set: () => (server.pages = Array.from({ length: 7 }, (_, page) => crowd(80).slice(page * 10, page * 10 + 10))) },
  "part-calm": { set: () => (server.pages = Array.from({ length: 7 }, (_, page) => rows().slice(0, 1).map((row) => ({ ...row, _id: `p${page}` as Id<"expenses"> })))) },
  "looks-only": { set: () => (server.permissions = without(ACCOUNTANT, "create:expenses", "edit:expenses")), then: () => open("towing") },
  "no-cars": { set: () => (server.permissions = without(SENIOR, "view:cost_price")) },
  many: { set: () => (server.pages = [crowd(70)]) },
  largest: { then: async () => {
    await waitFor(() => expect(document.getElementById("spend-list")).toBeTruthy());
    fireEvent.change(screen.getByLabelText(word("SpendOrder")), { target: { value: "largest" } });
  } },
  search: { then: async () => {
    await waitFor(() => expect(document.getElementById("spend-list")).toBeTruthy());
    fireEvent.change(screen.getByLabelText(word("SpendFind")), { target: { value: "999" } });
  } },
  "not-found": { set: () => (server.search = "highlightId=gone") },
  record: { then: fillIn },
  "record-missing": { then: async () => {
    press(await record(), "SpendRecordOk");
    await waitFor(() => expect(within(window_()).getByRole("button", { name: word("SpendRecordOk") })).toBeTruthy());
  } },
  "record-bank": { then: async () => {
    await fillIn();
    choose("SpendFrom_BANK_TRANSFER");
  } },
  "record-no-banks": { set: () => (server.answers[BANKS] = { banks: [], truncated: false }), then: async () => {
    await fillIn();
    choose("SpendFrom_CHEQUE");
  } },
  "record-not-read": { set: () => [CARS, TEAM, BANKS].forEach((list) => (server.answers[list] = new Error("synthetic"))), then: async () => {
    await fillIn();
    choose("SpendFrom_CHEQUE");
    await waitFor(() => expect(within(window_()).getByText(word("SpendNotRead_banks"))).toBeTruthy());
  } },
  "record-supplier": { then: async () => {
    await fillIn();
    await chooseCar(say("Camry", "كامري"));
    choose("SpendBearer_SUPPLIER");
  } },
  "record-more": { then: async () => {
    await fillIn();
    const more = [...window_().querySelectorAll("details")].at(-1)!;
    more.open = true;
    fireEvent(more, new Event("toggle"));
    await waitFor(() => expect(window_().querySelector('input[type="checkbox"]')).toBeTruthy());
    fireEvent.click(window_().querySelector('input[type="checkbox"]')!);
  } },
  "currency-reading": { set: () => {
    server.permissions = without(SENIOR, "view:settings");
    server.answers[CURRENCY] = undefined;
  }, then: fillIn },
  "currency-failed": { set: () => {
    server.permissions = without(SENIOR, "view:settings");
    server.answers[CURRENCY] = new Error("synthetic");
  }, then: fillIn },
  "currency-not-shown": { set: () => (server.permissions = without(SENIOR, "view:settings", "view:finance")), then: async () => {
    await fillIn();
    press(window_(), "SpendRecordOk");
    await within(window_()).findByRole("alert");
  } },
  "edit-paid": { then: () => act("rent", "SpendEdit") },
  "edit-unpaid": { then: () => act("towing", "SpendEdit") },
  pay: { then: async () => {
    await act("power", "SpendPay");
    choose("SpendFrom_CASH");
  } },
  delete: { then: () => act("brakes", "SpendDelete") },
  undo: { set: inTheBooks, then: () => refused("brakes") },
  "undo-ask": {
    set: () => {
      inTheBooks();
      server.permissions = without(SENIOR, "manage:finance");
    },
    then: () => refused("brakes"),
  },
  "undo-supplier": {
    set: () => {
      inTheBooks();
      server.pages = [[...rows(), supplierBears()]];
    },
    then: () => refused("borne"),
  },
};

function capture(name: string) {
  const dir = process.env.EXPENSES_VISUAL_FIXTURE_DIR;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  // What is chosen now is not in the markup, which keeps only what was chosen first.
  for (const box of document.querySelectorAll<HTMLInputElement>("input")) box.toggleAttribute("checked", box.checked);
  for (const option of document.querySelectorAll("option")) option.toggleAttribute("selected", option.selected);
  writeFileSync(resolve(dir, `${name}-${state.locale}.html`), document.body.innerHTML);
}

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
});
beforeEach(() => {
  usualDay();
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.stubGlobal("localStorage", { getItem: (key: string) => (key === "autoflow-locale" ? state.locale : null), setItem: vi.fn() });
  vi.stubGlobal("CSS", { escape: (text: string) => text });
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
  setSample();
  STATES[name].set?.();
  // The wrapper markup is that of app/(dashboard)/[orgId]/layout.tsx.
  render(
    <LanguageProvider>
      <OrgProvider>
        <MessengerProvider>
          <div className="flex h-screen w-full overflow-hidden bg-slate-50 dark:bg-zinc-950/40">
            <Sidebar />
            <div className="flex flex-col flex-1 w-full overflow-hidden">
              <TopNav />
              <main className="flex-1 overflow-y-auto p-3 sm:p-4 md:p-6 lg:p-8 relative pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:pb-8">
                <ExpensesAddress />
              </main>
            </div>
          </div>
        </MessengerProvider>
      </OrgProvider>
    </LanguageProvider>,
  );
  await waitFor(() => expect(document.querySelector("main h1")).toBeTruthy(), { timeout: 20_000 });
  if (name === "loading") await screen.findByText(word("SpendReading"));
  else if (name === "failed") await screen.findByText(word("SpendFailed"));
  else await waitFor(() => expect(screen.queryByText(word("SpendReading"))).toBeNull());
  await STATES[name].then?.();
  capture(name);
  const said = `${document.querySelector("main")!.textContent} ${screen.queryByRole("dialog")?.textContent ?? ""}`;
  // A missing text shows its key, and a place that was not filled shows its braces.
  expect(said).not.toMatch(/Spend[A-Z_]|Work[A-Z]|ServerError|[{}[\]]|undefined|NaN/);
  if (locale === "ar") expect(said).not.toMatch(/[A-Za-z]/);
  else expect(said).not.toMatch(/[\u0621-\u064a]/);
});
