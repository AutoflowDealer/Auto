/**
 * SCRUM-1207: every accounting page has an address of its own. Old `?section=` links reach the page that now
 * holds the section, an unknown part is not found, and both routes keep the `view:finance` guard.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import AccountingPage from "@/app/(dashboard)/[orgId]/accounting/page";
import AccountingPartPage from "@/app/(dashboard)/[orgId]/accounting/[part]/page";
import { Sidebar } from "@/components/layout/Sidebar";
import { LanguageProvider } from "@/components/providers/LanguageProvider";
import { OrgProvider } from "@/components/providers/OrgProvider";
import { PILOT_ACCOUNTING_PAGE, PILOT_ACCOUNTING_VIEWS } from "../../playwright/fixtures/pilotHunt";

const state = vi.hoisted(() => ({ permissions: [] as string[], pathname: "/org-a/accounting" }));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useConvexAuth: () => ({ isAuthenticated: true }),
    useQuery: (ref: never, args: unknown) => {
      if (args === "skip") return undefined;
      const name = getFunctionName(ref);
      if (name === "organizations:listMine") return [{ _id: "org-a", name: "Dealer" }];
      if (name === "memberships:getMyMembership") return { isSystemOwnerRole: false, permissions: state.permissions };
      return null;
    },
    useQueries: () => ({}),
    useMutation: () => vi.fn(),
  };
});
vi.mock("next/navigation", () => ({
  useParams: () => ({ orgId: "org-a" }),
  usePathname: () => state.pathname,
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  // Both stop the page by throwing, as Next.js does.
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
  notFound: () => {
    throw new Error("not found");
  },
}));
vi.mock("./CollectionsTab", () => ({ CollectionsTab: ({ tab }: { tab?: string }) => <p>collections {tab ?? "first tab"}</p> }));
vi.mock("./dues/DuesPage", () => ({ DuesPage: () => <p>the dues page</p> }));
vi.mock("./cheques/ChequesPage", () => ({ ChequesPage: () => <p>the cheques page</p> }));
vi.mock("./ClaimsTab", () => ({ ClaimsTab: () => <p>claims</p> }));
vi.mock("./cash/CashPage", () => ({ CashPage: () => <p>the cash page</p> }));
vi.mock("./drawer/DrawerPage", () => ({ DrawerPage: () => <p>the drawer page</p> }));
vi.mock("./bankAccounts/MatchTab", () => ({ MatchTab: () => <p>matching</p> }));
vi.mock("./journal/JournalPage", () => ({ JournalPage: () => <p>the journal page</p> }));
vi.mock("./manual/ManualPage", () => ({ ManualPage: () => <p>the manual page</p> }));
vi.mock("./AccountingSetupTab", () => ({ AccountingSetupTab: ({ view }: { view?: string }) => <p>setup {view}</p> }));
vi.mock("./FinancialReportsTab", () => ({ FinancialReportsTab: () => <p>reports</p> }));
vi.mock("./FixedAssetsTab", () => ({ FixedAssetsTab: () => <p>assets</p> }));
vi.mock("./PrepaidExpensesTab", () => ({ PrepaidExpensesTab: () => <p>prepaid</p> }));
vi.mock("./PartnerEquityTab", () => ({ PartnerEquityTab: () => <p>partners</p> }));

/** Typed out, so a part that moves to another screen fails. */
const PARTS = [
  ["finance-dues", "claims"],
  ["close", "setup close"],
  ["setup", "setup settings"],
  ["statements", "reports"],
  ["assets", "assets"],
  ["prepaid", "prepaid"],
  ["partners", "partners"],
] as const;
/** Redesigned pages. Each has a frame, a way back, a title and the mark of its own: its own test checks them. */
const OWN_PAGES = ["dues", "cheques", "cash", "drawer", "journal", "manual"];
/** Reached from the page of cash and banks, and back to it. */
const FROM_CASH = [["match", "matching"]] as const;
/** Reached from the page of money owed to us, and back to it. The tabs of the old Collections screen. */
const FROM_DUES = [
  ["payments", "collections payments"],
  ["payment-links", "collections paymentLinks"],
  ["collection-reports", "collections reports"],
  ["collection-requests", "collections approvals"],
] as const;
const ADDRESSES = [...OWN_PAGES, ...[...PARTS, ...FROM_DUES, ...FROM_CASH].map(([part]) => part)];

const frontPage = (section?: string | string[]) =>
  AccountingPage({ params: Promise.resolve({ orgId: "org-a" }), searchParams: Promise.resolve({ section }) });
