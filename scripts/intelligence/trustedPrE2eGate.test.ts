// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { github, identity, load, publishInput, forgedRun, success, swarm } from "../../test-utils/trustedPrE2eGateHub";
const report = () => ({
  errors: [],
  stats: { expected: 2, unexpected: 0, skipped: 0, flaky: 0 },
  suites: [
    {
      specs: [0, 1].map((n) => ({
        id: String(n),
        file: "expenses.spec.ts",
        tests: [
          {
            projectName: "chromium",
            expectedStatus: "passed",
            status: "expected",
            results: [{ status: "passed" }],
          },
        ],
      })),
    },
  ],
});

describe("SCRUM-757 trusted PR scope", () => {
  it.each([
    [["README.md", "docs/architecture/gate.md"], false],
    [["components/expenses/Dialog.tsx"], true],
    [["convex/expenses.ts"], true],
    [["playwright/tests/new.spec.ts"], true],
    [[".github/workflows/playwright.yml"], true],
    [["docs/example.mdx"], true],
    [[], true],
  ])(
    "classifies %j without trusting candidate scope flags",
    async (files, inScope) => {
      expect(
        (await load()).planPrE2e(files, ["playwright/tests/expenses.spec.ts"])
          .inScope,
      ).toBe(inScope);
    },
  );

  it("records trusted definitions and candidate modifications, including deleted and renamed specs", async () => {
    const plan = (await load()).planPrE2e(
      [
        "playwright/tests/expenses.spec.ts",
        "playwright/tests/new.spec.ts",
        "playwright/tests/old.spec.ts",
      ],
      [
        "playwright/tests/expenses.spec.ts",
        "playwright/tests/old.spec.ts",
        "playwright/tests/auth.setup.ts",
      ],
    );
    expect(plan.mainDefinitions).toEqual([
      "playwright/tests/auth.setup.ts",
      "playwright/tests/expenses.spec.ts",
      "playwright/tests/old.spec.ts",
    ]);
    expect(plan.changedDefinitions).toEqual([
      "playwright/tests/expenses.spec.ts",
      "playwright/tests/new.spec.ts",
      "playwright/tests/old.spec.ts",
    ]);
  });
});

describe("SCRUM-757 counted execution", () => {
  it("records complete passing counts bound to backend, frontend and controller", async () => {
    expect(
      (await load()).executionEvidence(report(), report(), identity),
    ).toMatchObject({
      ...identity,
      passed: 2,
      total: 2,
      skipped: 0,
      executedDefinitions: ["expenses.spec.ts"],
    });
  });

  it.each([
    "absent",
    "empty",
    "skipped",
    "failed",
    "interrupted",
    "missing-test",
    "wrong-project",
    "count-mismatch",
    "global-error",
    "expected-failure",
  ])("refuses %s execution evidence", async (shape) => {
    const actual = report();
    if (shape === "empty") actual.suites = [];
    if (shape === "skipped")
      actual.suites[0].specs[0].tests[0].results[0].status = "skipped";
    if (shape === "failed")
      actual.suites[0].specs[0].tests[0].status = "unexpected";
    if (shape === "interrupted")
      actual.suites[0].specs[0].tests[0].results[0].status = "interrupted";
    if (shape === "missing-test") actual.suites[0].specs.pop();
    if (shape === "wrong-project")
      actual.suites[0].specs[0].tests[0].projectName = "setup";
    if (shape === "count-mismatch") actual.stats.expected = 3;
    if (shape === "global-error")
      Object.assign(actual, { errors: [{ message: "worker crashed" }] });
    if (shape === "expected-failure")
      actual.suites[0].specs[0].tests[0].expectedStatus = "failed";
    const gate = await load();
    expect(() =>
      gate.executionEvidence(
        shape === "absent" ? undefined : actual,
        report(),
        identity,
      ),
    ).toThrow();
  });
});

