// SCRUM-1177: the pure rules behind bombadil/signed-in-surface.spec.ts. They live
// here, under scripts/, so the unit suite and coverage measure them (the trusted
// LCOV validator admits no source under bombadil/). The spec keeps only the
// Bombadil wiring. The Node runner (signedInRunner.mjs) imports this file too:
// keep it erasable TypeScript (no enums), with `.ts` import extensions.
//
// What these rules see is the rendered screen. They never read the ledger or any
// Convex state, so nothing here certifies a number (bombadil/README.md).
import {
  ROLE_ROUTE_ANY_GUARDS,
  ROLE_ROUTE_GUARDS,
  SCREEN_AUDIT_ROUTES,
  auditDestination,
  type ScreenAuditRoute,
} from "../../playwright/fixtures/screenAuditRoutes.ts";
import { isAuthPath } from "./surfaceRules.ts";

// --- roles and a copy of what each role holds ---------------------------------

/** The six product roles of the role audit (scripts/intelligence/trustedBrowserReplayPolicy.mjs). */
export const SIGNED_IN_ROLES = [
  "OWNER",
  "MANAGER",
  "SALES",
  "RECEPTION",
  "ACCOUNTANT",
  "SENIOR_ACCOUNTANT",
] as const;
export type SignedInRole = (typeof SIGNED_IN_ROLES)[number];

export function isSignedInRole(value: unknown): value is SignedInRole {
  return (SIGNED_IN_ROLES as readonly unknown[]).includes(value);
}

/**
 * The permissions this slice checks: every one a route guard names, plus the two
 * that gate deal money. A spec runs in a restricted runtime and cannot import
 * convex/utils/permissions.ts, so ROLE_PERMISSIONS below is a copy of
 * DEFAULT_ROLE_TEMPLATES restricted to these; signedInRules.test.ts fails when
 * the two drift.
 */
export const TRACKED_PERMISSIONS: readonly string[] = [
  "approve:requests",
  "confirm:finance_disbursement",
  "marketplace:respond",
  "view:commissions",
  "view:cost_price",
  "view:customers",
  "view:expenses",
  "view:finance",
  "view:leads",
  "view:payroll",
  "view:reports",
  "view:sales",
  "view:tasks",
  "view:users",
  "view:vehicles",
];

export const ROLE_PERMISSIONS: Record<SignedInRole, readonly string[]> = {
  // The system owner holds every permission.
  OWNER: TRACKED_PERMISSIONS,
  MANAGER: [
    "approve:requests",
    "confirm:finance_disbursement",
    "marketplace:respond",
    "view:commissions",
    "view:cost_price",
    "view:customers",
    "view:expenses",
    "view:leads",
    "view:payroll",
    "view:reports",
    "view:sales",
    "view:tasks",
    "view:users",
    "view:vehicles",
  ],
  SALES: [
    "marketplace:respond",
    "view:commissions",
    "view:customers",
    "view:leads",
    "view:sales",
    "view:tasks",
    "view:users",
    "view:vehicles",
  ],
  RECEPTION: ["view:customers", "view:leads", "view:users", "view:vehicles"],
  ACCOUNTANT: [
    "confirm:finance_disbursement",
    "view:commissions",
    "view:cost_price",
    "view:customers",
    "view:expenses",
    "view:finance",
    "view:payroll",
    "view:reports",
    "view:sales",
    "view:users",
    "view:vehicles",
  ],
  SENIOR_ACCOUNTANT: [
    "confirm:finance_disbursement",
    "view:commissions",
    "view:cost_price",
    "view:customers",
    "view:expenses",
    "view:finance",
    "view:payroll",
    "view:reports",
    "view:sales",
    "view:users",
    "view:vehicles",
  ],
};

export function roleHolds(role: SignedInRole, permission: string): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

// --- roleNeverSeesForbiddenMoney ------------------------------------------------

