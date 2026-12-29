import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { PERMISSIONS } from "@/convex/utils/permissions";
import { ar, en, MAIN, server } from "@/test-utils/adsSettingsPage";
import { adDetails } from "@/lib/i18n/domains/adDetails";
import AdsPage from "./page";

vi.mock("convex/react", async () => (await import("@/test-utils/adsSettingsPage")).convexReact);
vi.mock("next/navigation", () => ({ usePathname: () => "/org-a/ads" }));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org-a" }) }));
vi.mock("@/components/providers/LanguageProvider", async () => ({
  useLanguage: (await import("@/test-utils/adsSettingsPage")).useLanguage,
}));

test.each(["availability", "connection"] as const)("a failed %s has a local retry without logging the exception", async field => {
  using log = vi.spyOn(console, "error").mockImplementation(() => {});
  server.reset();
  Object.assign(server.membership ?? {}, { permissions: [PERMISSIONS.VIEW_ADS_PERFORMANCE] });
  const failure = new Error("private details");
  const initial = server[field];
  server[field] = failure;
  render(<AdsPage />);
  expect(screen.getByRole("alert").textContent).toContain(en.AdsConnectionFailed);
  expect(log).not.toHaveBeenCalled();
  expect(document.body.textContent).not.toContain(failure.message);
  Object.assign(server, { [field]: initial });
  fireEvent.click(screen.getByRole("button", { name: en.WorkRetry }));
  expect(await screen.findByText(MAIN.name)).toBeTruthy();
});

test.each([["en", en], ["ar", ar]] as const)("waits for eligibility and shows a way back without reading ads in %s", (locale, words) => {
  server.reset();
  server.locale = locale;
  server.availability = undefined;
  server.membership = { isSystemOwnerRole: false };
  Object.assign(server.membership, { permissions: [PERMISSIONS.VIEW_ADS_PERFORMANCE] });
  const page = render(<AdsPage />);
  expect(screen.getByText(words.AdsConnectionLoading)).toBeTruthy();
  expect(server.asked.some(([name]) => name === "ads/metaConnection:getConnectionStatus")).toBe(false);

  server.availability = false;
  page.rerender(<AdsPage />);
  expect(screen.getByRole("heading", { name: words.SetAdsNotAvailable })).toBeTruthy();
  expect(screen.getByRole("link", { name: words.GoToDashboard }).getAttribute("href")).toBe("/org-a/dashboard");
  expect(screen.queryByText(MAIN.name)).toBeNull();
  const reads = server.asked.filter(([name]) => name.startsWith("ads/"));
  expect(reads.length).toBeGreaterThan(0);
  for (const read of reads) expect(read).toEqual(["ads/metaConnection:getAvailability", { orgId: "org-a" }]);
  expect(server.sent).toEqual([]);
});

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
            ads: [{ adId: "711", metaCampaignId: "77", spendMinor: 700, settings: { name: "Nano Box", set_daily_budget: "500",
              set_optimization_goal: "CONVERSATIONS" }, metrics: { reach: 146, ctr: 1.75, clicks: 7 }, events: { comment: 0, click_to_call_native_60s_call_connect: 52, offsite_purchase_add_20_s_calls: 78 },
              platforms: [{ name: "facebook", spendMinor: 700, clicks: 7, starts: 4 }] }], conversations: 4, costPerConversationMinor: 175,
          attribution: { since: "2026-12-20", leads: 3, qualified: 2, costPerQualifiedMinor: 350,
            qualificationRate: 66.7, sales: 1, costPerSaleMinor: 499 } },
        { id: "campaign-b", name: "New Campaign", spendMinor: 500, conversations: 0, costPerConversationMinor: null, attribution: null },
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

  expect(summary.textContent).toContain(words.AdsCostPerConversation);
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
  expect(disclosure.textContent).toContain(words.AdsConversationStarts);
  expect(disclosure.textContent).toContain(words.AdsQualificationRate);
  expect(disclosure.textContent).toContain(words.AdsLinkedSales);
  expect(disclosure.textContent).toContain(words.AdsCostPerSale);
  expect(within(disclosure).getAllByText("4").every(node => node.tagName === "BDI")).toBe(true);
  if (locale === "en") {
    expect(summary.textContent).toContain("$1.75");
    expect(disclosure.textContent).toContain("66.7%");
    expect(disclosure.textContent).toContain("$4.99");
  }
  expect(disclosure.textContent).toContain(words.AdsLeadTrackingPeriod);
  expect(disclosure.textContent).toContain("2026-12-20 – 2026-12-24");
  expect(within(disclosure).getByRole("link", { name: words.AdsViewCampaignLeads }).getAttribute("href"))
    .toBe("/org-a/ads/campaigns/campaign-a/leads");
  const pendingSummary = screen.getByText("New Campaign").closest("summary");
  const pendingDisclosure = pendingSummary?.closest("details");
  if (!pendingSummary || !pendingDisclosure) throw new Error("Expected a pending campaign disclosure.");
  expect(pendingSummary.textContent).toContain(words.AdsLeadTrackingPending);
  fireEvent.click(pendingSummary);
  expect(pendingDisclosure.textContent).toContain(words.AdsNoConversations);
  expect(pendingDisclosure.textContent).toContain(words.AdsCostPerSale);
  expect(pendingDisclosure.textContent).not.toContain("0%");
  expect(within(pendingDisclosure).getByRole("link", { name: words.AdsViewCampaignLeads }).getAttribute("href"))
    .toBe("/org-a/ads/campaigns/campaign-b/leads");
  expect(screen.queryByText(words.AdsSpendingPending)).toBeNull();
});

