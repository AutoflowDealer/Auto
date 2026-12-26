import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import SalesHomePage from "@/app/(dashboard)/[orgId]/sales/page";
import { dictionaries } from "@/lib/i18n/dictionaries";

const NOW = Date.UTC(2026, 11, 22, 7);
const DAY = 86_400_000;
const SELLER = ["view:sales", "view:customers", "view:vehicles"];
const MANAGER = [...SELLER, "create:sales"];

const state = vi.hoisted(() => ({
  permissions: [] as string[],
  search: "",
  answers: {} as Record<string, unknown>,
  given: new Map<string, unknown>(),
  asked: [] as { name: string; args: Record<string, unknown> }[],
  sent: [] as { name: string; args: Record<string, unknown> }[],
  refuse: null as string | null,
  said: [] as string[],
  pushed: [] as string[],
  locale: "en" as "en" | "ar",
  wizard: null as null | Record<string, unknown>,
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  const read = (ref: never, args: Record<string, unknown> | "skip") => {
    if (args === "skip") return undefined;
    const name = getFunctionName(ref);
    state.asked.push({ name, args });
    const answer = state.answers[name];
    if (typeof answer !== "function") return answer;
    // The real client gives back the same object until the server sends another.
    const key = JSON.stringify([name, args, state.permissions]);
    if (!state.given.has(key)) state.given.set(key, answer(args));
    return state.given.get(key);
  };
  const orThrow = (result: unknown) => {
    if (result instanceof Error) throw result;
    return result;
  };
  return {
    useQuery: (ref: never, args: never) => orThrow(read(ref, args)),
    useQueries: (queries: Record<string, { query: never; args: never }>) =>
      Object.fromEntries(Object.entries(queries).map(([key, { query, args }]) => [key, read(query, args)])),
    usePaginatedQuery: (ref: never, args: never) => {
      const rows = orThrow(read(ref, args)) as unknown[] | undefined;
      return { results: rows ?? [], status: rows ? "Exhausted" : "LoadingFirstPage", loadMore: () => {} };
    },
    useConvex: () => ({ query: async (ref: never, args: never) => orThrow(read(ref, args)) }),
    useMutation: (ref: never) => async (args: Record<string, unknown>) => {
      const name = getFunctionName(ref);
      state.sent.push({ name, args });
      if (state.refuse) throw new Error(state.refuse);
      if (name === "wizardDrafts:clearDraft") {
        const current = state.answers["wizardDrafts:getMyDraft"] as { _id: string; savedAt: number } | null;
        const expected = args.expected as { id: string; savedAt: number };
        return current && (current._id !== expected.id || current.savedAt !== expected.savedAt) ? "changed" : "cleared";
      }
      return "app1";
    },
  };
});
vi.mock("next/navigation", () => ({
  usePathname: () => "/org1/sales",
  useSearchParams: () => new URLSearchParams(state.search),
  useRouter: () => ({ push: (to: string) => state.pushed.push(to), replace: () => {} }),
}));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org1" }) }));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({
    locale: state.locale,
    isRtl: state.locale === "ar",
    t: (key: keyof typeof dictionaries.en) => dictionaries[state.locale][key] ?? key,
  }),
}));
vi.mock("@/components/ui/sonner", () => ({
  toast: { success: (text: string) => state.said.push(text), error: (text: string) => state.said.push(text) },
}));
// Other screens, opened from here with what this page gives them.
vi.mock("@/components/sales/SalesWizard", () => ({
  SalesWizard: (props: Record<string, unknown>) => {
    state.wizard = props;
    return <p>the wizard</p>;
  },
}));
vi.mock("@/components/sales/SaleTrailDialog", () => ({
  SaleTrailDialog: ({ saleId }: { saleId: string | null }) => (saleId ? <p>trail of {saleId}</p> : null),
}));
vi.mock("@/components/sales/wizard/steps/Step4QuoteSuccess", () => ({
  Step4QuoteSuccess: (props: { quoteId: string; paymentType: string; selectedVehicle?: { model: string } }) => (
    <p>
      selling {props.quoteId} {props.paymentType} {props.selectedVehicle?.model}
    </p>
  ),
}));

