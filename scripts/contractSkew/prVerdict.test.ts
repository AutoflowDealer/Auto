import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { writeBaselineDirectory } from "./baselineTestSupport.mjs";
import { prVerdict } from "./prVerdict.mjs";

// SCRUM-1234: what a pull request or merge group may merge, given the monitor's comparison of its client and the
// same comparison of its base.

const fixture: { messages: string[] } = JSON.parse(
  readFileSync(path.join(__dirname, "__fixtures__", "prVerdict-main-ae8a8d0b2.json"), "utf8")
);
const reportOf = (drift: string[], causes: Record<string, unknown> = {}, coverageReasons: unknown[] = []) => ({
  coverageReasons,
  causes: { provenBreaks: 0, standingDefects: 0, unscannedClientFiles: 0, coverageIncomplete: [], evidenceDrift: drift, ...causes },
});
const unrelated = ["components/Unrelated.tsx"];
const run = (exitCode: number, report: unknown, changedFiles: string[], baseReport: unknown = null, baseExitCode = Number.NaN) =>
  prVerdict({ exitCode, report, changedFiles, baseReport, baseExitCode });
/** The run with a usable base report that lists `base`. */
const against = (base: string[], drift: string[], exitCode = 10, causes: Record<string, unknown> = {}) =>
  run(exitCode, reportOf(drift, causes), unrelated, reportOf(base), base.length ? 10 : 0);
const [first, second] = fixture.messages;

describe("drift is the change's when its base does not report it", () => {
  test("the drift that reached main fails when the base has none, naming each message", () => {
    const result = against([], fixture.messages);
    expect(result.status).toBe("FAIL");
    // guardrail-4-fixture: the ten drift entries of one recorded run, not a growing set
    expect(fixture.messages).toHaveLength(10);
    for (const message of fixture.messages) expect(result.failures.filter((f) => f.includes(message))).toHaveLength(1);
    expect(result.failures.join("\n")).toContain("BASELINE-IDENTITY.md");
    expect(result.failures.join("\n")).toContain("relocateBaseline.mjs");
  });
  test("drift that the base also reports is a warning, never a pass", () => {
    const result = against(fixture.messages, fixture.messages);
    expect(result).toMatchObject({ status: "WARNING", failures: [] });
    // guardrail-4-fixture: the ten drift entries of one recorded run, not a growing set
    expect(result.warnings).toHaveLength(10);
  });
  test("the same message twice in the change and once in its base fails once", () => {
    const result = against([first], [first, first]);
    expect(result.status).toBe("FAIL");
    expect(result.failures.filter((f) => f.includes(first))).toHaveLength(1);
    expect(result.warnings.filter((w) => w.includes(first))).toHaveLength(1);
  });
  test("a message that only the base has does not offset another one", () => {
    expect(against([second], [first]).status).toBe("FAIL");
  });
  test.each([7, 5])("exit %i does not hide it", (code) => {
    expect(against([], [first], code, { provenBreaks: 1 }).status).toBe("FAIL");
  });
  test.each([
    ["no base report", null, 10],
    ["no base exit code", reportOf([first]), Number.NaN],
    ["base exit 1", reportOf([first]), 1],
    ["base exit 2", reportOf([first]), 2],
    ["base exit 3", reportOf([first]), 3],
    ["an unknown base exit code", reportOf([first]), 4],
    ["a base report without causes", {}, 10],
    ["a base drift list that is not text", { causes: { evidenceDrift: [1] } }, 10],
  ])("%s fails and says the drift could not be attributed", (_name, base, code) => {
    const result = run(10, reportOf([first]), unrelated, base, code);
    expect(result.status).toBe("FAIL");
    expect(result.failures.join("\n")).toContain("could not be attributed");
  });
  test.each([7, 5])("exit %i alone needs no base report and is a warning", (code) => {
    expect(run(code, reportOf([], { provenBreaks: 1 }), unrelated)).toMatchObject({ status: "WARNING", failures: [] });
  });
});