describe("SCRUM-757 check publication", () => {
  // SCRUM-760 / PR #704 round 2: no writer-controlled marker can prevent
  // trusted code from revoking a standing SUCCESS, including initialize.
  it.each([
    ["huge run id", "g5-publisher:swarm:9007199254740991:1"],
    ["missing", undefined],
    ["malformed", "not a publisher"],
    ["legitimately older", "g5-publisher:swarm:100:1"],
  ].flatMap(([label, text]) =>
    (["initialize", "begin", "reset", "finish"] as const).map((mode) => ({ label, text, mode })),
  ))("revokes standing success with $label marker during $mode", async ({ text, mode }) => {
    const gate = await load();
      const hub = github();
      // Even the formerly accepted trusted-suite shape cannot prove the last
      // PATCH writer or attempt. The record starts green before the invocation.
      const record = hub.insert({ output: { text } }, swarm(100));
      expect(record.conclusion).toBe("success");
      const result = await gate.publishPrE2eCheck(hub.api, {
        ...publishInput(200), mode,
        verdict: { conclusion: "failure", reason: "current execution failed" },
      });
      expect(result.outcome, mode).toBe("written");
      expect(record.conclusion, mode).toBe("failure");
      expect(hub.writes().length, mode).toBeGreaterThan(0);
      expect(hub.records, mode).toHaveLength(1);
  });

  it.each([
    undefined, "", "g5-publisher:swarm:200", "g5-publisher:swarm:200:0",
    "g5-publisher:swarm:9007199254740992:1",
    "g5-publisher:swarm:200:9007199254740992",
    "g5-publisher:other:200:1", "g5-publisher:admission:200:1",
    "g5-publisher:swarm:9007199254740991:1",
  ])("revokes before independently publishing current evidence despite marker %j", async (text) => {
    const hub = github();
    const record = hub.insert({ output: { text } }, swarm(100));
    const result = await (await load()).publishPrE2eCheck(hub.api, {
      ...publishInput(200), mode: "finish", verdict: success,
    });
    expect(result.outcome).toBe("written");
    expect(hub.publications.map((body) => body.conclusion)).toEqual(["failure", "success"]);
    expect(record.conclusion).toBe("success");
    expect(hub.records).toHaveLength(1);
  });

  it("updates the same check across actual GitHub suite placement and retries", async () => {
    const hub = github();
    const gate = await load();
    await gate.publishPrE2eCheck(hub.api, { ...publishInput(900), mode: "initialize" });
    const suite = hub.records[0].check_suite?.id;
    await gate.publishPrE2eCheck(hub.api, { ...publishInput(100), mode: "begin" });
    await gate.publishPrE2eCheck(hub.api, { ...publishInput(100), mode: "finish", verdict: success });
    expect(hub.records[0].conclusion).toBe("success");
    await gate.publishPrE2eCheck(hub.api, { ...publishInput(100, 2), mode: "reset" });
    expect(hub.records[0].conclusion).toBe("failure");
    await gate.publishPrE2eCheck(hub.api, {
      ...publishInput(100, 2), mode: "finish",
      verdict: { conclusion: "failure", reason: "retry failed" },
    });
    expect(hub.records).toHaveLength(1);
    expect(hub.records[0].check_suite?.id).toBe(suite);
    expect(hub.records[0].conclusion).toBe("failure");
  });

  it.each([
    { external_id: "g5:42:99999999:1" },
    { external_id: "other:1" },
    { check_suite: undefined },
    { check_suite: { id: 123 } },
  ])("revokes standing success independently of suite or external id %j", async (overrides) => {
    const hub = github();
    const record = hub.insert(overrides, forgedRun);
    await (await load()).publishPrE2eCheck(hub.api, { ...publishInput(100), mode: "begin" });
    expect(record.conclusion).toBe("failure");
    expect(hub.publications.every((body) => body.conclusion === "failure")).toBe(true);
  });

  it("does not depend on suite origin lookup being available", async () => {
    const hub = github();
    hub.insert({}, swarm(100));
    hub.breakRunLookup();
    await (await load()).publishPrE2eCheck(hub.api, { ...publishInput(100), mode: "begin" });
    expect(hub.records[0].conclusion).toBe("failure");
  });

  // SCRUM-1151: re-running a workflow copies its check runs under new ids.
  const written = (record: object) => {
    const { head_sha, external_id, status, conclusion, output } = record as Record<string, unknown>;
    return { head_sha, external_id, status, conclusion, output };
  };

  it("revokes a copy left by a re-run at begin and certifies both again at finish", async () => {
    const hub = github();
    const gate = await load();
    await gate.publishPrE2eCheck(hub.api, { ...publishInput(100), mode: "finish", verdict: success });
    hub.insert({ ...hub.records[0], id: 502 }, swarm(100));

    const begun = await gate.publishPrE2eCheck(hub.api, { ...publishInput(100, 2), mode: "begin" });
    expect(begun.outcome).toBe("written");
    expect(hub.records.map((record) => record.conclusion)).toEqual(["failure", "failure"]);

    const finished = await gate.publishPrE2eCheck(hub.api, {
      ...publishInput(100, 2), mode: "finish", verdict: success,
    });
    expect(finished.outcome).toBe("written");
    expect(hub.records.map((record) => record.conclusion)).toEqual(["success", "success"]);
    expect(written(hub.records[1])).toEqual(written(hub.records[0]));
    expect(hub.records.map((record) => record.external_id)).toEqual(["g5:42:100:2", "g5:42:100:2"]);
    expect(hub.writes().filter((call) => call.startsWith("POST"))).toHaveLength(1);
    expect(hub.records).toHaveLength(2);
  });

  it("leaves no success on any record when finish carries a failure verdict", async () => {
    const hub = github();
    hub.insert({}, swarm(100));
    hub.insert({}, swarm(200));
    const result = await (await load()).publishPrE2eCheck(hub.api, {
      ...publishInput(200), mode: "finish",
      verdict: { conclusion: "failure", reason: "counted suite failed" },
    });
    expect(result.outcome).toBe("written");
    expect(hub.records.map((record) => record.conclusion)).toEqual(["failure", "failure"]);
    expect(written(hub.records[1])).toEqual(written(hub.records[0]));
    expect(hub.publications.every((body) => body.conclusion === "failure")).toBe(true);
    expect(hub.records).toHaveLength(2);
  });

  it("revokes its own head and never writes to a listed record of another head", async () => {
    const hub = github();
    const other = "b".repeat(40);
    hub.insert({}, swarm(100));
    hub.insert({ head_sha: other }, swarm(200));
    await expect((await load()).publishPrE2eCheck(hub.api, {
      ...publishInput(100), mode: "finish", verdict: success,
    })).rejects.toThrow("The gate listing contains a record of another head.");
    expect(hub.records.map((record) => [record.head_sha === other, record.conclusion])).toEqual([
      [false, "failure"], [true, "success"],
    ]);
    expect(hub.writes()).toHaveLength(1);
  });

  it("writes no verdict until every record of the head is revoked", async () => {
    const hub = github();
    hub.insert({}, swarm(100));
    hub.failPatch(hub.insert({}, swarm(200)).id);
    await expect((await load()).publishPrE2eCheck(hub.api, {
      ...publishInput(200), mode: "finish", verdict: success,
    })).rejects.toThrow("GitHub gate request failed.");
    expect(hub.publications.map((body) => body.conclusion)).toEqual(["failure", "failure"]);
  });

  it("revokes before rejecting an invalid trusted attempt", async () => {
    const hub = github();
    hub.insert({}, swarm(100));
    await expect((await load()).publishPrE2eCheck(hub.api, {
      ...publishInput(100), runKey: "invalid", mode: "finish", verdict: success,
    })).rejects.toThrow("Trusted run attempt is unavailable.");
    expect(hub.records[0].conclusion).toBe("failure");
  });

  it("is armed only while no same-app success stands, including forged success", async () => {
    const hub = github();
    const gate = await load();
    expect(await gate.gateIsArmed(hub.api, identity.headSha)).toBe(true);
    hub.insert({}, forgedRun);
    expect(await gate.gateIsArmed(hub.api, identity.headSha)).toBe(false);
    await gate.publishPrE2eCheck(hub.api, { ...publishInput(100), mode: "begin" });
    expect(await gate.gateIsArmed(hub.api, identity.headSha)).toBe(true);
  });

  it("refuses reset without a record and leaves other apps' checks alone", async () => {
    const hub = github();
    const gate = await load();
    await expect(gate.publishPrE2eCheck(hub.api, { ...publishInput(100), mode: "reset" })).rejects.toThrow();
    expect(hub.writes()).toEqual([]);
    const foreign = hub.insert({ app: { slug: "other-app" } }, undefined);
    await gate.publishPrE2eCheck(hub.api, { ...publishInput(100), mode: "begin" });
    expect(foreign.conclusion).toBe("success");
    expect(hub.records).toHaveLength(2);
  });
});
describe("SCRUM-757 PR verdict", () => {
  it("explicitly succeeds for documentation-only PRs with a recorded reason", async () => {
    const gate = await load();
    expect(
      gate.prE2eVerdict({
        plan: gate.planPrE2e(["docs/gate.md"], []),
        fresh: true,
      }),
    ).toMatchObject({
      conclusion: "success",
      reason: expect.stringContaining("documentation"),
    });
  });

  it.each([
    "fork",
    "failed",
    "cancelled",
    "skipped",
    "missing",
    "stale",
    "wrong-sha",
  ])("fails closed for %s in-scope PRs", async (shape) => {
    const gate = await load();
    expect(
      gate.prE2eVerdict({
        plan: gate.planPrE2e(["app/page.tsx"], []),
        ...identity,
        fresh: shape !== "stale",
        sameRepository: shape !== "fork",
        result: ["failed", "cancelled", "skipped"].includes(shape)
          ? shape
          : "success",
        evidence:
          shape === "missing"
            ? undefined
            : {
                ...gate.executionEvidence(report(), report(), identity),
                testedSha:
                  shape === "wrong-sha" ? "d".repeat(40) : identity.testedSha,
              },
      }).conclusion,
    ).toBe("failure");
  });

  it("accepts counted exact-candidate execution", async () => {
    const gate = await load();
    expect(
      gate.prE2eVerdict({
        plan: gate.planPrE2e(["app/page.tsx"], []),
        ...identity,
        fresh: true,
        sameRepository: true,
        result: "success",
        evidence: gate.executionEvidence(report(), report(), identity),
      }).conclusion,
    ).toBe("success");
  });

  it("orders definitions by UTF-16 code unit, never by locale or insertion order (S2871)", async () => {
    const gate = await load();
    const plan = gate.planPrE2e(
      ["playwright/tests/b.spec.ts", "playwright/tests/B.spec.ts", "playwright/tests/a.spec.ts"],
      ["playwright/tests/b.spec.ts", "playwright/tests/B.spec.ts", "playwright/tests/a.spec.ts"],
    );
    expect(plan.mainDefinitions).toEqual([
      "playwright/tests/B.spec.ts",
      "playwright/tests/a.spec.ts",
      "playwright/tests/b.spec.ts",
    ]);
    expect(plan.changedDefinitions).toEqual(plan.mainDefinitions);
  });

  it("has no comparator-less sort() in the judge module (Sonar S2871)", () => {
    const source = readFileSync(
      new URL("./trustedPrE2eGate.mjs", import.meta.url),
      "utf8",
    );
    expect(source).not.toMatch(/\.sort\(\s*\)/);
  });
});
