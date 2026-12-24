// @vitest-environment jsdom
/**
 * SCRUM-891: the Pilot Role Audit's Deals journey opens a deal by clicking the list's own link
 * (`main a[href="<deal path>"]`). What it relies on is pinned here at the lowest level that can
 * see it: a CASH draft sale and a freshly created application (the audit's fixtures) are on the
 * list without a click, each with one link, at exactly the href the audit builds.
 */
import { afterEach, describe, expect, test } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { DealsListView } from "./DealsListView";
import { mergeDealRows, type ApplicationListRow, type SaleListRow } from "./dealRows";
import { WHOLE } from "./dealTestRows";

const t = (key: string) => key;
const ORG = "org_1";

const draftCashSale: SaleListRow = {
  _id: "sale_cash_draft",
  status: "PENDING",
  saleDate: 1_800_000_000_000,
  salePrice: 15_000,
  customerName: "QA TEST G8",
  vehicleSummary: "2024 Playwright G8",
  salespersonName: "Owner",
  financingType: "CASH",
};

// What api.applications.createFromQuote stores: PENDING_DOCS, no deposit held.
const newApplication: ApplicationListRow = {
  _id: "app_new",
  status: "PENDING_DOCS",
  createdAt: 1_800_000_000_100,
  customerName: "QA TEST G8",
  vehicleDesc: "2024 Playwright G8",
  companyName: "QA Finance",
  companyLabelKey: null,
  salespersonName: "Owner",
  financedAmount: 12_000,
  hasPendingDepositResolution: false,
};

const SALE_PATH = `/${ORG}/sales/${draftCashSale._id}/deal`;
const APP_PATH = `/${ORG}/applications/${newApplication._id}/deal`;

describe("Deals list rows as the role audit reads them", () => {
  afterEach(cleanup);

  test.each([SALE_PATH, APP_PATH])("%s is on the page once, without a click, at exactly that href", (path) => {
    const rows = mergeDealRows([newApplication], [draftCashSale], ORG, t, (amount) => String(amount));
    const { container } = render(<DealsListView rows={rows} paging={WHOLE} t={t} />);
    const links = container.querySelectorAll(`a[href="${path}"]`);
    expect(links).toHaveLength(1);
    expect(links[0].closest("[aria-hidden], [hidden], .hidden")).toBeNull();
  });
});
