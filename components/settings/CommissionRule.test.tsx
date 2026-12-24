/**
 * SCRUM-1207: the sales commission page. Real page, dialogs and English words; only the server is
 * replaced. What a commission is, is asked of the server's own calculation.
 */
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ConvexError } from "convex/values";
import CommissionPage from "@/app/(dashboard)/[orgId]/settings/commission/page";
import { exampleOf, readStep, stepLines } from "@/components/settings/commission/steps";
import { COMMISSIONS_NEED_REVIEW, COMMISSIONS_UNPAID, CURRENCY_LOCKED } from "@/components/settings/serverSentences";
import { calculateCommissionFromTiers } from "@/convex/utils/commission";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { interpolate } from "@/lib/i18n/interpolate";

const en: Record<string, string> = dictionaries.en;
const server = vi.hoisted(() => ({
  settings: undefined as unknown,
  people: { results: [] as unknown[], status: "Exhausted", loadMore: (_count: number) => {} },
  sent: [] as [string, unknown][],
  answer: async (): Promise<unknown> => null,
}));
vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useQuery: () => server.settings,
    usePaginatedQuery: () => server.people,
    useMutation: (ref: never) => (args: unknown) => {
      server.sent.push([getFunctionName(ref), args]);
      return server.answer();
    },
  };
});
vi.mock("next/navigation", () => ({ usePathname: () => "/org-a/settings/commission" }));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org-a" }) }));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ locale: "en", isRtl: false, t: (key: string) => (dictionaries.en as Record<string, string>)[key] ?? key }),
}));

const STEPS = [
  { minProfitAmount: 2000, commissionPct: 12.5 },
  { minProfitAmount: 500, commissionPct: 10 },
];
const rule = (commissionMode: string, commissionTiers: unknown = STEPS) => ({ currency: "JOD", commissionMode, commissionTiers });

beforeEach(() => {
  server.sent = [];
  server.answer = async () => null;
  server.settings = rule("AUTO_TIERS");
  server.people = { results: [], status: "Exhausted", loadMore: () => {} };
});
afterEach(cleanup);

const dialog = () => within(screen.getByRole("dialog"));
const press = (key: string, where: Pick<typeof screen, "getByRole"> = screen) => fireEvent.click(where.getByRole("button", { name: en[key] }));
const field = (key: string, where: Pick<typeof screen, "getByLabelText"> = screen) =>
  where.getByLabelText(interpolate(en[key], { currency: "JOD" }), { exact: false }) as HTMLInputElement;
const type = (key: string, value: string) => fireEvent.change(field(key, dialog()), { target: { value } });
const said = async (text: string) => waitFor(() => expect(dialog().getByRole("alert").textContent).toContain(text));
const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
/** The rows are "under the lowest" first, then each step, lowest first. */
function openStep(at: number) {
  render(<CommissionPage />);
  fireEvent.click(within(screen.getAllByRole("listitem")[at + 1]).getByRole("button"));
}

describe("the example", () => {
  test.each([0, -500, 499.999, 500, 1999.999, 2000, 5000])("equals the server's calculation for a profit of %s", (profit) => {
    const example = exampleOf(profit, STEPS);
    expect("share" in example ? example.share : 0).toBe(calculateCommissionFromTiers(profit, STEPS));
  });
  test("a loss, a profit under the lowest step and a blank are each told apart, on the page", () => {
    render(<CommissionPage />);
    const sentence = () => screen.getByRole("heading", { level: 2, name: /commission|gets/ }).textContent;
    expect(sentence()).toMatch(/1,000.*100/);
    const seen = ["-500", "100", ""].map((value) => {
      fireEvent.change(field("SetComTry"), { target: { value } });
      return sentence();
    });
    expect(new Set(seen).size).toBe(3);
    // The split of the profit is only there when there is something to split.
    expect(screen.queryByText(en.SetComKeeps)).toBeNull();
  });
});

