// SCRUM-1177: the signed-in runner, verdict and browser host, driven in process
// with fake side effects, so every verdict path and refusal is exercised without
// Chrome, Clerk or Bombadil.
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  chromeArgs,
  launchSignedInBrowser,
  orgIdFromLanding,
  parseLauncherArgs,
  parseStorageState,
} from "./signedInBrowser.mjs";
import {
  parseSignedInArgs,
  renderWrapper,
  runSignedIn as runUntyped,
} from "./signedInRunner.mjs";
import {
  debuggerRefusal,
  decideSignedInVerdict as decideUntyped,
  parseAttestation,
  redactSensitive,
} from "./signedInVerdict.mjs";
import {
  countDeniedStates,
  countStatesWhere,
  firstPage,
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
const decide = (input: unknown) => decideUntyped(input as never) as Verdict;

const entry = (slug: string, p: string, extra: Record<string, unknown> = {}) => ({
  slug,
  path: p,
  probe: false,
  exitCode: 0,
  states: 40,
  offOriginStates: 0,
  paths: [p],
  violations: [],
  firstPath: p,
  dealWorkspaceStates: 5,
  deniedStates: 0,
  ...extra,
});
const healthy = (role: string, paths: string[]) => ({
  role,
  orgId: ORG,
  platform: "linux",
  arch: "x64",
  hostname: "localhost",
  healthStatus: 200,
  entries: paths.map((p, i) => entry(`e${i}`, `/${ORG}/${p}`)),
});

describe("decideSignedInVerdict", () => {
  it("passes a role that reached its required screens with no violation", () => {
    const v = decide(healthy("OWNER", ["deals", "accounting"]));
    expect(v.verdict).toBe("PASS");
    expect(v.role).toBe("OWNER");
    expect(v.reachedRoutes).toEqual(["accounting", "deals"]);
    expect(v.reason).toContain("deal workspace states 10");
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
      input.entries = input.entries.map((e) => ({ ...e, dealWorkspaceStates: 0 }));
      const v = decide(input);
      expect(v.verdict, role).toBe("CANNOT_RUN");
      expect(v.reason, role).toContain("money properties never evaluated");
    }
  });

  it("does not ask a role that may not open deals for a deal workspace", () => {
    const input = healthy("RECEPTION", ["leads"]);
    input.entries = input.entries.map((e) => ({ ...e, dealWorkspaceStates: 0 }));
    expect(decide(input).verdict).toBe("PASS");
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
    expect(o.timeLimit).toBe("6m");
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
  it("counts the states that showed the denial heading, by path", () => {
    const denied = (url: string, on: boolean) =>
      JSON.stringify({
        metadata: {
          state: { url },
          snapshots: [{ name: "deniedFacts", value: { denied: on, strayContent: 0 } }],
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
const stateLine = (
  url: string,
  violations: string[] = [],
  denied = false,
) =>
  JSON.stringify({
    metadata: {
      state: { url },
      violations: violations.map((name) => ({ name })),
      snapshots: [
        { name: "deniedFacts", value: { denied, strayContent: 0 } },
      ],
    },
  });

function rig(plan: {
  health?: number;
  attestation?: string;
  browser?: { failure?: string; ready?: { debuggerUrl: string; orgId: string } };
  navigateFails?: boolean;
  dump?: (slug: string) => string;
  exit?: (slug: string) => number;
} = {}) {
  const events: string[] = [];
  const written: Record<string, string> = {};
  const spawned: { args: string[] }[] = [];
  const files = new Set<string>();
  const slugOf = (arg: string) => /trace-([\w-]+)\.bin/.exec(arg)?.[1] ?? "";
  const deps = {
    spawn: (_bin: string, args: string[]) => {
      spawned.push({ args });
      if (args[0] === "trace") {
        return { status: 0, stdout: plan.dump?.(slugOf(args[1] ?? "")) ?? "" };
      }
      const trace = args[args.indexOf("--output-path") + 1] ?? "";
      files.add(trace);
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
    read: () => plan.attestation ?? attestation,
    navigate: async (_dbg: string, url: string) => {
      events.push(`navigate:${url}`);
      if (plan.navigateFails) throw new Error("no page");
    },
    startBrowser: async () =>
      plan.browser ?? { ready: { debuggerUrl: "http://127.0.0.1:9222", orgId: ORG }, handle: {} },
    stopBrowser: async () => void events.push("stop"),
  };
  return { deps, events, written, spawned };
}
const run = (argv: string[], deps: unknown, platform = "linux") =>
  runUntyped(
    { argv, env: {}, platform, arch: "x64", root: ROOT } as never,
    deps as never,
  ) as Promise<{ result: Verdict; exitCode: number }>;
const ARGS = ["--role", "SALES", "--attestation", "seat.json", "--out-dir", "out"];
/** Every state sits on a SALES-reachable page, 40 per entry. */
const goodDump = (slug: string) => {
  const probe = slug.startsWith("denied-");
  const target = probe
    ? `${BASE}/${ORG}/${slug.slice(7)}`
    : `${BASE}/${ORG}/${slug === "dashboard" ? "sales" : slug}`;
  const states = Array.from({ length: 40 }, () =>
    stateLine(target, [], probe),
  );
  if (!probe) states.push(stateLine(`${BASE}/${ORG}/sales/s1/deal`));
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
    expect(r.events[0]).toBe(`navigate:${BASE}/${ORG}/dashboard`);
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
        { browser: { ready: { debuggerUrl: "http://127.0.0.1:9222", orgId: "other" } } },
        "another organisation",
      ],
      [
        "other debugger",
        ARGS,
        { browser: { ready: { debuggerUrl: "http://127.0.0.1:9999", orgId: ORG } } },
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

  it("writes redacted logs and a redacted trace copy", async () => {
    const r = rig({
      dump: (slug) => `${goodDump(slug)}\n{"x":"?__clerk_db_jwt=SECRET1"}`,
    });
    await run(ARGS, r.deps);
    const copy = r.written["trace-dashboard.redacted.jsonl"] ?? "";
    expect(copy).toContain("REDACTED");
    expect(copy).not.toContain("SECRET1");
  });
});

// --- the browser host -------------------------------------------------------------

describe("signed-in browser host", () => {
  const state = JSON.stringify({
    cookies: [{ name: "__session", value: "v", domain: "localhost", path: "/" }],
    origins: [],
  });
  const goodArgv = [
    "--state", "s.json", "--base-url", BASE, "--debugger-port", "9222", "--ready-file", "r.json",
  ];
  function fakes(over: Record<string, unknown> = {}) {
    const calls: string[] = [];
    const deps = {
      exists: () => true,
      readFile: () => state,
      writeReady: (_f: string, text: string) => void calls.push(`ready:${text}`),
      makeProfileDir: () => "/tmp/p",
      removeDir: () => void calls.push("rmdir"),
      sleep: async () => undefined,
      log: () => undefined,
      probe: async () => true,
      startChrome: (bin: string, args: string[]) => {
        calls.push(`chrome:${bin}:${args.join(" ")}`);
        return { stop: () => void calls.push("stop") };
      },
      seedSession: async () => ORG,
      waitForStop: async () => undefined,
      ...over,
    };
    return { deps, calls };
  }
  const launch = (argv: string[], env: Record<string, string>, deps: unknown) =>
    launchSignedInBrowser({ argv, env }, deps as never) as Promise<{ orgId: string }>;

  it("starts Chrome, seeds the session, writes the ready file and cleans up", async () => {
    const f = fakes();
    expect(await launch(goodArgv, {}, f.deps)).toEqual({ orgId: ORG });
    expect(f.calls[0]).toContain("chrome:google-chrome:--headless=new");
    expect(f.calls[0]).toContain("--remote-debugging-port=9222");
    expect(f.calls[1]).toBe(`ready:{"debuggerUrl":"http://127.0.0.1:9222","orgId":"${ORG}"}`);
    expect(f.calls.slice(-2)).toEqual(["stop", "rmdir"]);
  });

  it("stops Chrome and removes the profile when seeding fails", async () => {
    const f = fakes({
      seedSession: async () => {
        throw new Error("not signed in");
      },
    });
    await expect(launch(goodArgv, {}, f.deps)).rejects.toThrow("not signed in");
    expect(f.calls.slice(-2)).toEqual(["stop", "rmdir"]);
  });

  it("refuses a non-loopback app, a bad port, a missing state and a debugger that never opens", async () => {
    const withBase = (u: string) => goodArgv.map((a) => (a === BASE ? u : a));
    await expect(launch(withBase("https://app.autoflowdealer.com"), {}, fakes().deps)).rejects.toThrow(/production host/);
    await expect(launch(withBase("https://example.org"), {}, fakes().deps)).rejects.toThrow(/not loopback/);
    await expect(launch(goodArgv.map((a) => (a === "9222" ? "80" : a)), {}, fakes().deps)).rejects.toThrow(/bad debugger port/);
    await expect(launch(goodArgv, {}, fakes({ exists: () => false }).deps)).rejects.toThrow(/does not exist/);
    await expect(launch(goodArgv, {}, fakes({ probe: async () => false }).deps)).rejects.toThrow(/debugger port/);
  });

  it("adds the egress proxy flags only when the proxy is set, and refuses a missing required one", async () => {
    const withProxy = fakes();
    await launch(goodArgv, { BROWSER_EGRESS_PROXY_SERVER: "http://127.0.0.1:3129" }, withProxy.deps);
    expect(withProxy.calls[0]).toContain("--proxy-server=http://127.0.0.1:3129");
    expect(withProxy.calls[0]).toContain("--disable-quic");
    await expect(launch(goodArgv, { BROWSER_EGRESS_REQUIRED: "1" }, fakes().deps)).rejects.toThrow(/open egress/);
  });

  it("parses its arguments strictly", () => {
    expect(parseLauncherArgs(goodArgv).debuggerPort).toBe("9222");
    expect(() => parseLauncherArgs(["--x", "1"])).toThrow(/unknown/);
    expect(() => parseLauncherArgs(goodArgv.slice(0, 6))).toThrow(/missing --ready-file/);
    expect(() => parseLauncherArgs(["--state"])).toThrow(/missing value/);
  });

  it("validates the storage state without echoing it", () => {
    expect(parseStorageState(state).cookies).toHaveLength(1);
    expect(() => parseStorageState("{")).toThrow(/not valid JSON/);
    expect(() => parseStorageState("{}")).toThrow(/no cookies and origins/);
    expect(() => parseStorageState('{"cookies":[],"origins":[]}')).toThrow(/nobody is signed in/);
  });

  it("finds the organisation in a landing path only", () => {
    expect(orgIdFromLanding(`/${ORG}/dashboard`)).toBe(ORG);
    expect(orgIdFromLanding("/sign-in")).toBeUndefined();
    expect(orgIdFromLanding("/sign-up/x")).toBeUndefined();
    expect(orgIdFromLanding("/")).toBeUndefined();
    expect(orgIdFromLanding("/dashboard")).toBeUndefined();
  });

  it("builds the Chrome flags", () => {
    const args = chromeArgs({ port: 9222, profileDir: "/p", egress: undefined });
    expect(args).toContain("--user-data-dir=/p");
    expect(args.at(-1)).toBe("about:blank");
    expect(args.some((a) => a.startsWith("--proxy-server"))).toBe(false);
  });
});
