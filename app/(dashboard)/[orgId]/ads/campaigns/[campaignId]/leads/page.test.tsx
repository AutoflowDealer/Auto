import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { PERMISSIONS } from "@/convex/utils/permissions";
import { en, server } from "@/test-utils/adsSettingsPage";
import CampaignLeadsPage from "./page";

vi.mock("convex/react", async () => (await import("@/test-utils/adsSettingsPage")).convexReact);
vi.mock("next/navigation", () => ({
  useParams: () => ({ campaignId: "campaign-a" }),
  usePathname: () => "/org-a/ads/campaigns/campaign-a/leads",
}));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org-a" }) }));
vi.mock("@/components/providers/LanguageProvider", async () => ({
  useLanguage: (await import("@/test-utils/adsSettingsPage")).useLanguage,
}));

test("shows an authorized campaign lead and the tracked dates", () => {
  server.reset();
  Object.assign(server.membership ?? {}, { permissions: [PERMISSIONS.VIEW_ADS_PERFORMANCE, PERMISSIONS.VIEW_LEADS] });
  server.campaignLeads = { name: "Bloom Campaign", since: "2026-12-20", until: "2026-12-24", count: 1,
    page: 0, lastPage: 1, leads: [{ leadId: "lead-a", name: "Fixture Customer",
      conversation: { customerId: "customer-a", platform: "facebook" } }] };

  render(<CampaignLeadsPage />);

  expect(screen.getByRole("heading", { name: en.AdsCampaignLeads })).not.toBeNull();
  expect(screen.getByText("2026-12-20 – 2026-12-24")).not.toBeNull();
  expect(screen.getByRole("link", { name: "Fixture Customer" }).getAttribute("href")).toBe("/org-a/leads/lead-a");
  expect(screen.getByRole("link", { name: en.ProspectOpenChat }).getAttribute("href"))
    .toBe("/org-a/social-inbox?with=customer-a&on=facebook&kind=dm");
  expect(server.asked).toContainEqual(["ads/campaignLeadReads:listCampaignLeads", { orgId: "org-a", campaignId: "campaign-a", page: 0 }]);
  fireEvent.click(screen.getByRole("button", { name: en.AdsNextPage }));
  expect(server.asked).toContainEqual(["ads/campaignLeadReads:listCampaignLeads", { orgId: "org-a", campaignId: "campaign-a", page: 1 }]);
});

test("does not query a direct campaign URL without both permissions", () => {
  server.reset();
  server.membership = { isSystemOwnerRole: false };
  Object.assign(server.membership, { permissions: [PERMISSIONS.VIEW_ADS_PERFORMANCE] });

  render(<CampaignLeadsPage />);

  expect(screen.queryByRole("heading", { name: en.AdsCampaignLeads })).toBeNull();
  expect(server.asked.some(([name]) => name === "ads/campaignLeadReads:listCampaignLeads")).toBe(false);
});
