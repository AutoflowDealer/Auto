// SCRUM-1177: the pure verdict and parsing rules of the signed-in runner
// (signedInVerdict.mjs), without any process, browser or file.
import { describe, expect, it } from "vitest";
import { approverSeatClerkIdJson } from "./resolveSeatClerkId.mjs";
import {
  debuggerRefusal,
  decideSignedInVerdict as decideUntyped,
  parseAttestation,
  parseDeals,
  parseSeatClerkId,
  redactSensitive,
} from "./signedInVerdict.mjs";

const ORG = "k17abc";

interface Verdict {
  verdict: string;
  reason: string;
  violations: string[];
  problems: string[];
  role?: string;
  reachedRoutes?: string[];
  dealWorkspaceStates?: number;
  notExercised?: string[];
}
const decide = (input: unknown) => decideUntyped(input as never) as Verdict;

const entry = (slug: string, p: string, extra: Record<string, unknown> = {}) => ({
  slug,
  path: p,
  probe: false,
  exitCode: 0,
  states: 40,
  offOriginStates: 0,
  paths: [p],
  settledStates: 30,
  // A test that moves `paths` moves what settled with it, unless it says otherwise.
  settledPaths: (extra.paths as string[] | undefined) ?? [p],
  violations: [],
  firstPath: p,
  dealWorkspaceStates: 5,
  dealLoadedStates: 5,
  netProfitFigureStates: 5,
  deniedStates: 0,
  ...extra,
});
const DEAL_PAGES = {
  cash: `/${ORG}/sales/cash1/deal`,
  financed: `/${ORG}/sales/s2/deal`,
};
/** A seeded deal's own entry. It adds nothing to the run totals the older tests count. */
const dealEntry = (kind: "cash" | "financed") =>
  entry(`deal-${kind}`, DEAL_PAGES[kind], {
    deal: true,
    dealWorkspaceStates: 0,
    dealLoadedStates: 0,
    netProfitFigureStates: 0,
    ownLoadedStates: 3,
    ownNetProfitStates: 3,
  });
const healthy = (role: string, paths: string[]) => ({
  role,
  orgId: ORG,
  platform: "linux",
  arch: "x64",
  hostname: "localhost",
  healthStatus: 200,
  entries: [
    ...paths.map((p, i) => entry(`e${i}`, `/${ORG}/${p}`)),
    ...(role === "RECEPTION" ? [] : [dealEntry("cash"), dealEntry("financed")]),
  ],
});

