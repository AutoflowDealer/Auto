import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { planVerify } from "./plan.mjs";
import { cellFolder, cellTitle, recordFrom, syncSockets, syncWatch } from "./results.mjs";

const cell = (viewport: string) => ({
  feature: "deals-list",
  route: "/[orgId]/deals",
  role: "SALES",
  language: "en",
  viewport,
  size: { width: 1, height: 1 },
  expect: "ready",
});
const cells = [cell("desktop"), cell("phone")];

const LAST: Record<string, string> = { expected: "passed", flaky: "passed", unexpected: "failed" };

type Spoken = { viewport: string; status: string; runs?: number; last?: string };

function report(statuses: Spoken[], errors: unknown[] = []) {
  const specs = statuses.map(({ viewport, status, runs = 1, last = LAST[status] }) => ({
    title: cellTitle(cell(viewport)),
    file: "verify.spec.ts",
    tests: [{ projectName: "verify", status, results: Array.from({ length: runs }, () => ({ status: last })) }],
  }));
  return { errors, suites: [{ suites: [{ specs }] }] };
}

const read = (reports: unknown[], role = "SALES", exit: number | null = 0) =>
  recordFrom({ cells, reports: reports.map((given) => ({ role, report: given, status: exit })), head: "h", mapDigest: "m" }).cells.map(({ viewport, status, attempts }) => ({
    viewport,
    status,
    attempts,
  }));

describe("the record of a browser run", () => {
  test("keeps failed, skipped and retried cells visible", () => {
    expect(read([report([{ viewport: "desktop", status: "unexpected" }, { viewport: "phone", status: "skipped", runs: 0 }])])).toEqual([
      { viewport: "desktop", status: "failed", attempts: 1 },
      { viewport: "phone", status: "skipped", attempts: 1 },
    ]);
    expect(read([report([{ viewport: "desktop", status: "flaky" }, { viewport: "phone", status: "expected", runs: 2 }])])).toEqual([
      { viewport: "desktop", status: "passed", attempts: 2 },
      { viewport: "phone", status: "passed", attempts: 2 },
    ]);
  });

  test("leaves a cell nothing ran out of the record", () => {
    expect(read([report([{ viewport: "desktop", status: "expected" }])])).toEqual([
      { viewport: "desktop", status: "passed", attempts: 1 },
    ]);
    expect(read([])).toEqual([]);
  });

  test("a report with errors of its own vouches for no pass", () => {
    const broken = report(
      [{ viewport: "desktop", status: "expected" }, { viewport: "phone", status: "unexpected" }],
      [{ message: "teardown" }],
    );
    expect(read([broken])).toEqual([{ viewport: "phone", status: "failed", attempts: 1 }]);
  });
});

describe("why a cell failed", () => {
  const why = (last: object) => {
    const spec = { title: cellTitle(cell("desktop")), file: "verify.spec.ts", tests: [{ projectName: "verify", status: "unexpected", results: [last] }] };
    return recordFrom({ cells, reports: [{ role: "SALES", report: { suites: [{ specs: [spec] }] }, status: 1 }], head: "h", mapDigest: "m" }).cells[0].why;
  };
  const failed = { message: "Received string: a name on the page" };

  test("is the innermost named check that failed, never the text of its error", () => {
    const steps = [{ title: "the page opens" }, { title: "the screen is ready", error: failed, steps: [{ title: "loading has ended", error: failed }] }];
    expect(why({ status: "failed", steps })).toBe("loading has ended");
  });

  test("is stated when no named check failed", () => {
    expect(why({ status: "timedOut", steps: [] })).toBe("the cell ran out of time");
    expect(why({ status: "failed", error: failed })).toBe("outside the named checks");
  });
});

describe("what counts as a pass", () => {
  const passing = () => report([{ viewport: "desktop", status: "expected" }]);

  test.each([
    ["no attempt", { viewport: "desktop", status: "expected", runs: 0 }],
    ["an expected failure", { viewport: "desktop", status: "expected", last: "failed" }],
    ["a last attempt that was interrupted", { viewport: "desktop", status: "flaky", runs: 2, last: "interrupted" }],
  ])("is not %s", (_name, spoken) => {
    expect(read([report([spoken])])).toEqual([expect.objectContaining({ status: "failed" })]);
  });

  test("is not a report of another role's invocation", () => {
    expect(read([passing()], "OWNER")).toEqual([]);
  });

  test("is not a report of another route", () => {
    const other = JSON.parse(JSON.stringify(passing()).replace("/[orgId]/deals", "/[orgId]/leads"));
    expect(read([other])).toEqual([]);
  });

  test.each([1, null])("is not vouched for when Playwright ended with %s and reports only passes", (exit) => {
    expect(read([passing()], "SALES", exit)).toEqual([]);
  });

  test("leaves the failures and the retries of a run that ended with an error", () => {
    const mixed = report([{ viewport: "desktop", status: "expected" }, { viewport: "phone", status: "unexpected" }]);
    expect(read([mixed], "SALES", 1).map(({ status }) => status)).toEqual(["passed", "failed"]);
    expect(read([report([{ viewport: "desktop", status: "flaky", runs: 2 }])], "SALES", 1)).toHaveLength(1);
  });

  test("names each cell's folder without a path separator", () => {
    expect(cellFolder(cell("desktop"))).toBe("deals-list-SALES-en-desktop-ready");
  });
});

