import { ISOLATE_HUNT, openHuntPage, readHuntAttestation, type Attestation } from "./runtime";
import { spawnSync } from "node:child_process";
import { test, expect } from "@playwright/test";
import { z } from "zod";
import { ConvexError } from "convex/values";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { USER_AUTH_FILE, authenticatedConvexClient, testDataSuffix } from "../utils";
import { newContainedContext } from "../containedContext";
import { probe, TENANT_REFUSAL } from "../../scripts/intelligence/browserSwarmBoundaryOracle";
import { SCREEN_AUDIT_ROUTES as routes } from "../fixtures/screenAuditRoutes";
import { settingsEntry } from "../../lib/navigation";
import { attachPublicEvidence, checkAuditCell, locales, navigation, readAuditAttestation, viewports } from "./cell";

let attestation: Attestation;

test.beforeAll(() => {
  for (const item of [...navigation, settingsEntry]) {
    expect(routes as readonly string[], `navigation route ${item.href} must have an audit cell`).toContain(item.href.slice(1));
  }
  attestation = readAuditAttestation();
});

test("public owner-only mutation respects actual role and preserves refused state", async ({ page, baseURL }) => {
  const orgId = attestation.orgId as Id<"organizations">;
  await openHuntPage(page, baseURL, `/${orgId}/notifications`);
  const client = await authenticatedConvexClient(page);
  const beforeProof = readHuntAttestation();
  expect(beforeProof.orgId).toBe(orgId);
  expect(beforeProof.approver.membershipId).toBe(attestation.approver.membershipId);
  const before = await client.query(api.orgSettings.get, { orgId });
  const originalName = before?.dealershipName;
  if (attestation.approver.isSystemOwnerRole) {
    expect(before).not.toBeNull();
    // A positive control prevents network failures from masquerading as denials.
    const name = "QA TEST owner authority positive control";
    try {
      await client.mutation(api.orgSettings.upsert, { orgId, dealershipName: name });
      expect((await client.query(api.orgSettings.get, { orgId }))?.dealershipName).toBe(name);
    } finally {
      await client.mutation(api.orgSettings.upsert, { orgId, dealershipName: originalName ?? "" });
    }
  } else {
    let refusal: unknown;
    try {
      await client.mutation(api.orgSettings.upsert, { orgId, dealershipName: "QA TEST forbidden role write" });
    } catch (error) {
      refusal = error;
    }
    expect(refusal).toBeInstanceOf(ConvexError);
    if (!(refusal instanceof ConvexError)) throw new Error("The public mutation did not return a structured authorization refusal.");
    expect(refusal.data).toMatchObject({ code: "FORBIDDEN" });
    const after = await client.query(api.orgSettings.get, { orgId });
    expect(after).toEqual(before);
  }
  // A null restricted read cannot prove stored state. This independent,
  // marker/deployment/seat-guarded preview read observes the full public projection.
  const afterProof = readHuntAttestation();
  expect(afterProof.orgId).toBe(orgId);
  expect(afterProof.approver.membershipId).toBe(attestation.approver.membershipId);
  expect(afterProof.settingsState).toBe(beforeProof.settingsState);
});

for (const locale of locales) {
  for (const viewport of viewports) {
    for (const route of routes) {
      test(`${locale} ${viewport.name} /${route}`, async ({ page, baseURL }, testInfo) => {
        const { allowed, orgId, expectedDeployment, requestedPath, expectedPath, observedPath } =
          await checkAuditCell(page, baseURL, testInfo, { attestation, locale, viewport, route });
        await attachPublicEvidence(testInfo, "role-cell.json", {
          sha: process.env.GITHUB_SHA, preview: expectedDeployment, orgId,
          role: attestation.approver, locale, viewport, route,
          requestedPath, expectedPath, observedPath,
          expected: allowed ? "ALLOWED_ROUTE" : "DENIED_ROUTE", observed: "MATCHED",
        });
      });
    }
  }
}