describe("decideSignedInVerdict", () => {
  it("passes a role that reached its required screens with no violation", () => {
    const v = decide(healthy("OWNER", ["deals", "accounting"]));
    expect(v.verdict).toBe("PASS");
    expect(v.role).toBe("OWNER");
    // The two seeded deal pages are reached routes too.
    expect(v.reachedRoutes).toEqual(["accounting", "deals", "sales"]);
    expect(v.reason).toContain("loaded deal workspace states 10");
  });

  it("fails on a violation and names the entry and the property", () => {
    const input = healthy("SALES", ["sales"]);
    input.entries[0] = entry("e0", `/${ORG}/sales`, {
      exitCode: 2,
      violations: ["roleNeverSeesForbiddenMoney"],
    });
    const v = decide(input);
    expect(v.verdict).toBe("FAIL");
    expect(v.violations).toEqual(["e0: roleNeverSeesForbiddenMoney"]);
  });

  it("is CANNOT_RUN when a required screen was never reached", () => {
    const v = decide(healthy("OWNER", ["deals"]));
    expect(v.verdict).toBe("CANNOT_RUN");
    expect(v.reason).toContain("required screen never reached: accounting");
  });

  it("does not require accounting of MANAGER, which the guard table denies", () => {
    expect(decide(healthy("MANAGER", ["deals"])).verdict).toBe("PASS");
  });

  it("is CANNOT_RUN, not FAIL, when an entry started on the Clerk sign-in page", () => {
    const input = healthy("SALES", ["sales"]);
    input.entries[0] = entry("e0", `/${ORG}/sales`, {
      exitCode: 2,
      firstPath: "/sign-in",
      violations: ["sessionNeverLost"],
    });
    const v = decide(input);
    expect(v.verdict).toBe("CANNOT_RUN");
    expect(v.reason).toContain("not authenticated: e0");
    expect(v.violations).toEqual(["e0: sessionNeverLost"]);
  });

  it("is CANNOT_RUN when a denied-route probe never stayed on its route", () => {
    const input = healthy("SALES", ["sales"]);
    input.entries.push(
      entry("denied-accounting", `/${ORG}/accounting`, {
        probe: true,
        deniedStates: 3,
        paths: [`/${ORG}/sales`],
      }),
    );
    const v = decide(input);
    expect(v.verdict).toBe("CANNOT_RUN");
    expect(v.reason).toContain("denied-accounting: the probe never stayed");
  });

  it("passes a probe that stayed on its denied route", () => {
    const input = healthy("SALES", ["sales"]);
    input.entries.push(
      entry("denied-accounting", `/${ORG}/accounting`, {
        probe: true,
        deniedStates: 3,
      }),
    );
    expect(decide(input).verdict).toBe("PASS");
  });

  it("is CANNOT_RUN when a role that may open deals never reached a deal workspace", () => {
    const screens: Record<string, string[]> = {
      OWNER: ["deals", "accounting"],
      MANAGER: ["deals"],
      SALES: ["deals"],
      ACCOUNTANT: ["accounting"],
      SENIOR_ACCOUNTANT: ["accounting"],
    };
    for (const [role, paths] of Object.entries(screens)) {
      const input = healthy(role, paths);
      input.entries = input.entries.map((e) => ({ ...e, dealWorkspaceStates: 0, dealLoadedStates: 0 }));
      const v = decide(input);
      expect(v.verdict, role).toBe("CANNOT_RUN");
      expect(v.reason, role).toContain("money properties never evaluated");
    }
  });

  it("does not count a deal URL as a loaded deal (a not-found page or a loader has the same URL)", () => {
    const input = healthy("MANAGER", ["deals"]);
    input.entries = input.entries.map((e) => ({
      ...e,
      dealWorkspaceStates: 10,
      dealLoadedStates: 0,
      netProfitFigureStates: 0,
    }));
    const v = decide(input);
    expect(v.verdict).toBe("CANNOT_RUN");
    expect(v.reason).toContain("no loaded deal workspace was seen (30 deal URL states");
  });

  it("is CANNOT_RUN when a role that must see a net profit figure never saw one", () => {
    for (const role of ["OWNER", "ACCOUNTANT", "SENIOR_ACCOUNTANT"]) {
      const input = healthy(role, role === "OWNER" ? ["deals", "accounting"] : ["accounting"]);
      input.entries = input.entries.map((e) => ({ ...e, netProfitFigureStates: 0 }));
      const v = decide(input);
      expect(v.verdict, role).toBe("CANNOT_RUN");
      expect(v.reason, role).toContain("never showed a net profit figure");
    }
    // MANAGER and SALES hold no view:finance: a loaded deal with no figure is the expected picture.
    const manager = healthy("MANAGER", ["deals"]);
    manager.entries = manager.entries.map((e) => ({ ...e, netProfitFigureStates: 0 }));
    expect(decide(manager).verdict).toBe("PASS");
  });

  it("does not ask a role that may not open deals for a deal workspace", () => {
    const input = healthy("RECEPTION", ["leads"]);
    input.entries = input.entries.map((e) => ({
      ...e,
      dealWorkspaceStates: 0,
      dealLoadedStates: 0,
      netProfitFigureStates: 0,
    }));
    expect(decide(input).verdict).toBe("PASS");
  });

  it("is CANNOT_RUN when an entry timed out, and a violation still wins as FAIL", () => {
    const input = healthy("SALES", ["sales"]);
    input.entries[0] = entry("e0", `/${ORG}/sales`, {
      exitCode: undefined,
      timedOut: "Bombadil ran past 150s",
    });
    const v = decide(input);
    expect(v.verdict).toBe("CANNOT_RUN");
    expect(v.reason).toContain("timed out: Bombadil ran past 150s");
    input.entries[0] = entry("e0", `/${ORG}/sales`, {
      exitCode: 2,
      timedOut: "Bombadil ran past 150s",
      violations: ["roleNeverSeesForbiddenMoney"],
    });
    expect(decide(input).verdict).toBe("FAIL");
  });

  it("is CANNOT_RUN when a probe never saw the denial heading", () => {
    const input = healthy("SALES", ["sales"]);
    input.entries.push(
      entry("denied-accounting", `/${ORG}/accounting`, { probe: true, deniedStates: 0 }),
    );
    const v = decide(input);
    expect(v.verdict).toBe("CANNOT_RUN");
    expect(v.reason).toContain("denied-accounting: the denial heading was never seen");
  });

  it("reports the deal workspace states it was given", () => {
    const input = healthy("OWNER", ["deals", "accounting"]);
    input.entries[0] = entry("e0", `/${ORG}/deals`, { dealWorkspaceStates: 7 });
    expect(decide(input).dealWorkspaceStates).toBe(12);
  });

  it("is CANNOT_RUN for an unknown role, a starved entry and an unhealthy app", () => {
    expect(decide(healthy("ADMIN", ["deals"])).verdict).toBe("CANNOT_RUN");
    const starved = healthy("OWNER", ["deals", "accounting"]);
    starved.entries[0] = entry("e0", `/${ORG}/deals`, { states: 3 });
    expect(decide(starved).verdict).toBe("CANNOT_RUN");
    expect(
      decide({ ...healthy("OWNER", ["deals"]), healthStatus: 503 }).verdict,
    ).toBe("CANNOT_RUN");
    expect(decide({ ...healthy("OWNER", []), entries: [] }).verdict).toBe(
      "CANNOT_RUN",
    );
  });

  it("refuses a production host", () => {
    const v = decide({ ...healthy("OWNER", ["deals"]), hostname: "app.autoflowdealer.com" });
    expect(v.verdict).toBe("CANNOT_RUN");
  });
});

