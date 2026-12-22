// SCRUM-1177: pure decision logic of the signed-in Bombadil runner (no I/O,
// unit-tested). It builds on the signed-out verdict (./verdict.mjs): same
// FAIL / CANNOT_RUN / PASS words, no skip path, FAIL wins over CANNOT_RUN, except
// that a run that never was signed in is CANNOT_RUN because nothing it saw counts.
import {
  DEAL_KINDS,
  MONEY_RULES,
  coverageProblems,
  entryPointsFor,
  exactRouteOf,
  expectsNetProfitFigure,
  isSignedInRole,
  roleHolds,
  roleMayOpen,
  routeOf,
  sessionIsLost,
} from "./signedInRules.ts";
import {
  SCREEN_AUDIT_ROUTES,
  auditDestination,
} from "../../playwright/fixtures/screenAuditRoutes.ts";
import { LOOPBACK_HOSTS, decideVerdict } from "./verdict.mjs";

/** About eight minutes of exploration per role, split across its entry points. */
export const SIGNED_IN_TIME_LIMIT = "8m";

/**
 * Why a remote debugger address may not be used, or null. It must be a plain
 * loopback http origin with a port: the browser holds a signed-in session, so
 * nothing but this machine may be able to drive it.
 */
export function debuggerRefusal(address) {
  let url;
  try {
    url = new URL(address);
  } catch {
    return `remote debugger ${String(address)} is not a URL`;
  }
  const loopback = LOOPBACK_HOSTS.includes(url.hostname);
  const plain =
    url.protocol === "http:" &&
    url.port !== "" &&
    url.username === "" &&
    url.password === "" &&
    url.pathname === "/" &&
    url.search === "" &&
    url.hash === "";
  if (loopback && plain) return null;
  return `remote debugger ${url.origin} must be exactly http://127.0.0.1:<port> (loopback, no path)`;
}

/**
 * The organisation id out of the output of
 * `node scripts/e2ePreviewBootstrap.mjs --assert-hunt OWNER <ROLE>`, after proving
 * that the approver seat really holds `role`. Returns { orgId } or { error }.
 */
export function parseAttestation(text, role) {
  const start = String(text).indexOf("{");
  const end = String(text).lastIndexOf("}");
  if (start < 0 || end < start) return { error: "seat attestation has no JSON" };
  let data;
  try {
    data = JSON.parse(String(text).slice(start, end + 1));
  } catch {
    return { error: "seat attestation is not valid JSON" };
  }
  if (typeof data?.orgId !== "string" || data.orgId === "") {
    return { error: "seat attestation has no orgId" };
  }
  if (data.approver?.roleName !== role) {
    return {
      error: `seat attestation says the approver seat is ${String(data.approver?.roleName)}, not ${role}`,
    };
  }
  return { orgId: data.orgId };
}

/**
 * The approver seat's Clerk user id and this instance's Clerk frontend origin
 * out of the JSON that scripts/bombadil/resolveSeatClerkId.mjs printed.
 * Returns { approverClerkUserId, clerkOrigin } or { error }.
 */
export function parseSeatClerkId(text) {
  let data;
  try {
    data = JSON.parse(String(text));
  } catch {
    return { error: "seat Clerk id file is missing or not valid JSON" };
  }
  const id = data?.approverClerkUserId;
  if (typeof id !== "string" || !/^user_[A-Za-z0-9]+$/.test(id)) {
    return { error: "seat Clerk id file has no approverClerkUserId" };
  }
  const origin = data?.clerkOrigin;
  return {
    approverClerkUserId: id,
    clerkOrigin: typeof origin === "string" && origin !== "" ? origin : null,
  };
}

/**
 * Whether the deal names a sale and its page is exactly that sale's deal page.
 * Both seeded deals are completed sales: a finalized application's own page only
 * redirects there.
 */
function isSeededSalePage(deal, orgId) {
  const saleId = deal?.saleId;
  return (
    typeof saleId === "string" &&
    /^[A-Za-z0-9_-]+$/.test(saleId) &&
    deal.path === `/${orgId}/sales/${saleId}/deal`
  );
}

