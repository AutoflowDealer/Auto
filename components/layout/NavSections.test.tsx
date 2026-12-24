import {
  render,
  screen,
  fireEvent,
  cleanup,
  within,
} from "@testing-library/react";
import { beforeEach, afterEach, describe, expect, test, vi } from "vitest";
import { NavSections, PlanCard } from "./NavSections";
import { OrgProvider } from "@/components/providers/OrgProvider";
import { LanguageProvider } from "@/components/providers/LanguageProvider";
import { visibleNavGroups, visibleFooterNavItems } from "@/lib/navigation";
import { DEFAULT_ROLE_TEMPLATES } from "../../convex/utils/permissions";

const state = vi.hoisted(() => ({ pathname: "/org-a/accounting" }));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useConvexAuth: () => ({ isAuthenticated: true }),
    useQuery: (ref: never) => {
      const name = getFunctionName(ref);
      if (name === "organizations:listMine")
        return [{ _id: "org-a", name: "Dealer" }];
      return null;
    },
    useMutation: () => vi.fn(),
  };
});
vi.mock("next/navigation", () => ({
  useParams: () => ({ orgId: "org-a" }),
  usePathname: () => state.pathname,
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));

const permissionsOf = (role: string) => [
  ...DEFAULT_ROLE_TEMPLATES.find((template) => template.name === role)!
    .permissions,
];

function stubStorage(initial: Record<string, string>) {
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => initial[key] ?? null,
    setItem: vi.fn(),
  });
}

function mount(ui: React.ReactElement) {
  return render(
    <OrgProvider>
      <LanguageProvider>{ui}</LanguageProvider>
    </OrgProvider>,
  );
}

const ownerNav = (
  props: Partial<React.ComponentProps<typeof NavSections>> = {},
) => (
  <NavSections
    permissions={permissionsOf("OWNER")}
    isOwner
    density="desktop"
    {...props}
  />
);

