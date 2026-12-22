// SCRUM-1177: the signed-in runner driven in process with fake side effects, so
// every refusal and run path is exercised without Chrome, Clerk or Bombadil. The
// pure verdict rules are in signedInVerdict.test.ts, the browser host in
// signedInBrowser.test.ts.
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  createRedactedLog,
  parseSignedInArgs,
  renderWrapper,
  runSignedIn as runUntyped,
} from "./signedInRunner.mjs";
import {
  countDealStates,
  countDeniedStates,
  countStatesWhere,
  deniedPaths,
  firstPage,
  settledStatePaths,
} from "./trace.mjs";

const ORG = "k17abc";
const BASE = "http://localhost:3000";
const ROOT = path.resolve("repo-root");

interface Verdict {
  verdict: string;
  reason: string;
  violations: string[];
  problems: string[];
  role?: string;
  reachedRoutes?: string[];
  dealWorkspaceStates?: number;
}

describe("browser host log (F4)", () => {
  it("writes the host output REDACTED, even when a token is split across two chunks", () => {
    const writes: Record<string, string> = {};
    const log = createRedactedLog("browser.log", (file: string, text: string) => {
      writes[file] = text;
    });
    log.append("page.goto: https://x.clerk.accounts.dev/v1/client/handshake?__clerk_db_");
    log.append("jwt=dvb_x&other=1\nBearer abc.def\n");
    log.flush();
    expect(writes["browser.log"]).toContain("__clerk_db_jwt=REDACTED");
    expect(writes["browser.log"]).not.toContain("dvb_x");
    expect(writes["browser.log"]).not.toContain("abc.def");
  });
});


describe("renderWrapper and parseSignedInArgs", () => {
  it("writes the role as JSON and imports the config before the spec", () => {
    const w = renderWrapper({
      role: "SALES",
      orgId: ORG,
      origin: BASE,
      specPath: "/repo/bombadil/signed-in-surface.spec.ts",
    });
    expect(w.config).toContain(`"role":"SALES"`);
    expect(w.config).toContain("__AUTOFLOW_BOMBADIL_SIGNED_IN__");
    expect(w.spec.indexOf('import "./config.ts"')).toBeLessThan(
      w.spec.indexOf("export *"),
    );
    expect(w.spec).toContain('"/repo/bombadil/signed-in-surface.spec.ts"');
  });
  it("refuses an organisation id that is not safe to embed", () => {
    expect(() =>
      renderWrapper({ role: "SALES", orgId: 'x";evil()//', origin: BASE, specPath: "/s" }),
    ).toThrow(/not safe/);
  });
  it("accepts the closed flag table and refuses anything else", () => {
    const o = parseSignedInArgs(["--role", "SALES", "--attestation", "a.json"], {});
    expect(o.role).toBe("SALES");
    expect(o.baseUrl).toBe(BASE);
    expect(o.timeLimit).toBe("8m");
    expect(o.debuggerPort).toBe("9222");
    expect(() => parseSignedInArgs(["--allow-url", "*://*/*"], {})).toThrow(/unknown/);
    expect(() => parseSignedInArgs(["--cookie", "a=b"], {})).toThrow(/unknown/);
    expect(() => parseSignedInArgs(["--role"], {})).toThrow(/missing value/);
  });
});