describe("debuggerRefusal", () => {
  it("accepts only a plain loopback http address with a port", () => {
    expect(debuggerRefusal("http://127.0.0.1:9222")).toBeNull();
    expect(debuggerRefusal("http://localhost:9222")).toBeNull();
    for (const bad of [
      "http://0.0.0.0:9222",
      "http://10.0.0.5:9222",
      "https://127.0.0.1:9222",
      "http://127.0.0.1",
      "http://127.0.0.1:9222/json",
      "http://u:p@127.0.0.1:9222",
      "nonsense",
    ]) {
      expect(debuggerRefusal(bad), bad).not.toBeNull();
    }
  });
});

describe("parseAttestation", () => {
  const body = (role: string) =>
    JSON.stringify({ orgId: ORG, approver: { roleName: role } }, null, 2);
  it("returns the organisation of a seat that holds the role, ignoring CLI noise", () => {
    expect(parseAttestation(`noise\n${body("SALES")}\nmore`, "SALES")).toEqual({
      orgId: ORG,
    });
  });
  it("refuses a seat in another role, no JSON, bad JSON and a missing org", () => {
    expect(parseAttestation(body("OWNER"), "SALES").error).toContain("not SALES");
    expect(parseAttestation("nothing", "SALES").error).toContain("no JSON");
    expect(parseAttestation("{ nope }", "SALES").error).toContain("not valid");
    expect(
      parseAttestation(JSON.stringify({ approver: { roleName: "SALES" } }), "SALES")
        .error,
    ).toContain("no orgId");
  });
});

