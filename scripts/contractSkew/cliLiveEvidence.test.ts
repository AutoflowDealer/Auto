// @vitest-environment node
/**
 * SCRUM-1070: `cli.mjs --live-evidence`, imported in process (spawned runs are
 * not measured). `process.exit` is turned into a throw carrying the code.
 */
import type { EventEmitter } from "node:events";
import { afterEach, describe, expect, test, vi } from "vitest";

const EVENTS = ["uncaughtException", "unhandledRejection"] as const;
const argv = process.argv;
// `process` types its listener methods per signal; these two events are plain ones.
const emitter: EventEmitter = process;

async function run(args: string[]) {
  const before = EVENTS.map((event) => emitter.listeners(event));
  const errors: string[] = [];
  vi.resetModules();
  process.argv = ["node", "cli.mjs", ...args];
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation((line) => void errors.push(String(line)));
  vi.spyOn(process, "exit").mockImplementation((code) => {
    throw new Error(`exit ${code}`);
  });
  try {
    await expect(import("./cli.mjs")).rejects.toThrow(args.includes("--spec") ? "exit 2" : "exit 3");
  } finally {
    // The script registers handlers that would otherwise outlive the test.
    EVENTS.forEach((event, i) => {
      for (const listener of emitter.listeners(event)) {
        if (!before[i].includes(listener)) emitter.removeListener(event, listener as () => void);
      }
    });
  }
  return errors.join("\n");
}

describe("cli.mjs --live-evidence", { timeout: 60_000 }, () => {
  afterEach(() => {
    process.argv = argv;
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  test("beside --spec it is a usage error", async () => {
    expect(await run(["--live-evidence", "x.json", "--spec", "y.json"])).toContain("excludes --spec");
  });
  test("unreadable evidence is UNAVAILABLE, with the attempt and commit handed to the reader", async () => {
    vi.stubEnv("DEPLOY_ATTEMPT", "{}");
    const errors = await run(["--live-evidence", "absent.json", "--expect-deployment", "autoflow-selfhosted"]);
    expect(errors).toContain("no readable live-spec evidence");
  });
});