describe("trace readers for the signed-in verdict", () => {
  const line = (url: string) => JSON.stringify({ metadata: { state: { url } } });
  const dump = [
    line(`${BASE}/${ORG}/sales/s1/deal`),
    line(`${BASE}/${ORG}/deals`),
    line("chrome-error://chromewebdata/"),
  ].join("\n");
  it("reads the first page and counts matching on-origin states", () => {
    expect(firstPage(dump)).toEqual({
      origin: BASE,
      pathname: `/${ORG}/sales/s1/deal`,
    });
    expect(firstPage("")).toBeUndefined();
    expect(firstPage(line("chrome-error://x"))).toBeUndefined();
    expect(countStatesWhere(dump, BASE, (p: string) => p.endsWith("/deal"))).toBe(1);
  });
  it("counts only deal states whose workspace loaded (a URL alone is not a deal)", () => {
    const deal = (url: string, facts: unknown) =>
      JSON.stringify({
        metadata: {
          state: { url },
          snapshots: facts === undefined ? [] : [{ name: "dealFacts", value: facts }],
        },
      });
    const text = [
      deal(`${BASE}/${ORG}/sales/s1/deal`, { loaded: false, netProfitFigures: 0 }),
      deal(`${BASE}/${ORG}/sales/s1/deal`, undefined),
      deal(`${BASE}/${ORG}/sales/s1/deal`, { loaded: true, netProfitFigures: 0 }),
      deal(`${BASE}/${ORG}/sales/s1/deal`, { loaded: true, netProfitFigures: 2 }),
      deal(`${BASE}/${ORG}/deals`, { loaded: true, netProfitFigures: 2 }),
      deal("http://evil.test/x/y/deal", { loaded: true, netProfitFigures: 2 }),
    ].join("\n");
    const onDeal = (p: string) => p.endsWith("/deal");
    expect(countDealStates(text, BASE, onDeal, (f: { loaded: boolean }) => f.loaded)).toBe(2);
    expect(
      countDealStates(text, BASE, onDeal, (f: { netProfitFigures: number }) => f.netProfitFigures > 0),
    ).toBe(1);
    expect(countDealStates("", BASE, onDeal, () => true)).toBe(0);
  });
  it("lists the path of every settled on-origin state", () => {
    const text = [
      stateLine(`${BASE}/${ORG}/sales`),
      stateLine(`${BASE}/${ORG}/sales`),
      stateLine(`${BASE}/${ORG}/deals`, [], false, undefined, false),
      line(`${BASE}/${ORG}/leads`),
      stateLine("http://evil.test/x"),
    ].join("\n");
    expect(settledStatePaths(text, BASE)).toEqual([`/${ORG}/sales`, `/${ORG}/sales`]);
  });
  it("takes no denial from a state that had not settled", () => {
    const text = stateLine(`${BASE}/${ORG}/payroll`, [], true, undefined, false);
    expect(countDeniedStates(text, BASE, () => true)).toBe(0);
    expect(deniedPaths(text, BASE)).toEqual([]);
  });
  it("counts the states that showed the denial heading, by path", () => {
    const denied = (url: string, on: boolean) =>
      JSON.stringify({
        metadata: {
          state: { url },
          snapshots: [
            { name: "deniedFacts", value: { denied: on, strayContent: 0 } },
            { name: "pageSettled", value: true },
          ],
        },
      });
    const text = [
      denied(`${BASE}/${ORG}/accounting`, true),
      denied(`${BASE}/${ORG}/accounting`, false),
      denied(`${BASE}/${ORG}/deals`, true),
      line(`${BASE}/${ORG}/accounting`),
      denied("http://evil.test/x", true),
    ].join("\n");
    expect(countDeniedStates(text, BASE, (p: string) => p.endsWith("/accounting"))).toBe(1);
    expect(countDeniedStates("", BASE, () => true)).toBe(0);
  });
});

// --- the runner, in process -----------------------------------------------------

const attestation = JSON.stringify({ orgId: ORG, approver: { roleName: "SALES" } });
const SEAT_ID = "user_abc123";
const clerkIdFile = JSON.stringify({
  approverClerkUserId: SEAT_ID,
  clerkOrigin: "https://good-cat-12.clerk.accounts.dev",
});
const stateLine = (
  url: string,
  violations: string[] = [],
  denied = false,
  deal: { loaded: boolean; netProfitFigures: number; overviewLoading?: boolean } = {
    loaded: false,
    netProfitFigures: 0,
  },
  settled = true,
) =>
  JSON.stringify({
    metadata: {
      state: { url },
      violations: violations.map((name) => ({ name })),
      snapshots: [
        { name: "deniedFacts", value: { denied, strayContent: 0 } },
        { name: "dealFacts", value: deal },
        { name: "pageSettled", value: settled },
      ],
    },
  });
const DEALS = {
  cash: `/${ORG}/sales/cash1/deal`,
  // The seed finalizes the financed deal, so its page is the sale's page.
  financed: `/${ORG}/sales/s2/deal`,
};
const dealsFile = JSON.stringify({
  orgId: ORG,
  cash: { saleId: "cash1", path: DEALS.cash },
  financed: { applicationId: "fin1", saleId: "s2", path: DEALS.financed },
});
const READY = { debuggerUrl: "http://127.0.0.1:9222", orgId: ORG, clerkUserId: SEAT_ID };

