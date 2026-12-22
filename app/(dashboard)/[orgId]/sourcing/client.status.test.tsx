/**
 * SCRUM-779: a supplier debt that is still owed must never read "Cancelled", and Outstanding to Suppliers is the
 * REMAINING balance (due minus paid) of every payable that is not cancelled.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import schema from "@/convex/schema";
import { dictionaries } from "@/lib/i18n/dictionaries";

let locale: "en" | "ar" = "en";
let rows: Array<Record<string, unknown>> = [];

vi.mock("convex/react", () => ({
  useMutation: () => vi.fn(),
  useQuery: (ref: { name?: string }, args: unknown) => {
    if (args === "skip") return undefined;
    if (String(ref?.name).includes("listPipeline")) return [];
    if (String(ref?.name).includes("sourcingPayables:list")) return rows;
    return undefined;
  },
}));
vi.mock("@/convex/_generated/api", () => ({
  api: {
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
vi.mock("@/hooks/use-permissions", () => ({ usePermissions: () => ({ isLoading: false, hasPermission: () => true }) }));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({
    locale,
    t: (key: string) => (dictionaries[locale] as Record<string, string>)[key] ?? key,
  }),
}));
vi.mock("@/components/ui/sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/components/sourcing/SupplierCostRecoveriesSection", () => ({ SupplierCostRecoveriesSection: () => null }));
vi.mock("@/components/payments/PaymentMethodSelect", () => ({ PaymentMethodSelect: () => null }));

import { SourcingClient } from "./client";

const [nativePayable] = schema.tables.vehicleSupplierPayables.validator.members;
const SCHEMA_STATUSES: string[] = nativePayable.fields.status.members.map((member) => member.value);

const LABELS: Record<string, { en: string; ar: string }> = {
  PENDING: { en: "Pending", ar: "معلق" },
  NOT_YET_DUE: { en: "Not yet due", ar: "لم يستحق بعد" },
  DUE_ON_SALE: { en: "Due on sale", ar: "مستحق عند البيع" },
  PARTIALLY_PAID: { en: "Partially Paid", ar: "مدفوع جزئياً" },
  PAID: { en: "Paid", ar: "مدفوع" },
  DISPUTED: { en: "Disputed", ar: "متنازع عليه" },
  CANCELLED: { en: "Cancelled", ar: "ملغى" },
};

function payable(status: string, amountDue: number, amountPaid?: number, daysOutstanding = 1) {
  return {
    _id: `payable_${status}`,
    status,
    amountDue,
    amountPaid,
    currency: "JOD",
    saleId: "sale_1",
    createdAt: 1,
    daysOutstanding,
    vehicleDesc: `car ${status}`,
    sourcedFromName: "Supplier",
    customerName: null,
    settlementAmountMinor: null,
  };
}

const rowFor = (status: string) => screen.getByText(`car ${status}`).closest("tr")!;
const outstandingCard = () => screen.getByText(dictionaries.en.OutstandingPayables).parentElement!;
const jod = (amount: number) => `${amount.toLocaleString()} JOD`;

beforeEach(() => {
  locale = "en";
  rows = [];
});
afterEach(cleanup);

describe("SCRUM-779 supplier debt status and outstanding total", () => {
  test("every schema status has an expected label here", () => {
    expect(new Set(SCHEMA_STATUSES)).toEqual(new Set(Object.keys(LABELS)));
  });

  test.each(["en", "ar"] as const)("each status is labelled truthfully in %s", (l) => {
    locale = l;
    rows = SCHEMA_STATUSES.map((status) => payable(status, 100));
    render(<SourcingClient />);
    for (const status of SCHEMA_STATUSES) {
      expect.soft(within(rowFor(status)).queryByText(LABELS[status][l]), status).not.toBeNull();
    }
  });

  test("Outstanding counts every live debt at its remaining amount and no cancelled row", () => {
    rows = [
      payable("PENDING", 500),
      payable("PARTIALLY_PAID", 18_000, 1_000, 40),
      payable("DISPUTED", 3_000, 500, 90),
      payable("DUE_ON_SALE", 200),
      payable("NOT_YET_DUE", 70),
      // Legacy PAID row with no recorded instalments: settled in full.
      payable("PAID", 9_000, undefined, 300),
      payable("CANCELLED", 4_000, undefined, 400),
    ];
    render(<SourcingClient />);
    const card = within(outstandingCard());
    // 500 + (18,000 - 1,000) + (3,000 - 500) + 200 + 70
    expect(outstandingCard().textContent).toContain(jod(20_270));
    expect(card.getByText(/pending payments/).textContent).toBe("5 pending payments");
    expect(screen.getByText(dictionaries.en.OldestOutstanding).parentElement!.textContent).toContain("90 days");
  });
});
