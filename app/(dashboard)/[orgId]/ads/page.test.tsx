import { render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { PERMISSIONS } from "@/convex/utils/permissions";
import { ar, en, MAIN, server } from "@/test-utils/adsSettingsPage";
import AdsPage from "./page";

vi.mock("convex/react", async () => (await import("@/test-utils/adsSettingsPage")).convexReact);
vi.mock("next/navigation", () => ({ usePathname: () => "/org-a/ads" }));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org-a" }) }));
vi.mock("@/components/providers/LanguageProvider", async () => ({
  useLanguage: (await import("@/test-utils/adsSettingsPage")).useLanguage,
}));

test.each([["en", en], ["ar", ar]] as const)("shows the connected account and pending spending in %s", (locale, words) => {
  server.reset();
  server.locale = locale;
  Object.assign(server.membership ?? {}, { permissions: [PERMISSIONS.VIEW_ADS_PERFORMANCE] });

  render(<AdsPage />);

  expect(screen.getByRole("heading", { name: words.AdsPage })).not.toBeNull();
  expect(screen.getByRole("heading", { name: words.AdsConnectionReady })).not.toBeNull();
  expect(screen.getByText(MAIN.name)).not.toBeNull();
  expect(screen.getByText(words.AdsSpendingPending)).not.toBeNull();
  expect(screen.getByRole("link", { name: words.AdsSettingsLink }).getAttribute("href")).toBe("/org-a/settings/ads");
  expect(server.sent).toEqual([]);
});

test("places the measured spend and campaigns in the existing Ads sections", () => {
  server.reset();
  Object.assign(server.membership ?? {}, { permissions: [PERMISSIONS.VIEW_ADS_PERFORMANCE] });
  server.spend = [{
    accountId: MAIN.accountId, name: MAIN.name, currency: "USD", syncFailed: false,
    report: { since: "2026-11-27", until: "2026-12-24", fetchedAt: 0, totalMinor: 1200,
      campaigns: [{ id: "campaign-a", name: "Bloom Campaign", spendMinor: 700,
        attribution: { since: "2026-12-20", leads: 3, qualified: 2, costPerQualifiedMinor: 350 } }] },
  }];

  render(<AdsPage />);

  expect(screen.getByText("$12.00")).not.toBeNull();
  expect(screen.getByText("$7.00")).not.toBeNull();
  expect(screen.getByText("Bloom Campaign")).not.toBeNull();
  expect(screen.getByText(en.AdsCostPerQualified)).not.toBeNull();
  expect(screen.getByText("$3.50")).not.toBeNull();
  expect(screen.queryByText(en.AdsSpendingPending)).toBeNull();
});