describe("deniedPaths", () => {
  it("lists only the paths where the denial heading was on screen", () => {
    const dump = [
      stateLine(`${BASE}/${ORG}/payroll`, [], true),
      stateLine(`${BASE}/${ORG}/sales`, [], false),
    ].join("\n");
    expect(deniedPaths(dump, BASE)).toEqual([`/${ORG}/payroll`]);
  });
});

function rig(plan: {
  health?: number;
  attestation?: string;
  browser?: {
    failure?: string;
    ready?: { debuggerUrl: string; orgId: string; clerkUserId?: string };
  };
  clerkId?: string;
  /** The deals file; null means it does not exist. */
  deals?: string | null;
  timeout?: boolean;
  navigateFails?: boolean;
  dump?: (slug: string) => string;
  exit?: (slug: string) => number;
} = {}) {
  const events: string[] = [];
  const written: Record<string, string> = {};
  const spawned: { args: string[]; timeout?: number }[] = [];
  const files = new Set<string>();
  const slugOf = (arg: string) => /trace-([\w-]+)\.bin/.exec(arg)?.[1] ?? "";
  const deps = {
    spawn: (_bin: string, args: string[], options?: { timeout?: number }) => {
      spawned.push({ args, timeout: options?.timeout });
      if (args[0] === "trace") {
        return { status: 0, stdout: plan.dump?.(slugOf(args[1] ?? "")) ?? "" };
      }
      const trace = args[args.indexOf("--output-path") + 1] ?? "";
      files.add(trace);
      if (plan.timeout) {
        return { status: null, error: { code: "ETIMEDOUT", message: "spawnSync ETIMEDOUT" }, stdout: "", stderr: "" };
      }
      return { status: plan.exit?.(slugOf(trace)) ?? 0, stdout: "ok", stderr: "" };
    },
    fetchStatus: async () => plan.health ?? 200,
    exists: (file: string) => (/trace-.*\.bin$/.test(file) ? files.has(file) : true),
    remove: (file: string) => void files.delete(file),
    mkdir: () => undefined,
    write: (file: string, text: string) => {
      written[path.basename(file)] = text;
    },
    log: () => undefined,
    read: (file: string) => {
      if (file.endsWith("clerk.json")) return plan.clerkId ?? clerkIdFile;
      if (file.endsWith("deals.json")) return plan.deals === null ? undefined : (plan.deals ?? dealsFile);
      return plan.attestation ?? attestation;
    },
    navigate: async (_dbg: string, url: string) => {
      events.push(`navigate:${url}`);
      if (plan.navigateFails) throw new Error("no page");
    },
    startBrowser: async () =>
      plan.browser ?? { ready: READY, handle: {} },
    stopBrowser: async () => void events.push("stop"),
  };
  return { deps, events, written, spawned };
}
const run = (argv: string[], deps: unknown, platform = "linux") =>
  runUntyped(
    { argv, env: {}, platform, arch: "x64", root: ROOT } as never,
    deps as never,
  ) as Promise<{ result: Verdict; exitCode: number }>;
const ARGS = [
  "--role", "SALES", "--attestation", "seat.json",
  "--seat-clerk-id", "clerk.json", "--out-dir", "out", "--deals", "deals.json",
];
/** Every state sits on a SALES-reachable page, 40 per entry. */
const goodDump = (slug: string) => {
  if (slug === "deal-cash" || slug === "deal-financed") {
    const page = `${BASE}${DEALS[slug === "deal-cash" ? "cash" : "financed"]}`;
    return Array.from({ length: 40 }, () =>
      stateLine(page, [], false, { loaded: true, netProfitFigures: 0 }),
    ).join("\n");
  }
  const probe = slug.startsWith("denied-");
  const target = probe
    ? `${BASE}/${ORG}/${slug.slice(7)}`
    : `${BASE}/${ORG}/${slug === "dashboard" ? "sales" : slug}`;
  const states = Array.from({ length: 40 }, () =>
    stateLine(target, [], probe),
  );
  // SALES holds no view:finance: the deal workspace loads with no net profit figure.
  if (!probe) {
    states.push(
      stateLine(`${BASE}/${ORG}/sales/s1/deal`, [], false, {
        loaded: true,
        netProfitFigures: 0,
      }),
    );
  }
  return states.join("\n");
};

