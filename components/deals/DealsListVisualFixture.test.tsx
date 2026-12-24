// @vitest-environment jsdom
/**
 * The bridge for `playwright/visual/deals-list.visual.spec.ts` (SCRUM-694 Gate B, SCRUM-1249):
 * the REAL Deals page with the REAL dictionaries, in every state it has, as static markup.
 *
 * Only the server is a fake. Its rows are shaped like production ones and go through the page's
 * own mapping: Arabic and English names, one long enough to wrap, cash and financed, a stopped
 * deal, a held deposit, an application the server did not send.
 *
 * Gated on `DEALS_LIST_VISUAL_FIXTURE=1`; writes only into the fresh per-run directory named by
 * `DEALS_LIST_VISUAL_FIXTURE_DIR`.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { getFunctionName, type FunctionReference } from "convex/server";
import { DealsListClient } from "@/app/(dashboard)/[orgId]/deals/client";
import { dictionaries } from "@/lib/i18n/dictionaries";
import type { ApplicationListRow, PagingStatus, SaleListRow } from "./dealRows";
import type { ServedFigures } from "./dealTypes";
import { servedFigures } from "./dealTestRows";

const GENERATE = process.env.DEALS_LIST_VISUAL_FIXTURE === "1";
const OUT_DIR = process.env.DEALS_LIST_VISUAL_FIXTURE_DIR;

type Listed = { results: readonly unknown[]; status: PagingStatus } | "FAILED";
const server = vi.hoisted(() => ({
  locale: "en" as "en" | "ar",
  view: "",
  lists: {} as Record<string, unknown>,
  figures: {} as Record<string, unknown>,
}));

vi.mock("convex/react", () => ({
  usePaginatedQuery: (ref: FunctionReference<"query">) => {
    const listed = server.lists[getFunctionName(ref)] as Listed;
    if (listed === "FAILED") throw new Error("Synthetic failure");
    return { ...listed, loadMore: () => undefined };
  },
  useQuery: (_ref: unknown, args: { deal: { applicationId?: string; saleId?: string } } | "skip") => {
    if (args === "skip") return undefined;
    const facts = server.figures[args.deal.applicationId ?? args.deal.saleId ?? ""];
    if (facts === "FAILED") throw new Error("Synthetic row failure");
    return facts;
  },
  useMutation: () => () => undefined,
}));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(server.view) }));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org1" }) }));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({
    t: (key: string) => (dictionaries[server.locale] as Record<string, string>)[key] ?? key,
    locale: server.locale,
    isRtl: server.locale === "ar",
    dir: server.locale === "ar" ? "rtl" : "ltr",
  }),
}));
vi.mock("@/hooks/use-permissions", () => ({ usePermissions: () => ({ hasPermission: () => true }) }));
vi.mock("@/hooks/useCurrency", () => ({
  useCurrency: () => {
    const displayLabel = server.locale === "ar" ? "دينار اردني" : "JOD";
    return {
      code: "JOD",
      displayLabel,
      format: (amount: number) => `${amount.toLocaleString("en")} ${displayLabel}`,
    };
  },
}));
// Mounted while closed in the sold view; it reads the network and paints nothing.
vi.mock("@/components/sales/SaleTrailDialog", () => ({ SaleTrailDialog: () => null }));

const at = (daysAgo: number) => Date.UTC(2026, 9, 3, 9, 0) - daysAgo * 86_400_000;

const app = (id: string, overrides: Partial<ApplicationListRow>): ApplicationListRow => ({
  _id: id,
  status: "APPROVED",
  createdAt: at(20),
  updatedAt: at(1),
  customerName: "Layla Haddad",
  vehicleDesc: "2024 Kia Sportage",
  companyName: "Jordan Auto Finance",
  companyLabelKey: null,
  companyId: "company",
  salespersonName: "سامي خليل",
  financedAmount: 12_000,
  hasPendingDepositResolution: false,
  ...overrides,
});
const sale = (id: string, overrides: Partial<SaleListRow> & { vehicleVin?: string }) => ({
  _id: id,
  status: "PENDING" as const,
  saleDate: at(2),
  salePrice: 9_800,
  customerName: "محمود يوسف",
  vehicleSummary: "2019 Toyota Corolla",
  vehicleVin: "JTDBR32E190012345",
  salespersonName: "Sales Agent One",
  financingType: "CASH" as const,
  ...overrides,
});

const DEPOSIT = app("app_3", {
  status: "REJECTED",
  hasPendingDepositResolution: true,
  customerName: "QA TEST Financed Customer With A Long Name",
  vehicleDesc: "2021 Mercedes-Benz E-Class E200 Avantgarde",
  companyName: "Capital Bank Auto Finance Division",
});
const HANDOVER = app("app_2", { dealNumber: 1043 });
const WITH_BANK = [
  app("app_pntr", {
    status: "CLOSED",
    customerName: "عبدالرحمن محمد عبدالله الزعبي",
    vehicleDesc: "2022 Hyundai Elantra",
    companyName: "البنك الإسلامي الأردني",
    dealNumber: 1042,
  }),
  app("app_4", { status: "UNDER_REVIEW", customerName: "Omar Saleh", vehicleDesc: "2020 Nissan Sunny", updatedAt: at(9) }),
];
const STOPPED = app("app_5", { status: "CANCELLED", customerName: "رنا العمري", vehicleDesc: "2018 Ford Fusion", dealNumber: 1031 });
const APPLICATIONS = [DEPOSIT, HANDOVER, ...WITH_BANK, STOPPED];

const CASH_SALE = sale("sale_1", { dealNumber: 1044 });
/** Finished, with an application that is not in the list and was not served with the sale. */
const UNREAD_APPLICATION = sale("sale_2", {
  status: "COMPLETED",
  financingType: "FINANCED",
  applicationId: "app_far",
  customerName: "هيثم الخطيب",
  vehicleSummary: "2023 Hyundai Tucson",
  salePrice: 21_500,
});
const DONE = sale("sale_3", { status: "COMPLETED", customerName: "Dina Nasser", vehicleSummary: "2017 Kia Picanto", salePrice: 6_250 });
const VOID = sale("sale_4", { status: "CANCELLED", customerName: "QA TEST Buyer With A Long Name", vehicleSummary: "2021 Mercedes-Benz E-Class E200 Avantgarde", salePrice: 32_400, salespersonName: "", vehicleVin: "" });
const SALES = [CASH_SALE, UNREAD_APPLICATION, DONE, VOID];