test("keeps missing Meta data and undefined ratios distinct from a measured zero", () => {
  server.reset();
  Object.assign(server.membership ?? {}, { permissions: [PERMISSIONS.VIEW_ADS_PERFORMANCE] });
  server.spend = [{
    accountId: MAIN.accountId, name: MAIN.name, currency: "USD", syncFailed: false,
    report: { since: "2026-11-27", until: "2026-12-24", fetchedAt: 0, totalMinor: 100,
      campaigns: [{ id: "c", name: "Sparse", spendMinor: 100, conversations: null, costPerConversationMinor: null,
        attribution: { since: "2026-12-20", leads: 0, qualified: 0, qualificationRate: null,
          sales: 0, costPerSaleMinor: null, costPerQualifiedMinor: null } }] },
  }];
  render(<AdsPage />);
  const disclosure = screen.getByText("Sparse").closest("details");
  if (!disclosure) throw new Error("Missing campaign");
  expect(disclosure.textContent).toContain(en.AdsMetricUnavailable);
  expect(disclosure.textContent).not.toContain(en.AdsNoConversations);
  expect(disclosure.textContent).not.toContain("0%");
  expect(disclosure.textContent).not.toContain("$0.00");
  expect(disclosure.textContent).not.toContain("NaN");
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

function dailyReport(advice: unknown, syncFailed = false) {
  server.reset();
  server.membership = { isSystemOwnerRole: false };
  Object.assign(server.membership ?? {}, { permissions: [PERMISSIONS.VIEW_ADS_PERFORMANCE] });
  reportCampaigns();
  if (!Array.isArray(server.spend)) throw new Error("Expected spend fixture");
  Object.assign(server.spend[0], { advice, syncFailed });
}

const daily = {
  campaignId: "campaign-a", kind: "efficient", value: 175, average: 420, count: 16,
  since: "2026-11-27", until: "2026-12-24",
  copy: { en: "Check buyer interest.", ar: "تحقق من اهتمام المشترين." },
};

test.each([["en", en], ["ar", ar]] as const)("opens and focuses only the suggested campaign in %s", (locale, words) => {
  dailyReport([{ ...daily, experiment: "appointment" }]);
  server.locale = locale;
  render(<AdsPage />);
  const button = screen.getByRole("button", { name: words.AdsReviewCampaign + " Bloom Campaign" });
  const suggestion = button.closest("li");
  expect(suggestion?.textContent).toContain(words.AdsPaidAverage);
  expect(suggestion?.textContent).toContain(daily.copy[locale]);
  expect(suggestion?.textContent).toContain("2026-11-27 – 2026-12-24");
  expect(suggestion?.querySelector("bdi")?.textContent).toBe("Bloom Campaign");
  if (locale === "en") expect(suggestion?.textContent).toContain("$4.20");
  fireEvent.click(button);
  const details = document.getElementById("ads-campaign-campaign-a");
  expect(details?.hasAttribute("open")).toBe(true);
  expect(document.activeElement).toBe(details?.querySelector("summary"));
  expect(details?.querySelector("summary")?.textContent).not.toContain("Nano Box");
  expect(details?.textContent).toContain("Nano Box");
  const labels = adDetails[locale];
  for (const word of [labels.reach, labels.facebook, labels.comment, labels.setup, labels.CONVERSATIONS,
    labels.phone, labels.click_to_call_native_60s_call_connect, labels.more, labels.testAppointment, labels.kia, labels.set_daily_budget]) expect(details?.textContent).toContain(word);
  expect(details?.querySelector("a")?.getAttribute("href")).toContain("kia-italy");
  if (locale === "en") expect(details?.textContent).toContain("$5.00");
  expect(document.getElementById("ads-campaign-campaign-b")?.hasAttribute("open")).toBe(false);
  expect(screen.queryByText(words.AdsViewCampaignLeads)).toBeNull();
  expect(server.sent).toEqual([]);
});

test("AI off, a failed sync and a rules-only review stay distinct", () => {
  dailyReport([]);
  const { rerender } = render(<AdsPage />);
  expect(screen.getByText(en.AdsSuggestionsEmpty)).not.toBeNull();
  dailyReport(null);
  rerender(<AdsPage />);
  expect(screen.getByText(en.AdsSuggestionsOff)).not.toBeNull();
  dailyReport([daily], true);
  rerender(<AdsPage />);
  expect(screen.getByText(en.AdsSuggestionsUnavailable)).not.toBeNull();
  expect(screen.queryByText("Nano Box")).toBeNull();
  dailyReport([{ ...daily, kind: "qualification", copy: undefined, value: 150, average: 400 }]);
  rerender(<AdsPage />);
  expect(screen.getByText("15%")).not.toBeNull();
  expect(screen.queryByText(en.AdsAiExplanation)).toBeNull();
});

test.each(["ar", "en"] as const)("shows the call comparison with a phone case study in %s", locale => {
  dailyReport([]);
  server.locale = locale;
  if (!Array.isArray(server.spend)) throw new Error("Expected spend fixture");
  Object.assign(server.spend[0], { callAdvice: [{ ...daily, experiment: "appointment" }] });
  render(<AdsPage />);
  const labels = adDetails[locale];
  expect(screen.getByText(labels.callCost)).toBeTruthy();
  expect(screen.getByText(labels.callBenchmark)).toBeTruthy();
  expect(screen.getByText(labels.phoneSource).getAttribute("href")).toContain("invoca.com/customers");
});
