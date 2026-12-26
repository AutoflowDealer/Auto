import { describe, expect, test } from "vitest";
import { DEFAULT_ROLE_TEMPLATES } from "../convex/utils/permissions";
import {
  ROLE_ROUTE_ANY_GUARDS,
  ROLE_ROUTE_GUARDS,
  SCREEN_AUDIT_ROUTES,
  isOwnerOnlyAuditRoute,
  type ScreenAuditRoute,
} from "../playwright/fixtures/screenAuditRoutes";
import {
  NAV_GROUPS,
  isNavItemVisible,
  isNavPathActive,
  mainNavigation,
  mayOpen,
  navItemPermitted,
  navPlacementOf,
  settingsEntry,
  settingsNavigation,
  tabTitleNavItem,
  visibleFooterNavItems,
  visibleNavGroups,
  visibleSettingsDoors,
} from "./navigation";

const approvals = mainNavigation.find((item) => item.name === "Approvals")!;
const permissionsOf = (role: string) => [
  ...DEFAULT_ROLE_TEMPLATES.find((template) => template.name === role)!.permissions,
];

/**
 * SCRUM-444: Approvals is also where deposit requests are confirmed, and
 * accountants hold `confirm:finance_disbursement` but not `manage:users`. A
 * nav entry gated on `manage:users` alone left them with no way to the queue.
 */
describe("the Approvals entry", () => {
  test("custom queue operators get the same entry authority as the page", () => {
    expect(navItemPermitted(approvals, ["approve:requests"])).toBe(true);
    expect(navItemPermitted(approvals, ["confirm:finance_disbursement"])).toBe(true);
    expect(navItemPermitted(approvals, ["manage:users"])).toBe(false);
  });
  test.each(["MANAGER", "ACCOUNTANT", "SENIOR_ACCOUNTANT"])("is shown to %s", (role) => {
    expect(navItemPermitted(approvals, permissionsOf(role))).toBe(true);
  });

  test("is not shown to a salesperson", () => {
    expect(navItemPermitted(approvals, permissionsOf("SALES"))).toBe(false);
  });

  test("an item with a single permission behaves as before", () => {
    const vehicles = mainNavigation.find((item) => item.name === "Vehicles")!;
    expect(navItemPermitted(vehicles, ["view:vehicles"])).toBe(true);
    expect(navItemPermitted(vehicles, [])).toBe(false);
  });
});

describe("a stored link opens only by the rule of its page", () => {
  test.each([
    ["/o1/accounting?section=receivables", ["approve:requests"], false],
    ["/o1/accounting/dues", ["approve:requests"], false],
    ["/o1/accounting/dues", ["view:finance"], true],
    ["/o1/vehicles?approvals=true", ["edit:vehicles"], false],
    ["/o1/sales/s1/deal", ["view:sales"], true],
    ["/o1/sales/s1/deal", [], false],
    ["/o1/approvals", ["confirm:finance_disbursement"], true],
    // Not in the navigation: the page's own guard answers.
    ["/o1/messages", [], true],
  ])("%s with %j: %s", (link, permissions, opens) => {
    expect(mayOpen(link, "o1", permissions, false)).toBe(opens);
  });

  test("an owner's page stays the owner's", () => {
    expect(mayOpen("/o1/settings/billing", "o1", ["view:settings"], false)).toBe(false);
    expect(mayOpen("/o1/settings/billing", "o1", [], true)).toBe(true);
  });
});

/**
 * SCRUM-631: which nav section owns the browser tab title. A sale's deal page
 * lives under /sales but exports its own "Deal | AutoFlow" title; the section
 * rule must not replace it with "Sales" (Codex SCRUM-631-1).
 */
describe("the tab title section", () => {
  const org = "org1";
  test.each([
    ["/org1/vehicles", "Vehicles"],
    ["/org1/vehicles/abc", "Vehicles"],
    ["/org1/deals", "DealsTitle"],
    ["/org1/sales", "Sales"],
    ["/org1/settings/branches", "Branches"],
    ["/org1/settings", "Settings"],
  ])("%s is titled by %s", (pathname, name) => {
    expect(tabTitleNavItem(pathname, org)?.name).toBe(name);
  });

  test.each(["/org1/sales/sale123/deal", "/org1/sales/sale123/deal/", "/org1/applications/app1/deal", "/org1/messages"])(
    "%s keeps its own metadata title",
    (pathname) => {
      expect(tabTitleNavItem(pathname, org)).toBeNull();
    }
  );

  test("no org yet means no section", () => {
    expect(tabTitleNavItem("/org1/vehicles", null)).toBeNull();
  });
});