/**
 * What a role WITHOUT `permission` must never render on a deal screen. Each id
 * was checked against the component that renders it AND the server query that
 * serves it (SCRUM-1177):
 * `present` means the element must not exist, `figure` that it must hold no
 * <bdi>. `deal-net-profit` is the headline amount every deal page has
 * (ProfitHeadline; a cash sale page has no overview, so it is its only net
 * profit); `overview-net-profit` is the financed overview's row. The server
 * serves a net profit only with ALL THREE permissions below.
 * - view:cost_price: `dealOverview.financedDealOverview` serves vehicleCostBasis
 *   and dealerPreparation only when canReadVehicleCost(role), so the cost basis
 *   and preparation sections are ABSENT without it; and both sales.ts
 *   (`managementNetProfit`) and deriveFinancedOverviewFigures answer
 *   `CostAccessRequired`: the headline has no figure and the overview row, which
 *   still exists, shows a dash.
 * - view:finance: cockpitProjection.ts (and sales.ts for the cash cockpit) sets
 *   `canSeeMoney = isSystemOwnerRole(role) || VIEW_FINANCE` and serves
 *   `money: null` without it; dealOverview.financedDealOverview builds
 *   `financialSummary` only when `cockpit.money !== null`, and DealMoneyPanel
 *   renders DealFinancialOverview only when that summary exists. So a role
 *   without view:finance renders NONE of the overview figures (sale price, costs,
 *   customer paid, net profit...). signedInRules.test.ts pins the gate text.
 * - view:commissions: DealCommissionsRow returns null without it and
 *   `dealCommissions.forSale` requires it; loadProfitCommissions answers
 *   `CommissionAccessRequired`, which withholds the net profit. UNEXERCISED
 *   today: the only role without view:commissions (RECEPTION) holds no
 *   view:sales and cannot open a deal. Kept so the rule bites the day a role
 *   with view:sales lacks it.
 */
export const MONEY_RULES: readonly {
  permission: string;
  present: readonly string[];
  figure: readonly string[];
}[] = [
  {
    permission: "view:cost_price",
    present: [
      "deal-cost-basis",
      "deal-cost-basis-total",
      "deal-preparation",
      "deal-preparation-total",
    ],
    figure: ["deal-net-profit", "overview-net-profit"],
  },
  {
    permission: "view:finance",
    present: [
      "deal-financial-overview",
      "overview-sale-price",
      "overview-approved-purchase",
      "overview-costs",
      "overview-customer-paid",
      "overview-known-committed",
    ],
    figure: ["deal-net-profit", "overview-net-profit"],
  },
  {
    permission: "view:commissions",
    present: ["deal-commissions-row"],
    figure: ["deal-net-profit"],
  },
];

interface CountQuery {
  querySelectorAll(selector: string): { length: number };
}

/** How many of each tracked element the document renders, keyed `present:<id>` / `figure:<id>`. */
export function readMoneyFacts(document: CountQuery): Record<string, number> {
  const facts: Record<string, number> = {};
  for (const rule of MONEY_RULES) {
    for (const id of rule.present) {
      facts[`present:${id}`] = document.querySelectorAll(
        `[data-testid="${id}"]`,
      ).length;
    }
    for (const id of rule.figure) {
      facts[`figure:${id}`] = document.querySelectorAll(
        `[data-testid="${id}"] bdi`,
      ).length;
    }
  }
  return facts;
}

/** The tracked elements `role` must not see but does. Empty means the property holds. */
export function forbiddenMoney(
  role: SignedInRole,
  facts: Record<string, number>,
): string[] {
  const found = new Set<string>();
  for (const rule of MONEY_RULES) {
    if (roleHolds(role, rule.permission)) continue;
    const keys = [
      ...rule.present.map((id) => `present:${id}`),
      ...rule.figure.map((id) => `figure:${id}`),
    ];
    for (const key of keys) {
      if ((facts[key] ?? 0) > 0) found.add(key);
    }
  }
  return [...found];
}

// A type alias, not an interface: Bombadil's extract() needs a JSON-shaped value.
export type DealFacts = {
  /** The deal cockpit header rendered: the workspace loaded (not a loader or a not-found page). */
  loaded: boolean;
  /** The financed overview's loading block is on screen: the headline is not there yet. */
  overviewLoading: boolean;
  /** `deal-net-profit` headlines holding a figure (a <bdi>). */
  netProfitFigures: number;
};

