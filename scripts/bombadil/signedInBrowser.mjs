// SCRUM-1177: the long-running browser a signed-in Bombadil run attaches to.
//
// Why raw Chrome plus Playwright over CDP, and not a Playwright-launched
// browser: `bombadil browser test-external` needs a Chromium it can drive over
// a DevTools WebSocket and loads its own instrumentation extension into it. The
// browser the signed-out explorer already uses (google-chrome from PATH) is
// started here with --remote-debugging-port, exactly as the Bombadil help
// shows. A session cannot be handed to it with `--cookie` alone (Clerk keeps
// cookies on its own domain and the app keeps localStorage), so Playwright
// connects over CDP once, loads the SAME storage state the E2E auth setup wrote
// (cookies of every domain plus localStorage), proves the session by opening the
// dashboard, and disconnects. Bombadil then owns the tab.
//
// The storage state is a credential: it is read here and never logged,
// uploaded or copied. This file holds no secret itself.
//
// Library: no top-level side effect. The command line entry is
// ./launchSignedInBrowser.mjs.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { browserEgressLaunchOptions } from "../intelligence/browserEgressLaunch.mjs";
import { hostRefusal } from "./verdict.mjs";

/** @param {string[]} argv */
export function parseLauncherArgs(argv) {
  const opts = {
    state: undefined,
    baseUrl: undefined,
    debuggerPort: undefined,
    readyFile: undefined,
  };
  const flags = {
    "--state": "state",
    "--base-url": "baseUrl",
    "--debugger-port": "debuggerPort",
    "--ready-file": "readyFile",
  };
  for (let i = 0; i < argv.length; i++) {
    const key = flags[argv[i]];
    if (!key) throw new Error(`unknown argument ${argv[i]}`);
    if (i + 1 >= argv.length) throw new Error(`missing value for ${argv[i]}`);
    opts[key] = argv[i + 1];
    i++;
  }
  for (const [flag, key] of Object.entries(flags)) {
    if (!opts[key]) throw new Error(`missing ${flag}`);
  }
  return opts;
}

/** The storage state shape Playwright writes: { cookies: [], origins: [{ origin, localStorage }] }. */
export function parseStorageState(text) {
  let state;
  try {
    state = JSON.parse(text);
  } catch {
    throw new Error("the storage state file is not valid JSON");
  }
  if (!Array.isArray(state?.cookies) || !Array.isArray(state?.origins)) {
    throw new TypeError("the storage state file has no cookies and origins lists");
  }
  if (state.cookies.length === 0) {
    throw new Error("the storage state file holds no cookies: nobody is signed in");
  }
  return state;
}

/** Chrome flags: headless, one fixed debugger port, an empty profile, the egress flags when set. */
export function chromeArgs({ port, profileDir, egress }) {
  return [
    "--headless=new",
    // GitHub's runner is a throwaway VM and Ubuntu 24.04 blocks the sandbox's
    // user namespaces; Playwright's own Chromium launch also passes this.
    "--no-sandbox",
    "--no-first-run",
    "--no-default-browser-check",
    `--user-data-dir=${profileDir}`,
    `--remote-debugging-port=${port}`,
    "--window-size=1024,768",
    ...(egress ? [`--proxy-server=${egress.proxy.server}`, ...egress.args] : []),
    "about:blank",
  ];
}

const ORG_PATH = /^\/([^/]+)\/[^/]+/;

/**
 * The organisation id in a signed-in landing pathname, or undefined for a
 * Clerk page, the bare root or a non-organisation route.
 */
export function orgIdFromLanding(pathname) {
  if (pathname.startsWith("/sign-in") || pathname.startsWith("/sign-up")) {
    return undefined;
  }
  return ORG_PATH.exec(pathname)?.[1];
}

async function waitForDebugger(deps, url) {
  for (let attempt = 0; attempt < 60; attempt++) {
    if (await deps.probe(`${url}/json/version`)) return true;
    await deps.sleep(500);
  }
  return false;
}

/**
 * Starts Chrome, loads the session, proves it, writes the ready file and waits
 * for the stop signal. Resolves with { orgId } after the stop. Throws with a
 * reason that names no credential.
 */
