import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import ExpensesPage from "@/app/(dashboard)/[orgId]/expenses/page";
import PayrollPage from "@/app/(dashboard)/[orgId]/payroll/page";
import ReportsPage from "@/app/(dashboard)/[orgId]/reports/page";
import CommissionsPage from "@/app/(dashboard)/[orgId]/commissions/page";
import SalesHomePage from "@/app/(dashboard)/[orgId]/sales/page";
import DealsPage from "@/app/(dashboard)/[orgId]/deals/page";
import TasksPage from "@/app/(dashboard)/[orgId]/tasks/page";
import MarketplaceRequestsPage from "@/app/(dashboard)/[orgId]/marketplace/requests/page";
import LeadsPage from "@/app/(dashboard)/[orgId]/leads/page";
import SocialInboxPage from "@/app/(dashboard)/[orgId]/social-inbox/page";
import TeamPage from "@/app/(dashboard)/[orgId]/team/page";
import MemberRoute from "@/app/(dashboard)/[orgId]/team/[membershipId]/page";
import CustomersPage from "@/app/(dashboard)/[orgId]/customers/page";
import { OrgProvider } from "@/components/providers/OrgProvider";
import { LanguageProvider } from "@/components/providers/LanguageProvider";
import { DEFAULT_ROLE_TEMPLATES } from "@/convex/utils/permissions";

const state = vi.hoisted(() => ({
  membership: undefined as { roleName: string; permissions: string[] } | undefined,
  search: "",
  /** Reads tried too early. A page's own error boundary can swallow the throw, so they are also counted. */
  early: [] as string[],
}));

// Only the external network and navigation boundaries are replaced. Any
// protected subscription mounting before permission resolution must fail.
vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useConvexAuth: () => ({ isAuthenticated: true }),
    useQuery: (ref: never, args: unknown) => {
      if (args === "skip") return undefined;
      const name = getFunctionName(ref);
      if (name === "organizations:listMine") return [{ _id: "org-a", name: "Synthetic Dealer" }];
      if (name === "memberships:getMyMembership") return state.membership;
      state.early.push(name);
      throw new Error("Protected query mounted before page authority: " + name);
    },
    usePaginatedQuery: (ref: never, args: unknown) => {
      if (args === "skip") return { results: [], status: "Exhausted", loadMore: vi.fn() };
      state.early.push(getFunctionName(ref));
      throw new Error("Protected paginated query mounted before page authority: " + getFunctionName(ref));
    },
    useMutation: () => vi.fn(),
    useAction: () => vi.fn(),
  };
});
vi.mock("next/navigation", () => ({ useParams: () => ({ orgId: "org-a" }),
  usePathname: () => "/org-a/expenses", useSearchParams: () => new URLSearchParams(state.search),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));
beforeEach(() => { vi.stubGlobal("localStorage", { getItem: () => "en", setItem: () => {} }); });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  state.search = "";
  expect(state.early.splice(0)).toEqual([]);
});

const pages = [
  { name: "expenses", permission: "view:expenses", Page: ExpensesPage, deniedRoles: ["SALES", "RECEPTION"] },
  { name: "payroll", permission: "view:payroll", Page: PayrollPage, deniedRoles: ["SALES", "RECEPTION"] },
  { name: "reports", permission: "view:reports", Page: ReportsPage, deniedRoles: ["SALES", "RECEPTION"] },
  { name: "commissions", permission: "view:commissions", Page: CommissionsPage, deniedRoles: ["RECEPTION"] },
  { name: "sales", permission: "view:sales", Page: SalesHomePage, deniedRoles: ["RECEPTION"] },
  // Sold cars (once /sales/sales) are the second view of this page, behind the same guard.
  { name: "deals", permission: "view:sales", Page: DealsPage, deniedRoles: ["RECEPTION"] },
  { name: "tasks", permission: "view:tasks", Page: TasksPage, deniedRoles: ["RECEPTION"] },
  { name: "marketplace/requests", permission: "marketplace:respond", Page: MarketplaceRequestsPage, deniedRoles: ["RECEPTION"] },
  { name: "leads", permission: "view:leads", Page: LeadsPage, deniedRoles: ["ACCOUNTANT", "SENIOR_ACCOUNTANT"] },
  { name: "social-inbox", permission: "view:leads", Page: SocialInboxPage, deniedRoles: ["ACCOUNTANT", "SENIOR_ACCOUNTANT"] },
] as const;

