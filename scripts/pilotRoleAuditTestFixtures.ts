// Synthetic captures shared by pilotRoleAuditEvidence.test.ts and pilotRoleAuditSummary.test.ts.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export const sha = "1".repeat(40);

// Unit CI needs no browser install. The explicit local visual control supplies
// the real browser canary PNG; both inputs exercise identical archive I/O.
export function controlImage(): Buffer {
  return process.env.PILOT_EVIDENCE_CONTROL_IMAGE ? readFileSync(process.env.PILOT_EVIDENCE_CONTROL_IMAGE)
    : Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aRZkAAAAASUVORK5CYII=", "base64");
}

export function isolationAttempts() {
  return ["A to B", "B to A"].flatMap((direction) => ["foreign organization read", "foreign customer read", "foreign row under own org",
    "foreign organization update", "foreign customer delete", "foreign row delete under own org"].map((operation) => ({ direction, operation, outcome: "REFUSED" })));
}

// SCRUM-1178: the two seeded deals x two locales x two viewports, published apart from the route cells.
export const dealCellKeys = ["cash", "financed"].flatMap(kind => ["en", "ar"].flatMap(locale =>
  ["desktop", "phone"].map(viewport => ({ kind, locale, viewport }))));

export function writeDealCells(directory: string, keys: typeof dealCellKeys, image: Buffer): string[] {
  return keys.flatMap(({ kind, locale, viewport }) => {
    const cell = path.join(directory, `deal-${kind}-${locale}-${viewport}`);
    mkdirSync(cell, { recursive: true });
    const screenshot = path.join(cell, "role-locale-route.png");
    writeFileSync(screenshot, image);
    const json = path.join(cell, "deal-cell.json");
    const dealPath = `/synthetic-private-org/sales/synthetic-private-${kind}/deal`;
    writeFileSync(json, JSON.stringify({ sha, kind, locale, viewport: { name: viewport }, role: { roleName: "OWNER" },
      observed: "MATCHED", expected: "ALLOWED_ROUTE", requestedPath: dealPath, expectedPath: dealPath, observedPath: dealPath }));
    return [screenshot, json];
  });
}