const partPage = (part: string) => AccountingPartPage({ params: Promise.resolve({ orgId: "org-a", part }) });
const mount = (page: React.ReactNode) =>
  render(
    <OrgProvider>
      <LanguageProvider>
        <main>{page}</main>
      </LanguageProvider>
    </OrgProvider>,
  );

beforeEach(() => {
  state.permissions = ["view:finance"];
  state.pathname = "/org-a/accounting";
  vi.stubGlobal("localStorage", { getItem: () => "en", setItem: vi.fn() });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const BACK = { name: "Back to accounting", href: "/org-a/accounting" };
const BACK_TO_DUES = { name: "Back to money owed to us", href: "/org-a/accounting/dues" };
const BACK_TO_CASH = { name: "Back to cash and banks", href: "/org-a/accounting/cash" };
test.each([
  ...PARTS.map((row) => [...row, BACK] as const),
  ...FROM_DUES.map((row) => [...row, BACK_TO_DUES] as const),
  ...FROM_CASH.map((row) => [...row, BACK_TO_CASH] as const),
])("/accounting/%s holds %s, under one title, with a way back", async (part, held, back) => {
  state.permissions = ["view:finance", "manage:finance"];
  mount(await partPage(part));
  const hosted = await screen.findByText(held);
  expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  // The mark the traversal looks for holds the screen, so a page whose screen is missing is not accepted.
  const mark = document.querySelector(PILOT_ACCOUNTING_PAGE(part))!;
  expect(mark.contains(hosted)).toBe(true);
  expect(mark.contains(screen.getByRole("heading", { level: 1 }))).toBe(false);
  expect(screen.getByRole("link", { name: back.name }).getAttribute("href")).toBe(back.href);
});

test.each([
  ["manage:finance", true],
  ["approve:requests", true],
  ["view:customers", false],
])("/accounting/collection-requests with %s opens: %s", async (permission, opens) => {
  state.permissions = ["view:finance", permission];
  mount(await partPage("collection-requests"));
  if (opens) await screen.findByText("collections approvals");
  else expect(screen.getByText("Access Not Allowed")).toBeTruthy();
  expect(document.querySelectorAll(PILOT_ACCOUNTING_PAGE("collection-requests"))).toHaveLength(opens ? 1 : 0);
});

test.each(OWN_PAGES)("/accounting/%s is a page of its own, without the frame of the others", async (part) => {
  mount(await partPage(part));
  expect(await screen.findByText(`the ${part} page`)).toBeTruthy();
  expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
});

test.each([
  ["receivables", "dues"],
  ["cash", "cash"],
  ["journal", "journal"],
  ["reconcile", "close"],
  ["statements", "statements"],
  ["assets", "assets"],
  ["settings", "setup"],
])("the old ?section=%s link reaches /accounting/%s", async (section, part) => {
  await expect(frontPage(section)).rejects.toThrow(`redirect /org-a/accounting/${part}`);
});

test.each([undefined, "overview", "nonsense", "constructor", ["cash", "journal"]])("?section=%s opens the front page", async (section) => {
  mount(await frontPage(section));
  expect(screen.getByRole("heading", { level: 1, name: "Accounting" })).toBeTruthy();
});

test.each(["nonsense", "overview", "constructor", "Cash"])("/accounting/%s is not found", async (part) => {
  await expect(partPage(part)).rejects.toThrow("not found");
});

test("both routes refuse someone who may not see finance", async () => {
  state.permissions = ["view:customers", "manage:finance", "approve:requests"];
  for (const page of [await frontPage(), ...(await Promise.all(ADDRESSES.map(partPage)))]) {
    mount(page);
    expect(screen.getByText("Access Not Allowed")).toBeTruthy();
    expect(screen.queryByRole("link", { name: /accounting|cheques|cash/i })).toBeNull();
    cleanup();
  }
});

test("the side bar still marks Accounting as open on a part's page", () => {
  state.pathname = "/org-a/accounting/cheques";
  mount(<Sidebar />);
  expect(document.querySelector('[aria-current][href="/org-a/accounting"]')).toBeTruthy();
});

test("the role audit finds each page it opens, and visits all of them", async () => {
  const visited = new Set<string>(PILOT_ACCOUNTING_VIEWS.map(({ part }) => part));
  expect([...visited].sort()).toEqual(["", ...ADDRESSES].sort());
  state.permissions = ["view:finance", "manage:finance"];
  for (const part of visited) {
    // Each has a mark of its own, which its own test looks for.
    if (OWN_PAGES.includes(part)) continue;
    mount(part ? await partPage(part) : await frontPage());
    expect(document.querySelectorAll(PILOT_ACCOUNTING_PAGE(part)), part).toHaveLength(1);
    cleanup();
  }
});
