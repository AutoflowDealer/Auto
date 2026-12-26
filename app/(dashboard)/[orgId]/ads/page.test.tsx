import { fireEvent, render, screen, within } from "@testing-library/react";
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

function reportCampaigns() {
  server.spend = [{
    accountId: MAIN.accountId, name: MAIN.name, currency: "USD", syncFailed: false,
    report: { since: "2026-11-27", until: "2026-12-24", fetchedAt: 0, totalMinor: 1200,
      campaigns: [
        { id: "campaign-a", name: "Bloom Campaign", spendMinor: 700,
          attribution: { since: "2026-12-20", leads: 3, qualified: 2, costPerQualifiedMinor: 350 } },
        { id: "campaign-b", name: "New Campaign", spendMinor: 500, attribution: null },
      ] },
  }];
}

test.each([["en", en], ["ar", ar]] as const)("expands a campaign inside the existing Ads list in %s", (locale, words) => {
  server.reset();
  server.locale = locale;
  Object.assign(server.membership ?? {}, { permissions: [PERMISSIONS.VIEW_ADS_PERFORMANCE, PERMISSIONS.VIEW_LEADS] });
  reportCampaigns();

  render(<AdsPage />);

  const summary = screen.getByText("Bloom Campaign").closest("summary");
  const disclosure = summary?.closest("details");
  if (!summary || !disclosure) throw new Error("Expected a campaign disclosure.");

  expect(summary.textContent).toContain(words.AdsCostPerQualified);
  expect(summary.textContent).toContain(words.AdsQualifiedLeads);
  expect(summary.textContent).not.toContain(words.AdsTrackedLeads);
  expect(disclosure.open).toBe(false);
  if (locale === "en") {
    expect(screen.getByText("$12.00")).not.toBeNull();
    expect(summary.textContent).toContain("$7.00");
    expect(summary.textContent).toContain("$3.50");
  }

  fireEvent.click(summary);

  expect(disclosure.open).toBe(true);
  expect(disclosure.textContent).toContain(words.AdsTrackedLeads);
  expect(disclosure.textContent).toContain(words.AdsLeadTrackingPeriod);
  expect(disclosure.textContent).toContain("2026-12-20 – 2026-12-24");
  expect(within(disclosure).getByRole("link", { name: words.AdsViewCampaignLeads }).getAttribute("href"))
    .toBe("/org-a/ads/campaigns/campaign-a/leads");
  const pendingSummary = screen.getByText("New Campaign").closest("summary");
  const pendingDisclosure = pendingSummary?.closest("details");
  if (!pendingSummary || !pendingDisclosure) throw new Error("Expected a pending campaign disclosure.");
  expect(pendingSummary.textContent).toContain(words.AdsLeadTrackingPending);
  fireEvent.click(pendingSummary);
  expect(within(pendingDisclosure).getByRole("link", { name: words.AdsViewCampaignLeads }).getAttribute("href"))
    .toBe("/org-a/ads/campaigns/campaign-b/leads");
  expect(screen.queryByText(words.AdsSpendingPending)).toBeNull();
});

test("Ads-only operators can see figures and do not subscribe to or link to lead details", () => {
  server.reset();
  server.membership = { isSystemOwnerRole: false };
  Object.assign(server.membership, { permissions: [PERMISSIONS.VIEW_ADS_PERFORMANCE] });
  reportCampaigns();

  render(<AdsPage />);

  const summary = screen.getByText("Bloom Campaign").closest("summary");
  if (!summary) throw new Error("Expected an expandable campaign");
  fireEvent.click(summary);
  expect(screen.getByText(en.AdsQualifiedLeads)).not.toBeNull();
  expect(screen.queryByRole("link", { name: en.AdsViewCampaignLeads })).toBeNull();
  expect(server.asked.some(([name]) => name.startsWith("ads/campaignLeadReads:"))).toBe(false);
});

test.each([["en", en], ["ar", ar]] as const)("opens verified conversations with or without a lead in %s", (locale, words) => {
  server.reset();
  server.locale = locale;
  Object.assign(server.membership ?? {}, { permissions: [PERMISSIONS.VIEW_ADS_PERFORMANCE, PERMISSIONS.VIEW_LEADS] });
  server.adFollowUp = { complete: true, page: 0, lastPage: 0, waiting: [
    { leadId: "lead", name: "With lead", waitingSince: 1000, attemptedAt: null,
      conversation: { customerId: "first", platform: "facebook" } },
    { leadId: "offline", name: "Manual", waitingSince: 1200, attemptedAt: null, conversation: null },
  ] };
  server.adThreads = [{ platform: "instagram", customerId: "second", name: "Without lead", at: 1000 }];
  render(<AdsPage />);
  fireEvent.click(screen.getByText(words.AdsRecentConversations));
  const links = screen.getAllByRole("link", { name: words.ProspectOpenChat });
  expect(links.map(link => link.getAttribute("href"))).toEqual([
    "/org-a/social-inbox?with=first&on=facebook&kind=dm",
    "/org-a/social-inbox?with=second&on=instagram&kind=dm",
  ]);
  expect(server.sent).toHaveLength(0);
});
