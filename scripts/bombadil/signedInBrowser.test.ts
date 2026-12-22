// SCRUM-1177: the signed-in browser host (signedInBrowser.mjs) driven with fake
// side effects: no Chrome, no Playwright, no Clerk.
import { describe, expect, it } from "vitest";
import {
  chromeArgs,
  launchSignedInBrowser,
  orgIdFromLanding,
  parseLauncherArgs,
  parseStorageState,
} from "./signedInBrowser.mjs";

const ORG = "k17abc";
const BASE = "http://localhost:3000";
const SEAT_ID = "user_abc123";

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
      seedSession: async () => ({ orgId: ORG, clerkUserId: SEAT_ID }),
      waitForStop: async () => undefined,
      ...over,
    };
    return { deps, calls };
  }
  const launch = (argv: string[], env: Record<string, string>, deps: unknown) =>
    launchSignedInBrowser({ argv, env }, deps as never) as Promise<{ orgId: string }>;

  it("starts Chrome, seeds the session, writes the ready file and cleans up", async () => {
    const f = fakes();
    await launch(goodArgv, {}, f.deps);
    expect(f.calls[0]).toContain("chrome:google-chrome:--headless=new");
    expect(f.calls[0]).toContain("--remote-debugging-port=9222");
    expect(f.calls[1]).toBe(
      `ready:{"debuggerUrl":"http://127.0.0.1:9222","orgId":"${ORG}","clerkUserId":"${SEAT_ID}"}`,
    );
    expect(f.calls.slice(-2)).toEqual(["stop", "rmdir"]);
  });

  it("stops Chrome and removes the profile when seeding fails, with a fixed message", async () => {
    const f = fakes({
      seedSession: async () => {
        throw new Error(
          "page.goto: net::ERR at https://x.clerk.accounts.dev/v1/client/handshake?__clerk_db_jwt=dvb_x",
        );
      },
    });
    const failure = await launch(goodArgv, {}, f.deps).then(
      () => undefined,
      (error: Error) => error,
    );
    expect(failure?.message).toBe("the signed-in session could not be established");
    expect(failure?.message).not.toContain("dvb_x");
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