describe("exit codes and refusals", () => {
  test("a clean run passes without a base report", () => {
    expect(run(0, reportOf([]), unrelated)).toEqual({ status: "PASS", failures: [], warnings: [] });
  });
  test("no live spec, or a withdrawn verdict, is a warning that never says PASS", () => {
    const result = run(3, null, unrelated);
    expect(result).toMatchObject({ status: "WARNING", failures: [] });
    expect(result.warnings.join("\n")).toContain("nothing was checked");
    expect(result.warnings.join("\n")).not.toContain("PASS");
  });
  // A deploy that starts during the comparisons takes away a pass, and never a failure.
  const withdrawn = (exitCode: number, report: unknown, baseExitCode = Number.NaN, baseReport: unknown = null) =>
    prVerdict({ exitCode, report, changedFiles: unrelated, baseExitCode, baseReport, withdrawn: true });
  const uncovered = (...kinds: string[]) =>
    reportOf([], { coverageIncomplete: ["a call was not accounted for"] }, kinds.map((kind) => ({ kind, calls: [{ file: unrelated[0], line: 1 }] })));
  test.each([
    ["a clean comparison", withdrawn(0, reportOf([]))],
    ["drift that the base has too", withdrawn(10, reportOf([first]), 10, reportOf([first]))],
    ["a proven break", withdrawn(7, reportOf([], { provenBreaks: 1 }))],
  ])("a deploy during the run leaves %s a warning, never a pass", (_name, result) => {
    expect(result).toMatchObject({ status: "WARNING", failures: [] });
    expect(result.warnings[0]).toContain("A deploy started");
  });
  test.each([
    // An entry that this change lets expire is drift that no deploy explains.
    ["drift that the change causes", withdrawn(10, reportOf([first]), 0, reportOf([])), first],
    ["a call in an edited file that the deployed spec leaves unchecked", withdrawn(9, uncovered("deployed-validator-gap")), "COVERAGE INCOMPLETE"],
    ["drift with a failed base comparison", withdrawn(10, reportOf([first]), 1), "could not be attributed"],
    ["drift with an unreadable base report", withdrawn(10, reportOf([first]), 10), "could not be attributed"],
    ["drift with a withdrawn base", withdrawn(10, reportOf([first]), 3, reportOf([first])), "could not be attributed"],
    ["exit 10 without listed drift", withdrawn(10, reportOf([])), "lists none"],
    ["an unreadable report", withdrawn(10, null, 0, reportOf([])), "missing or unreadable"],
    ["a tooling failure", withdrawn(1, null), "exit 1"],
    ["a usage error", withdrawn(2, null), "exit 2"],
    ["a killed comparator", withdrawn(137, null), "does not know"],
    ["a client file that no surface scans", withdrawn(6, reportOf([])), "COVERAGE GAP"],
    ["an unscanned client file behind a proven break", withdrawn(7, reportOf([], { provenBreaks: 1, unscannedClientFiles: 1 })), "COVERAGE GAP"],
    ["an unresolved call", withdrawn(9, uncovered("unresolved-call-sites")), "a call was not accounted for"],
    ["a census gap next to a gap in the deployed spec", withdrawn(9, uncovered("deployed-validator-gap", "census-gaps")), "a call was not accounted for"],
  ])("a deploy during the run does not hide %s", (_name, result, message) => {
    expect(result.status).toBe("FAIL");
    expect(result.failures.join("\n")).toContain(message);
    expect(result.warnings[0]).toContain("A deploy started");
  });
  test.each([1, 2, 4, 6, 8, 9, 11, Number.NaN])("exit %s fails", (code) => {
    expect(run(code, reportOf([]), unrelated).status).toBe("FAIL");
  });
  test.each([
    ["a coverage gap", { unscannedClientFiles: 1 }],
    ["incomplete coverage", { coverageIncomplete: ["a call was not accounted for"] }],
  ])("%s behind exit 7 fails", (_name, causes) => {
    expect(run(7, reportOf([], { provenBreaks: 1, ...causes }), unrelated).status).toBe("FAIL");
  });
  test.each([
    ["no report", null],
    ["no causes", {}],
  ])("%s fails", (_name, report) => {
    expect(run(10, report, unrelated, reportOf([]), 0).status).toBe("FAIL");
  });
  test("exit 10 with no drift in the report fails", () => {
    expect(run(10, reportOf([]), unrelated).status).toBe("FAIL");
  });
  test.each([0, 3])("an empty changed-file list fails, exit %i", (code) => {
    expect(run(code, reportOf([]), []).status).toBe("FAIL");
  });
});

