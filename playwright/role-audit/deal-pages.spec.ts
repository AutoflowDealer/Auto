// SCRUM-1178: the audit opens the two deals scripts/e2eDealSeed.mjs seeded, for every role, locale and viewport.
// The file name matters: with one worker Playwright runs files alphabetically, so these cells run before
// roles.spec.ts, whose last test moves the audited seat to another organisation
// (scripts/pilotRoleAuditWorkflow.test.ts pins the order).
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { z } from "zod";
import { DEAL_KINDS } from "../../scripts/bombadil/signedInRules";
import { parseDeals } from "../../scripts/bombadil/signedInVerdict.mjs";
import { attachPublicEvidence, checkAuditCell, locales, readAuditAttestation, viewports } from "./cell";
import type { Attestation } from "./runtime";

const dealPagesSchema = z.object({ cash: z.string(), financed: z.string() });
let attestation: Attestation;
let deals: z.infer<typeof dealPagesSchema>;

// A missing, broken or foreign seed file throws here, which fails the run. There is no skip path.
test.beforeAll(() => {
  attestation = readAuditAttestation();
  const parsed: unknown = parseDeals(readFileSync(process.env.DEAL_SEED_FILE ?? "", "utf8"), attestation.orgId);
  const pages = dealPagesSchema.safeParse(parsed);
  if (!pages.success) throw new Error(z.object({ error: z.string() }).parse(parsed).error);
  deals = pages.data;
});

/** The explorer's fact for a loaded deal (signedInRules.readDealFacts): its header, not a loader or a not-found page. */
async function dealLoaded(page: Page) {
  await expect(page.getByTestId("deal-header")).toBeVisible();
  await expect(page.getByTestId("deal-financial-overview-loading")).toHaveCount(0);
}

for (const locale of locales) {
  for (const viewport of viewports) {
    for (const kind of DEAL_KINDS) {
      test(`${locale} ${viewport.name} seeded ${kind} deal`, async ({ page, baseURL }, testInfo) => {
        const { allowed, orgId, expectedDeployment, requestedPath, expectedPath, observedPath } =
          await checkAuditCell(page, baseURL, testInfo,
            { attestation, locale, viewport, route: "deals", record: { path: deals[kind], loaded: dealLoaded } });
        await attachPublicEvidence(testInfo, "deal-cell.json", {
          sha: process.env.GITHUB_SHA, preview: expectedDeployment, orgId,
          role: attestation.approver, locale, viewport, kind,
          requestedPath, expectedPath, observedPath,
          expected: allowed ? "ALLOWED_ROUTE" : "DENIED_ROUTE", observed: "MATCHED",
        });
      });
    }
  }
}
