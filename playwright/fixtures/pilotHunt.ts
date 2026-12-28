import type { BrowserContext, Page } from "@playwright/test";

/** G8 web hunt scope. These are entry points, never evidence of execution. */
export const PILOT_HUNT_LOCALES = ["en", "ar"] as const;
export const PILOT_HUNT_VIEWPORTS = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "phone", width: 320, height: 812 },
] as const;
export const PILOT_EXPLORER_ROUTES = ["deals", "sales", "accounting"] as const;

/** Each is an accounting page (`/accounting/<part>`, or the front page) and the tab inside it, not just the shell. */
export const PILOT_ACCOUNTING_VIEWS = [
  { part: "", tabs: [] },
  { part: "finance-dues", tabs: [] },
  { part: "dues", tabs: [] },
  { part: "cheques", tabs: ["cheques"] },
  { part: "payment-links", tabs: ["paymentLinks"] },
  { part: "drawer", tabs: [] },
  { part: "payments", tabs: ["payments"] },
  { part: "collection-reports", tabs: ["reports"] },
  { part: "collection-requests", tabs: ["approvals"] },
  { part: "cash", tabs: [] },
  { part: "match", tabs: [] },
  { part: "journal", tabs: [] },
  { part: "manual", tabs: [] },
  { part: "close", tabs: [] },
  { part: "statements", tabs: ["trialBalance"] },
  { part: "statements", tabs: ["incomeStatement"] },
  { part: "statements", tabs: ["balanceSheet"] },
  { part: "statements", tabs: ["vatReturn"] },
  { part: "assets", tabs: [] },
  { part: "prepaid", tabs: [] },
  { part: "partners", tabs: [] },
  { part: "setup", tabs: [] },
] as const;

export function pilotExplorerStarts() {
  return PILOT_HUNT_LOCALES.flatMap(locale => PILOT_HUNT_VIEWPORTS.flatMap(viewport =>
    PILOT_EXPLORER_ROUTES.map(route => ({ locale, viewport, route }))));
}

/**
 * Runs one locale/viewport cell on its own page from the caller's (already
 * authenticated) context, with exactly one locale init script installed.
 *
 * Playwright documents that the evaluation order of multiple init scripts on a
 * page is not defined (Page.addInitScript), so calling addInitScript once per
 * cell on a shared page makes the locale under test non-deterministic: every
 * earlier locale's script still runs on each navigation. A fresh page per cell
 * from BrowserContext.newPage shares the context's cookies and storage state
 * but carries no earlier scripts, routes or listeners. The page is closed when
 * the cell ends, so nothing leaks into the next cell.
 */
export async function withLocalePage<T>(
  context: BrowserContext,
  locale: (typeof PILOT_HUNT_LOCALES)[number],
  viewport: { width: number; height: number },
  run: (page: Page) => Promise<T>,
  onPageError?: (message: string) => void,
): Promise<T> {
  const page = await context.newPage();
  try {
    if (onPageError) page.on("pageerror", error => onPageError(error.message));
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.addInitScript(language => localStorage.setItem("autoflow-locale", language), locale);
    return await run(page);
  } finally {
    await page.close();
  }
}

/**
 * What an accounting page paints and no other does, as a CSS selector so that a unit test can look for it in the
 * rendered page too (components/accounting/accountingRoutes.test.tsx).
 */
export const PILOT_ACCOUNTING_PAGE = (part: string) => (part ? `[data-accounting-page="${part}"]` : "#accounting-status");

/** Tag that routes the G8 role-audit journeys to their own Playwright project. */
export const PILOT_G8_ROLE_TAG = "@pilot-g8";
export const PILOT_G8_ROLE_PROJECT = "pilot-g8-role-hunt";

export type PilotExplorerStart = ReturnType<typeof pilotExplorerStarts>[number];

/**
 * Title of the one explorer test for a start. The spec writes these titles as
 * literals (the scenario-record validator binds a record to exactly one active,
 * non-parameterized test title), and scripts/pilotG8Coverage.test.ts pins the
 * spec's titles to this list.
 */
export function pilotExplorerTitle(start: PilotExplorerStart): string {
  return `pilot explorer ${start.route} ${start.locale} ${start.viewport.name}`;
}

/**
 * Seed for one pilot start: FNV-1a (32-bit) of the base seed and the start's
 * title. Reproducible from the recorded base seed, distinct per start, and not
 * a neighbour of another start's seed (xorshift32 streams from adjacent seeds
 * are correlated in their first outputs).
 */
export function pilotExplorerSeed(baseSeed: number, start: PilotExplorerStart): number {
  let hash = 0x811c9dc5;
  for (const character of `${baseSeed}:${pilotExplorerTitle(start)}`) {
    hash ^= character.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) || 1;
}