/**
 * SCRUM-890: the sidebar was regrouped and Notifications / Billing left the
 * list. No gate may change: for every kind of member the hrefs offered are
 * exactly the ones the flat sidebar offered, minus those two, which stay
 * reachable (the header bell and the owner's plan card). SCRUM-1209 moved the
 * /settings/* rows behind one Settings entry; the doors there are compared with
 * the same frozen rows.
 */
interface LegacyRow {
  href: string;
  permission?: string;
  anyPermission?: readonly string[];
  ownerOnly?: boolean;
  settings?: boolean;
}

/** A frozen copy of the pre-SCRUM-890 catalog and filters, so a gate edit cannot go unnoticed. */
const LEGACY_ROWS: readonly LegacyRow[] = [
  { href: "/dashboard", permission: "manage:users" },
  { href: "/vehicles", permission: "view:vehicles" },
  { href: "/customers", permission: "view:customers" },
  { href: "/leads", permission: "view:leads" },
  { href: "/social-inbox", permission: "view:leads" },
  { href: "/deals", permission: "view:sales" },
  { href: "/sourcing", permission: "view:finance" },
  // SCRUM-887 added this row to the flat list with the same gate as Sourcing; the grouped sidebar
  // must offer it to exactly the same members.
  { href: "/suppliers", permission: "view:finance" },
  { href: "/sales", permission: "view:sales" },
  { href: "/commissions", permission: "view:commissions" },
  { href: "/payroll", permission: "view:payroll" },
  { href: "/notifications" },
  { href: "/tasks", permission: "view:tasks" },
  { href: "/expenses", permission: "view:expenses" },
  { href: "/accounting", permission: "view:finance" },
  { href: "/reports", permission: "view:reports" },
  { href: "/approvals", anyPermission: ["approve:requests", "confirm:finance_disbursement"] },
  { href: "/marketplace/requests", permission: "marketplace:respond" },
  { href: "/team", permission: "manage:users", settings: true },
  { href: "/settings/general", ownerOnly: true, settings: true },
  { href: "/settings/finance", ownerOnly: true, settings: true },
  { href: "/settings/pipeline", ownerOnly: true, settings: true },
  { href: "/settings/lead-sources", ownerOnly: true, settings: true },
  { href: "/settings/custom-fields", ownerOnly: true, settings: true },
  { href: "/settings/commission", ownerOnly: true, settings: true },
  { href: "/settings/branches", ownerOnly: true, settings: true },
  { href: "/settings/integrations", ownerOnly: true, settings: true },
  { href: "/settings/website", ownerOnly: true, settings: true },
  { href: "/settings/marketplace", ownerOnly: true, settings: true },
  { href: "/settings/feedback", ownerOnly: true, settings: true },
  { href: "/settings/billing", ownerOnly: true, settings: true },
];

function legacyVisibleHrefs(permissions: readonly string[], isOwner: boolean): string[] {
  return LEGACY_ROWS.filter((row) => {
    if (row.settings) {
      if (row.ownerOnly) return isOwner;
      return !row.permission || permissions.includes(row.permission);
    }
    if (row.anyPermission) return row.anyPermission.some((p) => permissions.includes(p));
    return !row.permission || permissions.includes(row.permission);
  }).map((row) => row.href);
}

const MOVED_OUT_OF_THE_LIST = ["/notifications", "/settings/billing"];

const MEMBERS: ReadonlyArray<readonly [string, string[], boolean]> = [
  ["owner", permissionsOf("OWNER"), true],
  ["manager", permissionsOf("MANAGER"), false],
  ["sales rep", permissionsOf("SALES"), false],
  ["reception", permissionsOf("RECEPTION"), false],
  ["accountant", permissionsOf("ACCOUNTANT"), false],
  ["senior accountant", permissionsOf("SENIOR_ACCOUNTANT"), false],
  ["marketplace-only", ["marketplace:respond"], false],
  ["no permissions", [], false],
  ["OWNER-named role that does not qualify", permissionsOf("OWNER"), false],
];

const sidebarHrefs = (permissions: string[], isOwner: boolean) =>
  visibleNavGroups(permissions, isOwner).flatMap((section) => section.items.map((item) => item.href));