beforeEach(() => {
  state.pathname = "/org-a/accounting";
  stubStorage({ "autoflow-locale": "en" });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("grouped sections", () => {
  test("owner sees the workspace controls, in order, and a single labelled navigation landmark", () => {
    mount(ownerNav());
    const nav = screen.getByRole("navigation", { name: "Main navigation" });
    expect(
      within(nav).getByText("Customers & sales").closest("summary"),
    ).toBeTruthy();
    expect(within(nav).getByText("Inventory & sourcing")).toBeTruthy();
    expect(within(nav).getByText("Finance & reports")).toBeTruthy();
    const captions = [
      "Customers & sales",
      "Inventory & sourcing",
      "Finance & reports",
      "Settings",
    ].map((caption) => within(nav).getByText(caption));
    for (let i = 1; i < captions.length; i++) {
      expect(
        captions[i - 1].compareDocumentPosition(captions[i]) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
  });

  test("captions never use uppercase or letter-spacing (both break Arabic joining)", () => {
    mount(ownerNav());
    const caption = screen.getByText("Customers & sales");
    expect(caption.className).not.toMatch(/uppercase|tracking-/);
  });

  test("Notifications and Billing are not rows in the list", () => {
    mount(ownerNav());
    expect(document.querySelector('a[href="/org-a/notifications"]')).toBeNull();
    expect(
      document.querySelector('a[href="/org-a/settings/billing"]'),
    ).toBeNull();
  });

  test("Settings is one plain link after Team, with no list of its own", () => {
    mount(ownerNav());
    const nav = screen.getByRole("navigation", { name: "Main navigation" });
    const hrefs = Array.from(nav.querySelectorAll("a"), (a) =>
      a.getAttribute("href"),
    );
    expect(hrefs.slice(-2)).toEqual(["/org-a/team", "/org-a/settings"]);
    expect(screen.queryByRole("button", { name: "Settings" })).toBeNull();
  });

  test("a member with no permissions gets an empty navigation", () => {
    mount(<NavSections permissions={[]} isOwner={false} density="desktop" />);
    expect(screen.queryAllByRole("link")).toEqual([]);
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("active route", () => {
  const current = () =>
    [...document.querySelectorAll("a[aria-current]")].map((link) => [
      link.getAttribute("href"),
      link.getAttribute("aria-current"),
    ]);

  test("only the page itself is the current page; a page above it is marked as its section", () => {
    state.pathname = "/org-a/sales";
    const { unmount } = mount(ownerNav());
    expect(current()).toEqual([["/org-a/sales", "page"]]);
    unmount();
    state.pathname = "/org-a/sales/abc123";
    mount(ownerNav());
    expect(current()).toEqual([["/org-a/sales", "true"]]);
  });

  test("on a settings page the Settings row, the finder and the plan row agree", () => {
    state.pathname = "/org-a/settings/billing";
    mount(
      <>
        {ownerNav()}
        <PlanCard permissions={[]} isOwner density="desktop" />
      </>,
    );
    expect(current()).toEqual([
      ["/org-a/settings", "true"],
      ["/org-a/settings/billing", "page"],
    ]);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Branches" } });
    expect(current()).toEqual([["/org-a/settings/billing", "page"]]);
  });

  test("matches on a path-segment boundary", () => {
    state.pathname = "/org-a/sales-reports";
    mount(ownerNav());
    expect(document.querySelector('a[href="/org-a/sales"]')).not.toBeNull();
    expect(document.querySelectorAll("[aria-current]")).toHaveLength(0);
  });
});

describe("area disclosure", () => {
  const area = (caption: string) =>
    screen.getByText(caption).closest("details")!;

  test("a closed area keeps its links in the document but not open", () => {
    mount(ownerNav());
    expect(area("Customers & sales").open).toBe(false);
    expect(screen.queryByRole("link", { name: "Leads" })).toBeNull();
    // Still in the document, so audits and tests that look for the href find it.
    expect(document.querySelector('a[href="/org-a/leads"]')).not.toBeNull();
  });

  test("opening one area closes the current one, which then names its page", () => {
    mount(ownerNav());
    const finance = area("Finance & reports");
    expect(finance.open).toBe(true);
    fireEvent.click(screen.getByText("Customers & sales"));
    expect(finance.open).toBe(false);
    expect(area("Customers & sales").open).toBe(true);
    expect(screen.getByRole("link", { name: "Leads" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Accounting" })).toBeNull();
    expect(
      finance.querySelector('[aria-current="location"]')?.textContent,
    ).toContain("Accounting");
  });
  test("follows the route: Settings pages mark the one entry, others open their area", () => {
    state.pathname = "/org-a/settings/branches";
    const { rerender } = mount(ownerNav());
    expect(
      screen
        .getByRole("link", { name: "Settings" })
        .getAttribute("aria-current"),
    ).toBe("true");
    expect(document.querySelectorAll("details[open]")).toHaveLength(0);
    state.pathname = "/org-a/leads/123";
    rerender(
      <OrgProvider>
        <LanguageProvider>{ownerNav()}</LanguageProvider>
      </OrgProvider>,
    );
    expect(
      screen.getByRole("link", { name: "Leads" }).getAttribute("aria-current"),
    ).toBe("true");
    expect(
      screen
        .getByRole("link", { name: "Settings" })
        .getAttribute("aria-current"),
    ).toBeNull();
  });
  test("Escape returns desktop focus to the controlling summary", () => {
    mount(ownerNav());
    const link = screen.getByRole("link", { name: "Accounting" });
    link.focus();
    fireEvent.keyDown(link, { key: "Escape" });
    expect(document.activeElement).toBe(
      screen.getByText("Finance & reports").closest("summary"),
    );
    expect(screen.queryByRole("link", { name: "Accounting" })).toBeNull();
  });
  test("a manager, who can open no settings page, gets Team and no Settings entry", () => {
    mount(
      <NavSections
        permissions={permissionsOf("MANAGER")}
        isOwner={false}
        density="desktop"
      />,
    );
    expect(screen.queryByText("Settings")).toBeNull();
    expect(screen.getByRole("link", { name: "Team" })).toBeTruthy();
  });
});

describe("Approvals badge and navigation callback", () => {
  test("renders the count the caller supplies, only on Approvals", () => {
    mount(ownerNav({ badges: { Approvals: 4 } }));
    const approvals = document.querySelector('a[href="/org-a/approvals"]')!;
    expect(approvals.textContent).toContain("4");
    expect(
      document.querySelector('a[href="/org-a/tasks"]')!.textContent,
    ).not.toMatch(/\d/);
  });

  test("renders no badge for zero, null or absent counts", () => {
    for (const badges of [{ Approvals: 0 }, { Approvals: null }, undefined]) {
      const { unmount } = mount(ownerNav({ badges }));
      expect(
        document.querySelector('a[href="/org-a/approvals"]')!.textContent,
      ).toBe("Approvals");
      unmount();
    }
  });

  test("onNavigate fires when a link is chosen (the drawer closes on it)", () => {
    const onNavigate = vi.fn();
    mount(ownerNav({ onNavigate, density: "drawer" }));
    fireEvent.click(screen.getByText("Customers & sales"));
    expect(onNavigate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("link", { name: "Leads" }));
    expect(onNavigate).toHaveBeenCalledTimes(1);
  });

  test.each([
    ["drawer", "[--nav-row:2.75rem]"],
    ["desktop", "[--nav-row:clamp(1.875rem,"],
    ["short", "[--nav-row:clamp(1.5rem,"],
  ] as const)("every %s row takes its height from the list", (density, height) => {
    mount(ownerNav({ density }));
    const nav = screen.getByRole("navigation");
    expect(nav.className).toContain(height);
    const rows = [...nav.querySelectorAll("a, summary")];
    expect(rows.length).toBeGreaterThan(8);
    for (const row of rows)
      expect(row.classList.contains("min-h-(--nav-row)"), row.textContent!).toBe(true);
  });
});

describe("short window: an open area shows its links beside the bar", () => {
  const summary = () =>
    screen.getByText("Finance & reports").closest("summary")!;
  const link = () => screen.queryByRole("link", { name: "Accounting" });
  const open = () => {
    mount(ownerNav({ density: "short" }));
    fireEvent.click(summary());
    expect(link()).not.toBeNull();
  };

  test("the current page's area starts closed and still names the page", () => {
    mount(ownerNav({ density: "short" }));
    expect(link()).toBeNull();
    expect(summary().getAttribute("aria-current")).toBe("location");
    expect(summary().textContent).toContain("Accounting");
  });
  test("the links follow their row in the document and take no room in the bar", () => {
    open();
    const list = document.getElementById(summary().getAttribute("aria-controls")!)!;
    expect(summary().nextElementSibling).toBe(list);
    expect(list.classList.contains("absolute")).toBe(true);
  });
  test("Escape closes it from anywhere and returns to its row", () => {
    open();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(link()).toBeNull();
    expect(document.activeElement).toBe(summary());
  });
  test("closes when focus or the pointer leaves it, not inside it", () => {
    open();
    fireEvent.pointerDown(link()!);
    fireEvent.blur(summary(), { relatedTarget: link() });
    expect(link()).not.toBeNull();
    fireEvent.blur(link()!, { relatedTarget: screen.getByRole("searchbox") });
    expect(link()).toBeNull();
    fireEvent.click(summary());
    fireEvent.pointerDown(document.body);
    expect(link()).toBeNull();
  });
  test("closes when its link is chosen, also the link of the current page", () => {
    open();
    link()!.focus();
    fireEvent.click(link()!);
    expect(link()).toBeNull();
    expect(document.activeElement).toBe(summary());
  });
});

describe("finder results fit the bar", () => {
  test.each(["desktop", "short"] as const)("%s shows the first ones and says there are more", (density) => {
    mount(ownerNav({ density }));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "s" } });
    expect(screen.getAllByRole("link")).toHaveLength(7);
    expect(screen.getByRole("status").textContent).toMatch(/^First 7 of \d\d\. Type more of the name\.$/);
  });
  test("the drawer shows them all", () => {
    mount(ownerNav({ density: "drawer" }));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "s" } });
    expect(screen.getAllByRole("link").length).toBeGreaterThan(7);
  });
});

describe("Arabic", () => {
  test("captions, menu names and the Settings entry are in plain Arabic", () => {
    stubStorage({ "autoflow-locale": "ar" });
    mount(ownerNav());
    expect(screen.getByText("العملاء والمبيعات")).toBeTruthy();
    expect(screen.getByText("المخزون والتوريد")).toBeTruthy();
    expect(screen.getByText("المالية والتقارير")).toBeTruthy();
    expect(screen.getByRole("link", { name: "الإعدادات" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "الرئيسية" })).toBeTruthy();
    expect(
      document.querySelector('a[href="/org-a/vehicles"]')?.textContent,
    ).toBe("السيارات");
    expect(
      screen.getByRole("navigation", { name: "التنقل الرئيسي" }),
    ).toBeTruthy();
  });
});

describe("plan card", () => {
  test.each([
    ["en", "Plan and billing"],
    ["ar", "الباقة والفواتير"],
  ])("shows the management cue and finds it by name in %s", (locale, label) => {
    stubStorage({ "autoflow-locale": locale });
    mount(
      <>
        {ownerNav()}
        <PlanCard permissions={[]} isOwner density="desktop" />
      </>,
    );
    expect(screen.getByRole("link", { name: label }).getAttribute("href")).toBe(
      "/org-a/settings/billing",
    );
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: label },
    });
    expect(
      within(screen.getByRole("navigation"))
        .getByRole("link")
        .getAttribute("href"),
    ).toBe("/org-a/settings/billing");
  });
  test("links the owner to Billing", () => {
    mount(
      <PlanCard
        permissions={permissionsOf("OWNER")}
        isOwner
        density="desktop"
      />,
    );
    expect(
      document.querySelector(
        '[data-nav-surface="plan-card"] a[href="/org-a/settings/billing"]',
      ),
    ).not.toBeNull();
  });

  test("renders nothing for a non-owner", () => {
    const { container } = mount(
      <PlanCard
        permissions={permissionsOf("OWNER")}
        isOwner={false}
        density="drawer"
      />,
    );
    expect(container.querySelector("a")).toBeNull();
  });

  test("marks itself current on the billing page", () => {
    state.pathname = "/org-a/settings/billing";
    mount(<PlanCard permissions={[]} isOwner density="drawer" />);
    expect(screen.getByRole("link").getAttribute("aria-current")).toBe("page");
  });
});

describe.each(["desktop", "short", "drawer"] as const)("%s route parity", (density) => {
  test("the dashboard shows the direct pages and the approvals badge survives switching areas", () => {
    state.pathname = "/org-a/dashboard";
    mount(ownerNav({ density, badges: { Approvals: 7 } }));
    expect(
      screen.getAllByRole("link").map((a) => a.getAttribute("href")),
    ).toEqual([
      "/org-a/dashboard",
      "/org-a/tasks",
      "/org-a/approvals",
      "/org-a/team",
      "/org-a/settings",
    ]);
    expect(document.querySelectorAll("nav [aria-controls]")).toHaveLength(3);
    for (const area of [
      "Customers & sales",
      "Inventory & sourcing",
      "Finance & reports",
    ]) {
      fireEvent.click(screen.getByText(area));
      expect(screen.getByRole("link", { name: /Approvals.*7/ })).toBeTruthy();
      expect(
        document.querySelectorAll("nav details[open]"),
      ).toHaveLength(1);
    }
  });

  test("finds a hidden page by exact name across languages and restores the open workspace", () => {
    const onNavigate = vi.fn();
    mount(ownerNav({ density, onNavigate }));
    const input = screen.getByRole("searchbox", { name: "Find a page" });
    fireEvent.change(input, { target: { value: " الفروع " } });
    expect(
      screen.getByRole("link", { name: "Branches" }).getAttribute("href"),
    ).toBe("/org-a/settings/branches");
    fireEvent.keyDown(input, { key: "Escape" });
    if (density === "short") fireEvent.click(screen.getByText("Finance & reports"));
    expect(
      screen
        .getByRole("link", { name: "Accounting" })
        .getAttribute("aria-current"),
    ).toBe("page");
    fireEvent.change(input, { target: { value: "PAYROLL" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onNavigate).toHaveBeenCalledOnce();
    expect((input as HTMLInputElement).value).toBe("");
  });
  test.each([
    ["the door's name", "شركات التمويل", "/settings/finance"],
    ["the page's own name", "إعدادات المالية", "/settings/finance"],
    ["its English name", "commission rules", "/settings/commission"],
    ["the old plan wording", "Manage plan & billing", "/settings/billing"],
  ])("finds a settings page by %s", (_what, term, href) => {
    mount(ownerNav({ density }));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: term } });
    expect(
      screen.getAllByRole("link").map((a) => a.getAttribute("href")),
    ).toEqual(["/org-a" + href]);
  });
  test("search cannot surface owner-only destinations to members with matching grants", () => {
    mount(ownerNav({ density, isOwner: false }));
    const input = screen.getByRole("searchbox");
    for (const value of ["Billing", "Branches", "Commission rules", "Settings"]) {
      fireEvent.change(input, { target: { value } });
      expect(screen.queryAllByRole("link")).toHaveLength(0);
      expect(screen.getByRole("status").textContent).toBe(
        "No page with this name.",
      );
    }
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(document.activeElement).toBe(input);
  });
  test("a route opens its own area, or names it where the links would cover the page", () => {
    state.pathname = "/org-a/vehicles/123";
    mount(ownerNav({ density }));
    if (density === "short") {
      expect(screen.queryByRole("link", { name: "Vehicles" })).toBeNull();
      fireEvent.click(screen.getByText("Inventory & sourcing"));
    }
    expect(
      screen
        .getByRole("link", { name: "Vehicles" })
        .getAttribute("aria-current"),
    ).toBe("true");
    expect(screen.getByRole("link", { name: "Suppliers" })).toBeTruthy();
  });
  const members = [
    { name: "reports only", permissions: ["view:reports"], isOwner: false },
    {
      name: "marketplace only",
      permissions: ["marketplace:respond"],
      isOwner: false,
    },
    ...DEFAULT_ROLE_TEMPLATES.map((role) => ({
      name: role.name,
      permissions: role.permissions,
      isOwner: role.name === "OWNER",
    })),
    {
      name: "disbursement only",
      permissions: ["confirm:finance_disbursement"],
      isOwner: false,
    },
    {
      name: "custom with all owner grants",
      permissions: permissionsOf("OWNER"),
      isOwner: false,
    },
    { name: "owner without grants", permissions: [], isOwner: true },
  ];
  test.each(members)(
    "renders the full allowed catalog for $name",
    ({ permissions, isOwner }) => {
      state.pathname = "/org-a/dashboard";
      const props = { permissions, isOwner, density };
      const { container } = mount(
        <>
          <NavSections {...props} />
          <PlanCard {...props} />
        </>,
      );
      const groups = visibleNavGroups(permissions, isOwner);
      const direct = groups
        .filter((s) => !s.group.captionKey || s.items.length === 1)
        .flatMap((s) => s.items);
      const hrefs = () =>
        screen.queryAllByRole("link").map((a) => a.getAttribute("href"));
      const initial = hrefs();
      expect(initial).toEqual(
        [...direct, ...visibleFooterNavItems(permissions, isOwner)].map((item) => "/org-a" + item.href),
      );
      const reached = new Set(initial);
      const triggers = container.querySelectorAll("nav summary");
      expect(triggers.length).toBe(
        groups.filter((s) => s.group.captionKey && s.items.length > 1).length,
      );
      for (const trigger of triggers) {
        fireEvent.click(trigger);
        const links = within(
          document.getElementById(trigger.getAttribute("aria-controls")!)!,
        ).getAllByRole("link");
        const visible = hrefs();
        for (const link of links) {
          expect(visible).toContain(link.getAttribute("href"));
          reached.add(link.getAttribute("href"));
        }
      }
      const expected = [
        ...visibleNavGroups(permissions, isOwner).flatMap(
          (section) => section.items,
        ),
        ...visibleFooterNavItems(permissions, isOwner),
      ].map((item) => "/org-a" + item.href);
      expect(
        Array.from(container.querySelectorAll("a"), (a) =>
          a.getAttribute("href"),
        ),
      ).toEqual(expected);
      expect([...reached].sort()).toEqual([...expected].sort());
    },
  );
});
