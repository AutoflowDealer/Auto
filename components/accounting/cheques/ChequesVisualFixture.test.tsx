/**
 * The page of cheques inside the real side bar and top bar, in both languages and every state (SCRUM-1207). The answers
 * are synthetic. With CHEQUES_VISUAL_FIXTURE_DIR set, each page is also written out for a picture.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import AccountingPartPage from "@/app/(dashboard)/[orgId]/accounting/[part]/page";
import { Sidebar } from "@/components/layout/Sidebar";
import { TopNav } from "@/components/layout/TopNav";
import { MessengerProvider } from "@/components/messages/MessengerContext";
import { LanguageProvider } from "@/components/providers/LanguageProvider";
import { OrgProvider } from "@/components/providers/OrgProvider";
import { accountingChequesEn } from "@/lib/i18n/domains/accountingCheques";
import { december, LOOKS_ONLY, NOW, server } from "../dues/__fixtures__/duesServer";
import { told } from "../dues/__fixtures__/openDues";
import {
  AT_BANK, BACK, cheque, CLEARED, FAR, FINANCE, financeCheque, LATE, lists, NEXT, OWN_CURRENCY, page, TODAY, usualCheques,
} from "./__fixtures__/chequesServer";
import type { ChequeRow } from "./chequesView";

const state = vi.hoisted(() => ({ locale: "en" as "en" | "ar" }));
vi.mock("convex/react", async () => (await import("../dues/__fixtures__/duesServer")).convexReact());
vi.mock("next/navigation", () => ({
  useParams: () => ({ orgId: "org-a" }),
  usePathname: () => "/org-a/accounting/cheques",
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
const ARABIC: Readonly<Record<string, string>> = {
  "Rania Haddad": "رانية حداد", "Omar Khalil": "عمر خليل", "Hani Saleh": "شركة هاني صالح وأولاده للتجارة", "Lina Odeh": "لينا عودة",
  "Aida Nassar": "عايدة نصار", "Sami Zaid": "سامي زيد", "Dana Issa": "دانا عيسى", "First Example Finance": "شركة التمويل الأولى",
  "First Example Bank": "البنك الأول", "Instalment 3 of 12": "قسط 3 من 12", "2021 Kia Sportage": "كيا سبورتاج 2021",
  "No money in the account": "ما في رصيد بالحساب",
};
const own = (text: string | undefined | null) => (state.locale === "ar" && text ? ARABIC[text] ?? text : text) ?? undefined;
const told_ = (row: ChequeRow): ChequeRow => ({
  ...row,
  customerName: own(row.customerName)!,
  drawerName: own(row.drawerName),
  bank: own(row.bank)!,
  receivableTitle: own(row.receivableTitle),
  vehicleLabel: own(row.vehicleLabel),
  returnReason: own(row.returnReason),
});
const inOwnWords = (rows: readonly ChequeRow[]) => rows.map(told_);
const HELD = () => inOwnWords([LATE, TODAY, NEXT, FINANCE, FAR]);
const usual = () => ({ HELD: page(HELD()), RETURNED: page(inOwnWords([BACK])), DEPOSITED: page(inOwnWords([AT_BANK])), CLEARED: page(inOwnWords([CLEARED])) });
const crowd = () =>
  Array.from({ length: 50 }, (_, index) =>
    told_(cheque(`crowd-${index}`, ["Omar Khalil", "Hani Saleh", "Dana Issa"][index % 3], {
      chequeNumber: String(100_000 + index * 37), chequeDate: december(20) + Math.floor(index / 5) * 86_400_000, amount: 350 + index * 41.5,
    })),
  );

/** Opens rows by where they stand, whatever the language. */
const open = (...rows: string[]) => {
  for (const place of rows) {
    const row = document.querySelector<HTMLDetailsElement>(`${place} details`) ?? document.querySelector<HTMLDetailsElement>(place)!;
    row.open = true;
    told(row);
  }
};
const row = (id: string) => `[data-cheque="${id}"]`;
const OTHER = "[data-accounting-page] > div:last-of-type > details";
const press = (id: string, at: number) => () => {
  open(row(id));
  fireEvent.click(within(document.querySelector<HTMLElement>(row(id))!).getAllByRole("button")[at]);
};

