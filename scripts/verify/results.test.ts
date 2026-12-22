import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { planVerify } from "./plan.mjs";
import { cellTitle, recordFrom, syncWatch } from "./results.mjs";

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

function report(statuses: { viewport: string; status: string; runs?: number }[], errors: unknown[] = []) {
  const specs = statuses.map(({ viewport, status, runs = 1 }) => ({
    title: cellTitle(cell(viewport)),
    file: "verify.spec.ts",
    tests: [{ projectName: "verify", status, results: Array.from({ length: runs }, () => ({})) }],
  }));
  return { errors, suites: [{ suites: [{ specs }] }] };
}

const read = (reports: unknown[]) =>
  recordFrom({ cells, reports, head: "h", mapDigest: "m" }).cells.map(({ viewport, status, attempts }) => ({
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
      expect(cell.route.replace("[orgId]", "org")).toMatch(/^\/org\/[a-z/-]+$/);
    }
  });
});
