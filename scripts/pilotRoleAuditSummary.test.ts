import { afterAll, expect, test } from "vitest";
import { mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { SCREEN_AUDIT_ROUTES } from "../playwright/fixtures/screenAuditRoutes";
import { publicAuditSummary } from "./pilotRoleAuditSummary.mjs";
import { controlImage, dealCellKeys, isolationAttempts, sha, writeDealCells } from "./pilotRoleAuditTestFixtures";

const parent = realpathSync(os.tmpdir());
const root = mkdtempSync(path.join(parent, "pilot-summary-synthetic-controls-"));
const image = controlImage();

afterAll(() => {
  const resolved = realpathSync(root);
  if (path.dirname(resolved) !== parent || !path.basename(resolved).startsWith("pilot-summary-synthetic-controls-")) {
    throw new Error("Unsafe synthetic cleanup target");
  }
  rmSync(resolved, { recursive: true, force: true });
});

test("isolation image presence cannot accept non-PNG bytes as a valid image", async () => {
  const directory = path.join(root, "invalid-isolation-image"); mkdirSync(directory);
  const attempts = isolationAttempts();
  const json = path.join(directory, "tenant-boundary.json");
  writeFileSync(json, JSON.stringify({ sha, auditedRoleBeforeIsolation: "OWNER", actualProbeRoles: { A: "OWNER", B: "OWNER" }, stateUnchanged: true, attempts }));
  const files = [json];
  for (const direction of ["A-to-B", "B-to-A"]) for (const locale of ["en", "ar"]) for (const viewport of ["desktop", "phone"]) {
    const file = path.join(directory, `${direction}-${locale}-${viewport}.png`);
    writeFileSync(file, image); files.push(file);
  }
  writeFileSync(files.at(-1)!, "not a PNG image despite its filename");
  await expect(publicAuditSummary(files, "OWNER", sha)).rejects.toThrow("INVALID_IMAGE");
});

test("all eight deal cells are published as fixed labels only, apart from the route cells", async () => {
  const files = writeDealCells(path.join(root, "deal-cells-all"), dealCellKeys, image);
  const summary = await publicAuditSummary(files, "OWNER", sha);
  expect(summary).toMatchObject({ expectedDealCells: 8, observedDealCells: 8, dealCellsMeasurement: "PASS",
    expectedCells: SCREEN_AUDIT_ROUTES.length * 4, observedCells: 0, cells: [] });
  expect(summary.dealCells).toEqual(expect.arrayContaining(dealCellKeys.map(key => ({ ...key, access: "ALLOWED_ROUTE" }))));
  expect(summary.dealCells).toHaveLength(8);
  expect(JSON.stringify(summary)).not.toContain("synthetic-private");
});

test("a missing deal cell is unavailable, never a pass", async () => {
  const files = writeDealCells(path.join(root, "deal-cells-seven"), dealCellKeys.slice(1), image);
  expect(await publicAuditSummary(files, "OWNER", sha))
    .toMatchObject({ expectedDealCells: 8, observedDealCells: 7, dealCellsMeasurement: "UNAVAILABLE" });
  expect(await publicAuditSummary([], "OWNER", sha))
    .toMatchObject({ expectedDealCells: 8, observedDealCells: 0, dealCells: [], dealCellsMeasurement: "UNAVAILABLE" });
});

test("a run with no seeded deals says deal cells are not part of it", async () => {
  expect(await publicAuditSummary([], "OWNER", sha, { dealsInRun: false }))
    .toMatchObject({ expectedDealCells: 0, observedDealCells: 0, dealCells: [], dealCellsMeasurement: "NOT_PART_OF_RUN" });
});

test.each(["duplicate", "wrong role", "wrong address"] as const)("a %s deal cell is refused", async (kind) => {
  const directory = path.join(root, `deal-cells-${kind.replace(" ", "-")}`);
  const files = writeDealCells(directory, dealCellKeys.slice(0, 1), image);
  const original = JSON.parse(readFileSync(files[1]!, "utf8"));
  if (kind === "duplicate") files.push(...writeDealCells(path.join(directory, "again"), dealCellKeys.slice(0, 1), image));
  else writeFileSync(files[1]!, JSON.stringify(kind === "wrong role"
    ? { ...original, role: { roleName: "SALES" } } : { ...original, observedPath: "/elsewhere" }));
  await expect(publicAuditSummary(files, "OWNER", sha)).rejects.toThrow("INVALID_CELL");
});

test("a deal cell without its screenshot is refused", async () => {
  const files = writeDealCells(path.join(root, "deal-cells-no-image"), dealCellKeys.slice(0, 1), image);
  await expect(publicAuditSummary(files.slice(1), "OWNER", sha)).rejects.toThrow("MISSING_IMAGE");
});
