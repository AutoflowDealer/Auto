import { expect, type Page } from "@playwright/test";
import { navPlacementOf, type NavItem } from "../../lib/navigation";
import { requireReadyScreen } from "./readiness";

/**
 * SCRUM-1209: what each role may find in the side bar and on the Settings page.
 *
 * The trusted swarm runs main's copy of this file against a pull request's app, so it accepts two
 * side bars: one link per settings page, or one Settings row that opens a page of doors.
 */
export interface AuditSeat {
  orgId: string;
  isOwner: boolean;
  permissions: readonly string[];
}

const PLAN_CARD = '[data-nav-surface="plan-card"]';
const isSettingsPage = (item: NavItem) => item.href.startsWith("/settings/");

function mayHave(item: NavItem, seat: AuditSeat): boolean {
  if (item.ownerOnly) return seat.isOwner;
  if (item.anyPermission) return item.anyPermission.some((permission) => seat.permissions.includes(permission));
  return !item.permission || seat.permissions.includes(item.permission);
}

/** Checks every link of the open side bar. Returns whether the settings pages sit behind one Settings row. */
export async function checkSideBar(page: Page, navigation: readonly NavItem[], seat: AuditSeat): Promise<boolean> {
  const link = (href: string) => `a[href="/${seat.orgId}${href}"]`;
  const inFooter = (item: NavItem) => navPlacementOf(item) === "footer";
  // Billing is the plan card in the sidebar footer (outside the nav landmark).
  const place = (item: NavItem) => (inFooter(item) ? `${PLAN_CARD}:visible` : "nav:visible");
  const listed = (item: NavItem) => isSettingsPage(item) && !inFooter(item);

  const items = navigation.filter((item) => navPlacementOf(item) !== "header"); // the bell is checked by the caller
  const allowed = items.filter((item) => mayHave(item, seat));
  expect(allowed.length, "an audited role has at least one link").toBeGreaterThan(0);

  // Wait until the member's links are in the page. Before that, every "absent" check passes for nothing.
  for (const item of allowed.filter((candidate) => !listed(candidate))) {
    await expect(page.locator(`${place(item)} ${link(item.href)}`), `${item.href} is in the side bar`).not.toHaveCount(0);
  }
  const firstSettingsPage = allowed.find(listed);
  if (firstSettingsPage) {
    await expect(page.locator(`nav:visible :is(${link("/settings")}, ${link(firstSettingsPage.href)})`)).not.toHaveCount(0);
  }
  const settingsRow = page.locator(`nav:visible ${link("/settings")}`);
  const settingsBehindRow = await settingsRow.count() > 0;

  const forbidden = items.filter((item) => !mayHave(item, seat)).map((item) => item.href);
  if (!seat.isOwner) forbidden.push("/settings");
  if (settingsBehindRow) forbidden.push(...allowed.filter(listed).map((item) => item.href));
  // Counts links that are in the page but not shown, wherever in the side bar they are.
  const requireNoForbiddenLink = async (when: string) => {
    for (const href of forbidden) {
      await expect(page.locator(`:is(nav, ${PLAN_CARD}) ${link(href)}`), `${href} must not be in the side bar ${when}`).toHaveCount(0);
    }
  };
  // First as it loads: opening an area can remove other links, such as the shortcut strip.
  await requireNoForbiddenLink("as it first loads");

  // Areas open one at a time: `details`, or a button for the settings links.
  const areas = page.locator("nav details:visible");
  const buttons = page.locator("nav button[aria-expanded]:visible");
  for (let index = 0; index < await areas.count(); index++) {
    const area = areas.nth(index);
    if (await area.getAttribute("open") === null) await area.locator("summary").click();
    await expect(area).toHaveAttribute("open", /.*/);
    await requireNoForbiddenLink(`with area ${index + 1} open`);
  }
  for (let index = 0; index < await buttons.count(); index++) {
    const button = buttons.nth(index);
    if (await button.getAttribute("aria-expanded") === "false") await button.click();
    await expect(button).toHaveAttribute("aria-expanded", "true");
    await requireNoForbiddenLink(`with button ${index + 1} open`);
  }

  for (const item of allowed) {
    if (settingsBehindRow && listed(item)) continue; // checked by checkSettingsPage
    const closedArea = page.locator("nav details:not([open]):visible", { has: page.locator(link(item.href)) });
    const closedButton = page.locator('nav button[aria-expanded="false"]:visible');
    if (await closedArea.count() > 0) await closedArea.first().locator("summary").click();
    else if (item.group === "settings" && await closedButton.count() > 0) await closedButton.first().click();
    await expect(page.locator(`${place(item)} ${link(item.href)}`).locator("visible=true").first(), `${item.href} is shown`).toBeVisible();
  }
  if (settingsBehindRow) await expect(settingsRow.locator("visible=true").first()).toBeVisible();
  return settingsBehindRow;
}

/**
 * For every role, /settings either does not exist or shows exactly the doors that role may open.
 * It opens in its own tab, so the errors of a missing page never reach the audited screen's list.
 */
export async function checkSettingsPage(
  page: Page,
  navigation: readonly NavItem[],
  seat: AuditSeat,
  { locale, settingsBehindRow, sockets }: { locale: "en" | "ar"; settingsBehindRow: boolean; sockets: string[] },
): Promise<void> {
  const tab = await page.context().newPage();
  try {
    const errors: string[] = [];
    tab.on("pageerror", (error) => errors.push(error.message));
    tab.on("websocket", (socket) => sockets.push(socket.url()));
    const size = page.viewportSize();
    if (size) await tab.setViewportSize(size);
    await tab.addInitScript((language) => localStorage.setItem("autoflow-locale", language), locale);
    const path = `/${seat.orgId}/settings`;
    const response = await tab.goto(path);
    expect(response, "navigation must return an actual response").not.toBeNull();
    if (response!.status() === 404) {
      expect(settingsBehindRow, "the Settings row must open a page that exists").toBe(false);
      return;
    }
    expect(response!.status()).toBeLessThan(400);

    const doors = tab.locator(`main a[href^="${path}/"]`);
    const denied = tab.getByRole("heading", { name: locale === "ar" ? "الوصول غير مسموح" : "Access Not Allowed", exact: true });
    // Both waits end only once the guard has decided, so "no doors" is never read from a loading page.
    if (seat.isOwner) await requireReadyScreen(tab, 15_000, path);
    else await expect(denied.or(doors).first()).toBeVisible({ timeout: 15_000 });

    const expected = navigation.filter((item) => isSettingsPage(item) && mayHave(item, seat));
    await expect(doors, "the Settings page shows exactly the doors this role may open").toHaveCount(expected.length);
    for (const item of expected) {
      await expect(tab.locator(`main a[href="/${seat.orgId}${item.href}"]:visible`), `the door to ${item.href}`).toHaveCount(1);
    }
    if (!seat.isOwner) await expect(denied).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    await tab.close();
  }
}