describe("redactSensitive", () => {
  it("removes session parameters, bearer tokens and JWTs", () => {
    const text =
      "GET /x?__clerk_db_jwt=abc123&a=1 __session=eyJhbGciOi.payload.sig Bearer abc.def-ghi token=zzz";
    const out = redactSensitive(text);
    expect(out).not.toMatch(/abc123|payload|abc\.def|zzz/);
    expect(out).toContain("__clerk_db_jwt=REDACTED");
    expect(out).toContain("a=1");
    expect(out).toContain("Bearer REDACTED");
  });
  it("leaves ordinary text alone", () => {
    expect(redactSensitive("Clicking <a> Reports")).toBe("Clicking <a> Reports");
  });
});

// SCRUM-1177: the repository is public, so nothing a signed-in run publishes may
// carry a session credential or a seat identity. All values here are fake.
describe("redactSensitive on published text", () => {
  it.each([
    ["a suffixed dev browser cookie", "__clerk_db_jwt_AbC=dvb_123456789abcdef", "123456789abcdef"],
    ["a suffixed session cookie", "__session_AbC=opaque12345", "opaque12345"],
    ["a bare dev browser value in JSON", '"value":"dvb_123456789abcdef"', "123456789abcdef"],
    ["a URL-encoded equals sign", "next=%2Fx%3F__session%3Dabcdef", "abcdef"],
    ["an email address", "signed in as person@example.com today", "person@"],
    ["a URL-encoded email address", "?email_address=person%40example.com", "person%40"],
    ["a masked email address", "lookup for pe****@example.com failed", "@example.com"],
  ])("removes %s", (_name, text, secret) => {
    const out = redactSensitive(text);
    expect(out).not.toContain(secret);
    expect(out).toContain("REDACTED");
  });

  it.each([
    "session_count=3 and __sessionStorage is empty",
    "the dvb_ prefix marks a dev browser value",
    "pnpm@11.13.0 and @antithesishq/bombadil",
  ])("keeps %s readable", (text) => {
    expect(redactSensitive(text)).toBe(text);
  });
});

describe("notExercised", () => {
  const listed = (role: string, paths: string[]) => {
    const v = decide(healthy(role, paths));
    expect(v.verdict, role).toBe("PASS");
    for (const item of v.notExercised ?? []) expect(v.reason).toContain(item);
    return (v.notExercised ?? []).join("\n");
  };

  it("says OWNER has no denied route, so the route guards were not exercised", () => {
    expect(listed("OWNER", ["deals", "accounting"])).toContain("roleRespectsRouteGuards: ");
    expect(listed("MANAGER", ["deals"])).not.toContain("roleRespectsRouteGuards: ");
  });

  it("says RECEPTION opens no deal, so the money rules were not exercised", () => {
    const list = listed("RECEPTION", ["leads"]);
    expect(list).toContain("roleNeverSeesForbiddenMoney: ");
    expect(list).toContain("netProfitFigureOnlyForPermittedRoles: ");
  });

  it("says where the commissions rule had nothing to look at", () => {
    const list = listed("MANAGER", ["deals"]);
    expect(list).toContain("view:commissions");
    expect(list).not.toContain("roleNeverSeesForbiddenMoney: ");
    expect(list).not.toContain("netProfitFigureOnlyForPermittedRoles: ");
  });
});

describe("controls the explorer refuses on purpose", () => {
  const listed = (role: string, paths: string[]) => {
    const v = decide(healthy(role, paths));
    expect(v.verdict, role).toBe("PASS");
    for (const item of v.notExercised ?? []) expect(v.reason).toContain(item);
    return (v.notExercised ?? []).filter((item) => item.startsWith("refused on purpose: "));
  };
  const switcher = "refused on purpose: the organisation switcher (create, rename, switch organisation)";
  const clerk = "refused on purpose: the Clerk account UI";
  const team = "refused on purpose: the team page controls (members, roles, permissions)";
  const billing = "refused on purpose: the billing page controls and the upgrade request";

  // RECEPTION holds view:users, so the team page is open to it; billing is not.
  it("names them in a passing RECEPTION verdict, without the page it is denied", () => {
    expect(listed("RECEPTION", ["leads"])).toEqual([switcher, clerk, team]);
  });

  it("names the team and billing controls for a role that may open those pages", () => {
    expect(listed("OWNER", ["deals", "accounting"])).toEqual([switcher, clerk, team, billing]);
  });
});

