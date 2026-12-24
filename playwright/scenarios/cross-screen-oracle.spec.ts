import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { FACTS, allAgree, fingerprint, judgeAll, type Reading } from "../../scripts/intelligence/crossScreenOracle";
import { resolveOrgId } from "../utils";
import { attest, convexDeploymentOf, servedDeployments } from "./formExplorer/attestedPreview";

/**
 * The cross-screen consistency oracle (SCRUM-617, SCRUM-760 gate G6). It READS
 * only: it opens screens, reads the figure each shows for one fact and lets the
 * fixed rules in scripts/intelligence/crossScreenOracle decide whether they
 * agree. It never types, clicks anything that mutates, or consults a model.
 *
 * Opt-in (CROSS_SCREEN_ORACLE=1) and attested-preview only, like the form
 * explorer. Once opted in, a screen it cannot read is a FAILURE, not a skip
 * (SCRUM-760 R4): a wrong selector must fail loudly, not pass quietly.
 *
 * Readers are structural, never keyed on label text, so the same run covers EN
 * and AR. A reader returns null (UNREADABLE) unless it observed a loaded and
 * settled screen: a screen can render 0 while its query is still loading, so
 * "0" is only trusted after the value held steady.
 *
 * Bound to the markup of the redesigned notifications page (SCRUM-1207). Not yet exercised against a
 * signed-in preview from this branch.
 */

const num = (text: string | null | undefined): number | null => {
  const m = /\d[\d,]*/.exec((text ?? "").replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))));
  return m ? Number(m[0].replace(/,/g, "")) : null;
};

const SETTLE_READS = 3;
const SETTLE_GAP_MS = 1_000;
const SETTLE_DEADLINE_MS = 30_000;

/** The reader's value once it has been identical SETTLE_READS times in a row; null if it never settles. */
async function settled<T>(read: () => Promise<T | null>): Promise<T | null> {
  const deadline = Date.now() + SETTLE_DEADLINE_MS;
  let last: string | undefined;
  let streak = 0;
  let value: T | null = null;
  while (Date.now() < deadline) {
    value = await read().catch(() => null);
    const key = value === null ? undefined : JSON.stringify(value);
    streak = key !== undefined && key === last ? streak + 1 : key === undefined ? 0 : 1;
    last = key;
    if (streak >= SETTLE_READS) return value;
    await new Promise((r) => setTimeout(r, SETTLE_GAP_MS));
  }
  return null;
}

async function open(page: Page, orgId: string, route: string) {
  await page.goto(`/${orgId}${route}`);
  await page.waitForLoadState("networkidle").catch(() => undefined);
}

const text = (l: Locator) => l.textContent({ timeout: 2_000 }).catch(() => null);

/**
 * Bell badge and Notifications rows are read from the same page load, so both
 * come from one settled snapshot. The bell shows no badge at zero and none while
 * it loads, so it says which of the two it is (`data-bell`).
 */
async function readNotifications(page: Page, orgId: string): Promise<Reading[]> {
  await open(page, orgId, "/notifications");
  // The page says how far its list has loaded, and of each row whether it was read (NotificationsFeed.tsx).
  const feed = page.locator("[data-notices]");
  const rows = feed.locator("[data-notice]");
  const loaded = page.locator('[data-notices="CanLoadMore"], [data-notices="Exhausted"]');
  const isLoaded = () => loaded.waitFor({ state: "visible", timeout: 15_000 }).then(() => true, () => false);
  let feedLoaded = await isLoaded();
  // Only the newest 50 rows are compared, so load until 50 are present or no more pages arrive.
  for (let i = 0; feedLoaded && i < 20; i++) {
    const before = await rows.count();
    if (before >= 50 || (await feed.getAttribute("data-notices")) === "Exhausted") break;
    await feed.locator("> button").click();
    await expect.poll(() => rows.count(), { timeout: 10_000 }).toBeGreaterThan(before).catch(() => undefined);
    feedLoaded = await isLoaded();
  }
  const snapshot = feedLoaded
    ? await settled(async () => {
        const inbox = await feed.evaluate((el) => {
          const found = [...el.querySelectorAll("[data-notice]")].map((row) => ({
            unread: row.getAttribute("data-notice") === "unread",
            at: Date.parse(row.querySelector("time")?.dateTime ?? ""),
          }));
          // Self-check: the page says how many notices it lists, so no marked rows is zero only when it lists none.
          // Fewer than 50 rows is only an answer when the list is complete, and every row has its time.
          // Anything else means this no longer describes the screen: UNREADABLE, not zero.
          if (el.getAttribute("data-notices-listed") !== String(found.length)) return null;
          if (found.length < 50 && el.getAttribute("data-notices") !== "Exhausted") return null;
          if (found.some((row) => Number.isNaN(row.at))) return null;
          // The page puts what needs this person first; the bell counts in the newest 50 (convex/notifications.ts list).
          return { unread: found.sort((a, b) => b.at - a.at).slice(0, 50).filter((row) => row.unread).length };
        });
        if (inbox === null) return null;
        const bellButton = page.locator("button:has(svg.lucide-bell)");
        if ((await bellButton.count()) !== 1) return null;
        // While it loads, the bell shows no badge, as it does at zero.
        if ((await bellButton.getAttribute("data-bell")) !== "loaded") return null;
        // The button holds an icon and the badge, so its whole text is the badge whatever element draws it.
        const label = await text(bellButton);
        const bell = label === null ? null : label.trim() === "" ? 0 : num(label);
        return bell === null ? null : { bell, unread: inbox.unread };
      })
    : null;
  return [
    { surface: "nav.bellBadge", value: snapshot ? snapshot.bell : null },
    { surface: "notifications.unreadRows", value: snapshot ? snapshot.unread : null },
  ];
}

test.describe("Cross-screen consistency oracle (read-only)", () => {
  test.use({ actionTimeout: 15_000, navigationTimeout: 45_000 });

  test("the same fact shown on several screens agrees", async ({ page, baseURL }, testInfo) => {
    test.skip(process.env.CROSS_SCREEN_ORACLE !== "1", "Opt-in: set CROSS_SCREEN_ORACLE=1 (attested disposable preview only).");

    const sockets: string[] = [];
    page.on("websocket", (ws) => sockets.push(ws.url()));
    const attestation = await attest(page, baseURL, sockets);
    // Opted in but refused: a run that cannot happen is a failure, never a skip (R4).
    expect(attestation.refusal, attestation.refusal ?? "").toBeUndefined();
    const orgId = await resolveOrgId(page);
    expect(orgId, "the app must open the attested QA organization").toBe(attestation.orgId);
    const expected = convexDeploymentOf(process.env.NEXT_PUBLIC_CONVEX_URL);
    expect(servedDeployments(sockets).filter((d) => d !== expected)).toEqual([]);

    const verdicts = judgeAll(await readNotifications(page, orgId!));

    mkdirSync(testInfo.outputDir, { recursive: true });
    writeFileSync(
      testInfo.outputPath("cross-screen-observations.json"),
      JSON.stringify(
        verdicts.map((v) => ({
          fact: v.fact,
          fingerprint: fingerprint(v),
          surfaces: FACTS.find((f) => f.id === v.fact)?.surfaces.map((s) => `${s.route}#${s.id}`) ?? [],
          verdict: v,
        })),
        null,
        2,
      ),
    );
    expect(allAgree(verdicts), JSON.stringify(verdicts.filter((v) => v.result !== "AGREE"), null, 2)).toBe(true);
  });
});