type Row = Record<string, unknown> & { waitingOn: string };
const quote = (id: string, step: string, facts: object = {}): Row => ({
  quoteId: id, customerId: `c-${id}`, customerName: `Customer ${id}`, vehicle: `2020 Kia Rio ${id}`, price: 12_500,
  financed: false, mine: true, createdAt: NOW - 3 * DAY, step, waitingOn: "US", ...facts,
});
const board = (rows: Row[], facts: object = {}) => ({
  currency: "JOD", rows, complete: true,
  counts: { open: rows.length, ours: rows.filter((row) => row.waitingOn === "US").length },
  ...facts,
});
const ROWS = [
  quote("send", "SEND"),
  quote("deal", "MAKE_DEAL"),
  quote("wait", "CUSTOMER_ANSWER", { waitingOn: "CUSTOMER" }),
  quote("money", "CONFIRM_DEPOSIT", { waitingOn: "ACCOUNTANT", since: NOW - 2 * DAY }),
];
const older = (rows: string[], facts: object = {}) => ({
  currency: "JOD", isDone: true, continueCursor: null, complete: true,
  page: rows.map((id) => ({
    quoteId: id, customerId: `c-${id}`, customerName: `Customer ${id}`, vehicle: `2019 Kia ${id}`, price: 9_000,
    financed: false, mine: true, createdAt: NOW - 90 * DAY, outcome: "CLOSED",
  })),
  ...facts,
});
const SOLD = [
  { _id: "s1", vehicleSummary: "2018 Kia", customerName: "Buyer", salespersonName: "Rami", salePrice: 8_000, saleDate: NOW - 2 * DAY },
];
const NOTHING_NEEDED = "Nothing is needed from us now";
const askedFor = (name: string) => state.asked.filter((one) => one.name === name).at(-1)?.args;
const press = (name: string | RegExp, inside: HTMLElement = document.body) =>
  fireEvent.click(within(inside).getByRole("button", { name }));
