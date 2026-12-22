// SCRUM-1177: unit tests of the pure rules behind bombadil/signed-in-surface.spec.ts.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_ROLE_TEMPLATES } from "../../convex/utils/permissions";
import {
  ROLE_ROUTE_ANY_GUARDS,
  ROLE_ROUTE_GUARDS,
} from "../../playwright/fixtures/screenAuditRoutes";
import {
  MONEY_RULES,
  ROLE_PERMISSIONS,
  SIGNED_IN_ROLES,
  TRACKED_PERMISSIONS,
  coverageProblems,
  deniedScreenIsClean,
  entryPointsFor,
  expectsNetProfitFigure,
  explorationPhase,
  forbiddenMoney,
  guardedScreenHoldsNoContent,
  isDealWorkspacePath,
  isDeniedHeading,
  isSignedInRole,
  pathGuardedAgainst,
  readDealFacts,
  readDeniedFacts,
  readMoneyFacts,
  readPageSettled,
  readSignedInConfig,
  requiredScreens,
  roleHolds,
  roleMayOpen,
  routeOf,
  sessionIsLost,
} from "./signedInRules";

const ORG = "k17abc";

/** A document whose querySelectorAll answers from a selector table. */
function fakeDoc(table: Record<string, (string | null)[]>) {
  return {
    querySelectorAll: (selector: string) =>
      (table[selector] ?? []).map((textContent) => ({ textContent })),
  };
}

describe("roles and the permission copy", () => {
  it("accepts the six product roles and nothing else", () => {
    for (const role of [
      "OWNER",
      "MANAGER",
      "SALES",
      "RECEPTION",
      "ACCOUNTANT",
      "SENIOR_ACCOUNTANT",
    ]) {
      expect(isSignedInRole(role), role).toBe(true);
    }
    for (const bad of ["ADMIN", "owner", "", undefined, null, 3]) {
      expect(isSignedInRole(bad), String(bad)).toBe(false);
    }
  });

  it("equals the role templates of convex/utils/permissions.ts for every tracked permission (drift)", () => {
    for (const role of SIGNED_IN_ROLES) {
      const template = DEFAULT_ROLE_TEMPLATES.find((t) => t.name === role);
      expect(template, role).toBeDefined();
      const held = TRACKED_PERMISSIONS.filter((p) =>
        (template?.permissions as string[]).includes(p),
      );
      expect([...ROLE_PERMISSIONS[role]].sort(), role).toEqual(held.sort());
    }
  });

  it("tracks exactly the permissions the route guards and money rules use (drift)", () => {
    const used = new Set<string>(MONEY_RULES.map((r) => r.permission));
    for (const list of [
      ...Object.values(ROLE_ROUTE_GUARDS),
      ...Object.values(ROLE_ROUTE_ANY_GUARDS),
    ]) {
      for (const permission of list ?? []) used.add(permission);
    }
    expect([...TRACKED_PERMISSIONS].sort()).toEqual([...used].sort());
  });

  it("answers roleHolds from the copy", () => {
    expect(roleHolds("SALES", "view:cost_price")).toBe(false);
    expect(roleHolds("ACCOUNTANT", "view:cost_price")).toBe(true);
    expect(roleHolds("OWNER", "view:finance")).toBe(true);
    expect(roleHolds("MANAGER", "view:finance")).toBe(false);
  });
});