describe("a recorded violation is never hidden", () => {
  const signedOut = entry("e1", `/${ORG}/leads`, { firstPath: "/sign-in" });
  const violating = (extra: Record<string, unknown> = {}) =>
    entry("e0", `/${ORG}/leads`, {
      exitCode: 2,
      violations: ["roleNeverSeesForbiddenMoney"],
      ...extra,
    });
  const run = (entries: unknown[]) =>
    decide({ ...healthy("RECEPTION", []), entries });

  it("stays FAIL when another entry started signed out, and says so", () => {
    const v = run([violating(), signedOut]);
    expect(v.verdict).toBe("FAIL");
    expect(v.violations).toEqual(["e0: roleNeverSeesForbiddenMoney"]);
    expect(v.problems.join("\n")).toContain("not authenticated: e1");
  });

  it("stays FAIL when the violating entry also timed out", () => {
    const v = run([violating({ timedOut: "Bombadil ran past 150s" }), signedOut]);
    expect(v.verdict).toBe("FAIL");
    expect(v.problems.join("\n")).toContain("timed out");
  });

  it("stays FAIL on exit 2 alone, when the trace named no property", () => {
    const v = run([violating({ violations: [] }), signedOut]);
    expect(v.verdict).toBe("FAIL");
    expect(v.problems.join("\n")).toContain("not authenticated: e1");
  });

  it("is CANNOT_RUN when every violation comes from an entry that began signed out", () => {
    const v = run([entry("e0", `/${ORG}/leads`), violating({ firstPath: "/sign-in" })]);
    expect(v.verdict).toBe("CANNOT_RUN");
    expect(v.reason).toContain("not authenticated");
  });
});

describe("denied routes that were never seen", () => {
  const list = (deniedPaths: string[]) => {
    const input = healthy("RECEPTION", ["leads"]);
    input.entries[0] = entry("e0", `/${ORG}/leads`, { deniedPaths });
    return (decide(input).notExercised ?? []).join("\n");
  };

  it("names each denied route whose denial the trace never showed", () => {
    expect(list([])).toContain("roleRespectsRouteGuards on payroll: ");
    const seen = list([`/${ORG}/payroll`]);
    expect(seen).not.toContain("roleRespectsRouteGuards on payroll: ");
    expect(seen).toContain("roleRespectsRouteGuards on accounting: ");
    expect(list([`/${ORG}/leads`])).not.toContain("on leads");
  });

  it("does not credit a denial on a sub-page to the parent screen", () => {
    expect(list([`/${ORG}/sales/s1`])).toContain("roleRespectsRouteGuards on sales: ");
    expect(list([`/${ORG}/settings/general`])).not.toContain("on settings/general");
    // A screen that redirects still counts as its destination.
    expect(list([`/${ORG}/applications`])).not.toContain("on deals: ");
  });
});

describe("resolveSeatClerkId", () => {
  it("prints the approver id and the Clerk frontend origin, and never the secret key or the email", async () => {
    const key = `pk_test_${Buffer.from("good-cat-12.clerk.accounts.dev$").toString("base64")}`;
    const text = await approverSeatClerkIdJson(
      {
        E2E_APPROVER_USER: "approver@example.test",
        CLERK_SECRET_KEY: "sk_test_SECRET",
        NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: key,
      },
      async ({ email, secretKey }: { email: string; secretKey?: string }) => {
        expect(email).toBe("approver@example.test");
        expect(secretKey).toBe("sk_test_SECRET");
        return "user_2abC";
      },
    );
    expect(JSON.parse(text)).toEqual({
      approverClerkUserId: "user_2abC",
      clerkOrigin: "https://good-cat-12.clerk.accounts.dev",
    });
    expect(text).not.toContain("SECRET");
    expect(text).not.toContain("example.test");
    await expect(approverSeatClerkIdJson({}, async () => "x")).rejects.toThrow(/E2E_APPROVER_USER/);
  });
});