describe("incomplete coverage: what only the deployed backend causes", () => {
  const call = { file: "components/Edited.tsx", line: 12, identifier: "vehicles.js:update" };
  const gap = { kind: "deployed-validator-gap", calls: [call] };
  const incomplete = (reasons: unknown[], exitCode: number, changedFiles: string[]) => {
    const causes = { coverageIncomplete: ["a message"], provenBreaks: exitCode === 7 ? 1 : 0 };
    return run(exitCode, reportOf([], causes, reasons), changedFiles);
  };

  describe.each([9, 7])("exit %i", (code) => {
    test.each([gap, { ...gap, kind: "unclassifiable" }])("$kind in a file the change does not edit is a warning", (reason) => {
      const result = incomplete([reason], code, unrelated);
      expect(result).toMatchObject({ status: "WARNING", failures: [] });
      expect(result.warnings.join("\n")).toContain("a message");
    });
    test.each([gap, { ...gap, kind: "unclassifiable" }])("$kind in a file the change edits fails, naming the call", (reason) => {
      const result = incomplete([reason], code, [call.file]);
      expect(result.status).toBe("FAIL");
      expect(result.failures.join("\n")).toContain(`${call.file}:${call.line} ${call.identifier}`);
    });
    test("a gap next to a reason from the checked-out code fails", () => {
      expect(incomplete([gap, { kind: "census-gaps" }], code, unrelated).status).toBe("FAIL");
    });
  });

  test.each(["no-call-sites", "unresolved-call-sites", "census-gaps", "census-orphans", "blind-surfaces", "validator-gap", "a-new-reason"])(
    "%s fails, whatever the change edits",
    (kind) => {
      expect(incomplete([{ kind, calls: [call] }], 9, unrelated).status).toBe("FAIL");
    }
  );
  test.each([
    ["no reasons", []],
    ["no calls", [{ kind: "deployed-validator-gap" }]],
    ["an empty call list", [{ kind: "deployed-validator-gap", calls: [] }]],
    ["a call without a file", [{ kind: "deployed-validator-gap", calls: [{ line: 1 }] }]],
  ])("%s fails", (_name, reasons) => {
    expect(incomplete(reasons, 9, unrelated).status).toBe("FAIL");
  });
});

