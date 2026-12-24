// SCRUM-1177: the REAL side effects of the signed-in runner and browser host.
// The other suites replace them with fakes; here they run, against real child
// processes and files, with only the network, the DevTools socket and Playwright
// stood in for. What matters most: no secret reaches the browser child, the logs
// are redacted, a stale ready file is never accepted, and every failure path
// ends with the child stopped or the browser disconnected.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { realLauncherDeps } from "./signedInBrowser.mjs";
import { realSignedInDeps } from "./signedInRunner.mjs";

const fake = vi.hoisted(() => ({ connectOverCDP: vi.fn(), closed: [] as Promise<unknown>[] }));
vi.mock("@playwright/test", () => ({ chromium: fake }));
// The real spawn, remembering when each child has closed: its last log write
// happens then, so a test's directory is removed only afterwards.
vi.mock("node:child_process", async (importOriginal) => {
  const real = await importOriginal<typeof import("node:child_process")>();
  const spawn = (...args: Parameters<typeof real.spawn>) => {
    const child = real.spawn(...args);
    fake.closed.push(new Promise((resolve) => child.once("close", resolve)));
    return child;
  };
  return { ...real, default: { ...real, spawn }, spawn };
});

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "bombadil-test-"));
});
afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await Promise.all(fake.closed.splice(0));
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

// --- the browser child -------------------------------------------------------

// Stands in for launchSignedInBrowser.mjs. BOMBADIL_CHROME, one of the few
// variables passed through, selects how it behaves. It never outlives 30s.
const FAKE_LAUNCHER = `
import { writeFileSync } from "node:fs";
const ready = process.argv[process.argv.indexOf("--ready-file") + 1];
const mode = process.env.BOMBADIL_CHROME;
process.stdout.write("handshake?__clerk_db_jwt=dvb_secret\\n");
process.stderr.write("Bearer abc.def\\n");
if (mode === "exit") process.exit(3);
if (mode === "ready") {
  writeFileSync(ready, JSON.stringify({ pid: process.pid, env: process.env, argv: process.argv.slice(2) }));
}
setTimeout(() => {}, 30_000);
`;

describe("realSignedInDeps.startBrowser", () => {
  const start = (mode: string) => {
    const bin = path.join(dir, "scripts/bombadil");
    mkdirSync(bin, { recursive: true });
    writeFileSync(path.join(bin, "launchSignedInBrowser.mjs"), FAKE_LAUNCHER);
    return realSignedInDeps.startBrowser({
      root: dir,
      env: {
        PATH: process.env.PATH,
        BOMBADIL_CHROME: mode,
        BROWSER_EGRESS_REQUIRED: "0",
        CLERK_SECRET_KEY: "sk_test_never_forwarded",
        E2E_APPROVER_PASSWORD: "never-forwarded",
      },
      statePath: "state.json",
      baseUrl: "http://localhost:3000",
      port: "9222",
      readyFile: path.join(dir, "ready.json"),
      logFile: path.join(dir, "browser.log"),
    });
  };
  const logText = () =>
    vi.waitFor(() => {
      const text = readFileSync(path.join(dir, "browser.log"), "utf8");
      expect(text).toContain("REDACTED");
      return text;
    });

  it("passes no secret to the child, then stops it and writes a redacted log", async () => {
    const started = await start("ready");
    const ready = started.ready!;
    try {
      expect(ready.argv).toEqual([
        "--state", "state.json", "--base-url", "http://localhost:3000",
        "--debugger-port", "9222", "--ready-file", path.join(dir, "ready.json"),
      ]);
      expect(ready.env.BOMBADIL_CHROME).toBe("ready");
      expect(ready.env.BROWSER_EGRESS_REQUIRED).toBe("0");
      expect(ready.env).not.toHaveProperty("CLERK_SECRET_KEY");
      expect(ready.env).not.toHaveProperty("E2E_APPROVER_PASSWORD");
      expect(alive(ready.pid)).toBe(true);
    } finally {
      await realSignedInDeps.stopBrowser(started.handle!);
    }
    await vi.waitFor(() => expect(alive(ready.pid)).toBe(false));
    const text = await logText();
    expect(text).not.toContain("dvb_secret");
    expect(text).not.toContain("abc.def");
  });

  it("fails, with a redacted log, when the child exits before it is ready", async () => {
    // A ready file left by an earlier run must not be taken for this one.
    writeFileSync(path.join(dir, "ready.json"), JSON.stringify({ orgId: "stale" }));
    const started = await start("exit");
    expect(started).toEqual({ failure: "the signed-in browser exited before it was ready" });
    expect(existsSync(path.join(dir, "ready.json"))).toBe(false);
    expect(await logText()).not.toContain("dvb_secret");
  });

  it("kills a child that is still not ready after 180 seconds", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    const pending = start("hang");
    await vi.advanceTimersByTimeAsync(181_000);
    await expect(pending).resolves.toEqual({
      failure: "the signed-in browser was not ready after 180 seconds",
    });
  });
});

