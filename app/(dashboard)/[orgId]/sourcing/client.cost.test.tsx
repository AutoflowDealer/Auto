/**
 * SCRUM-902: the sourcing screen needs view:cost_price as well as view:finance (the server requires the pair). Without it
 * the screen asks for nothing and shows a truthful note in English and Arabic: no figures and no empty tables.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { dictionaries } from "@/lib/i18n/dictionaries";

let locale: "en" | "ar" = "en";
let permissions: string[] = [];
let permissionsLoading = false;
/** What the server was really asked: a skipped read is not asked. */
const { asked, read } = vi.hoisted(() => {
  const asked: string[] = [];
  const read = ({ name }: { name: string }) => {
    asked.push(name);
    if (name === "supplierCostRecoveries:list") return { items: [], complete: true };
    return name === "orgSettings:get" ? { currency: "JOD" } : [];
  };
  return { asked, read };
});
const LISTS = ["sourcingPayables:listPipeline", "sourcingPayables:list", "supplierCostRecoveries:list"];

vi.mock("convex/react", () => ({
  useMutation: () => vi.fn(),
  useQuery: (ref: { name: string }, args: unknown) => (args === "skip" ? undefined : read(ref)),
  useQueries: (requests: Record<string, { query: { name: string } }>) =>
    Object.fromEntries(Object.entries(requests).map(([key, { query }]) => [key, read(query)])),
}));
vi.mock("@/convex/_generated/api", () => ({
  api: {
    orgSettings: { get: { name: "orgSettings:get" } },
    supplierCostRecoveries: {
      list: { name: "supplierCostRecoveries:list" },
      listReceiptBankOptions: { name: "supplierCostRecoveries:listReceiptBankOptions" },
      recordReceipt: { name: "supplierCostRecoveries:recordReceipt" },
    },
    sourcingPayables: {
      list: { name: "sourcingPayables:list" },
      listPipeline: { name: "sourcingPayables:listPipeline" },
      listPaymentBankOptions: { name: "sourcingPayables:listPaymentBankOptions" },
      markPaid: { name: "sourcingPayables:markPaid" },
    },
    vehicles: { markSourcedVehicleArrived: { name: "vehicles:markSourcedVehicleArrived" } },
  },
}));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org_1" }) }));
vi.mock("@/hooks/use-permissions", () => ({
  usePermissions: () => ({ isLoading: permissionsLoading, hasPermission: (p: string) => permissions.includes(p) }),
}));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({
    locale,
    isRtl: locale === "ar",
    t: (key: string) => (dictionaries[locale] as Record<string, string>)[key] ?? key,
  }),
}));
vi.mock("@/components/ui/sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { SourcingClient } from "./client";

const text = (l: "en" | "ar") => (dictionaries[l] as Record<string, string>).SourcingCostAccessRequired;

beforeEach(() => {
  locale = "en";
  permissions = [];
  permissionsLoading = false;
  asked.length = 0;
});
afterEach(cleanup);

describe("SCRUM-902 sourcing screen cost gate", () => {
  test.each(["en", "ar"] as const)("finance without cost-price access: a truthful note in %s and no query is sent", (l) => {
    locale = l;
    permissions = ["view:finance", "manage:finance"];
    render(<SourcingClient />);
    expect(text(l)).toBeTruthy();
    expect(screen.getByRole("note").textContent).toBe(text(l));
    expect(screen.queryByRole("searchbox")).toBeNull();
    // The control below shows that these are asked with the permission.
    expect(asked.filter((name) => LISTS.includes(name))).toEqual([]);
  });

  test("the English and Arabic notes differ", () => {
    expect(text("en")).not.toBe(text("ar"));
  });

  test("control: finance with cost-price access queries the lists and shows no note", () => {
    permissions = ["view:finance", "view:cost_price"];
    render(<SourcingClient />);
    expect(screen.queryByRole("note")).toBeNull();
    expect(LISTS.filter((name) => !asked.includes(name))).toEqual([]);
  });

  test("while permissions load nothing is queried and the note is not shown yet", () => {
    permissionsLoading = true;
    render(<SourcingClient />);
    expect(screen.queryByRole("note")).toBeNull();
    expect(asked.filter((name) => LISTS.includes(name))).toEqual([]);
  });
});