describe("the sync sockets of one screen", () => {
  const local = "ws://127.0.0.1:3210/api/1.0.0/sync";
  const whole = JSON.stringify({ type: "Transition", modifications: [{ type: "QueryUpdated" }] });
  const part = (partNumber: number) =>
    JSON.stringify({ type: "TransitionChunk", transitionId: "t", partNumber, totalParts: 2, chunk: [whole.slice(0, 10), whole.slice(10)][partNumber] });

  test("counts what each local socket delivered, and ignores other sockets", () => {
    const sockets = syncSockets("127.0.0.1:3210");
    expect(sockets.open("ws://127.0.0.1:3000/_next/webpack-hmr")).toBeNull();
    sockets.open(local)?.frame(whole);
    sockets.open(local)?.frame(JSON.stringify({ type: "FatalError" }));
    expect(sockets.seen()).toMatchObject({ transitions: 1, failures: 1, pending: 0, foreign: 0 });
  });

  test("never joins the parts of two sockets, and reports what is still pending", () => {
    const sockets = syncSockets("127.0.0.1:3210");
    const first = sockets.open(local);
    first?.frame(part(0));
    sockets.open(local)?.frame(part(1));
    expect(sockets.seen()).toMatchObject({ transitions: 0, pending: 2 });
    first?.frame(part(1));
    expect(sockets.seen()).toMatchObject({ transitions: 1, pending: 1 });
  });

  test("counts a sync socket to any other host, and nothing it delivers", () => {
    const sockets = syncSockets("127.0.0.1:3210");
    const other = sockets.open("wss://example.convex.cloud/api/1.0.0/sync");
    other?.frame(whole);
    expect(sockets.seen()).toMatchObject({ transitions: 0, foreign: 1 });
  });
});

describe("the sync watch", () => {
  const transition = (type: string) => JSON.stringify({ type: "Transition", modifications: [{ type }] });

  test("counts refused queries and writes, and that it saw anything at all", () => {
    const watch = syncWatch();
    watch.frame(transition("QueryUpdated"));
    expect(watch.seen).toEqual({ transitions: 1, failures: 0, unreadable: 0, authRetries: 0 });
    watch.frame(transition("QueryFailed"));
    watch.frame(JSON.stringify({ type: "MutationResponse", success: false }));
    watch.frame(JSON.stringify({ type: "AuthError" }));
    watch.frame("not json");
    expect(watch.seen).toEqual({ transitions: 2, failures: 2, unreadable: 1, authRetries: 1 });
  });

  test("reads a transition that arrives in parts, in any order", () => {
    const watch = syncWatch();
    const whole = transition("QueryFailed");
    const part = (partNumber: number, chunk: string) =>
      JSON.stringify({ type: "TransitionChunk", transitionId: "t", partNumber, totalParts: 2, chunk });
    watch.frame(part(1, whole.slice(10)));
    expect(watch.seen.transitions).toBe(0);
    watch.frame(part(0, whole.slice(0, 10)));
    expect(watch.seen).toEqual({ transitions: 1, failures: 1, unreadable: 0, authRetries: 0 });
  });
});

describe("the cells the spec is handed", () => {
  const map = JSON.parse(readFileSync(path.resolve(import.meta.dirname, "../../regression/feature-map.json"), "utf8"));
  const changed = [{ status: "M", path: "convex/schema.ts", oldMode: "100644", newMode: "100644" }];
  // As the spec reads them: from the plan file.
  const planned = JSON.parse(JSON.stringify(planVerify({ changed, map }))).cells;

  test("each has its own title, a size the browser accepts and a route to open", () => {
    expect(planned.length).toBeGreaterThan(0);
    expect(new Set(planned.map(cellTitle)).size).toBe(planned.length);
    for (const cell of planned) {
      expect(cell.size).toEqual({ width: expect.any(Number), height: expect.any(Number) });
      if (cell.feature === "admin-lead-agent-review") {
        expect(cell.route).toBe("/admin/organizations/[orgId]/lead-agent");
        expect(cell.expect).toBe("denied");
      } else {
        expect(cell.route.replace("[orgId]", "org")).toMatch(/^\/org\/[a-z/-]+$/);
      }
    }
  });
});
