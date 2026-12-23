import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { evaluateBaseline } from "./baseline.mjs";
import { BASELINE_DIRECTORY, shardNameFor } from "./baselineShards.mjs";
import { prVerdict } from "./prVerdict.mjs";

// SCRUM-1234: what a pull request or merge group may merge, given the monitor's comparison of its client.

const fixture: { messages: string[]; changedFiles: string[] } = JSON.parse(
  readFileSync(path.join(__dirname, "__fixtures__", "prVerdict-main-ae8a8d0b2.json"), "utf8")
);
const MESSAGE = /^new unproven path with no baseline entry: (\w+):(\S+) (\S+) (\S+) (\S+) \[(\w+)\]$/;
const unprovenOfRun = fixture.messages.map((message) => {
  const [, surface, file, callSiteId, functionId, contractPath, kind] = MESSAGE.exec(message) ?? [];
  return { surface, file, callSiteId, functionId, contractPath, kind };
});
const loaded = (entries: unknown[]) => ({ ok: true as const, entries });
const state = evaluateBaseline(unprovenOfRun, loaded([]));

const reportOf = (drift: { problems: string[]; details: unknown[] }, causes: Record<string, unknown> = {}, coverageReasons: unknown[] = []) => ({
  coverageReasons,
  baseline: { drift: drift.problems, details: drift.details },
  causes: { provenBreaks: 0, standingDefects: 0, unscannedClientFiles: 0, coverageIncomplete: [], evidenceDrift: drift.problems, ...causes },
});
const none = { problems: [], details: [] };
const unrelated = ["components/Unrelated.tsx"];
const run = (exitCode: number, report: unknown, changedFiles: string[]) => prVerdict({ exitCode, report, changedFiles });

const [first] = unprovenOfRun;
const found = { ...first, cause: "c", fingerprint: "f", multiplicity: 1 };
const entry = { ...found, rationale: "r", issue: "SCRUM-1", expires: "2999-01-01" };
const shard = `${BASELINE_DIRECTORY}/${shardNameFor(first.file)}`;

describe("replay of the drift that reached main", () => {
  test("the structured list keeps the monitor's messages", () => {
    expect(state.problems).toEqual(fixture.messages);
    expect(state.details.map((d) => d.kind)).toEqual(Array(10).fill("new"));
  });
  test("with the files of #1102 and #1111 changed, it fails and names all ten", () => {
    const result = run(10, reportOf(state), fixture.changedFiles);
    expect(result.status).toBe("FAIL");
    // guardrail-4-fixture: the ten drift entries of one recorded run, not a growing set
    expect(result.failures).toHaveLength(10);
    for (const u of unprovenOfRun) {
      const line = result.failures.find((f) => f.includes(`${u.callSiteId} ${u.functionId}, argument ${u.contractPath} `));
      expect(line).toContain(`add its entry to ${BASELINE_DIRECTORY}/${shardNameFor(u.file)}`);
    }
  });
  test("with other files changed, it warns and does not claim a pass", () => {
    const result = run(10, reportOf(state), unrelated);
    expect(result.status).toBe("WARNING");
    expect(result.failures).toEqual([]);
    // guardrail-4-fixture: the ten drift entries of one recorded run, not a growing set
    expect(result.warnings).toHaveLength(10);
  });
});

describe("drift in the change's own files", () => {
  test.each([7, 5])("exit %i does not hide it", (code) => {
    // guardrail-4-fixture: the ten drift entries of one recorded run, not a growing set
    expect(run(code, reportOf(state, { provenBreaks: 1 }), fixture.changedFiles).failures).toHaveLength(10);
  });
  test.each([
    [7, { provenBreaks: 1 }],
    [5, { standingDefects: 1 }],
  ])("exit %i alone is a warning", (code, causes) => {
    expect(run(code, reportOf(none, causes), unrelated)).toMatchObject({ status: "WARNING", failures: [] });
  });
  test("a shard entry deleted while the client file is unchanged fails", () => {
    const drift = evaluateBaseline([found], loaded([]));
    expect(run(10, reportOf(drift), [shard]).status).toBe("FAIL");
  });
  test("a renamed client file fails on the old entry and on the new path", () => {
    const moved = "components/accounting/Renamed.tsx";
    const drift = evaluateBaseline([{ ...found, file: moved, callSiteId: `${moved}:52:13` }], loaded([entry]));
    // git diff --no-renames lists a rename as the old path removed and the new path added.
    const result = run(10, reportOf(drift), [first.file, moved]);
    expect(result.failures).toHaveLength(2);
    expect(result.failures.join("\n")).toContain("remove its entry");
  });
  test("a changed multiplicity fails", () => {
    const drift = evaluateBaseline([{ ...found, multiplicity: 2 }], loaded([entry]));
    expect(run(10, reportOf(drift), [first.file]).status).toBe("FAIL");
  });
  test.each([
    ["an expired entry", [found], [{ ...entry, expires: "2000-01-01" }]],
    ["a changed contract", [{ ...found, fingerprint: "other" }], [entry]],
  ])("%s is a warning", (_name, unproven, entries) => {
    const drift = evaluateBaseline(unproven, loaded(entries));
    expect(run(10, reportOf(drift), [first.file, shard])).toMatchObject({ status: "WARNING", failures: [] });
  });
  test.each([
    ["a duplicate entry", loaded([entry, entry])],
    ["a malformed entry", loaded([{ ...entry, issue: "" }])],
    ["a baseline the loader refuses", { ok: false as const, problem: "untrusted" }],
  ])("%s fails only when the change touches a shard", (_name, baseline) => {
    const drift = evaluateBaseline([found], baseline);
    expect(run(10, reportOf(drift), [shard]).status).toBe("FAIL");
    expect(run(10, reportOf(drift), unrelated).status).toBe("WARNING");
  });
});

