import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import SettingsLayout from "@/app/(dashboard)/[orgId]/settings/layout";
import SettingsPage from "@/app/(dashboard)/[orgId]/settings/page";
import { Sidebar } from "@/components/layout/Sidebar";
import { LanguageProvider } from "@/components/providers/LanguageProvider";
import { OrgProvider } from "@/components/providers/OrgProvider";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { DEFAULT_ROLE_TEMPLATES } from "../../convex/utils/permissions";

const state = vi.hoisted(() => ({
  pathname: "/org-a/tasks",
  membership: { isSystemOwnerRole: false, permissions: [] as string[] },
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useConvexAuth: () => ({ isAuthenticated: true }),
    useQuery: (ref: never) => {
      const name = getFunctionName(ref);
      if (name === "organizations:listMine") return [{ _id: "org-a", name: "Dealer" }];
      if (name === "memberships:getMyMembership") return state.membership;
      return null;
    },
    useQueries: () => ({}),
    useMutation: () => vi.fn(),
  };
});
vi.mock("next/navigation", () => ({
  useParams: () => ({ orgId: "org-a" }),
  usePathname: () => state.pathname,
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));

/**
 * The /settings links the side bar offered before SCRUM-1209, typed out from
 * lib/navigation.ts at 22c194891. All of them, and Billing in the plan card,
 * were for the qualified owner role alone.
 */
const OLD_OWNER_LINKS = [
  "/settings/general",
  "/settings/branches",
  "/settings/finance",
  "/settings/pipeline",
  "/settings/lead-sources",
  "/settings/custom-fields",
  "/settings/commission",
  "/settings/integrations",
  "/settings/website",
  "/settings/marketplace",
  "/settings/feedback",
  "/settings/billing",
];

/** Typed out, so a name on another door's address fails. */
const DOOR_NAMES: Record<string, { en: string; ar: string }> = {
  "/settings/general": { en: "Dealership details", ar: "معلومات المعرض" },
  "/settings/branches": { en: "Branches", ar: "الفروع" },
  "/settings/finance": { en: "Finance companies", ar: "شركات التمويل" },
  "/settings/commission": { en: "Sales commission", ar: "عمولة البائعين" },
  "/settings/pipeline": { en: "Lead stages", ar: "مراحل المهتمين" },
  "/settings/lead-sources": { en: "Lead sources", ar: "من وين بيجوا المهتمين" },
  "/settings/custom-fields": { en: "Extra fields", ar: "خانات إضافية" },
  "/settings/integrations": { en: "Instagram and Facebook", ar: "إنستغرام وفيسبوك" },
  "/settings/website": { en: "Your website", ar: "موقعك على الإنترنت" },
  "/settings/marketplace": { en: "AutoFlow dealer network", ar: "شبكة معارض أوتوفلو" },
  "/settings/billing": { en: "Plan and billing", ar: "الباقة والفواتير" },
  "/settings/feedback": { en: "What you told us", ar: "ملاحظاتك إلنا" },
};

const template = (name: string) => [...DEFAULT_ROLE_TEMPLATES.find((role) => role.name === name)!.permissions];

const ROLES: ReadonlyArray<readonly [label: string, permissions: string[], isOwner: boolean]> = [
  ["owner", template("OWNER"), true],
  ["renamed owner role with no grants", [], true],
  ["manager", template("MANAGER"), false],
  ["sales", template("SALES"), false],
  ["reception", template("RECEPTION"), false],
  ["accountant", template("ACCOUNTANT"), false],
  ["senior accountant", template("SENIOR_ACCOUNTANT"), false],
  ["custom role with view:settings only", ["view:settings"], false],
  ["custom role with marketplace:settings only", ["marketplace:settings"], false],
  ["custom role holding every owner permission", template("OWNER"), false],
  ["custom role with manage:users, which the Team page refuses", ["manage:users"], false],
  ["no permissions", [], false],
];

function hrefsOf(ui: React.ReactElement, pathname: string): string[] {
  state.pathname = pathname;
  const { container, unmount } = render(
    <OrgProvider>
      <LanguageProvider>{ui}</LanguageProvider>
    </OrgProvider>,
  );
  const hrefs = Array.from(container.querySelectorAll("a"), (link) => link.getAttribute("href")!.replace("/org-a", ""));
  unmount();
  return hrefs;
}

beforeEach(() => vi.stubGlobal("localStorage", { getItem: () => "en", setItem: vi.fn() }));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the Settings page keeps who can reach what", () => {
  test.each(ROLES)("%s: old links equal new doors", (_label, permissions, isOwner) => {
    state.membership = { permissions, isSystemOwnerRole: isOwner };
    const reachable = isOwner ? OLD_OWNER_LINKS : [];

    const sidebar = hrefsOf(<Sidebar />, "/org-a/tasks");
    const doors = hrefsOf(
      <SettingsLayout>
        <SettingsPage />
      </SettingsLayout>,
      "/org-a/settings",
    );

    expect([...doors].sort()).toEqual([...reachable].sort());
    // The one entry shows exactly when it leads somewhere, and replaces the old rows.
    expect(sidebar.includes("/settings")).toBe(doors.length > 0);
    expect(sidebar.filter((href) => href.startsWith("/settings/"))).toEqual(isOwner ? ["/settings/billing"] : []);
    expect(sidebar.includes("/team")).toBe(["manage:users", "view:users"].every((p) => permissions.includes(p)));
  });

  test.each(["en", "ar"] as const)("every door has its own name and description in %s", (locale) => {
    vi.stubGlobal("localStorage", { getItem: () => locale, setItem: vi.fn() });
    state.membership = { permissions: [], isSystemOwnerRole: true };
    state.pathname = "/org-a/settings";
    render(
      <OrgProvider>
        <LanguageProvider>
          <SettingsPage />
        </LanguageProvider>
      </OrgProvider>,
    );
    const links = screen.getAllByRole("link");
    const doors = links.map((door) => Array.from(door.children, (line) => line.textContent));
    const names = Object.fromEntries(links.map((door, i) => [door.getAttribute("href")!.replace("/org-a", ""), doors[i][0]]));
    expect(names).toEqual(Object.fromEntries(Object.entries(DOOR_NAMES).map(([href, name]) => [href, name[locale]])));
    const words = Object.values(dictionaries[locale]) as string[];
    for (const door of doors) {
      expect(door).toHaveLength(2);
      // A missing translation shows its key, which is not a word of the dictionary.
      for (const line of door) {
        expect(words).toContain(line);
        expect(/[\u0621-\u064a]/.test(line!), line!).toBe(locale === "ar");
      }
    }
    expect(new Set(doors.flat()).size).toBe(doors.length * 2);
  });

  test("someone without access gets the refusal and no door", () => {
    state.membership = { permissions: template("MANAGER"), isSystemOwnerRole: false };
    state.pathname = "/org-a/settings";
    render(
      <OrgProvider>
        <LanguageProvider>
          <SettingsLayout>
            <SettingsPage />
          </SettingsLayout>
        </LanguageProvider>
      </OrgProvider>,
    );
    expect(screen.getByText("Access Not Allowed")).toBeTruthy();
    expect(screen.queryAllByRole("link")).toEqual([]);
  });
});

describe("the way back", () => {
  const linksOn = (pathname: string) => {
    state.membership = { permissions: [], isSystemOwnerRole: true };
    return hrefsOf(
      <SettingsLayout>
        <p>page</p>
      </SettingsLayout>,
      pathname,
    );
  };

  test("every settings page links back to Settings, which does not link to itself", () => {
    for (const href of OLD_OWNER_LINKS) {
      expect(linksOn(`/org-a${href}`), href).toEqual(["/settings"]);
    }
    expect(linksOn("/org-a/settings")).toEqual([]);
  });
});