describe("realSignedInDeps.stopBrowser", () => {
  const handle = (exitsOn: string) => {
    const signals: string[] = [];
    let exited = false;
    return {
      signals,
      child: {
        kill: (signal: string) => {
          signals.push(signal);
          if (signal === exitsOn) exited = true;
        },
      },
      isExited: () => exited,
      log: { flush: () => void signals.push("flush") },
    };
  };

  it("escalates to SIGKILL only when SIGTERM did not end the child", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    const polite = handle("SIGTERM");
    await realSignedInDeps.stopBrowser(polite);
    expect(polite.signals).toEqual(["SIGTERM", "flush"]);

    const stubborn = handle("SIGKILL");
    const stopping = realSignedInDeps.stopBrowser(stubborn);
    await vi.advanceTimersByTimeAsync(14_000);
    expect(stubborn.signals).toEqual(["SIGTERM"]);
    await vi.advanceTimersByTimeAsync(2_000);
    await stopping;
    expect(stubborn.signals).toEqual(["SIGTERM", "SIGKILL", "flush"]);
  });
});

describe("realSignedInDeps.read and spawn", () => {
  it("reads a file, gives undefined for a missing one and runs a command", () => {
    const file = path.join(dir, "a.txt");
    writeFileSync(file, "hello");
    expect(realSignedInDeps.read(file)).toBe("hello");
    expect(realSignedInDeps.read(path.join(dir, "missing"))).toBeUndefined();
    const run = realSignedInDeps.spawn(process.execPath, ["-e", "process.exit(4)"], {});
    expect(run.status).toBe(4);
  });
});

// --- opening an entry page over the DevTools protocol ------------------------

type Listener = (event: { data?: string }) => void;

class FakeSocket {
  static current: FakeSocket;
  /** What the fake browser does after the socket is created and after Page.navigate. */
  static onCreate: string | null = "open";
  static onNavigate: object | null = { method: "Page.loadEventFired" };
  static onReset: object | null = { id: 3, result: {} };
  sent: { method: string; params?: { url: string } }[] = [];
  closed = false;
  private listeners: Record<string, Listener[]> = {};
  constructor(readonly url: string) {
    FakeSocket.current = this;
    const event = FakeSocket.onCreate;
    if (event) queueMicrotask(() => this.emit(event));
  }
  addEventListener(name: string, listener: Listener) {
    (this.listeners[name] ??= []).push(listener);
  }
  emit(name: string, data?: object) {
    for (const listener of this.listeners[name] ?? []) listener({ data: JSON.stringify(data) });
  }
  send(text: string) {
    const message = JSON.parse(text);
    this.sent.push(message);
    const reply = FakeSocket.onNavigate;
    if (message.method === "Page.navigate" && reply) {
      queueMicrotask(() => this.emit("message", reply));
    }
    const reset = FakeSocket.onReset;
    if (message.method === "Page.resetNavigationHistory" && reset) {
      queueMicrotask(() => this.emit("message", reset));
    }
  }
  close() {
    this.closed = true;
  }
}