describe("parseSeatClerkId", () => {
  it("returns the approver Clerk id and the Clerk origin, and refuses anything else", () => {
    expect(
      parseSeatClerkId(JSON.stringify({ approverClerkUserId: "user_2abC", clerkOrigin: "https://a.b.dev" })),
    ).toEqual({ approverClerkUserId: "user_2abC", clerkOrigin: "https://a.b.dev" });
    expect(parseSeatClerkId('{"approverClerkUserId":"user_1"}')).toEqual({
      approverClerkUserId: "user_1",
      clerkOrigin: null,
    });
    for (const bad of ["", "{", "{}", '{"approverClerkUserId":"x y"}', '{"approverClerkUserId":5}']) {
      expect(parseSeatClerkId(bad), bad).toHaveProperty("error");
    }
  });
});

// SCRUM-1178: each seeded deal must have been seen on its own page.
describe("the seeded deal entries", () => {
  it("is CANNOT_RUN, naming the entry, when no state of an entry was settled", () => {
    const input = healthy("SALES", ["sales", "leads"]);
    input.entries[1] = entry("e1", `/${ORG}/leads`, { settledStates: 0, settledPaths: [] });
    const v = decide(input);
    expect(v.verdict).toBe("CANNOT_RUN");
    expect(v.problems).toEqual(["e1: no settled state, so no screen had time to render"]);
  });

  it("does not count a required screen that was visited but never settled", () => {
    const input = healthy("SALES", ["leads"]);
    input.entries[0] = entry("e0", `/${ORG}/leads`, {
      paths: [`/${ORG}/leads`, `/${ORG}/sales`],
      settledPaths: [`/${ORG}/leads`],
    });
    // The seeded deal pages settle but never count towards the required screens.
    const v = decide(input);
    expect(v.reason).toContain("required screen never reached: sales or deals");
    expect(v.reachedRoutes).not.toContain("deals");
  });

  it("does not credit a probe whose route was only passed through unsettled", () => {
    const input = healthy("SALES", ["sales"]);
    input.entries.push(
      entry("denied-accounting", `/${ORG}/accounting`, {
        probe: true,
        deniedStates: 3,
        settledPaths: [`/${ORG}/sales`],
      }),
    );
    expect(decide(input).reason).toContain("denied-accounting: the probe never stayed");
  });

  const changed = (role: string, paths: string[], kind: "cash" | "financed", extra: Record<string, unknown>) => {
    const input = healthy(role, paths);
    input.entries = input.entries.map((e) => (e.slug === `deal-${kind}` ? { ...e, ...extra } : e));
    return decide(input);
  };

  it.each(["cash", "financed"] as const)("is CANNOT_RUN when the %s deal page was never seen loaded", (kind) => {
    const v = changed("MANAGER", ["deals"], kind, { ownLoadedStates: 0, dealLoadedStates: 9 });
    expect(v.verdict).toBe("CANNOT_RUN");
    expect(v.problems).toEqual([`deal-${kind}: its deal page was never seen loaded`]);
  });

  it.each(["cash", "financed"] as const)("requires the net profit figure on the %s deal for a finance role", (kind) => {
    const v = changed("OWNER", ["deals", "accounting"], kind, { ownNetProfitStates: 0 });
    expect(v.verdict).toBe("CANNOT_RUN");
    expect(v.problems).toEqual([
      `deal-${kind}: its deal page never showed a net profit figure (3 loaded states ready, 0 still loading)`,
    ]);
    expect(changed("MANAGER", ["deals"], kind, { ownNetProfitStates: 0 }).verdict).toBe("PASS");
  });

  it("says whether a missing figure was never ready or really withheld", () => {
    const v = changed("OWNER", ["deals", "accounting"], "financed", {
      ownLoadedStates: 7,
      ownLoadingStates: 5,
      ownNetProfitStates: 0,
    });
    expect(v.problems).toEqual([
      "deal-financed: its deal page never showed a net profit figure (2 loaded states ready, 5 still loading)",
    ]);
    const input = healthy("OWNER", ["deals", "accounting"]);
    input.entries = input.entries.map((e) => ({
      ...e,
      dealLoadedStates: 4,
      dealLoadingStates: 1,
      netProfitFigureStates: 0,
    }));
    expect(decide(input).reason).toContain(
      "never showed a net profit figure (12 loaded states ready, 4 still loading)",
    );
  });

  it("is CANNOT_RUN when a role that may open deals ran without a deal entry", () => {
    const input = healthy("SALES", ["sales"]);
    input.entries = input.entries.filter((e) => e.slug !== "deal-financed");
    const v = decide(input);
    expect(v.verdict).toBe("CANNOT_RUN");
    expect(v.reason).toContain("deal-financed: its deal page was never seen loaded");
  });

  it("does not let a deal entry alone satisfy the screens a role must reach", () => {
    const input = healthy("SALES", ["leads"]);
    expect(decide(input).reason).toContain("required screen never reached: sales or deals");
  });

  it("no longer says the bootstrap seeds no deal", () => {
    const input = healthy("MANAGER", ["deals"]);
    input.entries = input.entries.map((e) => ({ ...e, dealLoadedStates: 0, ownLoadedStates: 0 }));
    const v = decide(input);
    expect(v.reason).toContain("no loaded deal workspace was seen");
    expect(v.reason).not.toContain("seeds no deal");
  });

  it("does not credit a probe that only stayed on a sub-page of its denied route", () => {
    const input = healthy("SALES", ["sales"]);
    input.entries.push(
      entry("denied-accounting", `/${ORG}/accounting`, {
        probe: true,
        deniedStates: 3,
        paths: [`/${ORG}/accounting/journal`],
      }),
    );
    expect(decide(input).reason).toContain("denied-accounting: the probe never stayed");
  });
});