describe("exit codes and refusals", () => {
  test("a clean run passes", () => {
    expect(run(0, reportOf(none), unrelated)).toEqual({ status: "PASS", failures: [], warnings: [] });
  });
  test("no live spec, or a withdrawn verdict, is a warning that never says PASS", () => {
    const result = run(3, null, unrelated);
    expect(result).toMatchObject({ status: "WARNING", failures: [] });
    expect(result.warnings.join("\n")).toContain("nothing was checked");
    expect(result.warnings.join("\n")).not.toContain("PASS");
  });
  test.each([1, 2, 4, 6, 8, 9, 11, Number.NaN])("exit %s fails", (code) => {
    expect(run(code, reportOf(none), unrelated).status).toBe("FAIL");
  });
  test.each([
    ["a coverage gap", { unscannedClientFiles: 1 }],
    ["incomplete coverage", { coverageIncomplete: ["a call was not accounted for"] }],
  ])("%s behind exit 7 fails", (_name, causes) => {
    expect(run(7, reportOf(none, { provenBreaks: 1, ...causes }), unrelated).status).toBe("FAIL");
  });
  test.each([
    ["no report", null],
    ["no causes", {}],
    ["no structured list", { causes: reportOf(state).causes, baseline: {} }],
    ["a list that does not match the messages", reportOf({ problems: state.problems, details: [] })],
  ])("%s fails", (_name, report) => {
    expect(run(10, report, unrelated).status).toBe("FAIL");
  });
  test("exit 10 with no drift in the report fails", () => {
    expect(run(10, reportOf(none), unrelated).status).toBe("FAIL");
  });
  test.each([0, 3])("an empty changed-file list fails, exit %i", (code) => {
    expect(run(code, reportOf(none), []).status).toBe("FAIL");
  });
});

describe("incomplete coverage: what only the deployed backend causes", () => {
  const call = { file: "components/Edited.tsx", line: 12, identifier: "vehicles.js:update" };
  const gap = { kind: "deployed-validator-gap", calls: [call] };
  const incomplete = (reasons: unknown[], exitCode: number, changedFiles: string[]) => {
    const causes = { coverageIncomplete: ["a message"], provenBreaks: exitCode === 7 ? 1 : 0 };
    return run(exitCode, reportOf(none, causes, reasons), changedFiles);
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

describe("the command", () => {
  const command = (exitCode: string, report: string | null, changed: string[]) => {
    const dir = mkdtempSync(path.join(tmpdir(), "skew-pr-verdict-"));
    if (report !== null) writeFileSync(path.join(dir, "report.json"), report);
    writeFileSync(path.join(dir, "changed.nul"), changed.map((f) => `${f}\0`).join(""));
    const args = ["--exit-code", exitCode, "--report", "report.json", "--changed", "changed.nul"];
    return spawnSync(process.execPath, [path.join(__dirname, "prVerdict.mjs"), ...args], { cwd: dir, encoding: "utf8", timeout: 60_000 });
  };

  test("own drift exits 1 with one annotation per call and the fix", () => {
    const r = command("10", JSON.stringify(reportOf(state)), fixture.changedFiles);
    expect(r.status).toBe(1);
    // guardrail-4-fixture: the ten drift entries of one recorded run, not a growing set
    expect(r.stdout.match(/^::error::/gm)).toHaveLength(10);
    expect(r.stdout).toContain("BASELINE-IDENTITY.md");
  });
  test("drift in other files exits 0 with warnings", () => {
    const r = command("10", JSON.stringify(reportOf(state)), unrelated);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("::warning::");
    expect(r.stdout).not.toContain("PASS");
  });
  test.each([
    ["10", "not json"],
    ["", null],
  ])("exit code %j with report %j exits 1", (code, report) => {
    expect(command(code, report, unrelated).status).toBe(1);
  });
});