describe("the grouped sidebar and the Settings page offer the same hrefs as before", () => {
  test.each(MEMBERS)("%s", (_label, permissions, isOwner) => {
    const legacy = legacyVisibleHrefs(permissions, isOwner);
    const doors = visibleSettingsDoors(permissions, isOwner).map((item) => item.href);
    const legacyDoors = legacy.filter((href) => href.startsWith("/settings/"));
    expect([...doors].sort()).toEqual([...legacyDoors].sort());
    const expected = legacy.filter((href) => !MOVED_OUT_OF_THE_LIST.includes(href) && !href.startsWith("/settings/"));
    if (permissions.includes("view:ads_performance")) expected.push("/ads");
    if (doors.length > 0) expected.push("/settings");
    expect([...sidebarHrefs(permissions, isOwner)].sort()).toEqual([...expected].sort());
    // Notifications is the bell's and Billing the plan card's: never a list row, whoever asks.
    expect(sidebarHrefs(permissions, isOwner)).not.toContain("/notifications");
    expect(sidebarHrefs(permissions, isOwner)).not.toContain("/settings/billing");
    // Billing keeps its OWNER gate, now on the plan card.
    expect(visibleFooterNavItems(permissions, isOwner).map((item) => item.href)).toEqual(
      isOwner ? ["/settings/billing"] : []
    );
  });

  test("the owner's sections, in order", () => {
    expect(
      visibleNavGroups(permissionsOf("OWNER"), true).map((section) => [
        section.group.id,
        section.items.map((item) => item.name),
      ])
    ).toEqual([
      ["overview", ["Dashboard", "Tasks", "Approvals"]],
      ["customersSales", ["Leads", "AdsPage", "SocialInbox", "Customers", "DealsTitle", "Sales"]],
      ["inventorySourcing", ["Vehicles", "Sourcing", "Suppliers", "MarketplaceRequests"]],
      ["financeReports", ["Accounting", "Expenses", "Commissions", "Payroll", "Reports"]],
      ["settings", ["Team", "Settings"]],
    ]);
  });

  test("a sales rep sees no Inventory, Finance or Settings section, and no empty captions", () => {
    const sections = visibleNavGroups(permissionsOf("SALES"), false);
    expect(sections.every((section) => section.items.length > 0)).toBe(true);
    expect(sections.map((section) => section.group.id)).not.toContain("settings");
  });

  test("an accountant reaches Approvals (SCRUM-444) in the top block", () => {
    const overview = visibleNavGroups(permissionsOf("ACCOUNTANT"), false).find((s) => s.group.id === "overview");
    expect(overview?.items.map((item) => item.name)).toContain("Approvals");
  });

  test("a manager's Settings section is Team alone", () => {
    const settings = visibleNavGroups(permissionsOf("MANAGER"), false).find((s) => s.group.id === "settings");
    expect(settings?.items.map((item) => item.name)).toEqual(["Team"]);
  });

  test("marketplace-only members see only Marketplace requests", () => {
    expect(sidebarHrefs(["marketplace:respond"], false)).toEqual(["/marketplace/requests"]);
  });

  test("a member with no permissions sees an empty sidebar", () => {
    expect(visibleNavGroups([], false)).toEqual([]);
    expect(visibleFooterNavItems([], false)).toEqual([]);
  });
});

describe("isNavItemVisible", () => {
  const owned = settingsNavigation.find((item) => item.name === "Branches")!;

  test("an owner-only item follows isOwner and ignores permissions", () => {
    expect(isNavItemVisible(owned, [], true)).toBe(true);
    expect(isNavItemVisible(owned, permissionsOf("OWNER"), false)).toBe(false);
  });

  test("any other item follows its permission", () => {
    const team = settingsNavigation.find((item) => item.name === "Team")!;
    expect(isNavItemVisible(team, ["manage:users", "view:users"], false)).toBe(true);
    expect(isNavItemVisible(team, ["view:users"], true)).toBe(false);
  });
});