/**
 * The two deal pages out of the file scripts/e2eDealSeed.mjs wrote, for the
 * attested organisation only. Returns { cash, financed } or { error }; the error
 * never repeats what the file holds.
 */
export function parseDeals(text, orgId) {
  let data;
  try {
    data = JSON.parse(String(text));
  } catch {
    return { error: "deals file is missing or not valid JSON" };
  }
  if (data?.orgId !== orgId) {
    return { error: "deals file is for another organisation than the attested one" };
  }
  const pages = {};
  for (const kind of DEAL_KINDS) {
    if (!isSeededSalePage(data[kind], orgId)) {
      return { error: `deals file has no sale deal page for the ${kind} deal` };
    }
    pages[kind] = data[kind].path;
  }
  if (pages.cash === pages.financed) {
    return { error: "deals file names one sale for both deals" };
  }
  return pages;
}

// Credentials and seat identities that can appear in a URL, a header, a cookie
// dump or a log line of a signed-in run. Clerk suffixes its cookie names
// (__session_AbC), and the `=` may arrive URL-encoded.
const SENSITIVE_PARAM =
  /(__(?:clerk|session|client|dev_session|refresh)[\w-]*|token|code)(=|%3D)[^&\s"'<>;]+/gi;
const BEARER = /\bBearer\s+[A-Za-z0-9._~+/=-]+/g;
const JWT = /\beyJ[\w-]+\.[\w-]+\.[\w-]+/g;
// A Clerk development browser id on its own, such as a cookie value in JSON.
const DEV_BROWSER = /dvb_[A-Za-z0-9]{6,}/g;
// Also the URL-encoded `@` and a masked local part (pe****@host).
const EMAIL = /[\w.+*-]{1,64}(?:@|%40)(?:[\w-]{1,63}\.){1,8}[a-z]{2,24}/gi;

/**
 * Text with session parameters, bearer tokens, JWTs, development browser ids and
 * email addresses replaced. A deny list: defence in depth, never the reason to
 * publish raw text.
 */
export function redactSensitive(text) {
  return String(text)
    .replace(SENSITIVE_PARAM, "$1$2REDACTED")
    .replace(BEARER, "Bearer REDACTED")
    .replace(JWT, "JWT-REDACTED")
    .replace(DEV_BROWSER, "dvb_REDACTED")
    .replace(EMAIL, "EMAIL-REDACTED");
}

// Fields that hold a page address: a query or a hash can carry a session.
const PATH_FIELDS = new Set(["path", "paths", "settledPaths", "firstPath", "deniedPaths"]);

/**
 * The verdict as it may be published (the repository is public): every string
 * redacted, and page paths cut before their query and hash.
 */
export function publishableVerdict(value, field) {
  if (typeof value === "string") {
    return redactSensitive(PATH_FIELDS.has(field) ? value.split(/[?#]/)[0] : value);
  }
  if (Array.isArray(value)) return value.map((item) => publishableVerdict(item, field));
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, publishableVerdict(item, key)]),
  );
}

/**
 * The properties this role's run could not evaluate by design, each with why, so
 * that a PASS never reads as covering them. Reported only: it changes no verdict.
 */
function notExercisedProperties(role, orgId, dealLoadedStates) {
  const list = [];
  if (!entryPointsFor(role, orgId).some((entry) => entry.probe)) {
    list.push("roleRespectsRouteGuards: this role has no denied route");
  }
  const lacked = MONEY_RULES.map((rule) => rule.permission).filter(
    (permission) => !roleHolds(role, permission),
  );
  const noDeal = !roleMayOpen(role, "deals") || dealLoadedStates === 0;
  if (noDeal) {
    list.push("roleNeverSeesForbiddenMoney: no loaded deal workspace to look at");
  } else if (lacked.length === 0) {
    list.push("roleNeverSeesForbiddenMoney: this role may see all deal money");
  }
  if (noDeal) {
    list.push("netProfitFigureOnlyForPermittedRoles: no loaded deal workspace to look at");
  } else if (expectsNetProfitFigure(role)) {
    list.push("netProfitFigureOnlyForPermittedRoles: this role may see the figure");
  }
  if (noDeal || !lacked.includes("view:commissions")) {
    list.push("the view:commissions money rule: nothing on screen is forbidden to this role");
  }
  return list;
}

/**
 * What the click filter and the escape keep out of reach for this role (see
 * signedInSafety.ts), so that a PASS never reads as covering it. A page the role
 * is denied offers it none of that page's controls.
 */
function refusedOnPurpose(role) {
  const list = [
    "the organisation switcher (create, rename, switch organisation)",
    "the Clerk account UI",
  ];
  if (roleMayOpen(role, "team")) {
    list.push("the team page controls (members, roles, permissions)");
  }
  if (roleMayOpen(role, "settings/billing")) {
    list.push("the billing page controls and the upgrade request");
  }
  return list.map((item) => `refused on purpose: ${item}`);
}

/**
 * The screens this role may not open whose denial no state showed. Only up to
 * two are probed, so a PASS must name the rest. A screen that redirects counts
 * as its destination.
 */
function unobservedDenials(role, orgId, entries) {
  // Exactly the screen's own path: a denial on sales/<id> says nothing of sales.
  const seen = new Set(
    entries
      .flatMap((e) => e.deniedPaths ?? [])
      .map((p) => exactRouteOf(p, orgId))
      .filter((route) => route !== null)
      .map((route) => auditDestination(route, role)),
  );
  const denied = SCREEN_AUDIT_ROUTES.filter((route) => !roleMayOpen(role, route)).map(
    (route) => auditDestination(route, role),
  );
  return [...new Set(denied)]
    .filter((route) => !seen.has(route))
    .map((route) => `roleRespectsRouteGuards on ${route}: its denial was never observed`);
}

/** Tells a figure that was still loading from one that really was not shown. */
function loadedStates(loaded, loading = 0) {
  return `${loaded - loading} loaded states ready, ${loading} still loading`;
}

/** Why one seeded deal was not really looked at, or nothing. */
function dealProblem(role, entries, kind) {
  const slug = `deal-${kind}`;
  const entry = entries.find((e) => e.slug === slug);
  if ((entry?.ownLoadedStates ?? 0) === 0) return [`${slug}: its deal page was never seen loaded`];
  if (expectsNetProfitFigure(role) && (entry.ownNetProfitStates ?? 0) === 0) {
    const states = loadedStates(entry.ownLoadedStates, entry.ownLoadingStates);
    return [`${slug}: its deal page never showed a net profit figure (${states})`];
  }
  return [];
}

/**
 * The money properties only look at a deal workspace. A role that may open deals
 * must have seen one at all, and each of the two seeded ones on its own page.
 */
function moneyProblems(role, entries, totals) {
  if (!roleMayOpen(role, "deals")) return [];
  const problems = [];
  if (totals.dealLoadedStates === 0) {
    problems.push(
      `money properties never evaluated: no loaded deal workspace was seen (${totals.dealWorkspaceStates} deal URL states)`,
    );
  } else if (expectsNetProfitFigure(role) && totals.netProfitFigureStates === 0) {
    problems.push(
      `money properties never evaluated: the loaded deal workspace never showed a net profit figure (${loadedStates(totals.dealLoadedStates, totals.dealLoadingStates)})`,
    );
  }
  return [...problems, ...DEAL_KINDS.flatMap((kind) => dealProblem(role, entries, kind))];
}

/**
 * Pure verdict for one role. `input` is the signed-out verdict input
 * (platform, arch, hostname, allowHost, minStates, healthStatus) plus
 * { role, orgId, entries }, each entry { slug, path, probe, exitCode, spawnError,
 * traceError, states, offOriginStates, paths, violations, firstPath,
 * dealWorkspaceStates }.
 */
export function decideSignedInVerdict(input) {
  const { role, orgId } = input;
  const entries = (input.entries ?? []).map((e) => ({
    ...e,
    violations: e.violations ?? [],
  }));
  const withRole = (result, extra = {}) => ({
    ...result,
    role,
    ...extra,
    entries,
  });
  if (!isSignedInRole(role)) {
    const reason = `unknown role ${String(role)}`;
    return withRole({
      verdict: "CANNOT_RUN",
      reason,
      violations: [],
      problems: [reason],
    });
  }
  const base = decideVerdict({ ...input, entries });
  if (entries.length === 0) return withRole(base);

  const unauthenticated = entries.filter(
    (e) => e.firstPath !== undefined && sessionIsLost(e.firstPath),
  );
  const signedOut =
    unauthenticated.length > 0
      ? [
          `not authenticated: ${unauthenticated.map((e) => e.slug).join(", ")} started on a Clerk sign-in page`,
        ]
      : [];
  // A signed-out entry proves nothing, but it must not hide what another entry
  // saw: only violations from signed-out entries are discounted.
  const signedInViolation = entries.some(
    (e) =>
      !unauthenticated.includes(e) &&
      (e.exitCode === 2 || e.violations.length > 0),
  );
  if (signedOut.length > 0 && !signedInViolation) {
    return withRole({
      verdict: "CANNOT_RUN",
      reason: signedOut[0],
      violations: base.violations,
      problems: [...signedOut, ...base.problems],
    });
  }

  // Only a screen that had time to render counts as reached.
  const paths = entries.flatMap((e) => e.settledPaths ?? []);
  const reachedRoutes = [
    ...new Set(paths.map((p) => routeOf(p, orgId)).filter((r) => r !== null)),
  ].sort((a, b) => a.localeCompare(b));
  const total = (field) => entries.reduce((sum, e) => sum + (e[field] ?? 0), 0);
  // dealWorkspaceStates counts deal URLs (reported only); the verdict needs
  // states where the workspace really rendered (a not-found page or a loader
  // has the same URL), and for money roles a net profit figure in it.
  const dealWorkspaceStates = total("dealWorkspaceStates");
  const dealLoadedStates = total("dealLoadedStates");
  const netProfitFigureStates = total("netProfitFigureStates");
  const dealLoadingStates = total("dealLoadingStates");
  const notExercised = [
    ...notExercisedProperties(role, orgId, dealLoadedStates),
    ...unobservedDenials(role, orgId, entries),
    ...refusedOnPurpose(role),
  ];
  const extra = {
    reachedRoutes,
    dealWorkspaceStates,
    dealLoadedStates,
    netProfitFigureStates,
    dealLoadingStates,
    notExercised,
  };

  // A seeded deal page is opened by the runner, so it shows nothing about which
  // screens the role reached.
  const coverage = coverageProblems(
    role,
    orgId,
    entries.filter((e) => !e.deal).flatMap((e) => e.settledPaths ?? []),
  );
  // A denied-route probe that never stayed on its route proves nothing about the guard.
  const probeProblems = entries
    .filter((e) => e.probe)
    .filter(
      (e) =>
        !(e.settledPaths ?? []).some(
          (p) => exactRouteOf(p, orgId) === routeOf(e.path, orgId),
        ),
    )
    .map((e) => `${e.slug}: the probe never stayed on its denied route`);
  // The guard property only looked at a denial if the heading was seen at least once.
  const unseenDenials = entries
    .filter((e) => e.probe && (e.deniedStates ?? 0) === 0)
    .map((e) => `${e.slug}: the denial heading was never seen`);
  const unsettled = entries
    .filter((e) => (e.settledStates ?? 0) === 0)
    .map((e) => `${e.slug}: no settled state, so no screen had time to render`);
  const extraProblems = [
    ...signedOut,
    ...unsettled,
    ...coverage,
    ...probeProblems,
    ...unseenDenials,
    ...moneyProblems(role, entries, extra),
  ];

  if (base.verdict === "FAIL") {
    return withRole(
      { ...base, problems: [...base.problems, ...extraProblems] },
      extra,
    );
  }
  if (base.verdict === "CANNOT_RUN") return withRole(base, extra);
  if (extraProblems.length > 0) {
    return withRole(
      {
        verdict: "CANNOT_RUN",
        reason: extraProblems.join("; "),
        violations: [],
        problems: extraProblems,
      },
      extra,
    );
  }
  return withRole(
    {
      ...base,
      reason: `${role}: ${base.reason}; loaded deal workspace states ${dealLoadedStates}${
        notExercised.length > 0 ? `; not exercised: ${notExercised.join("; ")}` : ""
      }`,
    },
    extra,
  );
}