describe("runSignedIn", () => {
  it("passes a healthy SALES run and calls Bombadil test-external against the loopback debugger", async () => {
    const r = rig({ dump: goodDump });
    const { result, exitCode } = await run(ARGS, r.deps);
    expect(result.verdict).toBe("PASS");
    expect(exitCode).toBe(0);
    const explore = r.spawned.filter((s) => s.args[0] === "browser");
    expect(explore.length).toBeGreaterThan(1);
    for (const { args } of explore) {
      expect(args.slice(0, 4)).toEqual([
        "browser",
        "test-external",
        "--remote-debugger",
        "http://127.0.0.1:9222",
      ]);
      expect(args).not.toContain("--allow-url");
      expect(args).not.toContain("--cookie");
      expect(args).not.toContain("--create-target");
      expect(args.at(-1)).toMatch(/spec[\\/]spec\.ts$/);
    }
    // The page is opened before each exploration, and the browser is stopped last.
    // The two seeded deals come first, before the explorer has clicked anything.
    expect(r.events.slice(0, 3)).toEqual([
      `navigate:${BASE}${DEALS.cash}`,
      `navigate:${BASE}${DEALS.financed}`,
      `navigate:${BASE}/${ORG}/dashboard`,
    ]);
    expect(r.events.at(-1)).toBe("stop");
    expect(r.written["verdict.json"]).toContain('"PASS"');
    expect(r.written["config.ts"]).toContain('"role":"SALES"');
  });

  it("fails on a violation (exit 2) and still stops the browser", async () => {
    const r = rig({
      dump: (slug) =>
        slug === "dashboard"
          ? Array.from({ length: 40 }, (_, i) =>
              stateLine(`${BASE}/${ORG}/sales`, i === 0 ? ["roleNeverSeesForbiddenMoney"] : []),
            ).join("\n")
          : goodDump(slug),
      exit: (slug) => (slug === "dashboard" ? 2 : 0),
    });
    const { result, exitCode } = await run(ARGS, r.deps);
    expect(result.verdict).toBe("FAIL");
    expect(result.violations).toEqual(["dashboard: roleNeverSeesForbiddenMoney"]);
    expect(exitCode).toBe(1);
    expect(r.events.at(-1)).toBe("stop");
  });

  it("is CANNOT_RUN, never PASS, when the first state is the sign-in page", async () => {
    const r = rig({
      dump: () => Array.from({ length: 40 }, () => stateLine(`${BASE}/sign-in`)).join("\n"),
    });
    const { result } = await run(ARGS, r.deps);
    expect(result.verdict).toBe("CANNOT_RUN");
    expect(result.reason).toContain("not authenticated");
  });

  it("refuses without exploring: arguments, platform, host, debugger, health, attestation, browser, org", async () => {
    const cases: [string, string[], Parameters<typeof rig>[0], string][] = [
      ["bad arguments", ["--nope", "x"], {}, "bad arguments"],
      ["no role", ["--attestation", "a"], {}, "--role and --attestation"],
      ["bad port", [...ARGS, "--remote-debugger-port", "x"], {}, "remote debugger"],
      ["unhealthy", ARGS, { health: 503 }, "not 200"],
      [
        "seat in another role",
        ARGS,
        { attestation: JSON.stringify({ orgId: ORG, approver: { roleName: "OWNER" } }) },
        "not SALES",
      ],
      ["browser failure", ARGS, { browser: { failure: "browser did not start" } }, "browser did not start"],
      [
        "other org",
        ARGS,
        { browser: { ready: { ...READY, orgId: "other" } } },
        "another organisation",
      ],
      [
        "other Clerk user in the same org",
        ARGS,
        { browser: { ready: { ...READY, clerkUserId: "user_primary" } } },
        "not the attested approver seat",
      ],
      [
        "session reports no Clerk user",
        ARGS,
        { browser: { ready: { debuggerUrl: READY.debuggerUrl, orgId: ORG } } },
        "not the attested approver seat",
      ],
      ["no Clerk id file argument", ARGS.filter((_, i) => i !== 4 && i !== 5), {}, "missing or not valid JSON"],
      ["bad Clerk id file", ARGS, { clerkId: "{" }, "not valid JSON"],
      [
        "other debugger",
        ARGS,
        { browser: { ready: { ...READY, debuggerUrl: "http://127.0.0.1:9999" } } },
        "unexpected debugger",
      ],
    ];
    for (const [name, argv, plan, reason] of cases) {
      const r = rig(plan);
      const { result, exitCode } = await run(argv, r.deps);
      expect(result.verdict, name).toBe("CANNOT_RUN");
      expect(result.reason, name).toContain(reason);
      expect(exitCode, name).toBe(1);
      expect(r.spawned.filter((s) => s.args[0] === "browser"), name).toHaveLength(0);
    }
    const win = rig();
    expect((await run(ARGS, win.deps, "win32")).result.verdict).toBe("CANNOT_RUN");
    const prod = rig();
    const refused = await run([...ARGS, "--base-url", "https://app.autoflowdealer.com"], prod.deps);
    expect(refused.result.reason).toContain("production host");
  });

  it("is CANNOT_RUN for an entry page that cannot be opened, without calling Bombadil", async () => {
    const r = rig({ navigateFails: true, dump: goodDump });
    const { result } = await run(ARGS, r.deps);
    expect(result.verdict).toBe("CANNOT_RUN");
    expect(result.reason).toContain("could not open the entry page");
    expect(r.spawned).toHaveLength(0);
  });

  it("bounds Bombadil and the trace dump with timeouts, and a timeout is CANNOT_RUN with verdict.json written", async () => {
    const r = rig({ dump: goodDump, timeout: true });
    const { result, exitCode } = await run(ARGS, r.deps);
    const explore = r.spawned.filter((s) => s.args[0] === "browser");
    expect(explore.every((s) => typeof s.timeout === "number" && s.timeout > 0)).toBe(true);
    expect(result.verdict).toBe("CANNOT_RUN");
    expect(result.reason).toContain("timed out: Bombadil ran past");
    expect(exitCode).toBe(1);
    expect(r.written["verdict.json"]).toContain("CANNOT_RUN");
    const dumps = rig({ dump: goodDump });
    await run(ARGS, dumps.deps);
    const traceReads = dumps.spawned.filter((s) => s.args[0] === "trace");
    expect(traceReads.length).toBeGreaterThan(0);
    expect(traceReads.every((s) => typeof s.timeout === "number" && s.timeout > 0)).toBe(true);
  });

  it("still writes verdict.json when the explorer throws", async () => {
    const r = rig({ dump: goodDump });
    r.deps.spawn = () => {
      throw new Error("spawn exploded ?__clerk_db_jwt=SECRET2");
    };
    const { result } = await run(ARGS, r.deps);
    expect(result.verdict).toBe("CANNOT_RUN");
    expect(result.reason).toContain("stopped unexpectedly");
    expect(result.reason).not.toContain("SECRET2");
    expect(r.written["verdict.json"]).toContain("CANNOT_RUN");
    expect(r.events.at(-1)).toBe("stop");
  });

  it("hands the Clerk frontend origin to the spec through the wrapper", async () => {
    const r = rig({ dump: goodDump });
    await run(ARGS, r.deps);
    expect(r.written["config.ts"]).toContain(
      '"clerkOrigin":"https://good-cat-12.clerk.accounts.dev"',
    );
  });

  it("writes a redacted run log for the runner and no trace copy", async () => {
    const r = rig({ dump: goodDump });
    const spawn = r.deps.spawn;
    r.deps.spawn = (bin, args, options) => ({
      ...spawn(bin, args, options),
      stderr: " __session_AbC=opaque12345",
    });
    await run(ARGS, r.deps);
    expect(r.written["run-dashboard.log"]).toContain("REDACTED");
    expect(r.written["run-dashboard.log"]).not.toContain("opaque12345");
    expect(Object.keys(r.written).filter((name) => name.includes("redacted"))).toEqual([]);
  });

  it("prints exit codes and counts to the job log, never Bombadil's own output", async () => {
    const r = rig({ dump: goodDump, exit: () => 1 });
    const lines: string[] = [];
    r.deps.log = (...args: unknown[]) => void lines.push(args.join(" "));
    const spawn = r.deps.spawn;
    r.deps.spawn = (bin, args, options) => ({
      ...spawn(bin, args, options),
      stderr: "\nRAW BOMBADIL LINE person@example.com",
    });
    await run(ARGS, r.deps);
    const published = lines.join("\n");
    expect(published).not.toContain("RAW BOMBADIL LINE");
    expect(published).toContain("dashboard: exit 1, ");
  });

  it("does not count states of another organisation as exploring this one", async () => {
    const elsewhere = "k".repeat(32);
    const r = rig({
      dump: () =>
        Array.from({ length: 40 }, () => stateLine(`${BASE}/${elsewhere}/sales`)).join("\n"),
    });
    const { result } = await run(ARGS, r.deps);
    expect(result.verdict).toBe("CANNOT_RUN");
    expect(result.reason).toContain("only 0 states explored");
    // Entry 2 is the first screen after the two seeded deals.
    expect(JSON.parse(r.written["verdict.json"]).entries[2].paths).toEqual([]);
  });

  it("records per entry how many states had settled, and where", async () => {
    const elsewhere = "k".repeat(32);
    const sales = `${BASE}/${ORG}/sales`;
    const loading = { loaded: true, overviewLoading: true, netProfitFigures: 0 };
    const deal = `${BASE}${DEALS.cash}`;
    const r = rig({
      dump: (slug) => {
        if (slug === "dashboard") {
          return [
            stateLine(sales),
            stateLine(sales),
            stateLine(`${BASE}/${ORG}/deals`, [], false, undefined, false),
            stateLine(`${BASE}/${elsewhere}/sales`),
          ].join("\n");
        }
        if (slug === "deal-cash") {
          return [stateLine(deal, [], false, loading), goodDump(slug)].join("\n");
        }
        return goodDump(slug);
      },
    });
    await run(ARGS, r.deps);
    const entries = JSON.parse(r.written["verdict.json"]).entries;
    expect(entries[2].slug).toBe("dashboard");
    expect(entries[2].settledStates).toBe(2);
    expect(entries[2].settledPaths).toEqual([`/${ORG}/sales`]);
    expect(entries[0]).toMatchObject({ dealLoadingStates: 1, ownLoadingStates: 1 });
  });

  it("records where the denial heading was seen", async () => {
    const r = rig({ dump: goodDump });
    await run(ARGS, r.deps);
    expect(r.written["verdict.json"]).toContain('"deniedPaths"');
    // Both probed screens were seen denied; the unprobed ones are named.
    expect(r.written["verdict.json"]).not.toContain("roleRespectsRouteGuards on accounting");
    expect(r.written["verdict.json"]).not.toContain("roleRespectsRouteGuards on payroll");
    expect(r.written["verdict.json"]).toContain("roleRespectsRouteGuards on settings/general");
  });

  it("keeps credentials and seat identity out of verdict.json and the verdict lines", async () => {
    const r = rig({ dump: goodDump });
    const lines: string[] = [];
    r.deps.log = (...args: unknown[]) => void lines.push(args.join(" "));
    r.deps.navigate = async () => {
      throw new Error("no page for person@example.com at ?__session_AbC=opaque12345");
    };
    await run(ARGS, r.deps);
    const published = `${r.written["verdict.json"]}\n${lines.join("\n")}`;
    expect(published).toContain("could not open the entry page");
    expect(published).not.toContain("person@");
    expect(published).not.toContain("opaque12345");
  });
});