/** Whether the deal workspace really rendered, and whether its net profit shows a figure. */
export function readDealFacts(document: CountQuery): DealFacts {
  return {
    loaded: document.querySelectorAll('[data-testid="deal-header"]').length > 0,
    overviewLoading:
      document.querySelectorAll('[data-testid="deal-financial-overview-loading"]')
        .length > 0,
    netProfitFigures: document.querySelectorAll(
      '[data-testid="deal-net-profit"] bdi',
    ).length,
  };
}

/**
 * Roles that must show a net profit FIGURE on a loaded deal: those holding both
 * view:finance (the server serves the money) and view:cost_price (it serves the
 * profit). The server also needs view:commissions, which every such role holds.
 */
export function expectsNetProfitFigure(role: SignedInRole): boolean {
  return roleHolds(role, "view:finance") && roleHolds(role, "view:cost_price");
}

// --- roleRespectsRouteGuards ----------------------------------------------------

/** The audited route a pathname of organisation `orgId` belongs to, or null. */
export function routeOf(pathname: string, orgId: string): string | null {
  const parts = pathname.split(/[?#]/)[0]?.split("/").filter((s) => s !== "");
  if (parts?.[0] !== orgId || parts.length < 2) return null;
  const rest = parts.slice(1).join("/");
  let best: string | null = null;
  for (const route of SCREEN_AUDIT_ROUTES) {
    const matches = rest === route || rest.startsWith(`${route}/`);
    if (matches && (best === null || route.length > best.length)) best = route;
  }
  return best;
}

/**
 * The audited route `pathname` IS, or null for a sub-page of one. A denial or a
 * visit on sales/<id> says nothing of the sales screen itself.
 */
export function exactRouteOf(pathname: string, orgId: string): string | null {
  const route = routeOf(pathname, orgId);
  const rest = pathname.split(/[?#]/)[0]?.split("/").filter((s) => s !== "").slice(1);
  return rest?.join("/") === route ? route : null;
}

function isAuditRoute(route: string): route is ScreenAuditRoute {
  return (SCREEN_AUDIT_ROUTES as readonly string[]).includes(route);
}

/**
 * Whether `role` may open `route`, by the source-enumerated guards the role audit
 * uses (playwright/fixtures/screenAuditRoutes.ts): redirects first, every /settings/*
 * page owner-only, then the permission guards. That file has no imports, so the
 * spec imports it directly and the guard table cannot drift.
 */
export function roleMayOpen(role: SignedInRole, route: string): boolean {
  if (!isAuditRoute(route)) return true;
  const destination = auditDestination(route, role);
  if (destination.startsWith("settings/")) return role === "OWNER";
  const all = ROLE_ROUTE_GUARDS[destination] ?? [];
  const any = ROLE_ROUTE_ANY_GUARDS[destination];
  return (
    all.every((permission) => roleHolds(role, permission)) &&
    (any === undefined || any.some((permission) => roleHolds(role, permission)))
  );
}

/** True when `pathname` is a screen of this organisation that `role` may not open. */
export function pathGuardedAgainst(
  role: SignedInRole,
  pathname: string,
  orgId: string,
): boolean {
  const route = routeOf(pathname, orgId);
  return route !== null && !roleMayOpen(role, route);
}

/** The heading components/ui/access-denied.tsx renders (lib/i18n AccessNotAllowedTitle). */
const DENIED_HEADINGS: ReadonlySet<string> = new Set([
  "Access Not Allowed",
  "الوصول غير مسموح",
]);

export function isDeniedHeading(text: string): boolean {
  return DENIED_HEADINGS.has(text.replaceAll(/\s+/g, " ").trim());
}

interface TextQuery {
  querySelectorAll(selector: string): Iterable<{ textContent: string | null }> & {
    length: number;
  };
}

/** Everything a denied screen must not hold: tables, forms, inputs, test-id'd content. */
const STRAY_CONTENT =
  "main table, main form, main input, main textarea, main select, main [data-testid]";

// A type alias, not an interface: Bombadil's extract() needs a JSON-shaped value.
export type DeniedFacts = {
  denied: boolean;
  strayContent: number;
};

/** Whether `main` shows the denial heading, and how much other screen content it holds. */
export function readDeniedFacts(document: TextQuery): DeniedFacts {
  const headings = document.querySelectorAll("main h1, main h2, main h3");
  let denied = false;
  for (const heading of headings) {
    if (isDeniedHeading(heading.textContent ?? "")) denied = true;
  }
  return {
    denied,
    strayContent: document.querySelectorAll(STRAY_CONTENT).length,
  };
}

/**
 * A screen guarded against the role holds none of its content in ANY state,
 * the loading frame before the membership resolves included.
 */
export function guardedScreenHoldsNoContent(facts: DeniedFacts): boolean {
  return facts.strayContent === 0;
}

/** The deal workspace: /{org}/(sales|applications)/{id}/deal. */
export function isDealWorkspacePath(pathname: string, orgId: string): boolean {
  const parts = pathname.split(/[?#]/)[0]?.split("/").filter((s) => s !== "");
  return (
    parts?.length === 4 &&
    parts[0] === orgId &&
    (parts[1] === "sales" || parts[1] === "applications") &&
    parts[3] === "deal"
  );
}

/** A denied screen shows the denial heading and none of the guarded screen's content. */
export function deniedScreenIsClean(facts: DeniedFacts): boolean {
  return facts.denied && facts.strayContent === 0;
}

// --- settling -----------------------------------------------------------------
// Actions come every few tens of milliseconds, so without this a page is left
// before its queries answer and the rules only ever see loading frames.

/** A page younger than this is still settling. */
export const MIN_PAGE_AGE_MS = 3_000;
/** A deal page that is still not ready by now is explored anyway, so a hung one cannot freeze the run. */
export const DEAL_PAGE_CEILING_MS = 20_000;

/** The parts of the page's `window` the age is read from, plus the arrival note kept on it. */
export interface PageWindow {
  location: { pathname: string };
  performance: { now(): number };
  __autoflowArrival?: { pathname: string; at: number };
}

/**
 * Whether the page on screen has had the time to render. Its age counts from the
 * first state that saw this pathname in this document: a new document has a new
 * `window`, and a client-side route change has a new pathname. A deal page is
 * also held until its header is there and its overview has stopped loading.
 */
export function readPageSettled(page: PageWindow, document: CountQuery): boolean {
  const { pathname } = page.location;
  const now = page.performance.now();
  if (page.__autoflowArrival?.pathname !== pathname) {
    page.__autoflowArrival = { pathname, at: now };
  }
  const age = now - page.__autoflowArrival.at;
  if (age < MIN_PAGE_AGE_MS) return false;
  if (!isDealWorkspacePath(pathname, pathname.split("/")[1] ?? "")) return true;
  const deal = readDealFacts(document);
  return (deal.loaded && !deal.overviewLoading) || age >= DEAL_PAGE_CEILING_MS;
}

/**
 * What the explorer may do in a state. Leaving a page that is off limits
 * ("escape") comes first and never waits for it to settle.
 */
export function explorationPhase(
  allowed: boolean,
  settled: boolean,
): "escape" | "settle" | "explore" {
  if (!allowed) return "escape";
  return settled ? "explore" : "settle";
}

// --- session and origin ---------------------------------------------------------

/** On a Clerk sign-in or sign-up page: the session is gone. */
export function sessionIsLost(pathname: string): boolean {
  return isAuthPath(pathname);
}

// The origin rule (staysOnAppOrigin) and the click-safety rules live in
// ./signedInSafety.ts.

// --- configuration the runner hands to the spec -----------------------------------

export interface SignedInConfig {
  role: SignedInRole;
  orgId: string;
  origin: string;
  /** The https origin of this Clerk instance's frontend host, or null when unknown. */
  clerkOrigin: string | null;
}

/**
 * The role, organisation and app origin a run was started with. The runner writes
 * a small wrapper next to the spec that sets this global before the spec loads
 * (bombadil has no spec parameters in 0.8.0). Null means the spec was started
 * without a runner; the spec then fails a property instead of silently passing.
 */
export function readSignedInConfig(scope: unknown): SignedInConfig | null {
  if (typeof scope !== "object" || scope === null) return null;
  const raw = (scope as Record<string, unknown>).__AUTOFLOW_BOMBADIL_SIGNED_IN__;
  if (typeof raw !== "object" || raw === null) return null;
  const { role, orgId, origin, clerkOrigin } = raw as Record<string, unknown>;
  if (!isSignedInRole(role)) return null;
  if (typeof orgId !== "string" || orgId === "") return null;
  if (typeof origin !== "string" || origin === "") return null;
  return {
    role,
    orgId,
    origin,
    clerkOrigin: typeof clerkOrigin === "string" ? clerkOrigin : null,
  };
}

// --- entry points and coverage -----------------------------------------------------

export interface SignedInEntry {
  slug: string;
  path: string;
  /** A deliberately denied route: the run proves the guard shows the denial. */
  probe: boolean;
  /** One of the two seeded deals: the run must see this exact page loaded. */
  deal?: boolean;
}

/** The deal pages the seed made (scripts/e2eDealSeed.mjs). */
export interface DealPages {
  cash: string;
  financed: string;
}

export const DEAL_KINDS = ["cash", "financed"] as const;

const ENTRY_ROUTES = [
  "dashboard",
  "deals",
  "sales",
  "accounting",
  "reports",
  "vehicles",
  "leads",
];
const PROBE_ROUTES = [
  "accounting",
  "deals",
  "payroll",
  "reports",
  "sales",
  "leads",
];
const MAX_PROBES = 2;

/**
 * Where each run of a role starts. A role that may open deals starts on the two
 * seeded ones, so the money rules see them before anything has been clicked.
 * Then the routes in ENTRY_ROUTES it may open (one per destination, so a redirect
 * is not explored twice), then up to two routes it may NOT open, to prove the
 * guard.
 */
export function entryPointsFor(
  role: SignedInRole,
  orgId: string,
  deals?: DealPages,
): SignedInEntry[] {
  const entries: SignedInEntry[] =
    deals && roleMayOpen(role, "deals")
      ? DEAL_KINDS.map((kind) => ({
          slug: `deal-${kind}`,
          path: deals[kind],
          probe: false,
          deal: true,
        }))
      : [];
  const seen = new Set<string>();
  for (const route of ENTRY_ROUTES) {
    if (!roleMayOpen(role, route) || !isAuditRoute(route)) continue;
    const destination = auditDestination(route, role);
    if (seen.has(destination)) continue;
    seen.add(destination);
    entries.push({
      slug: route.replaceAll("/", "-"),
      path: `/${orgId}/${route}`,
      probe: false,
    });
  }
  const probes = PROBE_ROUTES.filter((route) => !roleMayOpen(role, route));
  for (const route of probes.slice(0, MAX_PROBES)) {
    entries.push({
      slug: `denied-${route.replaceAll("/", "-")}`,
      path: `/${orgId}/${route}`,
      probe: true,
    });
  }
  return entries;
}

/**
 * What each role is for: alternative screens in one group, every group required.
 * requiredScreens() filters these through the guard table, so a screen the role
 * may not open (MANAGER holds no view:finance, so no accounting) is never required.
 */
const PRIMARY_SCREEN_GROUPS: Record<SignedInRole, readonly (readonly string[])[]> =
  {
    OWNER: [["deals"], ["accounting"]],
    MANAGER: [["deals"], ["accounting"]],
    SALES: [["sales", "deals"]],
    RECEPTION: [["leads"]],
    ACCOUNTANT: [["accounting"]],
    SENIOR_ACCOUNTANT: [["accounting"]],
  };

export function requiredScreens(role: SignedInRole): (readonly string[])[] {
  return PRIMARY_SCREEN_GROUPS[role]
    .map((group) => group.filter((route) => roleMayOpen(role, route)))
    .filter((group) => group.length > 0);
}

/** The required screens a run's visited pathnames never reached. */
export function coverageProblems(
  role: SignedInRole,
  orgId: string,
  paths: readonly string[],
): string[] {
  const reached = new Set<string>();
  for (const pathname of paths) {
    const route = routeOf(pathname, orgId);
    if (route !== null && isAuditRoute(route)) {
      reached.add(auditDestination(route, role));
    }
  }
  return requiredScreens(role)
    .filter((group) => !group.some((route) => reached.has(route)))
    .map((group) => `required screen never reached: ${group.join(" or ")}`);
}