describe("realSignedInDeps.navigate", () => {
  const PAGE = { type: "page", webSocketDebuggerUrl: "ws://127.0.0.1:9222/page/1" };
  const go = () => realSignedInDeps.navigate("http://127.0.0.1:9222", "http://localhost:3000/x");
  beforeEach(() => {
    FakeSocket.onCreate = "open";
    FakeSocket.onNavigate = { method: "Page.loadEventFired" };
    FakeSocket.onReset = { id: 3, result: {} };
    vi.stubGlobal("WebSocket", FakeSocket);
    vi.stubGlobal("fetch", vi.fn(async () => ({ json: async () => [{ type: "other" }, PAGE] })));
  });

  it("navigates the first page target and closes the socket once it has loaded", async () => {
    await go();
    expect(FakeSocket.current.url).toBe(PAGE.webSocketDebuggerUrl);
    expect(FakeSocket.current.sent.map((m) => m.method)).toEqual([
      "Page.enable", "Page.navigate", "Page.resetNavigationHistory",
    ]);
    expect(FakeSocket.current.sent[1]?.params?.url).toBe("http://localhost:3000/x");
    expect(FakeSocket.current.closed).toBe(true);
  });

  it("fails on a navigation error and still closes the socket", async () => {
    FakeSocket.onNavigate = { id: 2, result: { errorText: "net::ERR_CONNECTION_REFUSED" } };
    await expect(go()).rejects.toThrow("net::ERR_CONNECTION_REFUSED");
    expect(FakeSocket.current.closed).toBe(true);
  });

  it("does not resolve before the history reset is answered", async () => {
    FakeSocket.onReset = null;
    let done = false;
    const pending = go().then(() => {
      done = true;
    });
    await vi.waitFor(() => expect(FakeSocket.current.sent).toHaveLength(3));
    expect(done).toBe(false);
    FakeSocket.current.emit("message", { id: 3, result: {} });
    await pending;
    expect(done).toBe(true);
  });

  it("fails when Chrome refuses to reset the history, and still closes the socket", async () => {
    FakeSocket.onReset = { id: 3, error: { message: "Not allowed" } };
    await expect(go()).rejects.toThrow("history reset failed: Not allowed");
    expect(FakeSocket.current.closed).toBe(true);
  });

  it("fails when there is no page or the socket errors", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ json: async () => [] })));
    await expect(go()).rejects.toThrow("the browser has no page to open");
    vi.stubGlobal("fetch", vi.fn(async () => ({ json: async () => [PAGE] })));
    FakeSocket.onCreate = "error";
    await expect(go()).rejects.toThrow("debugger socket failed");
  });

  it("bounds the wait for the socket and for the page load", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    FakeSocket.onCreate = null;
    const unopened = expect(go()).rejects.toThrow("debugger socket timed out");
    await vi.advanceTimersByTimeAsync(10_000);
    await unopened;
    FakeSocket.onCreate = "open";
    FakeSocket.onNavigate = null;
    const unloaded = expect(go()).rejects.toThrow("page load timed out");
    await vi.advanceTimersByTimeAsync(45_000);
    await unloaded;
    expect(FakeSocket.current.closed).toBe(true);
  });
});

// --- the browser host --------------------------------------------------------

describe("realLauncherDeps", () => {
  it("handles the files and removes the profile directory with its contents", () => {
    const ready = path.join(dir, "ready.json");
    expect(realLauncherDeps.exists(ready)).toBe(false);
    realLauncherDeps.writeReady(ready, "{}");
    expect(realLauncherDeps.exists(ready)).toBe(true);
    expect(realLauncherDeps.readFile(ready)).toBe("{}");
    const profile = realLauncherDeps.makeProfileDir();
    writeFileSync(path.join(profile, "Cookies"), "session");
    realLauncherDeps.removeDir(profile);
    expect(existsSync(profile)).toBe(false);
  });

  it("waits and logs", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    await expect(realLauncherDeps.sleep(1)).resolves.toBeUndefined();
    realLauncherDeps.log("ready");
    expect(log).toHaveBeenCalledWith("ready");
  });

  it("probes the debugger: only an OK answer counts", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true })));
    await expect(realLauncherDeps.probe("http://127.0.0.1:9222")).resolves.toBe(true);
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false })));
    await expect(realLauncherDeps.probe("http://127.0.0.1:9222")).resolves.toBe(false);
    vi.stubGlobal("fetch", vi.fn(async () => {
      throw new Error("refused");
    }));
    await expect(realLauncherDeps.probe("http://127.0.0.1:9222")).resolves.toBe(false);
  });

  it("starts Chrome and stop() ends the process", async () => {
    const pidFile = path.join(dir, "pid");
    const script = `require("node:fs").writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); setTimeout(() => {}, 30000)`;
    const chrome = realLauncherDeps.startChrome(process.execPath, ["-e", script]);
    const pid = await vi.waitFor(() => {
      const value = Number(readFileSync(pidFile, "utf8"));
      expect(value).toBeGreaterThan(0);
      return value;
    });
    expect(alive(pid)).toBe(true);
    chrome.stop();
    await vi.waitFor(() => expect(alive(pid)).toBe(false));
  });

  it("reports a Chrome that cannot be started instead of crashing", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    realLauncherDeps.startChrome(path.join(dir, "no-such-chrome"), []);
    await vi.waitFor(() => expect(error).toHaveBeenCalledWith(expect.stringMatching(/^chrome: .*ENOENT/)));
  });

  it("stops waiting on SIGTERM or SIGINT", async () => {
    const handlers = new Map<string, () => void>();
    vi.spyOn(process, "once").mockImplementation((event, handler) => {
      handlers.set(String(event), handler as () => void);
      return process;
    });
    const stopped = realLauncherDeps.waitForStop();
    expect([...handlers.keys()]).toEqual(["SIGTERM", "SIGINT"]);
    handlers.get("SIGTERM")?.();
    await expect(stopped).resolves.toBeUndefined();
  });
});