describe("roleNeverSeesForbiddenMoney rules", () => {
  it("lists only test ids that exist in the components that render them (drift)", () => {
    const dirs = ["components/applications/cockpit", "components/commissions"];
    const source = dirs
      .flatMap((dir) =>
        readdirSync(path.resolve(process.cwd(), dir))
          .filter((f) => f.endsWith(".tsx") && !f.includes(".test."))
          .map((f) => readFileSync(path.resolve(process.cwd(), dir, f), "utf8")),
      )
      .join("\n");
    for (const rule of MONEY_RULES) {
      for (const id of [...rule.present, ...rule.figure]) {
        expect(
          source.includes(`data-testid="${id}"`) ||
            source.includes(`testId="${id}"`),
          id,
        ).toBe(true);
      }
    }
  });

  it("counts every tracked id and its figure in the document", () => {
    const facts = readMoneyFacts(
      fakeDoc({
        '[data-testid="deal-commissions-row"]': [""],
        '[data-testid="overview-net-profit"] bdi': ["1", "2"],
      }),
    );
    expect(facts["present:deal-commissions-row"]).toBe(1);
    expect(facts["figure:overview-net-profit"]).toBe(2);
    expect(facts["present:deal-cost-basis"]).toBe(0);
  });

  it("flags a net profit figure for a role without view:cost_price", () => {
    const facts = { "figure:overview-net-profit": 1 };
    expect(forbiddenMoney("SALES", facts)).toEqual([
      "figure:overview-net-profit",
    ]);
  });

  it("flags the cost basis section for a role without view:cost_price", () => {
    expect(forbiddenMoney("SALES", { "present:deal-cost-basis": 1 })).toEqual([
      "present:deal-cost-basis",
    ]);
    expect(
      forbiddenMoney("RECEPTION", { "present:deal-preparation-total": 2 }),
    ).toEqual(["present:deal-preparation-total"]);
  });

  it("flags the commissions row only for a role without view:commissions", () => {
    const facts = { "present:deal-commissions-row": 1 };
    expect(forbiddenMoney("RECEPTION", facts)).toEqual([
      "present:deal-commissions-row",
    ]);
    // SALES holds view:commissions in DEFAULT_ROLE_TEMPLATES.
    expect(forbiddenMoney("SALES", facts)).toEqual([]);
  });

  it("allows a withheld net profit (the row exists, no figure) and every permitted role", () => {
    expect(
      forbiddenMoney("SALES", {
        "present:overview-net-profit": 1,
        "figure:overview-net-profit": 0,
      }),
    ).toEqual([]);
    const everything = Object.fromEntries(
      MONEY_RULES.flatMap((r) => [
        ...r.present.map((id) => [`present:${id}`, 3]),
        ...r.figure.map((id) => [`figure:${id}`, 3]),
      ]),
    );
    expect(forbiddenMoney("OWNER", everything)).toEqual([]);
    expect(forbiddenMoney("ACCOUNTANT", everything)).toEqual([]);
    expect(forbiddenMoney("SENIOR_ACCOUNTANT", everything)).toEqual([]);
    // MANAGER holds view:cost_price and view:commissions but NOT view:finance.
    expect(forbiddenMoney("MANAGER", everything).sort()).toEqual(
      MONEY_RULES.filter((r) => r.permission === "view:finance")
        .flatMap((r) => [
          ...r.present.map((id) => `present:${id}`),
          ...r.figure.map((id) => `figure:${id}`),
        ])
        .sort(),
    );
  });

  // SCRUM-1177 review F1: the deal overview is served only with view:finance.
  it("flags a net profit figure for MANAGER, which holds view:cost_price but not view:finance", () => {
    expect(forbiddenMoney("MANAGER", { "figure:overview-net-profit": 1 })).not.toEqual([]);
    expect(forbiddenMoney("MANAGER", { "figure:overview-net-profit": 1 })).toEqual([
      "figure:overview-net-profit",
    ]);
  });

  it("flags every overview figure for the roles without view:finance and none for those with it", () => {
    for (const id of [
      "deal-financial-overview",
      "overview-sale-price",
      "overview-approved-purchase",
      "overview-costs",
      "overview-customer-paid",
      "overview-known-committed",
    ]) {
      for (const role of ["MANAGER", "SALES", "RECEPTION"] as const) {
        expect(forbiddenMoney(role, { [`present:${id}`]: 1 }), `${role} ${id}`).toEqual([
          `present:${id}`,
        ]);
      }
      for (const role of ["OWNER", "ACCOUNTANT", "SENIOR_ACCOUNTANT"] as const) {
        expect(forbiddenMoney(role, { [`present:${id}`]: 1 }), `${role} ${id}`).toEqual([]);
      }
    }
  });

  it("pins the server gate the view:finance rule mirrors (drift)", () => {
    const squash = (file: string) =>
      readFileSync(path.resolve(process.cwd(), file), "utf8").replaceAll(/\s+/g, " ");
    const gate =
      /canSeeMoney = isSystemOwnerRole\(role\) \|\| role\.permissions\.includes\(PERMISSIONS\.VIEW_FINANCE\)/;
    expect(squash("convex/domains/deal/cockpitProjection.ts")).toMatch(gate);
    expect(squash("convex/sales.ts")).toMatch(gate);
    // The overview exists only when the cockpit served money.
    expect(squash("convex/dealOverview.ts")).toContain(
      "if (cockpit.money !== null) {",
    );
    expect(squash("components/applications/cockpit/DealMoneyPanel.tsx")).toContain(
      "overview.data?.financialSummary",
    );
    expect(MONEY_RULES.some((r) => r.permission === "view:finance")).toBe(true);
    // Every role the gate lets in holds view:finance in its template, the owner by being the owner.
    for (const role of SIGNED_IN_ROLES) {
      const template = DEFAULT_ROLE_TEMPLATES.find((t) => t.name === role);
      const seesMoney =
        role === "OWNER" ||
        (template?.permissions as string[]).includes("view:finance");
      expect(roleHolds(role, "view:finance"), role).toBe(seesMoney);
    }
  });

  it("reads whether the deal workspace rendered and shows a net profit figure", () => {
    const doc = (table: Record<string, number>) => ({
      querySelectorAll: (selector: string) => ({ length: table[selector] ?? 0 }),
    });
    expect(readDealFacts(doc({}))).toEqual({
      loaded: false,
      overviewLoading: false,
      netProfitFigures: 0,
    });
    expect(
      readDealFacts(
        doc({
          '[data-testid="deal-header"]': 1,
          '[data-testid="deal-financial-overview-loading"]': 1,
          '[data-testid="deal-net-profit"] bdi': 2,
        }),
      ),
    ).toEqual({ loaded: true, overviewLoading: true, netProfitFigures: 2 });
  });

  /** A browser tab whose clock and address the test moves. */
  function tab(pathname: string) {
    let now = 0;
    const window = {
      location: { pathname },
      performance: { now: () => now },
    };
    return {
      window,
      at: (ms: number) => {
        now = ms;
      },
    };
  }
  const dealDoc = (header: boolean, loading: boolean) => ({
    querySelectorAll: (selector: string) => ({
      length:
        (header && selector === '[data-testid="deal-header"]') ||
        (loading && selector === '[data-testid="deal-financial-overview-loading"]')
          ? 1
          : 0,
    }),
  });
  const EMPTY = dealDoc(false, false);

  it("holds a page as settling until it is 3 seconds old", () => {
    const t = tab(`/${ORG}/sales`);
    t.at(500);
    expect(readPageSettled(t.window, EMPTY)).toBe(false);
    t.at(3_499);
    expect(readPageSettled(t.window, EMPTY)).toBe(false);
    t.at(3_500);
    expect(readPageSettled(t.window, EMPTY)).toBe(true);
  });

  it("restarts the age on a client-side pathname change", () => {
    const t = tab(`/${ORG}/sales`);
    expect(readPageSettled(t.window, EMPTY)).toBe(false);
    t.at(10_000);
    expect(readPageSettled(t.window, EMPTY)).toBe(true);
    t.window.location.pathname = `/${ORG}/vehicles`;
    expect(readPageSettled(t.window, EMPTY)).toBe(false);
    t.at(13_000);
    expect(readPageSettled(t.window, EMPTY)).toBe(true);
    // And back again: the earlier visit does not count for this one.
    t.window.location.pathname = `/${ORG}/sales`;
    expect(readPageSettled(t.window, EMPTY)).toBe(false);
  });

  it.each(["sales", "applications"])(
    "holds a %s deal page until its facts are ready",
    (kind) => {
      const t = tab(`/${ORG}/${kind}/d1/deal`);
      expect(readPageSettled(t.window, EMPTY)).toBe(false);
      t.at(5_000);
      expect(readPageSettled(t.window, EMPTY)).toBe(false);
      expect(readPageSettled(t.window, dealDoc(true, true))).toBe(false);
      expect(readPageSettled(t.window, dealDoc(true, false))).toBe(true);
    },
  );

  it("still explores a deal page that hangs, after 20 seconds", () => {
    const t = tab(`/${ORG}/sales/d1/deal`);
    readPageSettled(t.window, EMPTY);
    t.at(19_999);
    expect(readPageSettled(t.window, dealDoc(true, true))).toBe(false);
    t.at(20_000);
    expect(readPageSettled(t.window, dealDoc(true, true))).toBe(true);
  });

  it("gives a ready deal page its 3 seconds too", () => {
    const t = tab(`/${ORG}/sales/d1/deal`);
    readPageSettled(t.window, dealDoc(true, false));
    t.at(2_999);
    expect(readPageSettled(t.window, dealDoc(true, false))).toBe(false);
  });

  it("escapes a page that is off limits at once, and only settles or explores elsewhere", () => {
    expect(explorationPhase(false, false)).toBe("escape");
    expect(explorationPhase(false, true)).toBe("escape");
    expect(explorationPhase(true, false)).toBe("settle");
    expect(explorationPhase(true, true)).toBe("explore");
  });

  it("holds the headline figure to every permission the server requires to serve it", () => {
    for (const permission of ["view:finance", "view:cost_price", "view:commissions"]) {
      const rule = MONEY_RULES.find((r) => r.permission === permission);
      expect(rule?.figure, permission).toContain("deal-net-profit");
    }
  });

  it("expects a net profit figure from exactly the roles holding view:finance and view:cost_price", () => {
    expect(SIGNED_IN_ROLES.filter(expectsNetProfitFigure)).toEqual([
      "OWNER",
      "ACCOUNTANT",
      "SENIOR_ACCOUNTANT",
    ]);
  });
});

