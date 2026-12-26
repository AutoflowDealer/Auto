import { server } from "./mockWebsiteServer";
import { afterEach, beforeEach, expect, test } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import WebsitePage from "@/app/(dashboard)/[orgId]/settings/website/page";
import { PLANS } from "@/convex/utils/subscriptionFeatures";
import { PERMISSIONS } from "@/lib/permissions";
import { setupWebsiteServer, withSettings } from "./websiteTestFixtures";

const host = "www.dealer.example";
const token = "proof-token";
const status = "websites:getStatus";
const membership = "memberships:getMyMembership";
const click = (name: RegExp) => fireEvent.click(screen.getByRole("button", { name }));
function setup(state?: string) {
  const ownedDomain = state ? { state, hostname: host, token } : undefined;
  server.rows[status] = { ...withSettings({ ownedDomain, defaultSubdomain: "dealer.autoflowdealer.com" }), domainConnectionReady: true };
}
beforeEach(() => {
  setupWebsiteServer(PLANS.enterprise);
  server.rows[membership] = { permissions: [PERMISSIONS.WEBSITE_VIEW, PERMISSIONS.WEBSITE_DOMAIN_MANAGE], isSystemOwnerRole: true };
  setup();
});
afterEach(cleanup);

test("the Address page sends only the name, presents ownership first, and requires confirmation to disconnect", async () => {
  render(<WebsitePage />);
  click(/^Address/);
  fireEvent.change(screen.getByLabelText("Domain name"), { target: { value: host } });
  click(/Show DNS records/);
  await waitFor(() => expect(server.sent).toContainEqual(["ownedDomains:start", { orgId: "org-a", hostname: host }]));
  const update = (state: string) => act(() => {
    setup(state);
    server.version++;
    server.listeners.forEach(listener => listener());
  });
  update("proof");
  expect(screen.getByText("_autoflow." + host)).toBeTruthy();
  expect(screen.queryByText("CNAME")).toBeNull();
  click(/Check connection/);
  await waitFor(() => expect(server.sent).toContainEqual(["ownedDomains:manage", { orgId: "org-a", token, remove: false }]));
  update("dns");
  expect(screen.getByText("sites.autoflowdealer.com")).toBeTruthy();
  click(/^Disconnect$/);
  expect(server.sent).toHaveLength(2);
  click(/^Disconnect$/);
  await waitFor(() => expect(server.sent).toContainEqual(["ownedDomains:manage", { orgId: "org-a", token, remove: true }]));
});

test("no connection control without domain permission", () => {
  server.rows[membership] = { permissions: [PERMISSIONS.WEBSITE_VIEW], isSystemOwnerRole: false };
  render(<WebsitePage />);
  click(/^Address/);
  expect(screen.queryByLabelText("Domain name")).toBeNull();
});

test("a downgrade leaves only confirmed removal for a connected address", async () => {
  server.rows["subscriptions:getMySubscription"] = { plan: "starter", status: "active", planDetails: PLANS.starter };
  server.rows["ownedDomains:removalInfo"] = { hostname: host, token, removing: false };
  render(<WebsitePage />);
  expect(screen.queryByLabelText("Domain name")).toBeNull();
  expect(screen.getByText(host)).toBeTruthy();
  click(/^Disconnect$/);
  expect(server.sent).toHaveLength(0);
  click(/^Disconnect$/);
  await waitFor(() => expect(server.sent).toEqual([["ownedDomains:manage", { orgId: "org-a", token, remove: true }]]));
});

test("a domain manager without website view can connect and disconnect from the scoped page", async () => {
  server.rows[membership] = { permissions: [PERMISSIONS.WEBSITE_DOMAIN_MANAGE], isSystemOwnerRole: false };
  server.rows[status] = new Error("private settings must not be read");
  const info = { ready: true, setup: true, live: true };
  server.rows["ownedDomains:connectionInfo"] = info;
  render(<WebsitePage />);
  fireEvent.change(screen.getByLabelText("Domain name"), { target: { value: host } });
  click(/Show DNS records/);
  await waitFor(() => expect(server.sent).toContainEqual(["ownedDomains:start", { orgId: "org-a", hostname: host }]));
  act(() => {
    server.rows["ownedDomains:connectionInfo"] = { ...info, claim: { hostname: host, token, state: "proof" } };
    server.version++;
    server.listeners.forEach(listener => listener());
  });
  expect(screen.getByText("_autoflow." + host)).toBeTruthy();
  click(/Check connection/);
  await waitFor(() => expect(server.sent).toContainEqual(["ownedDomains:manage", { orgId: "org-a", token, remove: false }]));
  click(/^Disconnect$/);
  click(/^Disconnect$/);
  await waitFor(() => expect(server.sent).toContainEqual(["ownedDomains:manage", { orgId: "org-a", token, remove: true }]));
  expect(server.read).not.toContain(status);
});