const STATES: Record<string, { set?: () => void; then?: () => void }> = {
  main: {},
  opened: { then: () => open(row("today"), row("back"), row("finance")) },
  loading: { set: () => lists({ HELD: undefined, RETURNED: undefined, DEPOSITED: undefined }) },
  failed: { set: () => lists({ HELD: new Error("synthetic"), RETURNED: new Error("synthetic"), DEPOSITED: new Error("synthetic") }) },
  "one-failed": { set: () => lists({ ...usual(), RETURNED: new Error("synthetic") }) },
  part: { set: () => lists({ ...usual(), HELD: page(crowd(), true) }) },
  calm: { set: () => lists({ ...usual(), HELD: page(inOwnWords([NEXT, FINANCE, FAR])), RETURNED: page([]) }) },
  "came-back": { set: () => lists({ ...usual(), HELD: page(inOwnWords([NEXT, FAR])) }) },
  view: { set: () => (server.permissions = LOOKS_ONLY), then: () => open(row("today")) },
  empty: { set: () => lists({ HELD: page([]), RETURNED: page([]), DEPOSITED: page([]) }) },
  "cancelled-sale": {
    set: () => lists({ ...usual(), HELD: page([{ ...told_(LATE), invoiceSaleStatus: "CANCELLED" }, told_(TODAY)]) }),
    then: () => open(row("late")),
  },
  finance: {
    set: () => lists({
      HELD: page([{ ...told_(FINANCE), chequeDate: december(24) }, told_(financeCheque("unknown", "Lina Odeh", { amountMinor: undefined, currency: undefined, drawerName: null }))]),
      RETURNED: page([]), DEPOSITED: page([]),
    }),
    then: () => open(row("finance"), row("unknown")),
  },
  other: { then: () => open(OTHER) },
  search: { then: () => fireEvent.change(document.querySelector("main input[type=search]")!, { target: { value: "zzz" } }) },
  "read-so-far": {
    set: () => {
      server.settings = { currency: "JOD", currencySymbol: "د.أ", timezone: "America/New_York" };
      lists({ ...usual(), HELD: page(inOwnWords([{ ...TODAY, chequeDate: december(28) }, { ...NEXT, chequeDate: december(28) }]), true), RETURNED: page([]) });
    },
  },
  saving: {
    set: () => server.command.mockReturnValueOnce(new Promise(() => {})),
    then: () => {
      press("today", 0)();
      const [cancel, deposit] = within(document.querySelector<HTMLElement>("[role=dialog]")!).getAllByRole("button");
      fireEvent.click(deposit);
      fireEvent.click(cancel);
      expect(document.querySelector("[role=dialog]")).toBeNull();
    },
  },
  "deposit-window": { then: press("today", 0) },
  "replace-window": { then: press("today", 3) },
  "replace-unread": { set: () => (server.answers[OWN_CURRENCY] = new Error("synthetic")), then: press("today", 3) },
};

function capture(name: string) {
  const dir = process.env.CHEQUES_VISUAL_FIXTURE_DIR;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  writeFileSync(resolve(dir, `${name}-${state.locale}.html`), document.body.innerHTML);
}

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
});
beforeEach(() => {
  usualCheques();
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
  lists(usual());
  STATES[name].set?.();
  const content = await AccountingPartPage({ params: Promise.resolve({ orgId: "org-a", part: "cheques" }) });
  // The wrapper markup is that of app/(dashboard)/[orgId]/layout.tsx.
  render(
    <LanguageProvider>
      <OrgProvider>
        <MessengerProvider>
          <div className="flex h-screen w-full overflow-hidden bg-slate-50 dark:bg-zinc-950/40">
            <Sidebar />
            <div className="flex flex-col flex-1 w-full overflow-hidden">
              <TopNav />
              <main className="flex-1 overflow-y-auto p-3 sm:p-4 md:p-6 lg:p-8 relative pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:pb-8">{content}</main>
            </div>
          </div>
        </MessengerProvider>
      </OrgProvider>
    </LanguageProvider>,
  );
  await waitFor(() => expect(document.querySelector("main h1")).toBeTruthy(), { timeout: 20_000 });
  STATES[name].then?.();
  capture(name);
  const said = document.querySelector("main")!.textContent! + (document.querySelector("[role=dialog]")?.textContent ?? "");
  // A missing text shows its key, and a place that was not filled shows its braces.
  expect(Object.keys(accountingChequesEn).filter((key) => said.includes(key))).toEqual([]);
  expect(said).not.toMatch(/Books|Folk|FcOpen|WorkRetry|RetainedCredit|CollectionLabel|ServerError|[{}[\]]|undefined|NaN/);
  if (locale === "ar") expect(said.replace(/zzz/g, "")).not.toMatch(/[A-Za-z]/);
  else expect(said).not.toMatch(/[\u0621-\u064a]/);
});