describe("parseDeals", () => {
  const cash = { saleId: "cash1", path: DEAL_PAGES.cash };
  const file = (over: Record<string, unknown> = {}) =>
    JSON.stringify({ orgId: ORG, cash, financed: { saleId: "s2", path: DEAL_PAGES.financed }, ...over });
  const cashAt = (saleId: unknown, path: unknown) => file({ cash: { saleId, path } });

  it("returns the two deal pages of the attested organisation", () => {
    expect(parseDeals(file(), ORG)).toEqual(DEAL_PAGES);
  });

  it.each([
    ["no JSON", "nope"],
    ["null", "null"],
    ["another organisation", file({ orgId: "other" })],
    ["no financed deal", file({ financed: undefined })],
    ["a non-string path", cashAt("cash1", 5)],
    ["a full address", cashAt("a", `http://evil.test/${ORG}/sales/a/deal`)],
    ["a protocol-relative address", cashAt("a", `//${ORG}/sales/a/deal`)],
    ["a trailing slash", cashAt("cash1", `${DEAL_PAGES.cash}/`)],
    ["a query", cashAt("cash1", `${DEAL_PAGES.cash}?__session=x`)],
    ["a dot segment", cashAt("..", `/${ORG}/sales/../deal`)],
    ["a list page", cashAt("cash1", `/${ORG}/sales`)],
    ["another organisation's page", cashAt("a", "/other/sales/a/deal")],
    ["an application page", cashAt("a", `/${ORG}/applications/a/deal`)],
    ["a page of another sale than its own", cashAt("cash1", `/${ORG}/sales/other/deal`)],
    ["no sale id", file({ cash: { path: DEAL_PAGES.cash } })],
    ["a sale id that is not a string", cashAt(["cash1"], DEAL_PAGES.cash)],
    ["a sale id with a slash", cashAt("a/b", `/${ORG}/sales/a/b/deal`)],
    ["one sale for both deals", file({ financed: cash })],
  ])("refuses %s, without repeating the file", (_name, text) => {
    const parsed = parseDeals(text, ORG);
    expect(parsed).toHaveProperty("error");
    expect(JSON.stringify(parsed)).not.toMatch(/evil|__session|other\//);
  });
});
