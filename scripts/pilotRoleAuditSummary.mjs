// The public summary of one role audit: what may be published from the private captures.
// pilotRoleAuditEvidence.mjs imports from here, never the other way round.
import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { SCREEN_AUDIT_ROUTES } from "../playwright/fixtures/screenAuditRoutes.ts";

import { ROLE_AUDIT_ROLES as ROLES } from "./intelligence/trustedBrowserReplayPolicy.mjs";
export const LOCALES = ["en", "ar"];
export const VIEWPORTS = ["desktop", "phone"];
export const SHA = /^[a-f0-9]{40}$/;
const PROBE_OPERATIONS = new Set(["foreign organization read", "foreign customer read", "foreign row under own org",
  "foreign organization update", "foreign customer delete", "foreign row delete under own org"]);

/** Bounded codes only: raw process errors and DOM text are private evidence. */
export class AuditEvidenceError extends Error {
  /** @param {string} code */
  constructor(code) { super(code); this.name = "AuditEvidenceError"; }
}

/** @param {unknown} value @param {readonly string[]} choices */
export function member(value, choices) { return typeof value === "string" && choices.includes(value); }

/** @param {string} file */
export async function regularFile(file) {
  const stat = await fs.lstat(file);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new AuditEvidenceError("UNSAFE_FILE");
  return stat;
}

const cellSchema = z.object({
  sha: z.string().regex(SHA), route: z.enum(SCREEN_AUDIT_ROUTES), locale: z.enum(["en", "ar"]),
  viewport: z.object({ name: z.enum(["desktop", "phone"]) }),
  role: z.object({ roleName: z.string() }), observed: z.literal("MATCHED"),
  requestedPath: z.string(), expectedPath: z.string(), observedPath: z.string(),
  expected: z.enum(["ALLOWED_ROUTE", "DENIED_ROUTE"]),
});
const isolationSchema = z.object({
  sha: z.string().regex(SHA), auditedRoleBeforeIsolation: z.string(),
  actualProbeRoles: z.object({ A: z.literal("OWNER"), B: z.literal("OWNER") }),
  stateUnchanged: z.literal(true),
  attempts: z.array(z.object({ direction: z.enum(["A to B", "B to A"]), operation: z.string(), outcome: z.literal("REFUSED") })).length(12),
});

// SCRUM-1178: the two seeded deal pages (playwright/role-audit/deal-pages.spec.ts), counted apart from
// the route cells. The kinds are spelled here so no private field can name a cell.
const DEAL_KINDS = /** @type {const} */ (["cash", "financed"]);
const dealCellSchema = cellSchema.omit({ route: true }).extend({ kind: z.enum(DEAL_KINDS) });
const expectedDealCells = DEAL_KINDS.length * LOCALES.length * VIEWPORTS.length;

/** A run that seeds no deals says so; every other run needs all of them.
 * @param {boolean} dealsInRun @param {{ kind: string, locale: string, viewport: string, access: string }[]} dealCells */
export function dealSummary(dealsInRun, dealCells) {
  if (!dealsInRun) return { expectedDealCells: 0, observedDealCells: 0, dealCells: [], dealCellsMeasurement: "NOT_PART_OF_RUN" };
  return { expectedDealCells, observedDealCells: dealCells.length, dealCells,
    dealCellsMeasurement: dealCells.length === expectedDealCells ? "PASS" : "UNAVAILABLE" };
}

/** One measured cell of either kind: the right build and role, the expected address, a real screenshot.
 * @template {z.ZodType<z.infer<typeof dealCellSchema> | z.infer<typeof cellSchema>>} Schema
 * @param {string} file @param {Schema} schema @param {string[]} files @param {string} role @param {string} sha
 * @returns {Promise<z.infer<Schema>>} */
async function readCell(file, schema, files, role, sha) {
  if ((await regularFile(file)).size > 64 * 1024) throw new AuditEvidenceError("INVALID_CELL");
  const parsed = schema.safeParse(JSON.parse(await fs.readFile(file, "utf8")));
  if (!parsed.success) throw new AuditEvidenceError("INVALID_CELL");
  const row = parsed.data;
  if (row.sha !== sha || row.role.roleName !== role || row.expectedPath !== row.observedPath) {
    throw new AuditEvidenceError("INVALID_CELL");
  }
  await assertCapturePng(path.join(path.dirname(file), "role-locale-route.png"), files);
  return row;
}

