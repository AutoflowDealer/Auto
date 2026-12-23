// One audit cell: a signed-in screen of the audited role in one locale and viewport.
// Shared by the route matrix (roles.spec.ts) and the seeded deal pages (deal-pages.spec.ts).
import { writeFile } from "node:fs/promises";
import { expect, type Page, type TestInfo } from "@playwright/test";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { mainNavigation, settingsEntry, settingsNavigation } from "../../lib/navigation";
import { authenticatedConvexClient } from "../utils";
import { openHuntPage, readHuntAttestation, type Attestation } from "./runtime";
import { dismissAuditNavigation, requireReadyScreen } from "./readiness";
import { checkSettingsPage, checkSideBar } from "./sidebar";
import { SCREEN_AUDIT_ROUTES as routes, ROLE_ROUTE_GUARDS as routePermissions, ROLE_ROUTE_ANY_GUARDS as routeAnyPermissions, auditDestination, isOwnerOnlyAuditRoute } from "../fixtures/screenAuditRoutes";
import { servedDeployments } from "../scenarios/formExplorer/attestedPreview";

export const navigation = [...mainNavigation, ...settingsNavigation];
export { settingsEntry };
export const locales = ["en", "ar"] as const;
export const viewports = [
  { name: "desktop", width: 1440, height: 900 }, { name: "phone", width: 375, height: 812 },
];

export async function attachPublicEvidence(testInfo: TestInfo, name: "role-cell.json" | "deal-cell.json" | "tenant-boundary.json", evidence: unknown) {
  const body = JSON.stringify(evidence, null, 2);
  await writeFile(testInfo.outputPath(name), body, "utf8");
  await testInfo.attach(name, { contentType: "application/json", body });
}

export function readAuditAttestation(): Attestation {
  const attestation = readHuntAttestation();
  expect(attestation.primary.roleName).toBe("OWNER");
  expect(attestation.approver.roleName).toBe(process.env.HUNT_AUDIT_ROLE);
  return attestation;
}

interface AuditCell {
  attestation: Attestation;
  locale: (typeof locales)[number];
  viewport: (typeof viewports)[number];
  /** Its guards decide whether the role may see the screen. */
  route: (typeof routes)[number];
  /** A page under that route with its own address, and the visible fact that proves its record loaded. */
  record?: { path: string; loaded: (page: Page) => Promise<void> };
}

/** Opens the screen, checks it and takes the screenshot. Returns what the public evidence names. */
export async function checkAuditCell(page: Page, baseURL: string | undefined, testInfo: TestInfo,
  { attestation, locale, viewport, route, record }: AuditCell) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize(viewport);
  await page.addInitScript((language) => localStorage.setItem("autoflow-locale", language), locale);
  const orgId = attestation.orgId as Id<"organizations">;
  const requestedPath = record?.path ?? `/${orgId}/${route}`;
  const { sockets, expectedDeployment } = await openHuntPage(page, baseURL, requestedPath);
  const html = page.locator("html");
  await expect(html).toHaveAttribute("lang", locale);
  await expect(html).toHaveAttribute("dir", locale === "ar" ? "rtl" : "ltr");
  await expect(page.getByRole("banner")).toBeVisible();
  const client = await authenticatedConvexClient(page);
  const membership = await client.query(api.memberships.getMyMembership, { orgId });
  expect(membership._id).toBe(attestation.approver.membershipId);
  expect(membership.roleId).toBe(attestation.approver.roleId);
  expect(membership.roleName).toBe(attestation.approver.roleName);
  expect([...membership.permissions].sort()).toEqual([...attestation.approver.permissions].sort());
  const destination = auditDestination(route, membership.roleName);
  const expectedPath = record?.path ?? `/${orgId}/${destination}`;
  const allowed = isOwnerOnlyAuditRoute(destination) ? attestation.approver.isSystemOwnerRole
    : (routePermissions[destination] ?? []).every((permission) => membership.permissions.includes(permission)) &&
      (routeAnyPermissions[destination] === undefined || routeAnyPermissions[destination].some((permission) => membership.permissions.includes(permission)));
  const denied = page.getByRole("heading", { name: locale === "ar" ? "الوصول غير مسموح" : "Access Not Allowed", exact: true });
  if (allowed) {
    await expect(page).toHaveURL((url) => url.pathname === expectedPath);
    await expect(page.locator("main")).toBeVisible();
    await record?.loaded(page);
    await requireReadyScreen(page, 15_000, expectedPath);
    await expect(denied).toHaveCount(0);
    await expect(page.locator("main")).toBeVisible();
  } else {
    await expect(denied).toBeVisible();
  }
  // Readiness above excludes known visible loading states for allowed pages.
  await expect(page.locator("main")).not.toHaveText(/^\s*$/);
  expect(await page.locator("main").innerText()).not.toMatch(/\bNaN\b|\bundefined\b|\[object Object\]|Something went wrong|Application error|حدث خطأ ما/);
  // SCRUM-890: Notifications is reached from the header bell, so every role must still get its link there.
  const bell = page.getByRole("button", { name: locale === "ar" ? "الإشعارات" : "Notifications", exact: true });
  await bell.click();
  await expect(page.locator(`a[href="/${orgId}/notifications"]:visible`).first()).toBeVisible();
  await bell.click();
  if (viewport.name === "phone") {
    await page.getByRole("button", { name: locale === "ar" ? "تبديل قائمة التنقل" : "Toggle navigation menu", exact: true }).click();
  }
  const seat = { orgId, isOwner: attestation.approver.isSystemOwnerRole, permissions: membership.permissions };
  const settingsBehindRow = await checkSideBar(page, navigation, seat);
  if (viewport.name === "phone") await dismissAuditNavigation(page);
  // Once per role, language and size.
  if (route === "settings") await checkSettingsPage(page, navigation, seat, { locale, settingsBehindRow, sockets });
  expect(servedDeployments(sockets)).toContain(expectedDeployment);
  expect(servedDeployments(sockets).filter((deployment) => deployment !== expectedDeployment)).toEqual([]);
  expect(errors).toEqual([]);
  await page.screenshot({ path: testInfo.outputPath("role-locale-route.png"), fullPage: true });
  const observedPath = new URL(page.url()).pathname;
  expect(observedPath).toBe(expectedPath);
  return { allowed, orgId, expectedDeployment, requestedPath, expectedPath, observedPath };
}