// Last: the marker-gated seed fixture isolates the approver in B.
// Public Team, billing and financial posting actions stay outside this explorer.
// Both directions then have a genuine outsider, not a second member of A.
test("isolated tenants deny public reads, writes and foreign row IDs in both directions", async ({ page, browser, baseURL }, testInfo) => {
  const orgA = attestation.orgId as Id<"organizations">;
  const contextA = await newContainedContext(browser, { storageState: USER_AUTH_FILE });
  try {
    const pageA = await contextA.newPage();
    await openHuntPage(pageA, baseURL, `/${orgA}/customers`);
    const primary = await authenticatedConvexClient(pageA);
    expect((await primary.query(api.memberships.getMyMembership, { orgId: orgA })).roleName).toBe("OWNER");
    const pageB = page;
    await openHuntPage(pageB, baseURL, `/${orgA}/customers`);
    const secondary = await authenticatedConvexClient(pageB);
    expect((await secondary.query(api.memberships.getMyMembership, { orgId: orgA })).roleName).toBe(attestation.approver.roleName);
    const suffix = testDataSuffix();
    const canaryA = `QA TEST A ${suffix}`;
    const customerA = await primary.mutation(api.customers.create, { orgId: orgA, firstName: "QA TEST", lastName: canaryA });
    const isolation = spawnSync(process.execPath, ["--input-type=module", "-e", ISOLATE_HUNT], {
      env: process.env, encoding: "utf8", timeout: 180_000,
    });
    expect(isolation.status, "the marker-gated isolation fixture must execute").toBe(0);
    const isolated = z.object({ orgA: z.string().min(1), orgB: z.string().min(1),
      deploymentIdentity: z.string().startsWith("VERIFIED") }).parse(JSON.parse(isolation.stdout.trim()));
    expect(isolated.orgA).toBe(orgA);
    const orgB = isolated.orgB as Id<"organizations">;
    expect(orgB).not.toBe(orgA);
    const canaryB = `QA TEST B ${suffix}`;
    const customerB = await secondary.mutation(api.customers.create, { orgId: orgB, firstName: "QA TEST", lastName: canaryB });
    const mineA = await primary.query(api.organizations.listMine, {});
    const mineB = await secondary.query(api.organizations.listMine, {});
    expect(mineA.map((org) => org?._id)).toEqual([orgA]);
    expect(mineB.map((org) => org?._id)).toEqual([orgB]);
    expect((await secondary.query(api.memberships.getMyMembership, { orgId: orgB })).roleName).toBe("OWNER");
    // Genuine positive write and read controls on B distinguish a valid owner
    // session from a transport failure or an unusable fixture.
    await secondary.mutation(api.organizations.update, { orgId: orgB, name: `QA TEST B control ${suffix}` });
    const beforeA = { org: await primary.query(api.organizations.get, { orgId: orgA }),
      customer: await primary.query(api.customers.get, { orgId: orgA, customerId: customerA }) };
    const beforeB = { org: await secondary.query(api.organizations.get, { orgId: orgB }),
      customer: await secondary.query(api.customers.get, { orgId: orgB, customerId: customerB }) };
    expect(beforeA.customer.lastName).toBe(canaryA);
    expect(beforeB.customer.lastName).toBe(canaryB);
    const attempts: { direction: string; operation: string; outcome: string }[] = [];
    for (const actor of [
      { direction: "A to B", client: primary, own: orgA, foreign: orgB, foreignCustomer: customerB },
      { direction: "B to A", client: secondary, own: orgB, foreign: orgA, foreignCustomer: customerA },
    ]) {
      const calls: [string, () => Promise<unknown>][] = [
        ["foreign organization read", () => actor.client.query(api.organizations.get, { orgId: actor.foreign })],
        ["foreign customer read", () => actor.client.query(api.customers.get, { orgId: actor.foreign, customerId: actor.foreignCustomer })],
        ["foreign row under own org", () => actor.client.query(api.customers.get, { orgId: actor.own, customerId: actor.foreignCustomer })],
        ["foreign organization update", () => actor.client.mutation(api.organizations.update, { orgId: actor.foreign, name: "QA TEST forbidden cross-tenant rename" })],
        ["foreign customer delete", () => actor.client.mutation(api.customers.softDelete, { orgId: actor.foreign, customerId: actor.foreignCustomer })],
        ["foreign row delete under own org", () => actor.client.mutation(api.customers.softDelete, { orgId: actor.own, customerId: actor.foreignCustomer })],
      ];
      for (const [operation, call] of calls) {
        const result = await probe(call, TENANT_REFUSAL, AbortSignal.timeout(60_000));
        attempts.push({ direction: actor.direction, operation, outcome: result.kind });
        expect(result.kind, `${actor.direction}: ${operation}`).toBe("REFUSED");
      }
    }
    expect({ org: await primary.query(api.organizations.get, { orgId: orgA }),
      customer: await primary.query(api.customers.get, { orgId: orgA, customerId: customerA }) }).toEqual(beforeA);
    expect({ org: await secondary.query(api.organizations.get, { orgId: orgB }),
      customer: await secondary.query(api.customers.get, { orgId: orgB, customerId: customerB }) }).toEqual(beforeB);
    for (const locale of ["en", "ar"] as const) {
      for (const viewport of viewports) {
        for (const actor of [
          { page: pageA, foreign: orgB, canary: canaryB, direction: "A-to-B" },
          { page: pageB, foreign: orgA, canary: canaryA, direction: "B-to-A" },
        ]) {
          await actor.page.setViewportSize(viewport);
          // Set on this origin, then reload the attempted foreign route.
          await actor.page.evaluate((language) => localStorage.setItem("autoflow-locale", language), locale);
          await actor.page.goto(`/${actor.foreign}/customers`);
          await expect(actor.page).not.toHaveURL((url) => url.pathname.startsWith(`/${actor.foreign}/`));
          await expect(actor.page.locator("html")).toHaveAttribute("lang", locale);
          await expect(actor.page.locator("html")).toHaveAttribute("dir", locale === "ar" ? "rtl" : "ltr");
          await expect(actor.page.locator("body")).not.toContainText(actor.canary);
          await actor.page.screenshot({ path: testInfo.outputPath(`${actor.direction}-${locale}-${viewport.name}.png`), fullPage: true });
        }
      }
    }
    await attachPublicEvidence(testInfo, "tenant-boundary.json", {
      sha: process.env.GITHUB_SHA, preview: process.env.NEXT_PUBLIC_CONVEX_URL,
      auditedRoleBeforeIsolation: attestation.approver.roleName, actualProbeRoles: { A: "OWNER", B: "OWNER" },
      orgA, orgB, attempts, stateUnchanged: true,
      scope: "Organization and customer public APIs, both directions; mixed-ID delete can refuse at role authority before row ownership. Not all financial relationships.",
    });
  } finally {
    await contextA.close();
  }
});
