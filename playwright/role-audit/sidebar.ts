import { expect, type Locator, type Page } from "@playwright/test";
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
  if (item.pagePermission && !seat.permissions.includes(item.pagePermission)) return false;
  if (item.anyPermission) return item.anyPermission.some((permission) => seat.permissions.includes(permission));
  return !item.permission || seat.permissions.includes(item.permission);
}

/** The app's own pages these links open, sorted. Resolved, so an absolute link counts like a relative one. */
function pagesOf(links: Locator): Promise<string[]> {
  return links.evaluateAll((anchors) =>
    anchors
      .map((anchor) => new URL((anchor as HTMLAnchorElement).href, location.href))
      .filter((url) => url.origin === location.origin)
      .map((url) => url.pathname.replace(/(.)\/+$/, "$1"))
      .sort(),
  );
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
  const forbiddenPages = new Set(forbidden.map((href) => `/${seat.orgId}${href}`));
  // Counts links that are in the page but not shown, wherever in the side bar they are.
  const requireNoForbiddenLink = async (when: string) => {
    await expect.poll(
      async () => (await pagesOf(page.locator(`:is(nav, ${PLAN_CARD}) a[href]`))).filter((path) => forbiddenPages.has(path)),
      { message: `links that must not be in the side bar ${when}` },
    ).toEqual([]);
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
  if (settingsBehindRow) {
    await expect(settingsRow.locator("visible=true").first()).toBeVisible();
    // On every screen, because the row stands in for the links there. Asked for as a document, with the
    // member's session. Redirects are not followed: this request does not use the browser's egress proxy.
    const url = new URL(`/${seat.orgId}/settings`, page.url()).href;
    const headers = { accept: "text/html", "sec-fetch-dest": "document" };
    await expect.poll(
      async () => (await page.context().request.get(url, { headers, maxRedirects: 0 })).status(),
      { message: "the Settings row must open a page that exists", timeout: 15_000 },
    ).toBe(200);
  }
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
      // Wait until the page has drawn itself, or "no links" is read from an unfinished page.
      await expect(tab.locator("body")).toHaveText(/\S/, { useInnerText: true, timeout: 15_000 });
      await expect(tab.locator('.animate-spin, .animate-pulse, [aria-busy="true"]')).toHaveCount(0, { timeout: 15_000 });
      const settingsLinks = (await pagesOf(tab.locator("a[href]"))).filter((to) => to === path || to.startsWith(`${path}/`));
      expect(settingsLinks, "a missing Settings page shows no settings links").toEqual([]);
      return;
    }
    expect(response!.status()).toBeLessThan(400);

    // Wide on purpose; doorsIn compares the resolved addresses.
    const doors = tab.locator(`main a[href*="${path}/"]`);
    const doorsIn = async (links: Locator) => (await pagesOf(links)).filter((to) => to.startsWith(`${path}/`));
    const denied = tab.getByRole("heading", { name: locale === "ar" ? "الوصول غير مسموح" : "Access Not Allowed", exact: true });
    // Both waits end only once the guard has decided, so "no doors" is never read from a loading page.
    if (seat.isOwner) await requireReadyScreen(tab, 15_000, path);
    else await expect(denied.or(doors).first()).toBeVisible({ timeout: 15_000 });

    const expected = navigation
      .filter((item) => isSettingsPage(item) && mayHave(item, seat))
      .map((item) => `/${seat.orgId}${item.href}`)
      .sort();
    const message = "the Settings page shows exactly the doors this role may open";
    await expect.poll(() => doorsIn(tab.locator("main a[href]")), { message }).toEqual(expected);
    await expect.poll(() => doorsIn(tab.locator("main a[href]:visible")), { message: `${message}, all visible` }).toEqual(expected);
    if (!seat.isOwner) await expect(denied).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    await tab.close();
  }
}
