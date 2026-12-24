/**
 * The accounting front page inside the real side bar and top bar, in both languages and every state (SCRUM-1207).
 * The answers are synthetic. With ACCOUNTING_VISUAL_FIXTURE_DIR set, each page is also written out for a picture.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import AccountingPage from "@/app/(dashboard)/[orgId]/accounting/page";
import AccountingPartPage from "@/app/(dashboard)/[orgId]/accounting/[part]/page";
import { Sidebar } from "@/components/layout/Sidebar";
import { TopNav } from "@/components/layout/TopNav";
import { MessengerProvider } from "@/components/messages/MessengerContext";
import { LanguageProvider } from "@/components/providers/LanguageProvider";
import { OrgProvider } from "@/components/providers/OrgProvider";
import { DEFAULT_ROLE_TEMPLATES } from "@/convex/utils/permissions";
import { bank, busyDay, firstDay, owing, quietDay, setup, type Answers } from "./__fixtures__/books";

const state = vi.hoisted(() => ({
  answers: {} as Record<string, unknown>,
  permissions: [] as string[],
  locale: "en",
  pathname: "/org-a/accounting",
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  const shell: Record<string, unknown> = {
    "organizations:listMine": [{ _id: "org-a", name: "Sample Dealer", role: "OWNER" }],
    "users:getMe": { _id: "me", name: "Sample" },
    "approvals:countPending": 3,
    "directMessages:getUnreadCount": 2,
    "directMessages:listConversations": [],
    "notifications:unreadCount": 2,
    "bankAccounts:list": [],
  };
  const answer = (ref: never) => {
    const name = getFunctionName(ref);
    if (name === "memberships:getMyMembership") return { userId: "me", isSystemOwnerRole: false, permissions: state.permissions };
    if (name in state.answers) return state.answers[name];
    return shell[name] ?? null;
  };
  return {
    useConvexAuth: () => ({ isAuthenticated: true, isLoading: false }),
    useConvex: () => ({ query: vi.fn() }),
    useQuery: (ref: never, args: unknown) => (args === "skip" ? undefined : answer(ref)),
    useQueries: (asked: Record<string, { query: never }>) =>
      Object.fromEntries(Object.entries(asked).map(([key, { query }]) => [key, answer(query)])),
    usePaginatedQuery: () => ({ results: [], status: "Exhausted", loadMore: vi.fn() }),
    useMutation: () => vi.fn(),
    useAction: () => vi.fn(),
  };
});
vi.mock("next/navigation", () => ({
  useParams: () => ({ orgId: "org-a" }),
  usePathname: () => state.pathname,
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

const roleOf = (name: string) => [...DEFAULT_ROLE_TEMPLATES.find((role) => role.name === name)!.permissions];
const ACCOUNTANT = roleOf("ACCOUNTANT");
const LOOKS_ONLY = ACCOUNTANT.filter((permission) => !/^(manage|confirm):/.test(permission));

const late = { currency: "JOD", customers: 40, owing: owing({ late: 1_850 }) };
const working: Answers = {
  ...busyDay(),
  "approvalFeed:waitingCount": { count: 0, more: false, unread: false },
};
const STATES: Record<string, { answers: Answers; permissions?: string[] }> = {
  main: { answers: busyDay() },
  waiting: { answers: working },
  clear: { answers: quietDay() },
  part: {
    answers: {
      ...working,
      "customerFacts:totals": { ...late, owing: owing({ late: 1_850, complete: false }) },
      "bankAccounts:listBookBalances": [bank(), bank({ bankAccountId: "bank-b", status: "BALANCE_HISTORY_INCOMPLETE", balanceMinor: null })],
    },
  },
  failed: {
    answers: { ...working, "bankAccounts:listBookBalances": new Error("synthetic"), "accountingSetup:status": new Error("synthetic") },
  },
  "all-failed": { answers: Object.fromEntries(Object.keys(quietDay()).map((name) => [name, new Error("synthetic")])) },
  loading: { answers: Object.fromEntries(Object.keys(quietDay()).map((name) => [name, undefined])) },
  currencies: {
    answers: {
      ...quietDay(),
      "bankAccounts:listBookBalances": [bank({ balanceMinor: -320_250 }), bank({ bankAccountId: "bank-b", currency: "USD", balanceMinor: 1_250_050 })],
      "claims:financeCompanyReceivableTotals": {
        count: 3,
        byCurrency: {
          JOD: { scale: 3, count: 2, originalMinor: 1_234_567_890, outstandingMinor: 1_234_567_890 },
          USD: { scale: 2, count: 1, originalMinor: 250_000, outstandingMinor: 250_000 },
        },
        byStatus: {},
      },
    },
  },
  broken: { answers: { ...quietDay(), "accountingSetup:status": setup({ systemAccountsValid: false, currentOpenPeriod: null }) } },
  view: { answers: { ...working, "accountingSetup:status": setup({ currentOpenPeriod: null }) }, permissions: LOOKS_ONLY },
  "no-customers": { answers: quietDay(), permissions: ["view:finance", "manage:finance"] },
  new: { answers: firstDay() },
  "new-view": { answers: firstDay(), permissions: LOOKS_ONLY },
};

async function mount(page: React.ReactNode) {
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
                {page}
              </main>
            </div>
          </div>
        </MessengerProvider>
      </OrgProvider>
    </LanguageProvider>,
  );
  // The top bar's own title steps aside, in CSS, for the page's.
  await waitFor(() => expect(document.querySelector("main h1")).toBeTruthy());
}

function capture(name: string) {
  const dir = process.env.ACCOUNTING_VISUAL_FIXTURE_DIR;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  writeFileSync(resolve(dir, `${name}-${state.locale}.html`), document.body.innerHTML);
}

beforeEach(() => {
  vi.stubGlobal("localStorage", { getItem: (key: string) => (key === "autoflow-locale" ? state.locale : null), setItem: vi.fn() });
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const CASES = (["en", "ar"] as const).flatMap((locale) => Object.keys(STATES).map((name) => [locale, name] as const));

test.each(CASES)("%s %s is whole: every text exists, in its own language", async (locale, name) => {
  state.locale = locale;
  state.pathname = "/org-a/accounting";
  state.answers = STATES[name].answers;
  state.permissions = STATES[name].permissions ?? ACCOUNTANT;
  await mount(await AccountingPage({ params: Promise.resolve({ orgId: "org-a" }), searchParams: Promise.resolve({}) }));
  capture(name);
  const said = document.querySelector("main")!.textContent!;
  // A missing text shows its key, and a place that was not filled shows its braces.
  expect(said).not.toMatch(/Books|WorkRetry|[{}[\]]|undefined|NaN/);
  if (locale === "ar") expect(said.replace(/USD/g, "")).not.toMatch(/[A-Za-z]/);
  else expect(said).not.toMatch(/[\u0621-\u064a]/);
});

test.each([
  ["en", "cheques"],
  ["ar", "cheques"],
  ["en", "cash"],
  ["ar", "cash"],
] as const)("%s /accounting/%s, inside the same bars", { timeout: 30_000 }, async (locale, part) => {
  state.locale = locale;
  state.pathname = `/org-a/accounting/${part}`;
  state.answers = quietDay();
  state.permissions = ACCOUNTANT;
  await mount(await AccountingPartPage({ params: Promise.resolve({ orgId: "org-a", part }) }));
  // The screen's own heading: it is loaded by itself, after the page around it.
  await waitFor(() => expect(document.querySelector(`[data-accounting-page="${part}"] h2`)).toBeTruthy(), { timeout: 20_000 });
  capture(`page-${part}`);
  // The real screen starts on the tab its address names.
  if (part === "cheques") expect(document.querySelector('[role="tab"][aria-selected="true"]')!.id).toMatch(/-trigger-cheques$/);
});