/** @param {string} image @param {string[]} files */
async function assertCapturePng(image, files) {
  if (!files.includes(image) || (await regularFile(image)).size < 8) throw new AuditEvidenceError("MISSING_IMAGE");
  const handle = await fs.open(image, "r");
  const signature = Buffer.alloc(8);
  try { await handle.read(signature, 0, 8, 0); } finally { await handle.close(); }
  if (!signature.equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) throw new AuditEvidenceError("INVALID_IMAGE");
}

/** Project only fixed labels and measured booleans, never spread a private row.
 * @param {string[]} files @param {string} role @param {string} sha @param {{ dealsInRun?: boolean }} [run]
 */
export async function publicAuditSummary(files, role, sha, { dealsInRun = true } = {}) {
  if (!member(role, ROLES) || !SHA.test(sha)) throw new AuditEvidenceError("INVALID_CONTEXT");
  const seen = new Set();
  /** @type {{ route: string, locale: string, viewport: string, destinationMatched: true, access: string }[]} */
  const cells = [];
  for (const file of files.filter((candidate) => path.basename(candidate) === "role-cell.json")) {
    const row = await readCell(file, cellSchema, files, role, sha);
    const identity = `${row.route}:${row.locale}:${row.viewport.name}`;
    if (seen.has(identity)) throw new AuditEvidenceError("INVALID_CELL");
    seen.add(identity);
    cells.push({ route: row.route, locale: row.locale, viewport: row.viewport.name, destinationMatched: true, access: row.expected });
  }
  /** @type {{ kind: string, locale: string, viewport: string, access: string }[]} */
  const dealCells = [];
  for (const file of files.filter((candidate) => path.basename(candidate) === "deal-cell.json")) {
    const row = await readCell(file, dealCellSchema, files, role, sha);
    const identity = `deal:${row.kind}:${row.locale}:${row.viewport.name}`;
    if (seen.has(identity)) throw new AuditEvidenceError("INVALID_CELL");
    seen.add(identity);
    dealCells.push({ kind: row.kind, locale: row.locale, viewport: row.viewport.name, access: row.expected });
  }
  const isolationFiles = files.filter((file) => path.basename(file) === "tenant-boundary.json");
  if (isolationFiles.length > 1) throw new AuditEvidenceError("INVALID_ISOLATION");
  let isolationVerified = false;
  if (isolationFiles.length === 1) {
    const file = isolationFiles[0];
    if ((await regularFile(file)).size > 64 * 1024) throw new AuditEvidenceError("INVALID_ISOLATION");
    const parsed = isolationSchema.safeParse(JSON.parse(await fs.readFile(file, "utf8")));
    if (!parsed.success || parsed.data.sha !== sha || parsed.data.auditedRoleBeforeIsolation !== role) throw new AuditEvidenceError("INVALID_ISOLATION");
    const identities = new Set(parsed.data.attempts.map((attempt) => `${attempt.direction}:${attempt.operation}`));
    if (identities.size !== 12 || parsed.data.attempts.some((attempt) => !PROBE_OPERATIONS.has(attempt.operation))) throw new AuditEvidenceError("INVALID_ISOLATION");
    for (const direction of ["A-to-B", "B-to-A"]) for (const locale of LOCALES) for (const viewport of VIEWPORTS) {
      const image = path.join(path.dirname(file), `${direction}-${locale}-${viewport}.png`);
      await assertCapturePng(image, files);
    }
    isolationVerified = true;
  }
  return { schemaVersion: 1, sha, role, expectedCells: SCREEN_AUDIT_ROUTES.length * LOCALES.length * VIEWPORTS.length,
    observedCells: cells.length, cellsComplete: isolationVerified && cells.length === SCREEN_AUDIT_ROUTES.length * LOCALES.length * VIEWPORTS.length,
    cells, ...dealSummary(dealsInRun, dealCells), isolationVerified, isolationScope: "ORGANIZATION_AND_CUSTOMER_RELATIONS_ONLY",
    visualReview: "UNAVAILABLE_UNTIL_LOCAL_DECRYPT_AND_INSPECTION" };
}
