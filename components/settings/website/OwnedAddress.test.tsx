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

test.each([
  { token: undefined }, { token: "" }, { token: " " }, { token: 42 },
  { hostname: undefined }, { hostname: " " }, { hostname: 42 },
])("invalid removal details (%j) never offer disconnect", invalid => {
  server.rows["subscriptions:getMySubscription"] = { plan: "starter", status: "active", planDetails: PLANS.starter };
  server.rows["ownedDomains:removalInfo"] = { hostname: host, token, removing: false, ...invalid };
  render(<WebsitePage />);
  expect(screen.queryByRole("button", { name: /^Disconnect$/ })).toBeNull();
  expect(screen.getByRole("alert")).toBeTruthy();
  expect(server.sent).toHaveLength(0);
});

test("a new token requires fresh confirmation after a downgrade", async () => {
  server.rows["subscriptions:getMySubscription"] = { plan: "starter", status: "active", planDetails: PLANS.starter };
  server.rows["ownedDomains:removalInfo"] = { hostname: host, token, removing: false };
  render(<WebsitePage />);
  click(/^Disconnect$/);
  act(() => {
    server.rows["ownedDomains:removalInfo"] = { hostname: host, token: "replacement", removing: false };
    server.version++;
    server.listeners.forEach(listener => listener());
  });
  click(/^Disconnect$/);
  expect(server.sent).toHaveLength(0);
  click(/^Disconnect$/);
  await waitFor(() => expect(server.sent).toEqual([
    ["ownedDomains:manage", { orgId: "org-a", token: "replacement", remove: true }],
  ]));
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