const item = (id: string) => screen.getByRole("button", { name: new RegExp(`^2020 Kia Rio ${id}`) }).closest("li")!;
const dialog = () => screen.getByRole("dialog");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.spyOn(console, "error").mockImplementation(() => {});
  state.given.clear();
  Object.assign(state, {
    permissions: [...MANAGER], search: "", asked: [], sent: [], refuse: null, said: [], pushed: [], locale: "en", wizard: null,
    answers: {
      "memberships:getMyMembership": () => ({ userId: "me", permissions: state.permissions, isSystemOwnerRole: false }),
      "orgSettings:get": { enabledPaymentTypes: ["CASH", "INSTALLMENT"] },
      "wizardDrafts:getMyDraft": null,
      "approvals:listMyPendingApprovals": [],
      "quoteBoard:open": board(ROWS),
      "quotes:get": ({ quoteId }: { quoteId: string }) => ({ status: quoteId === "send" ? "DRAFT" : "SHARED" }),
      "customers:get": { _id: "c1", firstName: "Sample", lastName: "Buyer", phone: "+962790000000" },
      "sales:list": [],
    },
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("the board", () => {
  test("it says whose turn it is, and starts with the quote nearest to a sale", () => {
    render(<SalesHomePage />);
    expect(screen.getByRole("heading", { name: "The team has 4 open quotes. 2 are our turn." })).toBeTruthy();
    expect(screen.getByText(/Start with this one/).textContent).toContain("2020 Kia Rio deal");
    expect(within(screen.getByRole("region", { name: /^Our turn/ })).getAllByRole("listitem")).toHaveLength(2);
    expect(within(item("wait")).getByText(/Waiting for the customer's answer/)).toBeTruthy();
  });

  test("the team's quotes for whoever records sales, a person's own first for the others", () => {
    render(<SalesHomePage />);
    expect(askedFor("quoteBoard:open")).toEqual({ orgId: "org1" });
    press("Mine");
    expect(askedFor("quoteBoard:open")).toEqual({ orgId: "org1", mine: true });
    cleanup();
    state.permissions = SELLER;
    render(<SalesHomePage />);
    expect(askedFor("quoteBoard:open")).toEqual({ orgId: "org1", mine: true });
  });

  test("without the permission to record sales the row says who carries on, and offers no button", () => {
    state.permissions = SELLER;
    render(<SalesHomePage />);
    expect(screen.queryByRole("button", { name: /^Open the deal/ })).toBeNull();
    expect(screen.getByText(/Start with this one/).textContent).toContain("2020 Kia Rio send");
    press(/^2020 Kia Rio deal/);
    expect(within(item("deal")).getByText(/Someone who may record sales carries on/)).toBeTruthy();
  });

  test("nothing is needed only when every read behind it has answered and nothing waits", () => {
    const calm = () => {
      render(<SalesHomePage />);
      const said = screen.queryByText(NOTHING_NEEDED) !== null;
      cleanup();
      return said;
    };
    state.answers["quoteBoard:open"] = board([ROWS[2]]);
    expect(calm()).toBe(true);
    for (const [name, answer] of [
      ["quoteBoard:open", undefined],
      ["quoteBoard:open", board([ROWS[2]], { complete: false })],
      ["quoteBoard:open", board([])],
      ["wizardDrafts:getMyDraft", undefined],
      ["wizardDrafts:getMyDraft", { paymentType: "CASH", currentStep: 2, wizardData: {}, savedAt: NOW }],
      ["approvals:listMyPendingApprovals", undefined],
      ["approvals:listMyPendingApprovals", new Error("x")],
      ["approvals:listMyPendingApprovals", [{ _id: "a", status: "APPROVED", vehicleSummary: "Car", requestedProfit: 1 }]],
    ] as const) {
      const before = state.answers[name];
      state.answers[name] = answer;
      expect(calm(), `${name}: ${JSON.stringify(answer)}`).toBe(false);
      state.answers[name] = before;
    }
    state.permissions = ["view:sales", "view:customers", "create:sales"];
    expect(calm(), "approvals that may not be read are not known").toBe(false);
  });

  test("a board that was not read whole gives no total anywhere", () => {
    state.answers["quoteBoard:open"] = board(ROWS, { complete: false });
    render(<SalesHomePage />);
    expect(screen.getByRole("heading", { name: "The team has at least 4 open quotes. Our turn on at least 2." })).toBeTruthy();
    expect(screen.getByText(/There may be more/)).toBeTruthy();
    expect(screen.getByRole("heading", { level: 3, name: "Our turn" })).toBeTruthy();
    cleanup();
    state.answers["quoteBoard:open"] = board([], { complete: false });
    render(<SalesHomePage />);
    expect(screen.queryByText(/no open quotes/)).toBeNull();
    expect(screen.getByRole("heading", { name: /could not read the open quotes/ })).toBeTruthy();
  });

  test("a failed read says so and leaves the new sale working; another try reads again", () => {
    state.answers["quoteBoard:open"] = new Error("x");
    render(<SalesHomePage />);
    expect(screen.getByText(/The quotes could not be loaded/)).toBeTruthy();
    expect(screen.queryByText(/no open quotes/)).toBeNull();
    state.answers["quoteBoard:open"] = board(ROWS);
    press("Try again");
    expect(item("send")).toBeTruthy();
  });

  test("a person who may not see customers can still sell, and the board is not asked for", () => {
    state.permissions = ["view:sales", "create:sales"];
    render(<SalesHomePage />);
    expect(askedFor("quoteBoard:open")).toBeUndefined();
    expect(askedFor("approvals:listMyPendingApprovals")).toBeUndefined();
    expect(screen.getByText(/for people who may see customers/)).toBeTruthy();
    press("New sale");
    expect(screen.getByText("the wizard")).toBeTruthy();
  });

  test("a car this person may not see is not named, and its customer stands in", () => {
    state.permissions = ["view:sales", "view:customers", "create:sales"];
    state.answers["quoteBoard:open"] = board([quote("x", "MAKE_DEAL", { vehicle: null })]);
    render(<SalesHomePage />);
    expect(within(screen.getByRole("listitem")).getByRole("button", { name: "Open the deal: Customer x" })).toBeTruthy();
    press(/^Customer x/);
    expect(screen.queryByRole("button", { name: "Print it" })).toBeNull();
  });
});

describe("the next step", () => {
  test("what the server refuses stays in the dialog, in its own words, and nothing is said to be done", async () => {
    state.refuse = "This vehicle is held by another deal.";
    render(<SalesHomePage />);
    press("Open the deal: 2020 Kia Rio deal", item("deal"));
    await act(async () => press("Open the deal", dialog()));
    expect(state.sent).toEqual([{ name: "applications:createFromQuote", args: { orgId: "org1", quoteId: "deal" } }]);
    expect(within(dialog()).getByRole("alert").textContent).toContain("held by another deal");
    expect(state.said).toEqual([]);
    expect(state.pushed).toEqual([]);
  });

  test("the deal opens on its own page", async () => {
    render(<SalesHomePage />);
    press("Open the deal: 2020 Kia Rio deal", item("deal"));
    await act(async () => press("Open the deal", dialog()));
    await waitFor(() => expect(state.pushed).toHaveLength(1));
    expect(state.pushed[0]).toContain("app1");
  });

  test.each([
    ["Customer agreed: 2020 Kia Rio wait", "wait", "Yes, the customer agreed", "ACCEPTED"],
    ["Send it: 2020 Kia Rio send", "send", "I sent it", "SHARED"],
  ])("%s", async (button, id, ok, status) => {
    render(<SalesHomePage />);
    press(button, item(id));
    await act(async () => press(ok, dialog()));
    expect(state.sent).toEqual([{ name: "quotes:updateQuoteStatus", args: { orgId: "org1", quoteId: id, status } }]);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  test.each([
    ["Customer agreed: 2020 Kia Rio wait", "wait", "Yes, the customer agreed", { status: "EXPIRED" }],
    ["Customer agreed: 2020 Kia Rio wait", "wait", "Yes, the customer agreed", { status: "SHARED", supersededAt: NOW }],
    ["Send it: 2020 Kia Rio send", "send", "I sent it", { status: "ACCEPTED" }],
  ])("a colleague's answer is not written over: %s", async (button, id, ok, now) => {
    render(<SalesHomePage />);
    press(button, item(id));
    state.answers["quotes:get"] = now;
    await act(async () => press(ok, dialog()));
    expect(state.sent).toEqual([]);
    expect(within(dialog()).getByRole("alert").textContent).toContain("Someone changed this quote");
  });

  test.each([
    ["an accepted quote is closed when the customer says no", "ACCEPTED", 1],
    ["a quote that is no longer accepted is not closed from an old row", "SHARED", 0],
  ])("%s", async (_, status, sent) => {
    render(<SalesHomePage />);
    press(/^2020 Kia Rio deal/, item("deal"));
    press("The customer said no", item("deal"));
    state.answers["quotes:get"] = { status };
    await act(async () => press("Close the quote", dialog()));
    expect(state.sent).toHaveLength(sent);
  });

  test("a quote whose application a colleague opened meanwhile is not closed, although it is still accepted", async () => {
    render(<SalesHomePage />);
    press(/^2020 Kia Rio deal/, item("deal"));
    press("The customer said no", item("deal"));
    state.answers["quotes:get"] = { status: "ACCEPTED" };
    state.answers["quoteBoard:open"] = board([]);
    await act(async () => press("Close the quote", dialog()));
    expect(state.sent).toEqual([]);
    expect(within(dialog()).getByRole("alert").textContent).not.toBe("");
  });

  test("a quote that could not be read again is not answered", async () => {
    render(<SalesHomePage />);
    press("Customer agreed: 2020 Kia Rio wait", item("wait"));
    state.answers["quotes:get"] = new Error("x");
    await act(async () => press("Yes, the customer agreed", dialog()));
    expect(state.sent).toEqual([]);
    expect(within(dialog()).getByRole("alert").textContent).not.toBe("");
  });

  test.each([
    ["NO_TARGET_RECORDED", "No quotation is recorded"],
    ["RULES_UNAVAILABLE", "AutoFlow could not calculate the quotation"],
  ])("without a figure (%s) the application may start, and the dialog says why there is none", async (reason, says) => {
    state.answers["quoteBoard:open"] = board([quote("fin", "START_APPLICATION", { financed: true })]);
    state.answers["financingEconomics:previewCreationQuotation"] = { available: false, reason };
    render(<SalesHomePage />);
    press(/^Start the application/, item("fin"));
    expect(dialog().textContent).toContain(says);
    await act(async () => press("Start the application", dialog()));
    expect(state.sent).toHaveLength(1);
    expect(state.sent[0].args.confirmedCalculatedQuotationMinor).toBeUndefined();
  });

  test("sending again changes nothing about the quote", () => {
    render(<SalesHomePage />);
    press(/^2020 Kia Rio wait/);
    press("Send it again");
    expect(within(dialog()).queryByRole("button", { name: "I sent it" })).toBeNull();
    expect(within(dialog()).getByRole("link", { name: "Open WhatsApp" }).getAttribute("href")).toContain("962790000000");
  });

  test("while a deposit waits the quote cannot be closed, and only who may confirm is sent to do it", () => {
    render(<SalesHomePage />);
    press(/^2020 Kia Rio money/);
    expect(within(item("money")).getByText(/Asked for 2 days ago/)).toBeTruthy();
    expect(within(item("money")).queryByRole("button", { name: "The customer said no" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Go to the approvals" })).toBeNull();
    cleanup();
    state.permissions = [...MANAGER, "confirm:finance_disbursement"];
    render(<SalesHomePage />);
    press(/^2020 Kia Rio money/);
    expect(screen.getByRole("link", { name: "Go to the approvals" }).getAttribute("href")).toBe("/org1/approvals");
  });

  test.each([
    ["is being calculated", undefined],
    ["could not be read", new Error("x")],
    ["is in a currency that cannot be written", { available: true, submittedQuotationMinor: 5, currency: "???" }],
  ])("no finance application starts while its figure %s", (_, answer) => {
    state.answers["quoteBoard:open"] = board([quote("fin", "START_APPLICATION", { financed: true })]);
    state.answers["financingEconomics:previewCreationQuotation"] = answer;
    render(<SalesHomePage />);
    press(/^Start the application/, item("fin"));
    expect(within(dialog()).queryByRole("button", { name: "Start the application" })).toBeNull();
    expect(within(dialog()).queryByText(/No quotation is recorded/)).toBeNull();
  });

  test("the figure that was shown is the one agreed to", async () => {
    state.answers["quoteBoard:open"] = board([quote("fin", "START_APPLICATION", { financed: true })]);
    state.answers["financingEconomics:previewCreationQuotation"] = { available: true, submittedQuotationMinor: 13_250_000, currency: "JOD" };
    render(<SalesHomePage />);
    press(/^Start the application/, item("fin"));
    expect(dialog().textContent).toMatch(/13,250/);
    await act(async () => press("Start the application", dialog()));
    expect(state.sent[0].args).toEqual({ orgId: "org1", quoteId: "fin", confirmedCalculatedQuotationMinor: 13_250_000 });
  });

  test.each([["changes", board([])], ["fails", new Error("x")]])("the question stays when the list behind it %s", (_, answer) => {
    const view = render(<SalesHomePage />);
    press("Customer agreed: 2020 Kia Rio wait", item("wait"));
    state.answers["quoteBoard:open"] = answer;
    view.rerender(<SalesHomePage />);
    expect(dialog().textContent).toContain("Did the customer agree?");
  });

  test("a sale recorded straight from its quote opens the wizard's last step for it", () => {
    state.answers["quoteBoard:open"] = board([quote("two", "DIRECT_SALE", { moreVehicles: 1 })]);
    state.answers["quotes:get"] = { vehicleId: "v1", vehiclePrice: 12_500, vehicleItems: [{ vehicleId: "v1", unitPrice: 12_500 }] };
    state.answers["vehicles:get"] = { _id: "v1", model: "Rio" };
    render(<SalesHomePage />);
    expect(item("two").textContent).toContain("+ 1 more car");
    press(/^Record the sale/, item("two"));
    expect(screen.getByText("selling two CASH Rio")).toBeTruthy();
    press("Back to the quotes");
    expect(item("two")).toBeTruthy();
  });

  test("a car that could not be read stops the sale, with another try", () => {
    state.answers["quoteBoard:open"] = board([quote("two", "DIRECT_SALE")]);
    state.answers["quotes:get"] = { vehicleId: "v1", vehiclePrice: 1 };
    state.answers["vehicles:get"] = new Error("x");
    render(<SalesHomePage />);
    press(/^Record the sale/, item("two"));
    expect(screen.queryByText(/^selling/)).toBeNull();
    expect(screen.getByText("The quote could not be loaded.")).toBeTruthy();
  });
});

describe("a new sale", () => {
  test("one button starts it, and none when no way to pay is switched on", () => {
    state.answers["orgSettings:get"] = { enabledPaymentTypes: ["CASH"] };
    const view = render(<SalesHomePage />);
    expect(document.querySelectorAll("#btn-new-sale")).toHaveLength(1);
    state.answers["orgSettings:get"] = { enabledPaymentTypes: [] };
    view.rerender(<SalesHomePage />);
    expect(document.getElementById("btn-new-sale")).toBeNull();
  });

  test("a customer in the address goes into the wizard, and the page says for whom", () => {
    state.search = "customerId=c1&leadId=l1";
    render(<SalesHomePage />);
    expect(screen.getByRole("heading", { name: /A quote for .?Sample Buyer.?$/ })).toBeTruthy();
    press("New sale");
    expect(state.wizard).toMatchObject({ paymentType: null, initialDraft: { leadId: "l1" }, initialCustomerId: "c1" });
  });

  test("a car to copy blocks the start until its details are here", () => {
    state.search = "sourceLikeVehicleId=v9";
    const view = render(<SalesHomePage />);
    expect((document.getElementById("btn-new-sale") as HTMLButtonElement).disabled).toBe(true);
    state.answers["vehicles:get"] = { _id: "v9", make: "Kia", model: "Rio", year: 2020, color: "White" };
    view.rerender(<SalesHomePage />);
    press("New sale");
    expect(state.wizard).toMatchObject({ initialDraft: { sourceLikeVehicle: { make: "Kia", model: "Rio", year: 2020 } } });
  });

  test.each([
    ["customerId=c1", "customers:get"],
    ["sourceLikeVehicleId=v9", "vehicles:get"],
  ])("a refused prefill read for %s leaves the new sale available", (search, query) => {
    state.search = search;
    state.answers[query] = new Error("synthetic prefill refusal");
    render(<SalesHomePage />);
    press("New sale");
    expect(state.wizard).toMatchObject({ paymentType: null, initialDraft: { sourceLikeVehicle: undefined } });
  });

  test("a plain start carries nothing over", () => {
    render(<SalesHomePage />);
    press("New sale");
    expect(state.wizard).toMatchObject({ paymentType: null, initialDraft: undefined, initialCustomerId: undefined });
  });

  test("an approved request starts with no customer, never the one in the address", () => {
    state.search = "customerId=c1";
    state.answers["approvals:listMyPendingApprovals"] = [{
      _id: "a1", vehicleId: "v1", vehicleSummary: "2020 Kia Rio", requestedProfit: 400, status: "APPROVED",
      wizardSnapshot: { paymentType: "CASH", vehiclePrice: 10_000, desiredProfit: 0 },
    }];
    render(<SalesHomePage />);
    press("Carry on with it: 2020 Kia Rio");
    expect(state.wizard).toMatchObject({ paymentType: "CASH", initialDraft: { vehicleId: "v1" } });
    expect((state.wizard as Record<string, unknown>).initialCustomer).toBeUndefined();
    expect((state.wizard as Record<string, unknown>).initialCustomerId).toBeUndefined();
  });

  test("the unfinished one goes on where it stopped, and is deleted only after a question", async () => {
    state.answers["wizardDrafts:getMyDraft"] = {
      _id: "d1", paymentType: "INSTALLMENT", currentStep: 2, wizardData: { vehicleId: "v1" }, savedAt: NOW - DAY,
    };
    render(<SalesHomePage />);
    // What it holds, not the step it was left on. Finance with no company was never chosen (D5).
    expect(screen.getByText("One car · Payment not chosen · No customer yet")).toBeTruthy();
    press("Delete the draft");
    expect(state.sent).toEqual([]);
    await act(async () => press("Delete it", dialog()));
    expect(state.sent).toEqual([{ name: "wizardDrafts:clearDraft", args: { orgId: "org1", expected: { id: "d1", savedAt: NOW - DAY } } }]);
    press("Carry on");
    expect(state.wizard).toMatchObject({
      paymentType: null,
      resumeDraft: { paymentType: "INSTALLMENT", currentStep: 2, wizardData: { vehicleId: "v1" }, selectedCustomerId: null },
    });
  });

  test("a draft that is not the one asked about is not deleted", async () => {
    const draft = { _id: "d1", paymentType: "CASH", currentStep: 2, wizardData: {}, savedAt: NOW - DAY };
    state.answers["wizardDrafts:getMyDraft"] = draft;
    render(<SalesHomePage />);
    press("Delete the draft");
    // Another tab saved it again while the question was open.
    state.answers["wizardDrafts:getMyDraft"] = { ...draft, savedAt: NOW };
    await act(async () => press("Delete it", dialog()));
    expect(state.sent).toEqual([{ name: "wizardDrafts:clearDraft", args: { orgId: "org1", expected: { id: "d1", savedAt: NOW - DAY } } }]);
    expect(within(dialog()).getByRole("alert").textContent).toContain("it was not deleted");
  });

  test("a request to the manager is withdrawn only after a question, and an approved one cannot be", async () => {
    const request = { _id: "a1", vehicleId: "v1", vehicleSummary: "2020 Kia Rio", requestedProfit: 400, status: "PENDING" };
    state.answers["approvals:listMyPendingApprovals"] = [request, { ...request, _id: "a2", vehicleSummary: "Car two", status: "APPROVED" }];
    render(<SalesHomePage />);
    expect(screen.queryByRole("button", { name: "Withdraw it: Car two" })).toBeNull();
    press("Withdraw it: 2020 Kia Rio");
    expect(state.sent).toEqual([]);
    await act(async () => press("Withdraw it", dialog()));
    expect(state.sent).toEqual([{ name: "approvals:cancelMyApproval", args: { orgId: "org1", requestId: "a1" } }]);
  });
});

describe("what is over", () => {
  test("the cars sold are read only when they are wanted, and open their trail", () => {
    state.answers["sales:list"] = SOLD;
    render(<SalesHomePage />);
    expect(askedFor("sales:list")).toBeUndefined();
    press("Last sales");
    expect(screen.getByText("20/12/2026")).toBeTruthy();
    press("See how it went: 2018 Kia");
    expect(screen.getByText("trail of s1")).toBeTruthy();
  });

  test("the last sales are shown only to a person who may see cars", () => {
    state.permissions = ["view:sales", "view:customers"];
    state.answers["sales:list"] = SOLD;
    render(<SalesHomePage />);
    expect(screen.getByText("Older quotes")).toBeTruthy();
    expect(screen.queryByText("Last sales")).toBeNull();
  });

  test("a notification opens its sale", () => {
    state.search = "highlightId=n1";
    state.answers["sales:resolveSaleHighlight"] = "s7";
    render(<SalesHomePage />);
    expect(screen.getByText("trail of s7")).toBeTruthy();
  });

  test("a sale that is open closes when the person may no longer see cars", () => {
    state.search = "highlightId=n1";
    state.answers["sales:resolveSaleHighlight"] = "s7";
    const page = render(<SalesHomePage />);
    expect(screen.getByText("trail of s7")).toBeTruthy();
    state.permissions = ["view:sales", "view:customers"];
    page.rerender(<SalesHomePage />);
    expect(screen.queryByText("trail of s7")).toBeNull();
  });

  test("a notification does not open a sale for a person who may not see cars", () => {
    state.permissions = ["view:sales", "view:customers"];
    state.search = "highlightId=n1";
    state.answers["sales:resolveSaleHighlight"] = "s7";
    render(<SalesHomePage />);
    expect(screen.getByText("Older quotes")).toBeTruthy();
    expect(screen.queryByText("trail of s7")).toBeNull();
    expect(askedFor("sales:resolveSaleHighlight")).toBeUndefined();
  });

  test("older quotes: a page cut short is read again smaller, and its rows are never called all of them", () => {
    state.search = "view=old";
    state.answers["quoteBoard:older"] = ({ paginationOpts: { numItems } }: { paginationOpts: { numItems: number } }) =>
      numItems > 6 ? older(["part"], { complete: false }) : older(["a", "b"]);
    render(<SalesHomePage />);
    expect(askedFor("quoteBoard:open")).toBeUndefined();
    expect(askedFor("quoteBoard:older")).toEqual({ orgId: "org1", mine: false, paginationOpts: { cursor: null, numItems: 6 } });
    expect(screen.queryByText(/Kia part/)).toBeNull();
    expect(screen.getByText("That is all of them.")).toBeTruthy();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "customer B" } });
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
  });

  test("older quotes that could not all be read keep what was read, and say so", () => {
    state.search = "view=old";
    state.answers["quoteBoard:older"] = ({ paginationOpts: { cursor } }: { paginationOpts: { cursor: string | null } }) =>
      cursor ? new Error("x") : older(["a"], { isDone: false, continueCursor: "next" });
    render(<SalesHomePage />);
    expect(screen.getByText(/2019 Kia a/)).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("The rest could not be read.");
    expect(screen.queryByText("That is all of them.")).toBeNull();
  });

  test("a quote that became a deal opens it; another starts a new quote for its customer", () => {
    state.search = "view=old";
    const page = older(["a", "b"]);
    Object.assign(page.page[0], { outcome: "DEAL", saleId: "s1" });
    state.answers["quoteBoard:older"] = page;
    render(<SalesHomePage />);
    expect(screen.getByRole("link", { name: /^Open the deal/ }).getAttribute("href")).toBe("/org1/sales/s1/deal");
    expect(screen.getByRole("link", { name: /^New quote/ }).getAttribute("href")).toBe("/org1/sales?customerId=c-b");
  });
});

test("Arabic says the same, with the numbers' own forms", () => {
  state.locale = "ar";
  render(<SalesHomePage />);
  expect(screen.getByRole("heading", { name: "عند الفريق 4 عروض مفتوحة. في اثنين الدور علينا." })).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/Quo[A-Z]|\{n\}|undefined/);
});