describe("the steps", () => {
  test("two stored steps at one profit: the one the server never uses is marked", () => {
    const twice = [{ minProfitAmount: 500, commissionPct: 10 }, { minProfitAmount: 500, commissionPct: 20 }];
    const used = stepLines(twice).filter((line) => !line.unused);
    expect(used).toHaveLength(1);
    expect((used[0].step.commissionPct * 600) / 100).toBe(calculateCommissionFromTiers(600, twice));
  });
  test.each([
    ["a blank share", { limit: "100", share: "" }, "share"],
    ["a share of 0", { limit: "100", share: "0" }, "share"],
    ["a share over 100", { limit: "100", share: "100.01" }, "share"],
    ["a blank limit", { limit: "", share: "5" }, "limit"],
    ["a taken limit", { limit: "500", share: "5" }, "limit"],
    ["a taken limit written in another way", { limit: "٥٠٠٫٠", share: "5" }, "limit"],
  ] as const)("%s is refused", (_name, form, where) => {
    expect(readStep(form, { others: STEPS, currency: "JOD" }).problems?.[where]).toBeTruthy();
  });
  test("a new step without its share is refused on the form, and then goes with the whole list", async () => {
    render(<CommissionPage />);
    press("SetComAdd");
    type("SetComLimit", "3000");
    press("SetComAddOk", dialog());
    await said(en.SetComNeedShare);
    expect(server.sent).toEqual([]);
    type("SetComShare", "20");
    press("SetComAddOk", dialog());
    await closed();
    const commissionTiers = [STEPS[1], STEPS[0], { minProfitAmount: 3000, commissionPct: 20 }];
    expect(server.sent).toEqual([["orgSettings:upsert", { orgId: "org-a", commissionTiers }]]);
  });
  test("a step can be changed, or taken away", async () => {
    openStep(0);
    type("SetComShare", "11");
    press("SetComEditOk", dialog());
    await closed();
    fireEvent.click(within(screen.getAllByRole("listitem")[1]).getByRole("button"));
    fireEvent.click(dialog().getByLabelText(en.SetComWhatRemove));
    press("SetComEditOk", dialog());
    await closed();
    expect(server.sent.map(([, args]) => (args as { commissionTiers: unknown }).commissionTiers)).toEqual([
      [{ minProfitAmount: 500, commissionPct: 11 }, STEPS[0]],
      [STEPS[0]],
    ]);
  });
  test("a step left as it was sends nothing", async () => {
    openStep(0);
    press("SetComEditOk", dialog());
    await closed();
    expect(server.sent).toEqual([]);
  });
  test("nothing goes out when the stored list changed since the dialog opened", async () => {
    const { rerender } = render(<CommissionPage />);
    press("SetComAdd");
    type("SetComLimit", "3000");
    type("SetComShare", "20");
    server.settings = rule("AUTO_TIERS", [STEPS[0]]);
    rerender(<CommissionPage />);
    press("SetComAddOk", dialog());
    await said(en.SetComStepsMoved);
    expect(server.sent).toEqual([]);
    expect(field("SetComShare", dialog()).value).toBe("20");
  });
});

/** Without the marks that keep each amount's own direction. */
const plain = (element: HTMLElement) => (element.textContent ?? "").replace(/[\u2068\u2069]/g, "").replace(/\s/g, " ");