describe("realLauncherDeps.seedSession", () => {
  const BASE = "http://localhost:3000";
  const state = {
    cookies: [{ name: "__session", value: "v", domain: "localhost", path: "/" }],
    origins: [
      { origin: "https://elsewhere.test", localStorage: [{ name: "foreign", value: "1" }] },
      { origin: BASE, localStorage: [{ name: "bombadil-test-key", value: "1" }] },
    ],
  };
  let stored: Map<string, string>;
  beforeEach(() => {
    stored = new Map();
  });

  function browser(
    landing: string,
    clerkUser: string | null = "user_abc",
    resetFails = false,
  ) {
    // The page functions run in this process: give them a page's localStorage and Clerk.
    vi.stubGlobal("localStorage", {
      setItem: (name: string, value: string) => void stored.set(name, value),
    });
    vi.stubGlobal("Clerk", clerkUser ? { user: { id: clerkUser } } : {});
    const visited: string[] = [];
    let url = "about:blank";
    const page = {
      goto: async (to: string) => {
        visited.push(to);
        url = to.endsWith("/dashboard") ? new URL(landing, BASE).href : to;
      },
      url: () => url,
      evaluate: async (fn: (arg: unknown) => unknown, arg: unknown) => fn(arg),
      waitForURL: async (matches: (u: URL) => boolean) => {
        if (!matches(new URL(url))) throw new Error("navigation timed out");
      },
      waitForFunction: async (fn: () => boolean) => {
        if (!fn()) throw new Error("function timed out");
      },
    };
    const addCookies = vi.fn(async () => undefined);
    const close = vi.fn(async () => undefined);
    const newCDPSession = async (target: unknown) => ({
      send: async (method: string) => {
        if (resetFails) throw new Error("Protocol error: reset refused");
        visited.push(target === page ? method : `${method} on the wrong page`);
      },
    });
    const context = { addCookies, pages: () => [], newPage: async () => page, newCDPSession };
    fake.connectOverCDP.mockResolvedValue({ contexts: () => [context], close });
    return { visited, addCookies, close };
  }
  const seed = () =>
    realLauncherDeps.seedSession({ debuggerUrl: "http://127.0.0.1:9222", state, baseUrl: BASE });

  it("restores cookies and the app's own localStorage only, and reports organisation and user", async () => {
    const b = browser("/k17abc/dashboard");
    await expect(seed()).resolves.toEqual({ orgId: "k17abc", clerkUserId: "user_abc" });
    expect(b.addCookies).toHaveBeenCalledWith(state.cookies);
    expect([...stored]).toEqual([["bombadil-test-key", "1"]]);
    // The history is cleared last, so `back` cannot return to /api/health.
    expect(b.visited).toEqual([
      `${BASE}/api/health`, `${BASE}/dashboard`, "Page.resetNavigationHistory",
    ]);
    expect(b.close).toHaveBeenCalledTimes(1);
  });

  it("disconnects when the dashboard lands on sign-in or Clerk has no user", async () => {
    const signedOut = browser("/sign-in");
    await expect(seed()).rejects.toThrow("navigation timed out");
    expect(signedOut.close).toHaveBeenCalledTimes(1);
    const noUser = browser("/k17abc/dashboard", null);
    await expect(seed()).rejects.toThrow("function timed out");
    expect(noUser.close).toHaveBeenCalledTimes(1);
  });

  it("fails, and disconnects, when the history cannot be reset", async () => {
    const b = browser("/k17abc/dashboard", "user_abc", true);
    await expect(seed()).rejects.toThrow("reset refused");
    expect(b.close).toHaveBeenCalledTimes(1);
  });

  it("disconnects when Chrome has no default context", async () => {
    const close = vi.fn(async () => undefined);
    fake.connectOverCDP.mockResolvedValue({ contexts: () => [], close });
    await expect(seed()).rejects.toThrow("no default browser context");
    expect(close).toHaveBeenCalledTimes(1);
  });
});