describe("roleRespectsRouteGuards rules", () => {
  it("maps a pathname of this organisation to the audited route", () => {
    expect(routeOf(`/${ORG}/deals`, ORG)).toBe("deals");
    expect(routeOf(`/${ORG}/sales/sales`, ORG)).toBe("sales/sales");
    expect(routeOf(`/${ORG}/sales/abc/deal`, ORG)).toBe("sales");
    expect(routeOf(`/${ORG}/applications/x/deal`, ORG)).toBe("applications");
    expect(routeOf(`/${ORG}/settings/general`, ORG)).toBe("settings/general");
    expect(routeOf(`/${ORG}/deals/`, ORG)).toBe("deals");
  });

  it("returns null for another organisation, a prefix collision or a non-route", () => {
    expect(routeOf("/other/deals", ORG)).toBeNull();
    expect(routeOf(`/${ORG}/dealsx`, ORG)).toBeNull();
    expect(routeOf(`/${ORG}`, ORG)).toBeNull();
    expect(routeOf("/sign-in", ORG)).toBeNull();
    expect(routeOf("/", ORG)).toBeNull();
  });

  it("follows the guard table, the any-of guard, the owner-only settings and the redirects", () => {
    expect(roleMayOpen("SALES", "accounting")).toBe(false);
    expect(roleMayOpen("SALES", "deals")).toBe(true);
    expect(roleMayOpen("RECEPTION", "deals")).toBe(false);
    expect(roleMayOpen("RECEPTION", "applications")).toBe(false);
    expect(roleMayOpen("MANAGER", "accounting")).toBe(false);
    expect(roleMayOpen("ACCOUNTANT", "accounting")).toBe(true);
    expect(roleMayOpen("ACCOUNTANT", "approvals")).toBe(true);
    expect(roleMayOpen("RECEPTION", "approvals")).toBe(false);
    expect(roleMayOpen("OWNER", "settings/general")).toBe(true);
    expect(roleMayOpen("MANAGER", "settings/general")).toBe(false);
    expect(roleMayOpen("SALES", "dashboard")).toBe(true);
    expect(roleMayOpen("RECEPTION", "notifications")).toBe(true);
  });

  it("is guarded against a role exactly when the path maps to a route it may not open", () => {
    expect(pathGuardedAgainst("SALES", `/${ORG}/accounting`, ORG)).toBe(true);
    expect(pathGuardedAgainst("SALES", `/${ORG}/deals`, ORG)).toBe(false);
    expect(pathGuardedAgainst("RECEPTION", `/${ORG}/sales/q/deal`, ORG)).toBe(
      true,
    );
    expect(pathGuardedAgainst("MANAGER", `/${ORG}/settings/finance`, ORG)).toBe(
      true,
    );
    expect(pathGuardedAgainst("OWNER", `/${ORG}/settings/finance`, ORG)).toBe(
      false,
    );
    expect(pathGuardedAgainst("SALES", "/other/accounting", ORG)).toBe(false);
    expect(pathGuardedAgainst("SALES", "/sign-in", ORG)).toBe(false);
  });

  it("recognises the denial heading in English and Arabic only", () => {
    expect(isDeniedHeading("Access Not Allowed")).toBe(true);
    expect(isDeniedHeading("  الوصول غير مسموح ")).toBe(true);
    expect(isDeniedHeading("Access")).toBe(false);
    expect(isDeniedHeading("Deals")).toBe(false);
    expect(isDeniedHeading("")).toBe(false);
  });

  it("reads the denial heading and the stray content of main", () => {
    const denied = readDeniedFacts(
      fakeDoc({ "main h1, main h2, main h3": ["Access Not Allowed"] }),
    );
    expect(denied).toEqual({ denied: true, strayContent: 0 });
    const content = readDeniedFacts(
      fakeDoc({
        "main h1, main h2, main h3": ["Deals"],
        "main table, main form, main input, main textarea, main select, main [data-testid]":
          ["", "", ""],
      }),
    );
    expect(content).toEqual({ denied: false, strayContent: 3 });
    expect(readDeniedFacts(fakeDoc({}))).toEqual({
      denied: false,
      strayContent: 0,
    });
  });

  it("holds a guarded screen empty of content, loading frame included", () => {
    expect(guardedScreenHoldsNoContent({ denied: false, strayContent: 0 })).toBe(
      true,
    );
    expect(guardedScreenHoldsNoContent({ denied: true, strayContent: 0 })).toBe(
      true,
    );
    expect(guardedScreenHoldsNoContent({ denied: false, strayContent: 4 })).toBe(
      false,
    );
    expect(guardedScreenHoldsNoContent({ denied: true, strayContent: 1 })).toBe(
      false,
    );
  });

  it("accepts a denial only when nothing else of the screen renders", () => {
    expect(deniedScreenIsClean({ denied: true, strayContent: 0 })).toBe(true);
    expect(deniedScreenIsClean({ denied: true, strayContent: 1 })).toBe(false);
    expect(deniedScreenIsClean({ denied: false, strayContent: 0 })).toBe(false);
  });
});