export async function launchSignedInBrowser(input, deps) {
  const { argv, env } = input;
  const opts = parseLauncherArgs(argv);
  const base = new URL(opts.baseUrl);
  // Loopback only: this browser holds a real session.
  const refusal = hostRefusal(base.hostname, undefined);
  if (refusal) throw new Error(refusal);
  const port = Number(opts.debuggerPort);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error(`bad debugger port ${opts.debuggerPort}`);
  }
  if (!deps.exists(opts.state)) {
    throw new Error("the storage state file does not exist");
  }
  const state = parseStorageState(deps.readFile(opts.state));
  const egress = browserEgressLaunchOptions(env);
  const debuggerUrl = `http://127.0.0.1:${port}`;

  const profileDir = deps.makeProfileDir();
  const chrome = deps.startChrome(
    env.BOMBADIL_CHROME ?? "google-chrome",
    chromeArgs({ port, profileDir, egress }),
  );
  try {
    if (!(await waitForDebugger(deps, debuggerUrl))) {
      throw new Error("Chrome did not open its debugger port");
    }
    let session;
    try {
      session = await deps.seedSession({
        debuggerUrl,
        state,
        baseUrl: base.origin,
      });
    } catch {
      // Never forward the raw error: a Playwright call log can carry handshake
      // URLs with __clerk_db_jwt (SCRUM-1177 review F4).
      throw new Error("the signed-in session could not be established");
    }
    const { orgId, clerkUserId } = session;
    deps.writeReady(
      opts.readyFile,
      JSON.stringify({ debuggerUrl, orgId, clerkUserId }),
    );
    deps.log(`signed-in browser ready on ${debuggerUrl}`);
    await deps.waitForStop();
    return { orgId };
  } finally {
    chrome.stop();
    deps.removeDir(profileDir);
  }
}

/** The real side effects; tests pass fakes with the same shape. */
export const realLauncherDeps = {
  exists: (file) => existsSync(file),
  readFile: (file) => readFileSync(file, "utf8"),
  writeReady: (file, text) => writeFileSync(file, text, { mode: 0o600 }),
  makeProfileDir: () => mkdtempSync(path.join(os.tmpdir(), "bombadil-profile-")),
  removeDir: (dir) => rmSync(dir, { recursive: true, force: true }),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  log: (line) => console.log(line),
  probe: async (url) => {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(2000) });
      return res.ok;
    } catch {
      return false;
    }
  },
  startChrome: (bin, args) => {
    const child = spawn(bin, args, { stdio: "ignore" });
    child.on("error", (error) => console.error(`chrome: ${error.message}`));
    return {
      stop: () => {
        child.kill("SIGTERM");
      },
    };
  },
  waitForStop: () =>
    new Promise((resolve) => {
      process.once("SIGTERM", resolve);
      process.once("SIGINT", resolve);
    }),
  /**
   * Connects Playwright over CDP, restores cookies and localStorage into the
   * default context (the one Bombadil's tab lives in), opens the dashboard and
   * returns the organisation id. Disconnects before returning.
   */
  seedSession: async ({ debuggerUrl, state, baseUrl }) => {
    const { chromium } = await import("@playwright/test");
    const browser = await chromium.connectOverCDP(debuggerUrl);
    try {
      const context = browser.contexts()[0];
      if (!context) throw new Error("Chrome has no default browser context");
      await context.addCookies(state.cookies);
      const page = context.pages()[0] ?? (await context.newPage());
      for (const entry of state.origins) {
        // Only the app's own origin: another origin's storage is never opened.
        if (new URL(entry.origin).origin !== baseUrl) continue;
        await page.goto(new URL("/api/health", baseUrl).href);
        await page.evaluate((items) => {
          for (const { name, value } of items) {
            window.localStorage.setItem(name, value);
          }
        }, entry.localStorage ?? []);
      }
      await page.goto(new URL("/dashboard", baseUrl).href);
      await page.waitForURL(
        (url) => orgIdFromLanding(url.pathname) !== undefined,
        { timeout: 60_000 },
      );
      const orgId = orgIdFromLanding(new URL(page.url()).pathname);
      if (!orgId) throw new Error("the session did not reach an organisation");
      // The Clerk user the session belongs to (an identifier, not a credential).
      await page.waitForFunction(() => Boolean(window.Clerk?.user?.id), undefined, {
        timeout: 30_000,
      });
      const clerkUserId = await page.evaluate(() => window.Clerk?.user?.id ?? null);
      // Bombadil takes over this tab, history included: clear it, or `back`
      // returns to /api/health, a JSON page that is not part of the app. A
      // failure throws, so the run does not start.
      const cdp = await context.newCDPSession(page);
      await cdp.send("Page.resetNavigationHistory");
      return { orgId, clerkUserId };
    } finally {
      await browser.close();
    }
  },
};