/** An already settled address: React reads `status` and `value`, so the page is drawn without waiting. */
const address = Object.assign(Promise.resolve({ membershipId: "m-1" }), { status: "fulfilled", value: { membershipId: "m-1" } });
const OnePersonPage = () => <MemberRoute params={address} />;

// Every default role holds these two permissions, so only a custom role can lack them.
const customRolePages = [
  { name: "team", permission: "view:users", Page: TeamPage },
  { name: "one person of the team", permission: "view:users", Page: OnePersonPage },
  { name: "customers", permission: "view:customers", Page: CustomersPage },
] as const;

for (const { name, permission, Page, deniedRoles } of pages) {
  test.each(deniedRoles)(`${name} refuses %s before protected subscriptions mount`, (roleName) => {
    const role = DEFAULT_ROLE_TEMPLATES.find((candidate) => candidate.name === roleName);
    if (!role) throw new Error("Missing actual role template");
    expect(role.permissions).not.toContain(permission);
    state.membership = { roleName, permissions: [...role.permissions] };
    expect(() => render(<OrgProvider><LanguageProvider><Page /></LanguageProvider></OrgProvider>)).not.toThrow();
    expect(screen.getByRole("heading", { name: "Access Not Allowed" })).toBeTruthy();
  });
}

test("the sold view of deals mounts no protected subscription for a refused role or before membership", () => {
  state.search = "view=sold";
  const role = DEFAULT_ROLE_TEMPLATES.find((candidate) => candidate.name === "RECEPTION");
  if (!role) throw new Error("Missing actual role template");
  state.membership = { roleName: "RECEPTION", permissions: [...role.permissions] };
  expect(() => render(<OrgProvider><LanguageProvider><DealsPage /></LanguageProvider></OrgProvider>)).not.toThrow();
  expect(screen.getByRole("heading", { name: "Access Not Allowed" })).toBeTruthy();
  cleanup();
  state.membership = undefined;
  expect(() => render(<OrgProvider><LanguageProvider><DealsPage /></LanguageProvider></OrgProvider>)).not.toThrow();
  expect(screen.queryByRole("heading", { name: "Access Not Allowed" })).toBeNull();
});

test("a custom role without view:users or view:customers is refused by Team and Customers before protected subscriptions mount", () => {
  const template = DEFAULT_ROLE_TEMPLATES.find((candidate) => candidate.name === "SALES");
  if (!template) throw new Error("Missing actual role template");
  for (const { name, permission, Page } of customRolePages) {
    expect(template.permissions).toContain(permission);
    state.membership = { roleName: "CUSTOM", permissions: template.permissions.filter((held) => held !== permission) };
    expect.soft(() => render(<OrgProvider><LanguageProvider><Page /></LanguageProvider></OrgProvider>), name).not.toThrow();
    expect.soft(screen.queryByRole("heading", { name: "Access Not Allowed" }), name).not.toBeNull();
    cleanup();
  }
});

for (const { name, Page } of [...pages, ...customRolePages]) {
  test(`${name} waits for membership before protected subscriptions mount`, () => {
    state.membership = undefined;
    expect(() => render(<OrgProvider><LanguageProvider><Page /></LanguageProvider></OrgProvider>)).not.toThrow();
    expect(screen.queryByRole("heading", { name: "Access Not Allowed" })).toBeNull();
  });
}