describe("the method", () => {
  function choose(key: string) {
    render(<CommissionPage />);
    press("SetComChange");
    fireEvent.click(dialog().getByLabelText(en[key]));
  }
  test("is asked for first, and a second press does nothing", async () => {
    let finish = (_value: unknown) => {};
    server.answer = () => new Promise((done) => { finish = done; });
    choose("SetComMethod_MANUAL");
    expect(server.sent).toEqual([]);
    const ok = dialog().getByRole("button", { name: en.SetComChange });
    fireEvent.click(ok);
    fireEvent.click(ok);
    fireEvent.submit(ok.closest("form")!);
    expect(server.sent).toEqual([["orgSettings:setCommissionMode", { orgId: "org-a", commissionMode: "MANUAL" }]]);
    finish(null);
    await closed();
  });
  test("nothing chosen sends nothing", async () => {
    render(<CommissionPage />);
    press("SetComChange");
    press("SetComChange", dialog());
    await said(en.SetComNeedMethod);
    expect(server.sent).toEqual([]);
  });
  test.each([[COMMISSIONS_UNPAID, "SetComUnpaid"], [COMMISSIONS_NEED_REVIEW, "SetComReview"]])(
    "refused with %s: said in our words, with the way to the commissions",
    async (message, key) => {
      server.answer = async () => { throw new ConvexError({ code: "VALIDATION_FAILED", message }); };
      choose("SetComMethod_MANUAL");
      press("SetComChange", dialog());
      await said(en[key]);
      expect(dialog().getByRole("link").getAttribute("href")).toBe("/org-a/commissions");
    },
  );
  test("to the same share for everyone: the steps that will start are listed", () => {
    server.settings = rule("AUTO_MEMBER");
    choose("SetComMethod_AUTO_TIERS");
    const rows = dialog().getAllByRole("listitem").map(plain);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatch(/500 JOD.*2,000 JOD.*10%/);
    expect(rows[1]).toMatch(/2,000 JOD.*12\.5%/);
  });
  test("to the same share for everyone without a step: it says what a sale then earns", () => {
    server.settings = rule("AUTO_MEMBER", []);
    choose("SetComMethod_AUTO_TIERS");
    expect(plain(screen.getByRole("dialog"))).toMatch(/completed then earns 0/);
  });
  // utils/saleCompletion.ts: without a recorded cost there is no amount at all, and sales.recalculateCommission refuses.
  test.each(["SetComEmptyNote", "SetComLastStep", "SetComIdleLastStep", "SetComFxNoSteps", "SetComWaiting", "SetComLeaveHand"])(
    "%s says that the car needs a recorded cost",
    (key) => {
      expect(en[key]).toContain("recorded cost");
      expect((dictionaries.ar as Record<string, string>)[key]).toContain("تكلفة");
    },
  );
  test.each(["SetComMethod_AUTO_TIERS", "SetComMethod_AUTO_MEMBER"])(
    "leaving by hand for %s says what happens to completed sales, with the way to them",
    (key) => {
      server.settings = rule("MANUAL");
      choose(key);
      expect(dialog().getByRole("link").getAttribute("href")).toBe("/org-a/commissions");
      expect(dialog().getByText(en.SetComLeaveHand)).toBeTruthy();
    },
  );
  test("another refusal does not send the owner to the commissions", async () => {
    server.answer = async () => { throw new ConvexError("Something else."); };
    choose("SetComMethod_MANUAL");
    press("SetComChange", dialog());
    await said("Something else.");
    expect(dialog().queryByRole("link")).toBeNull();
  });
  test("is not overwritten when a colleague changed it meanwhile", async () => {
    const { rerender } = render(<CommissionPage />);
    press("SetComChange");
    fireEvent.click(dialog().getByLabelText(en.SetComMethod_AUTO_MEMBER));
    server.settings = rule("MANUAL");
    rerender(<CommissionPage />);
    press("SetComChange", dialog());
    await waitFor(() => expect(dialog().getAllByRole("alert")[0].textContent).toContain(en.SetComMethod_MANUAL));
    expect(server.sent).toEqual([]);
  });
});

test("nothing is said about the method, and nothing can be changed, before the settings arrive", () => {
  server.settings = undefined;
  render(<CommissionPage />);
  expect(screen.queryAllByRole("button")).toEqual([]);
  expect(screen.queryByRole("heading", { level: 2 })).toBeNull();
});

test("each person's rate is shown, and someone without one has none", () => {
  server.settings = rule("AUTO_MEMBER");
  const results = [{ _id: "m1", userName: "Bandar", commissionRate: 7.5 }, { _id: "m2", userName: "Huda", commissionRate: 0 }];
  server.people = { results, status: "Exhausted", loadMore: () => {} };
  render(<CommissionPage />);
  const [bandar, huda] = screen.getAllByRole("listitem").map((item) => item.textContent);
  expect(bandar).toMatch(/7\.5%/);
  expect(bandar).toMatch(/75/);
  expect(huda).toContain(en.SetComPersonNone);
  expect(huda).not.toContain("%");
});

test("the refusals the pages put in their own words are still the server's", () => {
  const source = readFileSync("convex/orgSettings.ts", "utf8");
  for (const sentence of [COMMISSIONS_UNPAID, COMMISSIONS_NEED_REVIEW, CURRENCY_LOCKED]) expect(source).toContain(sentence);
});
