/** SCRUM-1178: our own console.error labels name the file a console error came from. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { readConsoleLabels } from "./consoleLabels.mjs";
import { classifyConsoleMessage, describeViolations } from "./violationDetail.mjs";

// No labels: nothing here scans the real tree unless a test says so.
const where = { origin: "http://localhost:3000", orgId: "k17abc", labels: [] };
const SECRET = "Ahmad k57abc123 0791234567";

const SOURCES: Record<string, string> = {
  "app/error.tsx": 'console.error("Unhandled Application Error:", error);',
  "app/a.ts": 'console.error("Shared label text", e); console.warn("Only a warning label", e);',
  "components/b.tsx": 'export const b = () => { console.error("Shared label text"); return <div />; };',
  "components/c.ts": 'console.error("Shared label text", 1);',
  "hooks/d.ts": 'console.error("Shared label text", 2);',
  "lib/e.ts": "console.error(`[widget-host:${name}] failed`, error); console.error(`Shared label text and more`);",
  "lib/f.ts": 'console.error("short"); console.error(error); console.error(`${x} is a dynamic start`);',
  "lib/g.test.ts": 'console.error("Label from a test file");',
  "lib/__tests__/h.ts": 'console.error("Label from a test folder");',
  "scripts/i.ts": 'console.error("Label outside the client folders");',
};

let root = "";
beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "console-labels-"));
  for (const [path, source] of Object.entries(SOURCES)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), source);
  }
  mkdirSync(join(root, "app", "sitemap.ts"));
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

const kindOf = (message: string) =>
  classifyConsoleMessage(message, { ...where, labels: readConsoleLabels(root) }).kind;

describe("readConsoleLabels", () => {
  it("takes the static start of each console.error in the client folders, tests excluded", () => {
    expect(readConsoleLabels(root).map((entry) => entry.label).sort()).toEqual([
      "Shared label text",
      "Shared label text and more",
      "Unhandled Application Error:",
      "[widget-host:",
    ]);
  });

  it("asks for the trusted git, and lists every file when there is none", () => {
    const noGit = vi.fn(() => {
      throw new Error("no trusted git");
    });

    expect(readConsoleLabels(root, noGit)).toHaveLength(4);
    expect(noGit).toHaveBeenCalledTimes(1);
  });

  it("gives no labels, and does not throw, when the sources cannot be read", () => {
    const broken = mkdtempSync(join(tmpdir(), "console-labels-broken-"));
    writeFileSync(join(broken, "app"), "a file where a folder should be");
    expect(readConsoleLabels(broken)).toEqual([]);
    rmSync(broken, { recursive: true, force: true });
  });
});

describe("a message that starts with one of our labels", () => {
  it("is named by its file and our label, and nothing else of it", () => {
    const kind = kindOf(`Unhandled Application Error: ${SECRET}`);

    expect(kind).toBe('app app/error.tsx "Unhandled Application Error:"');
    expect(kindOf(`[widget-host:${SECRET}] failed`)).toBe('app lib/e.ts "[widget-host:"');
  });

  it("lists at most three of the files that share the label", () => {
    expect(kindOf("Shared label text boom")).toBe(
      'app app/a.ts, components/b.tsx, components/c.ts "Shared label text"',
    );
  });

  it("takes the longest label", () => {
    expect(kindOf("Shared label text and more")).toBe('app lib/e.ts "Shared label text and more"');
  });

  it("does not take a plain literal that the message only continues", () => {
    expect(kindOf("Shared label textual")).toBe("unclassified");
    expect(kindOf(`${SECRET} Shared label text`)).toBe("unclassified");
  });

  it("groups by the label alone", () => {
    const labels = readConsoleLabels(root);
    const first = classifyConsoleMessage("Unhandled Application Error: network", { ...where, labels });
    const second = classifyConsoleMessage("Unhandled Application Error: null", { ...where, labels });

    expect(first.hash).toBe(second.hash);
  });
});

describe("the labels of this repository", () => {
  // The one test that scans the real tree (every other test passes its labels in).
  // It reads hundreds of files when there is no git, which has taken over 8 s on a
  // loaded machine, so the default 5 s is not enough.
  it("resolve to their files, and come from no test file", { timeout: 60_000 }, () => {
    const labels = readConsoleLabels();
    const files = labels.flatMap((entry) => entry.files);

    expect(files.filter((file) => /\.(?:test|spec)\.|__tests__/.test(file))).toEqual([]);
    for (const [start, file] of [
      ["Audio playback failed", "components/layout/NotificationsBell.tsx"],
      ["[optional-widget:pending-approvals]", "components/layout/OptionalWidgetBoundary.tsx"],
      ["Dashboard error boundary caught error:", "app/(dashboard)/error.tsx"],
      ["Failed to delete image from server", "components/vehicles/VehicleDialog.tsx"],
      ["Error downloading image:", "app/(dashboard)/[orgId]/vehicles/page.tsx"],
      ["Vehicle export failed:", "components/vehicles/VehicleExportButton.tsx"],
    ]) {
      const { kind } = classifyConsoleMessage(`${start} ${SECRET}`, { ...where, labels });
      expect(kind).toContain(`app ${file} "`);
    }
    // Without `labels` the classifier reads them itself, as it does in a run.
    const { kind } = classifyConsoleMessage(`Audio playback failed ${SECRET}`, {
      origin: where.origin,
      orgId: where.orgId,
    });
    expect(kind).toContain('app components/layout/NotificationsBell.tsx "');
  });
});

const trace = (violations: unknown, snapshots: unknown[] = []) =>
  JSON.stringify({
    index: 0,
    metadata: { timestamp: 1, action: null, state: { url: where.origin }, snapshots, violations },
  });

describe("malformed trace data", () => {
  it("drops test ids that are not strings and keeps the rest of the detail", () => {
    const found = describeViolations(
      trace(
        [{ name: "roleRespectsRouteGuards" }],
        [{ name: "deniedFacts", value: { strayTestIds: [null, 7, "payroll-table"] } }],
      ),
      where,
    );

    expect(found.details[0]?.guard?.strayTestIds).toEqual(["payroll-table"]);
  });

  it("says the details are unavailable instead of throwing", () => {
    expect(describeViolations(trace(5), where)).toEqual({
      details: [{ property: "unavailable" }],
      omitted: 0,
    });
  });
});
