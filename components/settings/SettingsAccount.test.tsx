/**
 * SCRUM-1207: the "Plan and billing" and "What you told us" settings pages. Real pages, dialogs,
 * plans and words; only the server is replaced.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ConvexError } from "convex/values";
import BillingPage from "@/app/(dashboard)/[orgId]/settings/billing/page";
import FeedbackPage from "@/app/(dashboard)/[orgId]/settings/feedback/page";
import { FeedbackWidget } from "@/components/feedback/FeedbackWidget";
import { PLANS } from "@/convex/utils/subscriptionFeatures";
import { dictionaries } from "@/lib/i18n/dictionaries";

const server = vi.hoisted(() => ({
  rows: {} as Record<string, unknown>,
  sent: [] as [string, Record<string, unknown>][],
  answer: async (): Promise<unknown> => null,
  locale: "en" as "en" | "ar",
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  const write = (ref: never) => (args: Record<string, unknown>) => {
    server.sent.push([getFunctionName(ref), args]);
    return server.answer();
  };
  return {
    useQuery: (ref: never) => {
      const row = server.rows[getFunctionName(ref)];
      if (row instanceof Error) throw row;
      return row;
    },
    useAction: write,
    useMutation: write,
  };
});
vi.mock("next/navigation", () => ({ usePathname: () => "/org-a/settings/billing" }));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org-a" }) }));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({
    locale: server.locale,
    isRtl: server.locale === "ar",
    t: (key: string) => (dictionaries[server.locale] as Record<string, string>)[key] ?? key,
  }),
}));

type PlanId = keyof typeof PLANS;
/** What the server answers: a plan that is not active works as the Free plan (`getOrgPlan`). */
function dealer(plan: PlanId, { status = "active", cars = 1, people = 1, end = null as number | null } = {}) {
  const works = PLANS[status === "active" ? plan : "free"];
  Object.assign(server.rows, {
    "subscriptions:getMySubscription": { plan, status, planDetails: works, currentPeriodEnd: end },
    "subscriptions:getUsageStats": {
      vehicleCount: cars, memberCount: people, maxVehicles: works.maxVehicles, maxUsers: works.maxUsers,
    },
  });
}

const problem = {
  _id: "f1", type: "BUG", status: "OPEN", title: "Printing", description: "Two sheets", createdAt: new Date(2026, 11, 17, 10).getTime(),
  url: "/org-a/vehicles/v1/edit", adminReply: "Fixed", adminRepliedAt: new Date(2026, 11, 18, 10).getTime(),
};
const idea = { _id: "f2", type: "FEATURE", status: "OPEN", title: "Quotes", createdAt: new Date(2026, 11, 9, 10).getTime(), url: "/org-a/nowhere/9" };