describe("isDealWorkspacePath", () => {
  it("matches the deal workspace of the sale and application routes only", () => {
    expect(isDealWorkspacePath(`/${ORG}/sales/s1/deal`, ORG)).toBe(true);
    expect(isDealWorkspacePath(`/${ORG}/applications/a1/deal`, ORG)).toBe(true);
    expect(isDealWorkspacePath(`/${ORG}/deals`, ORG)).toBe(false);
    expect(isDealWorkspacePath(`/${ORG}/sales/s1`, ORG)).toBe(false);
    expect(isDealWorkspacePath(`/${ORG}/leads/l1/deal`, ORG)).toBe(false);
    expect(isDealWorkspacePath(`/other/sales/s1/deal`, ORG)).toBe(false);
  });
});

describe("sessionNeverLost and the origin rule", () => {
  it("treats the Clerk sign-in and sign-up pages as a lost session", () => {
    expect(sessionIsLost("/sign-in")).toBe(true);
    expect(sessionIsLost("/sign-up/verify")).toBe(true);
    expect(sessionIsLost(`/${ORG}/deals`)).toBe(false);
    expect(sessionIsLost("/")).toBe(false);
  });
});

describe("readSignedInConfig", () => {
  const good = {
    role: "SALES",
    orgId: ORG,
    origin: "http://localhost:3000",
  };
  it("reads a complete configuration from the global the wrapper sets", () => {
    expect(
      readSignedInConfig({ __AUTOFLOW_BOMBADIL_SIGNED_IN__: good }),
    ).toEqual({ ...good, clerkOrigin: null });
    expect(
      readSignedInConfig({
        __AUTOFLOW_BOMBADIL_SIGNED_IN__: {
          ...good,
          clerkOrigin: "https://a-b-1.clerk.accounts.dev",
        },
      })?.clerkOrigin,
    ).toBe("https://a-b-1.clerk.accounts.dev");
  });
  it("returns null for a missing, unknown-role or incomplete one", () => {
    expect(readSignedInConfig({})).toBeNull();
    expect(readSignedInConfig(null)).toBeNull();
    expect(
      readSignedInConfig({
        __AUTOFLOW_BOMBADIL_SIGNED_IN__: { ...good, role: "ADMIN" },
      }),
    ).toBeNull();
    expect(
      readSignedInConfig({
        __AUTOFLOW_BOMBADIL_SIGNED_IN__: { ...good, orgId: "" },
      }),
    ).toBeNull();
    expect(
      readSignedInConfig({
        __AUTOFLOW_BOMBADIL_SIGNED_IN__: { ...good, origin: undefined },
      }),
    ).toBeNull();
  });
});

