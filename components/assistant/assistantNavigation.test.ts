import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "vitest";
import { ALL_PERMISSIONS, DEFAULT_ROLE_TEMPLATES } from "@/convex/utils/permissions";
import { ACCOUNTING_GROUPS } from "@/components/accounting/accountingParts";
import { assistantNavigation, resolvePage } from "./assistantNavigation";
import { spokenCommand } from "./deviceSpeech";

// Independent expectations transcribed from the page guards, settings
// layout, membership-only pages and the destinations of both redirects.
const byGuard: Record<string, string[]> = {
  member: ["dashboard", "messages", "notifications"],
  owner: [
    "settings",
    "settings/ads",
    "settings/billing",
    "settings/branches",
    "settings/commission",
    "settings/custom-fields",
    "settings/feedback",
    "settings/finance",
    "settings/general",
    "settings/integrations",
    "settings/lead-sources",
    "settings/marketplace",
    "settings/pipeline",
    "settings/valuation-companies",
    "settings/website",
  ],
  "view:tasks": ["tasks"],
  "view:customers": ["customers", "customers/[customerId]"],
  "view:leads": ["leads", "leads/[leadId]", "social-inbox"],
  "view:ads_performance": ["ads"],
  campaign: ["ads/campaigns/[campaignId]/leads"],
  queue: ["approvals"],
  "view:sales": [
    "applications",
    "applications/[applicationId]/deal",
    "deals",
    "sales",
    "sales/sales",
    "sales/[saleId]/print",
    "sales/[saleId]/deal",
  ],
  "view:vehicles": ["vehicles", "vehicles/[vehicleId]"],
  "view:finance": [
    "accounting",
    "accounting/[part]",
    "sourcing",
    "suppliers",
    "suppliers/[supplierId]",
    "suppliers/balances",
  ],
  "view:users": ["team", "team/[membershipId]"],
  "view:commissions": ["commissions"],
  "view:payroll": ["payroll"],
  "view:reports": ["reports"],
  "view:expenses": ["expenses"],
  "marketplace:respond": ["marketplace/requests"],
};
// Staff enter the simulation from the inbox. The dealer assistant must not
// navigate to it or interact with its test conversation.
const manualOnlyRoutes = ["social-inbox/test-assistant"];
const roles = [
  ...DEFAULT_ROLE_TEMPLATES,
  { name: "Finance viewer", permissions: ["view:finance"] },
  { name: "Empty custom", permissions: [] },
  { name: "All permissions custom", permissions: ALL_PERMISSIONS },
  { name: "Ads only", permissions: ["view:ads_performance"] },
  { name: "User viewer", permissions: ["view:users"] },
  { name: "Disbursement only", permissions: ["confirm:finance_disbursement"] },
  { name: "Approver only", permissions: ["approve:requests"] },
];
test("every organization page on disk is classified independently of the assistant", () => {
  const root = resolve("app/(dashboard)/[orgId]");
  const files = readdirSync(root, { recursive: true, encoding: "utf8" })
    .map((p) => p.replaceAll("\\", "/"))
    .filter((p) => p.endsWith("/page.tsx"))
    .map((p) => p.slice(0, -9));
  expect(files.length).toBeGreaterThan(0);
  expect(files.sort()).toEqual([...Object.values(byGuard).flat(), ...manualOnlyRoutes].sort());
  expect(roles.map(role => role.name).sort()).toEqual([
    "OWNER", "MANAGER", "SALES", "RECEPTION", "ACCOUNTANT", "SENIOR_ACCOUNTANT",
    "Finance viewer", "Empty custom", "All permissions custom", "Ads only", "User viewer",
    "Disbursement only", "Approver only",
  ].sort());
});
test.each(roles)("$name matches the page guards for every destination and both languages", ({ name, permissions }) => {
  const owner = name === "OWNER";
  const access = assistantNavigation("shop", permissions, owner);
  const has = (right: string) => (permissions as readonly string[]).includes(right);
  const direct: string[] = [];
  for (const [guard, templates] of Object.entries(byGuard)) {
    const outer =
      guard === "member" ||
      (guard === "owner" && owner) ||
      (guard === "campaign" && has("view:ads_performance") && has("view:leads")) ||
      (guard === "queue" && (has("approve:requests") || has("confirm:finance_disbursement"))) ||
      has(guard);
    for (const template of templates) {
      const routes =
        template === "accounting/[part]"
          ? [
              ...Object.values(ACCOUNTING_GROUPS).flat(),
              "payments",
              "payment-links",
              "collection-reports",
              "collection-requests",
            ].map((part) => "accounting/" + part)
          : [template];
      for (const route of routes) {
        const granted =
          outer &&
          (route !== "accounting/manual" || has("manage:finance")) &&
          (route !== "accounting/collection-requests" || has("approve:requests") || has("manage:finance"));
        const href = "/" + route.replace(/\[\w+\]/u, "record_123");
        expect(access.allowsPath("/shop" + href), name + " " + href).toBe(granted);
        expect(access.allowsPath("/another" + href)).toBe(false);
        if (granted && !route.includes("[")) direct.push(href);
      }
    }
  }
  expect(access.pages.map((p) => p.href).sort()).toEqual(direct.sort());
  for (const route of manualOnlyRoutes) {
    const href = "/" + route;
    expect(access.allowsPath("/shop" + href)).toBe(false);
    expect(resolvePage(access, href)).toBeUndefined();
  }
  const all = assistantNavigation("shop", ALL_PERMISSIONS, true);
  for (const page of all.pages) {
    for (const lang of ["en", "ar"] as const) {
      expect(page[lang].trim(), page.href + " " + lang).not.toBe("");
      const expected = direct.includes(page.href) ? page.href : undefined;
      expect(resolvePage(access, page[lang]), name + " " + lang + " " + page[lang]).toBe(expected);
      expect(resolvePage(access, spokenCommand(page[lang] + ".")), name + " dictated " + page[lang]).toBe(expected);
    }
  }
  for (const bad of [
    "/shop/",
    "/shop/settings/unknown",
    "/shop/vehicles/x/more",
    "/shop/admin",
    "/shop/ads/campaigns/%2f/leads",
    "/shop/../shop/tasks",
  ]) {
    expect(access.allowsPath(bad)).toBe(false);
    expect(resolvePage(access, bad)).toBeUndefined();
  }
});