describe("no menu shows a page the member may not open", () => {
  const items = [...mainNavigation, ...settingsNavigation, settingsEntry];
  const everyPermission = [...new Set(DEFAULT_ROLE_TEMPLATES.flatMap((template) => [...template.permissions]))];
  // Every built-in role, every permission alone, and everything but one permission.
  const permissionSets = [
    ...DEFAULT_ROLE_TEMPLATES.map((template) => [...template.permissions]),
    ...everyPermission.map((permission) => [permission]),
    ...everyPermission.map((permission) => everyPermission.filter((other) => other !== permission)),
  ];
  const mayOpen = (route: ScreenAuditRoute, permissions: readonly string[], isOwner: boolean) =>
    isOwnerOnlyAuditRoute(route)
      ? isOwner
      : (ROLE_ROUTE_GUARDS[route] ?? []).every((p) => permissions.includes(p)) &&
        (ROLE_ROUTE_ANY_GUARDS[route]?.some((p) => permissions.includes(p)) ?? true);

  test.each([true, false])("owner %s: every link shown leads to a page that lets the member in", (isOwner) => {
    const refused = permissionSets.flatMap((permissions) =>
      [
        ...visibleNavGroups(permissions, isOwner).flatMap((section) => section.items),
        ...visibleFooterNavItems(permissions, isOwner),
        ...visibleSettingsDoors(permissions, isOwner),
      ]
        .map((item) => item.href.slice(1) as ScreenAuditRoute)
        .filter((route) => !mayOpen(route, permissions, isOwner))
    );
    expect([...new Set(refused)]).toEqual([]);
  });

  test("the route guard table knows every menu page", () => {
    for (const item of items) expect(SCREEN_AUDIT_ROUTES as readonly string[]).toContain(item.href.slice(1));
  });
});

describe("the catalog", () => {
  const catalog = [...mainNavigation, ...settingsNavigation];

  test("every item names a real group, and no href or name repeats", () => {
    const ids = new Set(NAV_GROUPS.map((group) => group.id));
    expect(catalog.every((item) => ids.has(item.group))).toBe(true);
    expect(new Set(catalog.map((item) => item.href)).size).toBe(catalog.length);
    expect(new Set(catalog.map((item) => item.name)).size).toBe(catalog.length);
  });

  test("each workspace has a label; the first and last blocks are direct rows", () => {
    expect(NAV_GROUPS.filter(group => !group.captionKey).map(group => group.id)).toEqual(["overview", "settings"]);
  });

  test("only Notifications is in the header and only Billing in the footer", () => {
    expect(catalog.filter((item) => navPlacementOf(item) === "header").map((item) => item.name)).toEqual(["Notifications"]);
    expect(catalog.filter((item) => navPlacementOf(item) === "footer").map((item) => item.name)).toEqual(["Billing"]);
  });

  test("every /settings page is an owner-only door, like the route guard, and nothing else is a door", () => {
    const doors = catalog.filter((item) => item.door);
    expect(doors.map((item) => item.href)).toEqual(catalog.filter((item) => item.href.startsWith("/settings/")).map((item) => item.href));
    expect(doors.every((item) => item.ownerOnly)).toBe(true);
    expect(catalog.filter((item) => navPlacementOf(item) === "settings").every((item) => item.door)).toBe(true);
    // The entry has no gate of its own that could disagree with the doors.
    expect(settingsEntry).not.toHaveProperty("permission");
    expect(settingsEntry).not.toHaveProperty("ownerOnly");
  });

  test("the Settings Commission entry is labelled apart from the earned Commissions", () => {
    expect(catalog.find((item) => item.href === "/settings/commission")?.name).toBe("CommissionRules");
    expect(catalog.find((item) => item.href === "/commissions")?.name).toBe("Commissions");
  });
});

describe("isNavPathActive", () => {
  test.each([
    ["/o/sales", "/o/sales", true],
    ["/o/sales/abc", "/o/sales", true],
    ["/o/sales-reports", "/o/sales", false],
    ["/o/sale", "/o/sales", false],
    ["/o/settings/commission", "/o/commissions", false],
  ])("%s on %s is %s", (pathname, href, expected) => {
    expect(isNavPathActive(pathname, href)).toBe(expected);
  });
});

describe("tab titles still resolve after the regrouping (SCRUM-631)", () => {
  test.each([
    ["/org1/notifications", "Notifications"],
    ["/org1/settings/billing", "Billing"],
    ["/org1/settings/commission", "CommissionRules"],
    ["/org1/marketplace/requests", "MarketplaceRequests"],
    ["/org1/team", "Team"],
    ["/org1/approvals", "Approvals"],
  ])("%s is titled by %s", (pathname, name) => {
    expect(tabTitleNavItem(pathname, "org1")?.name).toBe(name);
  });

  test("a sale's deal page keeps its own title", () => {
    expect(tabTitleNavItem("/org1/sales/x/deal", "org1")).toBeNull();
  });
});