describe("entry points, required screens and coverage", () => {
  it("starts a role only on routes it may open, plus denied-route probes", () => {
    for (const role of SIGNED_IN_ROLES) {
      const entries = entryPointsFor(role, ORG);
      expect(entries.length, role).toBeGreaterThan(0);
      expect(new Set(entries.map((e) => e.slug)).size, role).toBe(
        entries.length,
      );
      for (const entry of entries) {
        const route = routeOf(entry.path, ORG);
        expect(route, entry.path).not.toBeNull();
        expect(roleMayOpen(role, route as string), `${role} ${entry.path}`).toBe(
          !entry.probe,
        );
      }
    }
  });

  it("starts SALES on its landing and probes accounting", () => {
    const entries = entryPointsFor("SALES", ORG);
    expect(entries[0]).toEqual({
      slug: "dashboard",
      path: `/${ORG}/dashboard`,
      probe: false,
    });
    expect(entries.map((e) => e.path)).not.toContain(`/${ORG}/sales`);
    expect(entries.filter((e) => e.probe).map((e) => e.path)).toContain(
      `/${ORG}/accounting`,
    );
  });

  it("gives OWNER no probe: it may open everything", () => {
    expect(entryPointsFor("OWNER", ORG).some((e) => e.probe)).toBe(false);
  });

  it("derives the required screens from the guard table", () => {
    expect(requiredScreens("OWNER")).toEqual([["deals"], ["accounting"]]);
    // MANAGER holds no view:finance, so accounting is not a screen it must reach.
    expect(requiredScreens("MANAGER")).toEqual([["deals"]]);
    expect(requiredScreens("SALES")).toEqual([["sales", "deals"]]);
    expect(requiredScreens("RECEPTION")).toEqual([["leads"]]);
    expect(requiredScreens("ACCOUNTANT")).toEqual([["accounting"]]);
    expect(requiredScreens("SENIOR_ACCOUNTANT")).toEqual([["accounting"]]);
  });

  it("reports nothing when every required screen was reached", () => {
    expect(
      coverageProblems("OWNER", ORG, [
        `/${ORG}/deals`,
        `/${ORG}/accounting`,
        `/${ORG}/reports`,
      ]),
    ).toEqual([]);
    expect(coverageProblems("SALES", ORG, [`/${ORG}/deals/`])).toEqual([]);
    expect(coverageProblems("SALES", ORG, [`/${ORG}/sales`])).toEqual([]);
  });

  it("names a required screen that was never reached", () => {
    expect(coverageProblems("OWNER", ORG, [`/${ORG}/deals`])).toEqual([
      "required screen never reached: accounting",
    ]);
    expect(coverageProblems("SALES", ORG, [`/${ORG}/leads`])).toEqual([
      "required screen never reached: sales or deals",
    ]);
    expect(coverageProblems("RECEPTION", ORG, [])).toEqual([
      "required screen never reached: leads",
    ]);
  });

  it("does not count another organisation's path or an auth page", () => {
    expect(coverageProblems("RECEPTION", ORG, ["/other/leads"])).toHaveLength(1);
    expect(coverageProblems("RECEPTION", ORG, ["/sign-in"])).toHaveLength(1);
  });
});

// SCRUM-1178: the two seeded deals are where a run starts.
describe("entryPointsFor with the seeded deals", () => {
  const deals = { cash: `/${ORG}/sales/c1/deal`, financed: `/${ORG}/sales/f1/deal` };

  it.each(["OWNER", "MANAGER", "SALES", "ACCOUNTANT", "SENIOR_ACCOUNTANT"] as const)(
    "puts both deal pages first for %s and leaves the other entries as they were",
    (role) => {
      const entries = entryPointsFor(role, ORG, deals);
      expect(entries.slice(0, 2)).toEqual([
        { slug: "deal-cash", path: deals.cash, probe: false, deal: true },
        { slug: "deal-financed", path: deals.financed, probe: false, deal: true },
      ]);
      expect(entries.slice(2)).toEqual(entryPointsFor(role, ORG));
    },
  );

  it("gives RECEPTION, which may not open deals, no deal entry", () => {
    expect(entryPointsFor("RECEPTION", ORG, deals)).toEqual(entryPointsFor("RECEPTION", ORG));
  });
});