// The two changes a review seat got past the file-name rule, run through the real comparator.
describe("real comparisons of a change and its base", { timeout: 240_000 }, () => {
  const cli = path.join(__dirname, "cli.mjs");
  const cacheRoot = path.resolve("node_modules/.cache/skew-pr-verdict");
  const call = [
    'import { useMutation } from "convex/react";',
    'import type { Payload } from "./types";',
    "declare const api: { vehicles: { update: unknown } };",
    "export const go = (v: Payload) => {",
    "  const update = useMutation(api.vehicles.update);",
    "  return update({ orgId: v });",
    "};",
    "",
  ].join("\n");
  const orgId = { fieldType: { type: "string" }, optional: false };
  const update = { identifier: "vehicles.js:update", functionType: "Mutation", visibility: { kind: "public" }, args: { type: "object", value: { orgId } } };
  const compilerOptions = { target: "ES2022", module: "ESNext", moduleResolution: "Bundler", strict: true, noEmit: true, skipLibCheck: true };

  type Options = { client?: string; current?: unknown[]; deployed?: unknown };
  const compare = (payload: string, entries: Record<string, unknown>[], options: Options = {}) => {
    mkdirSync(cacheRoot, { recursive: true });
    const dir = mkdtempSync(path.join(cacheRoot, "p-"));
    mkdirSync(path.join(dir, "app"));
    writeFileSync(path.join(dir, "tsconfig.json"), JSON.stringify({ compilerOptions }));
    writeFileSync(path.join(dir, "spec.json"), JSON.stringify({ url: "https://x.convex.cloud", functions: [options.deployed ?? update] }));
    writeFileSync(path.join(dir, "app", "types.ts"), `export type Payload = ${payload};\n`);
    writeFileSync(path.join(dir, "app", "uses-convex.tsx"), options.client ?? call);
    writeBaselineDirectory(path.join(dir, "baseline"), entries);
    const args = [cli, "--mode", "production", "--spec", "spec.json", "--baseline", "baseline", "--json", "report.json"];
    if (options.current) {
      writeFileSync(path.join(dir, "current.json"), JSON.stringify({ url: "https://x.convex.cloud", functions: options.current }));
      args.push("--current", "current.json");
    }
    const r = spawnSync(process.execPath, args, { cwd: dir, encoding: "utf8", timeout: 200_000 });
    return { code: r.status ?? -1, report: JSON.parse(readFileSync(path.join(dir, "report.json"), "utf8")) };
  };
  const judge = (base: ReturnType<typeof compare>, head: ReturnType<typeof compare>, changedFiles: string[]) =>
    run(head.code, head.report, changedFiles, base.report, base.code);

  test("an edit of only a shared type file that unproves a call elsewhere fails", () => {
    const base = compare("string", []);
    const head = compare("unknown", []);
    expect([base.code, head.code]).toEqual([0, 10]);
    const result = judge(base, head, ["app/types.ts"]);
    expect(result.status).toBe("FAIL");
    expect(result.failures.join("\n")).toContain("new unproven path with no baseline entry");
  });
  test("a changed cause under an unchanged call identity fails", () => {
    const [found] = compare("unknown", []).report.unproven;
    const reviewed = { ...found, rationale: "reviewed in test", issue: "SCRUM-1234", expires: "2999-12-31" };
    const base = compare("unknown", [reviewed]);
    const head = compare("unknown", [{ ...reviewed, cause: "another cause" }]);
    expect([base.code, head.code]).toEqual([0, 10]);
    const result = judge(base, head, ["baseline/app+uses-convex.tsx.json"]);
    expect(result.status).toBe("FAIL");
    expect(result.failures.join("\n")).toContain("contract changed under a baselined path");
  });

  const review = (unproven: Record<string, unknown>) => ({ ...unproven, rationale: "reviewed in test", issue: "SCRUM-1234", expires: "2999-12-31" });
  const reviewedUnknown = () => review(compare("unknown", []).report.unproven[0]);

  test("a client edit that turns a baselined argument into `any` fails", () => {
    // A plain string where the backend wants an id is unproven, so it can be reviewed into the baseline.
    const id = { fieldType: { type: "id", tableName: "orgs" }, optional: false };
    const deployed = { ...update, args: { type: "object", value: { orgId: id } } };
    const reviewed = review(compare("string", [], { deployed }).report.unproven[0]);
    const base = compare("string", [reviewed], { deployed });
    const head = compare("any", [reviewed], { deployed });
    expect([base.code, head.code]).toEqual([0, 10]);
    const result = judge(base, head, ["app/types.ts"]);
    expect(result.status).toBe("FAIL");
    expect(result.failures.join("\n")).toContain("contract changed under a baselined path");
  });
  test("a drifted call that the change unproves for another reason fails", () => {
    // The base already differs from the review, so only the cause in the message tells the two trees apart.
    const id = { fieldType: { type: "id", tableName: "orgs" }, optional: false };
    const deployed = { ...update, args: { type: "object", value: { orgId: id } } };
    const reviewed = { ...review(compare("string", [], { deployed }).report.unproven[0]), cause: "an older cause" };
    const [base, head] = ["string", "any"].map((payload) => compare(payload, [reviewed], { deployed }));
    expect([base.code, head.code]).toEqual([10, 10]);
    expect(judge(base, head, ["app/types.ts"]).status).toBe("FAIL");
    expect(judge(base, base, unrelated).status).toBe("WARNING");
  });
  // The base already drifts at the same call. Only what the message says about the review and the finding tells the
  // change's drift from it.
  const orgsId = { ...update, args: { type: "object", value: { orgId: { fieldType: { type: "id", tableName: "orgs" }, optional: false } } } };
  const reviewedId = () => review(compare("string", [], { deployed: orgsId }).report.unproven[0]);
  const expiredOn = "2000-01-01";
  type Entry = Record<string, unknown>;
  type Side = [payload: string, entry: ((reviewed: Entry) => Entry) | null];
  test.each<[string, Side, Side]>([
    ["an unproven path without an entry gets another cause", ["string", null], ["any", null]],
    ["a stale entry is corrected to another wrong review", ["string", (e) => ({ ...e, cause: "stale" })], ["string", (e) => ({ ...e, fingerprint: "wrong" })]],
    ["the contract changes under an expired entry", ["string", (e) => ({ ...e, expires: expiredOn })], ["any", (e) => ({ ...e, expires: expiredOn })]],
    ["the review changes under an expired entry", ["string", (e) => ({ ...e, expires: expiredOn })], ["string", (e) => ({ ...e, expires: expiredOn, fingerprint: "wrong" })]],
    ["the contract changes under a wrong multiplicity", ["string", (e) => ({ ...e, multiplicity: 2 })], ["string", (e) => ({ ...e, multiplicity: 2, cause: "stale" })]],
    ["only the reviewed count changes", ["string", (e) => ({ ...e, multiplicity: 2 })], ["string", (e) => ({ ...e, multiplicity: 3 })]],
    [
      "text moves from the reviewed cause to the fingerprint",
      ["string", (e) => ({ ...e, cause: "memo [first", fingerprint: "second" })],
      ["string", (e) => ({ ...e, cause: "memo", fingerprint: "first [second" })],
    ],
  ])("on a call that already drifts: %s", (_name, ...sides) => {
    const reviewed = reviewedId();
    const [base, head] = sides.map(([payload, entry]) => compare(payload, entry ? [entry(reviewed)] : [], { deployed: orgsId }));
    expect([base.code, head.code]).toEqual([10, 10]);
    expect(judge(base, head, ["app/types.ts"]).status).toBe("FAIL");
    expect(judge(base, base, unrelated).status).toBe("WARNING");
  });
  test.each([
    [{ fingerprint: "wrong" }, "contract changed under a baselined path"],
    [{ cause: "wrong" }, "contract changed under a baselined path"],
    [{ expires: "2000-01-01" }, "expired baseline entry"],
  ])("a new shard entry with %o fails", (patch, message) => {
    const head = compare("unknown", [{ ...reviewedUnknown(), ...patch }]);
    const result = judge(compare("string", []), head, unrelated);
    expect(result.status).toBe("FAIL");
    expect(result.failures.join("\n")).toContain(message);
  });
  test("an entry that is expired on the base too is a warning", () => {
    const expired = [{ ...reviewedUnknown(), expires: "2000-01-01" }];
    const result = judge(compare("unknown", expired), compare("unknown", expired), unrelated);
    expect(result.status).toBe("WARNING");
    expect(result.warnings.join("\n")).toContain("expired baseline entry");
  });

  test("a break the current spec cannot classify is in the report's coverage reasons", () => {
    const nope = call.replace("orgId: v", 'orgId: v, nope: "x"');
    const { report } = compare("string", [], { client: nope, current: [{ ...update, args: null }] });
    expect(report.coverageReasons).toContainEqual({
      kind: "unclassifiable",
      calls: [{ file: "app/uses-convex.tsx", line: 6, identifier: "vehicles:update" }],
    });
  });
});