// SCRUM-1178: the explorer starts on the seeded deals and must really see them.
describe("runSignedIn on the seeded deals", () => {
  const receptionAttestation = JSON.stringify({ orgId: ORG, approver: { roleName: "RECEPTION" } });
  const RECEPTION_ARGS = ["--role", "RECEPTION", ...ARGS.slice(2)];
  const withDeals = (over: Record<string, unknown>) =>
    JSON.stringify({ ...JSON.parse(dealsFile), ...over });

  it.each<[string, string | null, string]>([
    ["missing", null, "missing or not valid JSON"],
    ["not JSON", "{", "missing or not valid JSON"],
    ["of another organisation", withDeals({ orgId: "other" }), "another organisation"],
    ["without the cash deal", withDeals({ cash: undefined }), "cash deal"],
    ["with a foreign deal page", withDeals({ financed: { path: "/other/applications/f/deal" } }), "financed deal"],
    ["with the financed deal under applications", withDeals({ financed: { saleId: "s2", path: `/${ORG}/applications/fin1/deal` } }), "financed deal"],
    ["with a cash path naming another sale", withDeals({ cash: { saleId: "cash1", path: DEALS.financed } }), "cash deal"],
    ["with one sale for both deals", withDeals({ financed: { saleId: "cash1", path: DEALS.cash } }), "one sale for both"],
  ])("is CANNOT_RUN for every role when the deals file is %s", async (_name, deals, reason) => {
    const roles: [string[], Parameters<typeof rig>[0]][] = [
      [ARGS, {}],
      [RECEPTION_ARGS, { attestation: receptionAttestation }],
    ];
    for (const [argv, plan] of roles) {
      const r = rig({ ...plan, deals, dump: goodDump });
      const { result, exitCode } = await run(argv, r.deps);
      expect(result.verdict).toBe("CANNOT_RUN");
      expect(result.reason).toContain(reason);
      expect(exitCode).toBe(1);
      expect(r.spawned).toEqual([]);
    }
  });

  it("is CANNOT_RUN without --deals", async () => {
    const r = rig({ dump: goodDump });
    const { result } = await run(ARGS.slice(0, -2), r.deps);
    expect(result.verdict).toBe("CANNOT_RUN");
    expect(result.reason).toContain("--deals");
    expect(r.spawned).toEqual([]);
  });

  it("is CANNOT_RUN, naming the entry, when one deal page only ever showed the other deal", async () => {
    const r = rig({ dump: (slug) => goodDump(slug === "deal-financed" ? "deal-cash" : slug) });
    const { result } = await run(ARGS, r.deps);
    expect(result.verdict).toBe("CANNOT_RUN");
    expect(result.reason).toContain("deal-financed: its deal page was never seen loaded");
    expect(result.reason).not.toContain("deal-cash:");
  });

  // What the product does with a finalized application: a loader on the application
  // URL (DealCockpitRouting.test.tsx), then the sale URL with the loaded deal.
  const loader = Array.from({ length: 40 }, () =>
    stateLine(`${BASE}/${ORG}/applications/fin1/deal`, [], false, { loaded: false, netProfitFigures: 0 }),
  ).join("\n");

  it("counts the sale page the application URL redirects to as the financed deal", async () => {
    const r = rig({
      dump: (slug) => (slug === "deal-financed" ? `${loader}\n${goodDump(slug)}` : goodDump(slug)),
    });
    const { result } = await run(ARGS, r.deps);
    expect(result.verdict).toBe("PASS");
  });

  it("does not count the loader on the application URL as the financed deal", async () => {
    const r = rig({ dump: (slug) => (slug === "deal-financed" ? loader : goodDump(slug)) });
    const { result } = await run(ARGS, r.deps);
    expect(result.verdict).toBe("CANNOT_RUN");
    expect(result.reason).toContain("deal-financed: its deal page was never seen loaded");
  });

  it("gives RECEPTION no deal entry", async () => {
    const r = rig({ attestation: receptionAttestation, dump: goodDump });
    await run(RECEPTION_ARGS, r.deps);
    expect(r.events.length).toBeGreaterThan(1);
    expect(r.events.filter((event) => event.endsWith("/deal"))).toEqual([]);
    expect(r.written["verdict.json"]).not.toContain('"deal-');
  });

  it("does not take a denial on a sub-page as the denial of the probed screen", async () => {
    const r = rig({
      dump: (slug) =>
        slug === "denied-payroll"
          ? [
              ...Array.from({ length: 40 }, () => stateLine(`${BASE}/${ORG}/payroll`)),
              stateLine(`${BASE}/${ORG}/payroll/run1`, [], true),
            ].join("\n")
          : goodDump(slug),
    });
    const { result } = await run(ARGS, r.deps);
    expect(result.verdict).toBe("CANNOT_RUN");
    expect(result.reason).toContain("denied-payroll: the denial heading was never seen");
  });
});

