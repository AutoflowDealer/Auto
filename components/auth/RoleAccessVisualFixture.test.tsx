/** Real mounted screens for the anonymous PR paint checks. SDK data is synthetic;
 * this does not attest membership, backend authority or authenticated routing. */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { DEFAULT_ROLE_TEMPLATES } from "@/convex/utils/permissions";
import { OrgProvider } from "@/components/providers/OrgProvider";
import { LanguageProvider } from "@/components/providers/LanguageProvider";
import ExpensesPage from "@/app/(dashboard)/[orgId]/expenses/page";
import ApprovalsPage from "@/app/(dashboard)/[orgId]/approvals/page";
import DealsPage from "@/app/(dashboard)/[orgId]/deals/page";
import LeadsPage from "@/app/(dashboard)/[orgId]/leads/page";
import LeadWorkspacePage from "@/app/(dashboard)/[orgId]/leads/[leadId]/page";
import { MarketplaceRequestsClient } from "@/app/(dashboard)/[orgId]/marketplace/requests/client";
import { QuoteDialog } from "@/components/sales/QuoteDialog";
import { toDraft } from "@/components/sales/wizard/saleDraft";
import { FinanceStep } from "@/components/sales/wizard/steps/PaymentStep";

const state = vi.hoisted(() => ({ role: "SALES", locale: "en", search: "", overridePermissions: undefined as string[] | undefined,
  values: new Map<string, unknown>() }));
vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useConvexAuth: () => ({ isAuthenticated: true }),
    useQuery: (ref: never, args: unknown) => {
      if (args === "skip") return undefined;
      const name = getFunctionName(ref);
      const role = DEFAULT_ROLE_TEMPLATES.find(item => item.name === state.role);
      if (!role) throw new Error("Missing shipped role template");
      if (name === "organizations:listMine") return [{ _id: "org-a", name: "Synthetic Dealer" }];
      if (name === "memberships:getMyMembership") return { roleName: state.overridePermissions ? "Synthetic custom lead reader" : role.name, permissions: state.overridePermissions ?? [...role.permissions] };
      if (state.values.has(name)) return state.values.get(name);
      throw new Error("Unexpected screen fixture subscription: " + name);
    },
    useQueries: (asked: Record<string, { query: never }>) =>
      Object.fromEntries(Object.entries(asked).map(([key, { query }]) => {
        const name = getFunctionName(query);
        if (!state.values.has(name)) throw new Error("Unexpected screen fixture subscription: " + name);
        return [key, state.values.get(name)];
      })),
    usePaginatedQuery: (ref: never, args: unknown) => {
      if (args !== "skip" && !state.values.has(getFunctionName(ref))) throw new Error("Unexpected paginated fixture subscription: " + getFunctionName(ref));
      return { results: [], status: "Exhausted", loadMore: vi.fn() };
    },
    useMutation: () => vi.fn(), useAction: () => vi.fn(),
  };
});
vi.mock("next/navigation", () => ({ useParams: () => ({ orgId: "org-a", leadId: "lead-a" }),
  usePathname: () => "/org-a/expenses", useSearchParams: () => new URLSearchParams(state.search),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));

beforeEach(() => {
  state.values.clear();
  state.search = "";
  state.overridePermissions = undefined;
  vi.stubGlobal("localStorage", { getItem: () => state.locale, setItem: () => {} });
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const mount = (node: React.ReactNode) => render(<OrgProvider><LanguageProvider>{node}</LanguageProvider></OrgProvider>);
// PageFrame cancels the shell's padding on <main>, so the lead pages need that padding here to be as wide as in the app.
// The shell's scrolling is left out: it would hide a page that is too wide from the browser check.
const SHELL_PADDING = "p-3 sm:p-4 md:p-6 lg:p-8";
const mountInShell = (page: React.ReactNode) => mount(<main className={SHELL_PADDING}>{page}</main>);

test("the shell still has the padding used for the lead pages", () => {
  expect(readFileSync(resolve("app/(dashboard)/[orgId]/layout.tsx"), "utf8")).toContain(`overflow-y-auto ${SHELL_PADDING} `);
});

function capture(name: string) {
  const dir = process.env.ROLE_ACCESS_VISUAL_FIXTURE_DIR;
  if (dir) { mkdirSync(dir, { recursive: true }); writeFileSync(resolve(dir, `${name}-${state.locale}.html`), document.body.innerHTML); }
  cleanup();
}

test.each(["en", "ar"])("real role-access screen fixtures %s", async locale => {
  state.locale = locale;
  state.role = "SALES";
  mount(<ExpensesPage />);
  expect(screen.getByRole("heading", { name: locale === "en" ? "Access Not Allowed" : "الوصول غير مسموح" })).toBeTruthy();
  capture("denied-expenses");

  state.role = "RECEPTION";
  state.overridePermissions = ["view:leads", "view:org"];
  state.values.set("orgSettings:get", null);
  state.values.set("orgSettings:getLogoUrl", null);
  state.values.set("leads:list", []);
  state.values.set("orgPipelineStages:list", []);
  state.values.set("leadReplies:waiting", { complete: true, leads: [] });
  state.values.set("dashboardShowroom:quietLeads", { activeCount: 0, quietCount: 0, unassignedQuietCount: 0, longestQuietDays: null, complete: true });
  state.values.set("memberships:list", []);
  mountInShell(<LeadsPage />);
  expect(screen.queryByRole("button", { name: locale === "en" ? "Add a lead" : "ضيف مهتم" })).toBeNull();
  expect(screen.queryByRole("dialog")).toBeNull();
  capture("lead-reader");
  state.values.set("leads:get", {
    _id: "lead-a", _creationTime: 1_700_000_000_000, orgId: "org-a", customerId: "customer-a",
    stage: "NEW", source: "Website", customer: { _id: "customer-a", firstName: "Synthetic", lastName: "Buyer" },
    vehicle: null, assignedUser: null,
  });
  state.values.set("leadActivities:listForLead", []);
  state.values.set("leads:customerMessages", { messages: [], total: 0, waitingCount: 0, unansweredCount: 0 });
  mountInShell(<LeadWorkspacePage />);
  expect(screen.getByRole("heading", { name: "Synthetic Buyer" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: locale === "en" ? "Edit" : "عدّل" })).toBeNull();
  expect(screen.queryByRole("dialog")).toBeNull();
  capture("lead-reader-detail");
  state.overridePermissions = undefined;

  state.role = "ACCOUNTANT";
  state.values.set("orgSettings:get", null);
  state.values.set("approvalFeed:waiting", undefined);
  const nothingWaits = locale === "en" ? "No requests are waiting for you." : "ما في طلبات ناطرة قرارك.";
  mountInShell(<ApprovalsPage />);
  expect(screen.getByTestId("approvals-loading")).toBeTruthy();
  expect(screen.queryByText(nothingWaits)).toBeNull();
  capture("deposit-loading");
  state.values.set("approvalFeed:waiting", { items: [], cappedKinds: [], unreadKinds: [] });
  mountInShell(<ApprovalsPage />);
  expect(screen.getByText(nothingWaits)).toBeTruthy();
  expect(screen.queryByTestId("approvals-loading")).toBeNull();
  capture("deposit-empty");

  state.role = "RECEPTION";
  state.values.set("orgLeadSources:listForLeads", [{ _id: "source-a", label: "Synthetic configured channel" }]);
  for (const name of ["customers:selectorOptions", "vehicles:selectorOptions", "vehicles:listAll", "memberships:list", "orgCustomFields:list"]) state.values.set(name, []);
  const addLead = () => {
    mountInShell(<LeadsPage />);
    fireEvent.click(screen.getByRole("button", { name: locale === "en" ? "Add a lead" : "ضيف مهتم" }));
    expect(screen.getByRole("dialog")).toBeTruthy();
    return screen.getByRole<HTMLSelectElement>("combobox", { name: locale === "en" ? "How they reached us" : "كيف وصلنا" });
  };
  const source = addLead();
  fireEvent.change(source, { target: { value: "Synthetic configured channel" } });
  expect(source.value).toBe("Synthetic configured channel");
  capture("lead-source");

  state.values.set("orgLeadSources:listForLeads", undefined);
  expect(within(addLead()).queryAllByRole("option")).toHaveLength(0);
  capture("lead-source-loading");

  state.role = "ACCOUNTANT";
  for (const name of ["finance:listCompanies", "documents:listRules", "sales:list"]) state.values.set(name, []);
  state.values.set("orgCustomerStatuses:listForQuotes", [{ _id: "status-a", label: "Synthetic eligibility" }]);
  state.search = "view=sold";
  mountInShell(<DealsPage />);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByText(locale === "en" ? "No sales found." : "ما في بيوع مسجلة.")).toBeTruthy();
  capture("sales-empty");
  state.search = "";

  state.values.set("approvals:profitApprovalStatus", { status: "NOT_REQUIRED", margin: 1, minimumProfit: 0 });
  mount(<FinanceStep draft={toDraft({ vehicleId: "", vehiclePrice: 0, desiredProfit: 0, downPayment: 0, termMonths: 60 })}
    dispatch={vi.fn()} verdicts={[]} blocker={null} onNext={vi.fn()} onBack={vi.fn()} />);
  expect(screen.getByText("Synthetic eligibility")).toBeTruthy();
  capture("quote-choice");

  state.values.set("orgCustomerStatuses:listForQuotes", undefined);
  state.values.set("customers:list", []);
  mount(<QuoteDialog open onOpenChange={vi.fn()} />);
  expect(screen.getByText(locale === "en" ? "Loading customer statuses…" : "جارٍ تحميل حالات العميل…")).toBeTruthy();
  expect(screen.queryByText(locale === "en" ? "No customer statuses configured yet — set them up in Settings, under Lead sources." : "لم يتم تكوين حالات العميل بعد — قم بإعدادها في الإعدادات، في صفحة «من وين بيجوا المهتمين».")).toBeNull();
  capture("quote-status-loading");

  state.overridePermissions = ["marketplace:respond", "view:org"];
  state.values.set("marketplaceResponses:listForOrg", [{ requestId: "request-a", status: "MATCHED", matchedAt: 1_700_000_000_000, buyerFirstName: "Synthetic Buyer", buyerCity: "Synthetic City", paymentType: "CASH", buyerTimeframe: "ASAP", buyerIntent: "HOT", make: "Synthetic Make", model: "Synthetic Model", latestResponse: null }]);
  state.values.set("marketplaceTradeIns:listForOrg", []);
  const reply = () => {
    mountInShell(<MarketplaceRequestsClient />);
    fireEvent.click(screen.getByRole("button", { name: locale === "en" ? "Reply to Synthetic Buyer" : "رد على Synthetic Buyer" }));
  };
  const kind = (en: string, ar: string) => screen.getByRole<HTMLInputElement>("radio", { name: locale === "en" ? en : ar });
  // The picture is made from markup, which does not carry what a person chose: write the choice into it.
  const keepChoices = () => screen.getAllByRole<HTMLInputElement>("radio").forEach((radio) => radio.toggleAttribute("checked", radio.checked));
  reply();
  expect(kind("We have a similar one", "عنا سيارة مشابهة").checked).toBe(true);
  keepChoices();
  capture("marketplace-default");
  reply();
  fireEvent.click(kind("Not available", "مش متوفرة"));
  expect(kind("Not available", "مش متوفرة").checked).toBe(true);
  expect(screen.getByRole("button", { name: locale === "en" ? "Save the answer" : "سجّل الرد" })).toBeTruthy();
  keepChoices();
  capture("marketplace-reply");

  const trade = { _id: "trade-a", status: "PENDING", createdAt: 1_700_000_000_000, buyerFirstName: "Sanad",
    currentMake: "Hyundai", currentModel: "Accent", currentYear: 2016, currentMileage: 120000, condition: "GOOD" };
  const buyers = "marketplaceResponses:listForOrg";
  const trades = "marketplaceTradeIns:listForOrg";
  const market = () => mountInShell(<MarketplaceRequestsClient />);
  state.values.set(trades, [trade]);
  market();
  expect(document.querySelectorAll("summary")).toHaveLength(2);
  capture("market-list");

  state.values.set(buyers, []);
  market();
  fireEvent.click(screen.getByRole("button", { name: locale === "en" ? "Make Sanad an offer" : "اعرض سعر على Sanad" }));
  fireEvent.change(within(screen.getByRole("dialog")).getByRole("textbox"), { target: { value: "8249.999" } });
  fireEvent.click(screen.getByRole("button", { name: locale === "en" ? "Review before sending" : "راجع قبل الإرسال" }));
  expect(await screen.findByRole("button", { name: locale === "en" ? "Send the offer" : "ابعت العرض" })).toBeTruthy();
  capture("market-review");

  state.values.set(trades, []);
  market();
  expect(screen.getByTestId("market-empty")).toBeTruthy();
  capture("market-empty");
  state.values.set(trades, undefined);
  market();
  expect(screen.queryByTestId("market-empty")).toBeNull();
  capture("market-loading");
  state.values.set(trades, new Error("Synthetic unavailable list"));
  market();
  expect(screen.getByRole("alert")).toBeTruthy();
  capture("market-failed");
});
