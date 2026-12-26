import { PERMISSIONS } from "@/lib/permissions";
import { PLANS } from "@/convex/utils/subscriptionFeatures";
import { server } from "./mockWebsiteServer";

export const FREE = { _id: "d1", domain: "example.autoflowdealer.com", type: "platform_subdomain", status: "active", isPrimary: true, publishedSnapshotId: "n1" };
export const OWN = { _id: "d2", domain: "mymotors.com", type: "purchased_custom_domain", status: "active", isPrimary: true, publishedSnapshotId: "n1" };
export const settings = {
  _id: "w1", orgId: "org-a", enabled: true, status: "active", templateId: "modern-showroom", defaultLanguage: "ar", supportedLanguages: ["en", "ar"],
  primaryColor: "#0f172a", secondaryColor: "#f97316", heroTitle: "Inspected cars", heroSubtitle: "In Amman", publishedSnapshotId: "n1",
  publishedAt: new Date(2026, 11, 20, 10).getTime(), updatedAt: new Date(2026, 11, 20, 10).getTime(),
};
export const section = (sectionKey: string, enabled: boolean, configJson?: unknown) => ({ _id: sectionKey, sectionKey, enabled, configJson });
export const route = (formType: string, createTask: boolean) => ({ _id: formType, formType, createTask, notifyByEmail: true, notifyByWhatsApp: false });
export const site = {
  settings,
  primaryDomain: FREE,
  domains: [FREE],
  sections: [section("vehicle.price", true, { from: "import" }), section("vehicle.photos", true), section("forms.contact", true)],
  routing: [route("contact", false), route("vehicle_inquiry", false), route("financing", false)],
};

export const withSettings = (change: object) => ({ ...site, settings: { ...settings, ...change } });

export function setupWebsiteServer() {
  server.sent = [];
  server.read = [];
  server.answers = {
    "websites:checkSubdomain": async () => ({ available: true, error: null, domain: "new-name.autoflowdealer.com", previewUrl: null }),
  };
  server.rows = {
    "websites:getStatus": site,
    "subscriptions:getMySubscription": { plan: "enterprise", status: "active", planDetails: PLANS.enterprise },
    "memberships:getMyMembership": { permissions: [PERMISSIONS.WEBSITE_ANALYTICS_VIEW], isSystemOwnerRole: true },
    "siteVisitors:getOrgVisitorOverview": { newVisitors7d: 0, pageViews7d: 0, topTrafficSources: [], topPages: [] },
    "finance:listCompanies": [{ _id: "c1", name: "First Finance", isActive: true }, { _id: "c2", name: "Old Finance", isActive: false }],
    "orgSettings:get": { generatedLeadAutoAssignmentEnabled: false },
  };
}
