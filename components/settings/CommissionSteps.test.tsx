/**
 * SCRUM-1207: the commission steps where they mislead most easily: while another method runs, and
 * with a limit finer than the currency (the phone app can store one).
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import CommissionPage from "@/app/(dashboard)/[orgId]/settings/commission/page";
import { calculateCommissionFromTiers } from "@/convex/utils/commission";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { interpolate } from "@/lib/i18n/interpolate";

const en: Record<string, string> = dictionaries.en;
const server = vi.hoisted(() => ({ settings: undefined as unknown, sent: [] as [string, unknown][] }));
vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useQuery: () => server.settings,
    usePaginatedQuery: () => ({ results: [], status: "Exhausted", loadMore: () => {} }),
    useMutation: (ref: never) => async (args: unknown) => {
      server.sent.push([getFunctionName(ref), args]);
      return null;
    },
  };
});
vi.mock("next/navigation", () => ({ usePathname: () => "/org-a/settings/commission" }));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org-a" }) }));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ locale: "en", isRtl: false, t: (key: string) => (dictionaries.en as Record<string, string>)[key] ?? key }),
}));

type Steps = { minProfitAmount: number; commissionPct: number }[];
const STEPS: Steps = [
  { minProfitAmount: 500, commissionPct: 10 },
  { minProfitAmount: 2000, commissionPct: 12.5 },
];
const rule = (commissionMode: string, commissionTiers = STEPS) => ({ currency: "JOD", commissionMode, commissionTiers });

beforeEach(() => {
  server.sent = [];
});
afterEach(cleanup);

const dialog = () => within(screen.getByRole("dialog"));
const press = (key: string, where: Pick<typeof screen, "getByRole"> = screen) => fireEvent.click(where.getByRole("button", { name: en[key] }));
const type = (key: string, value: string) =>
  fireEvent.change(dialog().getByLabelText(interpolate(en[key], { currency: "JOD" }), { exact: false }), { target: { value } });
/** Without the marks that keep each amount's own direction. */
const plain = (element: HTMLElement) => (element.textContent ?? "").replace(/[\u2068\u2069]/g, "").replace(/\s/g, " ");

describe("the steps while another method runs", () => {
  test.each(["MANUAL", "AUTO_MEMBER"])("in %s they can be got ready, and nothing says they count now", async (mode) => {
    server.settings = rule(mode);
    render(<CommissionPage />);
    expect(screen.getByRole("heading", { name: en.SetComIdleTitle })).toBeTruthy();
    // The example is of the method that runs.
    expect(screen.queryByText(/Try another profit/)).toBeNull();
    press("SetComAdd");
    type("SetComLimit", "3000");
    type("SetComShare", "20");
    const text = screen.getByRole("dialog").textContent;
    expect(text).toContain(en.SetComIdleNote);
    expect(text).not.toMatch(/from now on/);
    press("SetComAddOk", dialog());
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const commissionTiers = [...STEPS, { minProfitAmount: 3000, commissionPct: 20 }];
    expect(server.sent).toEqual([["orgSettings:upsert", { orgId: "org-a", commissionTiers }]]);
  });
  test("a first step can be added before the method is ever chosen", () => {
    server.settings = null;
    render(<CommissionPage />);
    press("SetComAdd");
    expect(screen.getByRole("dialog").textContent).toContain(en.SetComIdleNote);
  });
});

/** How many examples the text holds; each is checked against the server's own calculation. */
function samplesIn(text: string, steps: Steps): number {
  const samples = [...text.matchAll(/([\d,.]+) JOD profit[^\d]*?gets\D*([\d,.]+) JOD/g)];
  for (const [, profit, share] of samples) {
    const number = (shown: string) => Number(shown.replaceAll(",", ""));
    // The page shows whole fils.
    expect(number(share)).toBeCloseTo(calculateCommissionFromTiers(number(profit), steps), 2);
  }
  return samples.length;
}

describe("limits finer than the currency", () => {
  test.each([
    ["one", [{ minProfitAmount: 100.0004, commissionPct: 20 }], ["100.0004"], 1],
    ["one above another", [{ minProfitAmount: 0, commissionPct: 10 }, { minProfitAmount: 100.0004, commissionPct: 20 }], ["100.0004"], 2],
    ["0 and the smallest amount", [{ minProfitAmount: 0, commissionPct: 50 }, { minProfitAmount: 0.001, commissionPct: 100 }], ["0.001"], 1],
    ["no amount fits between", [{ minProfitAmount: 5.0001, commissionPct: 10 }, { minProfitAmount: 5.0004, commissionPct: 20 }], ["5.0001", "5.0004"], 1],
  ])("%s: shown as stored, with an example only where it is true", (_name, steps, limits, samples) => {
    server.settings = rule("AUTO_TIERS", steps);
    render(<CommissionPage />);
    const list = screen.getAllByRole("listitem").map(plain).join("\n");
    for (const limit of limits) expect(list).toContain(`${limit} JOD`);
    expect(samplesIn(list, steps)).toBe(samples);
  });
  test("the dialog says the same", () => {
    server.settings = rule("AUTO_TIERS", [{ minProfitAmount: 100.0004, commissionPct: 20 }]);
    render(<CommissionPage />);
    fireEvent.click(within(screen.getAllByRole("listitem")[1]).getByRole("button"));
    type("SetComShare", "50");
    const text = plain(screen.getByRole("dialog"));
    expect(text).toContain("Under 100.0004 JOD");
    expect(samplesIn(text, [{ minProfitAmount: 100.0004, commissionPct: 50 }])).toBe(1);
  });
});