describe("the command", () => {
  // The workflow writes these three names into the workspace.
  const command = (args: string[], files: Record<string, string>) => {
    const dir = mkdtempSync(path.join(tmpdir(), "skew-pr-verdict-"));
    for (const [name, text] of Object.entries(files)) writeFileSync(path.join(dir, name), text);
    return spawnSync(process.execPath, [path.join(__dirname, "prVerdict.mjs"), ...args], { cwd: dir, encoding: "utf8", timeout: 60_000 });
  };
  const changed = "components/Unrelated.tsx\0";
  const head = JSON.stringify(reportOf([first, second]));
  const files = (base: string[]) => ({
    "skew-report.json": head,
    "skew-report-base.json": JSON.stringify(reportOf(base)),
    "changed-files.nul": changed,
  });

  test("caused drift exits 1 with one annotation per message and one line of guidance", () => {
    const r = command(["--exit-code", "10", "--base-exit-code", "0"], files([]));
    expect(r.status).toBe(1);
    expect(r.stdout.match(/^::error::/gm)).toHaveLength(3);
    expect(r.stdout).toContain("BASELINE-IDENTITY.md");
  });
  test("drift that the base has exits 0 with warnings", () => {
    const r = command(["--exit-code", "10", "--base-exit-code", "10"], files([first, second]));
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("::warning::");
    expect(r.stdout).not.toContain("PASS");
  });
  test.each<[string, string[], number]>([
    ["10", [first, second], 0],
    ["0", [], 1],
    ["1", [], 1],
  ])("--withdrawn with base exit %s and base drift %j exits %i", (base, drift, status) => {
    const r = command(["--exit-code", "10", "--base-exit-code", base, "--withdrawn"], files(drift));
    expect(r.status).toBe(status);
    expect(r.stdout).toContain("::warning::A deploy started");
  });
  test.each(["", "10x", "-1"])("a base exit code of %j does not attribute", (code) => {
    expect(command(["--exit-code", "10", "--base-exit-code", code], files([first, second])).status).toBe(1);
  });
  test.each([
    ["10", "not json"],
    ["", head],
  ])("exit code %j with report %j exits 1", (code, report) => {
    expect(command(["--exit-code", code], { "skew-report.json": report, "changed-files.nul": changed }).status).toBe(1);
  });
  test.each([
    [head, 0],
    [JSON.stringify(reportOf([])), 1],
    ["not json", 1],
  ])("--has-drift on report %j exits %i", (report, status) => {
    expect(command(["--has-drift"], { "skew-report.json": report }).status).toBe(status);
  });
});