beforeEach(() => {
  server.sent = [];
  server.locale = "en";
  server.answer = async () => null;
  server.rows = {
    "subscriptions:getPlans": Object.values(PLANS),
    "subscriptions:getShowPricing": true,
    "feedback:myList": [problem, idea],
  };
  dealer("starter");
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const row = (name: string) => {
  const found = screen.getAllByRole("listitem").find((item) => within(item).queryByRole("heading", { name }));
  if (!found) throw new Error(`no row called ${name}`);
  return within(found);
};
const dialog = () => within(screen.getByRole("dialog"));
const press = (where: Pick<typeof screen, "getByRole">, name: string | RegExp) =>
  fireEvent.click(where.getByRole("button", { name }));

describe.each([
  ["plan", BillingPage, ["subscriptions:getMySubscription", "subscriptions:getUsageStats", "subscriptions:getPlans"]],
  ["feedback", FeedbackPage, ["feedback:myList"]],
] as const)("the %s page when a read does not answer", (_name, Page, reads) => {
  test.each(reads)("%s: failed or empty, the page says so and another try works", (read) => {
    const good = server.rows[read];
    for (const bad of [null, new Error("Server Error")]) {
      server.rows[read] = bad;
      render(<Page />);
      expect(screen.getByRole("alert")).toBeTruthy();
      server.rows[read] = good;
      press(screen, "Try again");
      expect(screen.queryByRole("alert")).toBeNull();
      cleanup();
    }
  });
  test.each(reads)("%s: still on its way, the page only says that it is loading", (read) => {
    server.rows[read] = undefined;
    render(<Page />);
    expect(screen.getByRole("status").textContent).toMatch(/^Loading/);
    expect(screen.queryByRole("listitem")).toBeNull();
  });
});

describe("plan and billing", () => {
  test("a plan that stopped is not called the plan now: the Free plan is what works", () => {
    dealer("professional", { status: "past_due", cars: 20, people: 2 });
    render(<BillingPage />);
    expect(row("Professional").getByText("Payment is late")).toBeTruthy();
    expect(row("Free").getByText("What works now")).toBeTruthy();
    expect(screen.queryByText("Your plan now")).toBeNull();
    expect(screen.getByText("20 of 15")).toBeTruthy();
  });

  test.each(["past_due", "cancelled", "expired"])("a dealer whose paid plan is %s can still ask to be moved to Free", async (status) => {
    dealer("professional", { status });
    render(<BillingPage />);
    expect(row("Free").getByText("What works now")).toBeTruthy();
    press(row("Free"), /^Ask for it/);
    expect(dialog().getByRole("heading", { name: "Ask for the Free plan" })).toBeTruthy();
    fireEvent.change(dialog().getByRole("textbox", { name: /number to call/ }), { target: { value: "0790000100" } });
    press(dialog(), "Send the request");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(server.sent).toEqual([
      ["subscriptions:requestUpgrade", { orgId: "org-a", targetPlan: "free", phone: "0790000100", message: undefined }],
    ]);
  });

  test("over a limit, the page says by how much and what is refused", () => {
    dealer("starter", { cars: 61, people: 5 });
    render(<BillingPage />);
    const now = screen.getByRole("region", { name: /11 cars more than the plan takes/ });
    expect(within(now).getByText("61 of 50")).toBeTruthy();
    expect(within(now).getByText(/new car form refuses/)).toBeTruthy();
    expect(within(now).getByText(/Nobody new can join/)).toBeTruthy();
  });

  test("no limit is said in words, and nothing bigger is offered", () => {
    dealer("enterprise", { cars: 900, people: 40 });
    render(<BillingPage />);
    expect(screen.getAllByText("No limit")).toHaveLength(2);
    expect(screen.queryByText(/-1/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Ask for a bigger plan" })).toBeNull();
  });

  test("the free plan shows no end, even with an old date left on it", () => {
    dealer("free", { end: new Date(2026, 5, 1).getTime() });
    render(<BillingPage />);
    expect(screen.queryByText(/2026/)).toBeNull();
    cleanup();
    dealer("starter", { end: new Date(2027, 0, 16).getTime() });
    render(<BillingPage />);
    expect(screen.getByText(/runs until 16 Jan 2027/)).toBeTruthy();
  });

  test("prices show only when the server allows it, and the yearly one says how it is billed", () => {
    render(<BillingPage />);
    expect(row("Starter").getByText("15 JOD")).toBeTruthy();
    expect(row("Starter").getByText("12 JOD").closest("p")?.textContent).toMatch(/or 12\sJOD a month if billed for a year/);
    cleanup();
    server.rows["subscriptions:getShowPricing"] = false;
    render(<BillingPage />);
    expect(document.body.textContent).not.toMatch(/JOD|a month/);
  });

  test("a smaller plan can be asked for, once, and nothing untouched is sent", async () => {
    dealer("professional");
    let done = (_: unknown) => {};
    server.answer = () => new Promise((resolve) => { done = resolve; });
    render(<BillingPage />);
    press(row("Starter"), /^Ask for it/);
    fireEvent.change(dialog().getByRole("textbox", { name: "A number to call you on" }), { target: { value: " 0790000100 " } });
    const send = dialog().getByRole("button", { name: "Send the request" });
    fireEvent.click(send);
    fireEvent.click(send);
    fireEvent.submit(send.closest("form")!);
    expect(server.sent).toEqual([
      ["subscriptions:requestUpgrade", { orgId: "org-a", targetPlan: "starter", phone: "0790000100", message: undefined }],
    ]);
    done(null);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    // The server does not say whether its email went out, and neither does the page.
    expect(screen.getByText(/Starter plan was passed on.*cannot see whether the email arrived/)).toBeTruthy();
  });

  test("near a limit, only bigger plans are offered, and none is chosen for anyone", async () => {
    dealer("starter", { cars: 47 });
    render(<BillingPage />);
    press(screen, "Ask for a bigger plan");
    expect(dialog().getAllByRole("radio").map((one) => (one as HTMLInputElement).value)).toEqual(["professional", "enterprise"]);
    press(dialog(), "Send the request");
    await waitFor(() => expect(dialog().getAllByRole("alert")).toHaveLength(2));
    expect(server.sent).toEqual([]);
  });

  test.each([
    ["too many requests", new ConvexError("Too many upgrade requests from this organization. Please try again in a few minutes."), /Wait a few minutes/],
    ["an unknown outcome", new Error("connection lost"), /could not confirm/],
  ])("%s: the dialog says why, and what was typed stays", async (_name, error, words) => {
    server.answer = async () => { throw error; };
    render(<BillingPage />);
    press(row("Professional"), /^Ask for it/);
    fireEvent.change(dialog().getByRole("textbox", { name: /number to call/ }), { target: { value: "0790000100" } });
    fireEvent.change(dialog().getByRole("textbox", { name: /^Note/ }), { target: { value: "Yearly" } });
    press(dialog(), "Send the request");
    expect((await dialog().findByRole("alert")).textContent).toMatch(words);
    expect(dialog().getByDisplayValue("0790000100")).toBeTruthy();
    expect(dialog().getByDisplayValue("Yearly")).toBeTruthy();
  });
});

describe("what you told us", () => {
  const titles = () => [...document.querySelectorAll("li summary bdi")].map((one) => one.textContent);

  test("a note names the page it came from, and shows the answer with its date", () => {
    render(<FeedbackPage />);
    const from = screen.getAllByText(/Sent from the page/).map((one) => one.textContent);
    expect(from[0]).toBe(`Sent from the page: ${dictionaries.en.NavVehicles}`);
    expect(from[1]).toContain("/org-a/nowhere/9");
    expect(screen.getByText("Fixed")).toBeTruthy();
    expect(screen.getByText("18 Dec 2026")).toBeTruthy();
  });

  test("dates follow the app's language", () => {
    server.locale = "ar";
    render(<FeedbackPage />);
    expect(screen.getByText("18 ديسمبر 2026")).toBeTruthy();
  });

  test("both filters work together, and an empty result is not called an empty list", () => {
    render(<FeedbackPage />);
    expect(titles()).toEqual(["Printing", "Quotes"]);
    press(screen, "Ideas");
    expect(screen.getByRole("button", { name: "Ideas" }).getAttribute("aria-pressed")).toBe("true");
    expect(titles()).toEqual(["Quotes"]);
    press(screen, "Closed");
    expect(titles()).toEqual([]);
    expect(screen.queryByText("You have not sent anything yet")).toBeNull();
    press(screen, "Show all my notes");
    expect(titles()).toEqual(["Printing", "Quotes"]);
  });

  test("with nothing sent, the page offers to send the first note", () => {
    server.rows["feedback:myList"] = [];
    render(<><FeedbackPage /><FeedbackWidget /></>);
    expect(screen.getByRole("heading", { name: "You have not sent anything yet" })).toBeTruthy();
    press(screen, "Send a note");
    expect(screen.getByText(dictionaries.en.FeedbackWidgetTitle)).toBeTruthy();
  });
});