/** A 4:3 swatch standing in for a car photo, inline so the static page needs no server. */
const PHOTO =
  "data:image/svg+xml;utf8," +
  encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="90"><rect width="120" height="90" fill="#94a3b8"/></svg>');

/** Every way a row's cockpit facts can arrive. `app_4` is absent: still loading. */
const FIGURES: Record<string, ServedFigures | "FAILED"> = {
  app_2: servedFigures({ netProfitMinor: -125_000 }),
  app_3: servedFigures({
    stages: [
      { key: "APPLICATION", state: "COMPLETE" },
      { key: "CREDIT_DECISION", state: "STOPPED" },
    ],
    sellingPriceMinor: 32_400_000,
    netProfitMinor: null,
    netProfitReason: "ProfitNotCalculable",
  }),
  app_5: "FAILED",
  app_pntr: servedFigures({
    photoUrl: PHOTO,
    consigned: true,
    stages: [{ key: "SETTLEMENT", state: "CURRENT" }],
    sellingPriceMinor: 10_850_000,
  }),
  sale_1: servedFigures({
    photoUrl: PHOTO,
    stages: [{ key: "SALE_AGREED", state: "CURRENT" }],
    netProfitMinor: null,
    netProfitReason: "CostAccessRequired",
  }),
  sale_2: servedFigures(),
  sale_3: servedFigures({ stages: [{ key: "SALE_AGREED", state: "COMPLETE" }] }),
};

const none = { results: [], status: "Exhausted" } as const satisfies Listed;
const all = (results: readonly unknown[]): Listed => ({ results, status: "Exhausted" });
const part = (results: readonly unknown[]): Listed => ({ results, status: "CanLoadMore" });
const loading = { results: [], status: "LoadingFirstPage" } as const satisfies Listed;

const word = (key: string) => (dictionaries[server.locale] as Record<string, string>)[key];
const openAllRows = () => {
  for (const button of screen.getAllByRole("button", { expanded: false })) fireEvent.click(button);
};
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByRole("textbox", { name: word(label) }), { target: { value } });

type State = Readonly<{ applications?: Listed; sales: Listed; sold?: boolean; act?: () => void }>;
/** Written by hand: the spec reads the same names and fails on a missing or an extra file. */
const STATES: Record<string, State> = {
  open: { applications: all(APPLICATIONS), sales: all(SALES) },
  "open-part": { applications: part(APPLICATIONS), sales: all(SALES) },
  "open-details": {
    applications: all(APPLICATIONS),
    sales: all(SALES),
    act: () => {
      const closed = document.querySelector("details");
      if (!closed) throw new Error("The page has no closed group");
      closed.open = true;
      fireEvent(closed, new Event("toggle"));
      openAllRows();
    },
  },
  "open-clear": { applications: all(WITH_BANK), sales: none },
  "open-empty": { applications: none, sales: none },
  "open-empty-part": { applications: part([]), sales: none },
  "open-loading": { applications: loading, sales: loading },
  "open-no-match": { applications: part(APPLICATIONS), sales: all(SALES), act: () => type("SearchDeals", "Zzz") },
  "open-failed": { applications: "FAILED", sales: none },
  sold: { sales: part(SALES), sold: true },
  "sold-details": { sales: all(SALES), sold: true, act: openAllRows },
  "sold-empty": { sales: none, sold: true },
  "sold-loading": { sales: loading, sold: true },
  "sold-no-match": { sales: all(SALES), sold: true, act: () => type("SoldSearch", "Zzz") },
  "sold-failed": { sales: "FAILED", sold: true },
  "sold-delete": {
    sales: all([CASH_SALE]),
    sold: true,
    act: () => {
      openAllRows();
      fireEvent.click(screen.getByRole("button", { name: word("SoldDelete") }));
      expect(screen.getByRole("dialog")).toBeTruthy();
    },
  },
};

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe.skipIf(!GENERATE)("Deals page visual fixture", () => {
  test.each(["en", "ar"] as const)("writes the %s markup", (locale) => {
    if (!OUT_DIR) throw new Error("DEALS_LIST_VISUAL_FIXTURE_DIR must name this run's fresh directory");
    mkdirSync(resolve(OUT_DIR), { recursive: true });
    // React reports the failures this fixture causes on purpose.
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    server.locale = locale;
    server.figures = FIGURES;
    for (const [name, { applications = none, sales, sold, act }] of Object.entries(STATES)) {
      server.view = sold ? "view=sold" : "";
      server.lists = { "applications:list": applications, "sales:list": sales };
      render(<DealsListClient />);
      act?.();
      writeFileSync(resolve(OUT_DIR, `${name}-${locale}.html`), document.body.innerHTML);
      cleanup();
    }
  });
});
