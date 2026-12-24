import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { test, expect, type Page } from "@playwright/test";
import { newContainedContext } from "../containedContext";
import { captureWithDiagnostics } from "./browserCaptureDiagnostics";

/**
 * SCRUM-1068: the finance-company set-off on the deal screen, painted.
 * EN and AR x 375px and 1280px (light), for
 *   - the set-off section in each served state: offered, pending (approver / requester), on the books before and
 *     after the receipt, and nothing (the empty state, which must add no box at all),
 *   - the overview's received figure stating the set-off, its amount isolated in its currency's direction,
 *   - the next step while a set-off request awaits approval: a reason, no cash-payment button (SCRUM-1122),
 *   - its request, approve and cancel dialogs, the approval in flight (loading) and refused by the server (error),
 *   - the receipt dialog after a set-off (D6) and the void-only options menu (D11).
 *
 * Same method as `fc-cheque.visual.spec.ts`: a vitest bridge renders the REAL components with the REAL
 * dictionaries to markup, styled here with the app's compiled `globals.css` inside the dashboard shell's geometry.
 * Limitations, stated: Cairo/Inter faces are not loaded (system fallbacks paint the text), the sidebar and top bar
 * are empty boxes of the production size, the dark theme is not painted, and nothing is interactive beyond what the
 * bridge opened.
 *
 *   npx playwright test -c playwright.visual.config.ts forward-set-off
 */
const ROOT = resolve(__dirname, "../..");
const RUN_STARTED_AT = Date.now();
const RUN_DIR = resolve(
  ROOT,
  "test-results/forward-set-off-visual",
  `run-${new Date(RUN_STARTED_AT).toISOString().replace(/[:.]/g, "-")}-${process.pid}`,
);
const FIXTURES = resolve(RUN_DIR, "fixtures");
const SHOTS = resolve(RUN_DIR, "shots");

const LOCALES = ["en", "ar"] as const;
const VIEWPORTS = [
  { name: "375", width: 375, height: 812 },
  { name: "1280", width: 1280, height: 900 },
] as const;
const SCENARIOS = [
  "offer",
  "pending-approver",
  "pending-requester",
  "on-books",
  "on-books-received",
  "overview",
  "next-step-pending",
  "next-step-pending-requester",
  "none",
  "request-dialog",
  "approve-dialog",
  "approve-submitting",
  "approve-refused",
  "cancel-dialog",
  "receipt-dialog",
  "header",
] as const;
/** Scenarios whose surface is a modal: it, not `main`, is what must fit the viewport. */
const MODALS = new Set<string>([
  "request-dialog", "approve-dialog", "approve-submitting", "approve-refused", "cancel-dialog", "receipt-dialog",
]);
const TOUCH_TARGET_PX = 44;

let css = "";
test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  expect(existsSync(RUN_DIR), `run directory already exists: ${RUN_DIR}`).toBe(false);
  mkdirSync(FIXTURES, { recursive: true });
  mkdirSync(SHOTS, { recursive: true });
  execFileSync(
    process.execPath,
    [
      resolve(ROOT, "node_modules/vitest/vitest.mjs"),
      "run",
      "components/applications/cockpit/ForwardSetOffVisualFixture.test.tsx",
    ],
    {
      cwd: ROOT,
      env: { ...process.env, FORWARD_SET_OFF_VISUAL_FIXTURE: "1", FORWARD_SET_OFF_VISUAL_FIXTURE_DIR: FIXTURES },
      stdio: "inherit",
    },
  );
  for (const locale of LOCALES) {
    for (const scenario of SCENARIOS) {
      const file = resolve(FIXTURES, `set-off-${scenario}-${locale}.html`);
      expect(existsSync(file), `bridge did not write ${file}`).toBe(true);
      expect(statSync(file).mtimeMs).toBeGreaterThanOrEqual(RUN_STARTED_AT - 1_000);
    }
  }
  const here = createRequire(__filename);
  const tailwindEntry = here.resolve("@tailwindcss/postcss");
  const tailwindModule = here(tailwindEntry);
  const tailwind = typeof tailwindModule === "function" ? tailwindModule : tailwindModule.default;
  const postcss = here(createRequire(tailwindEntry).resolve("postcss"));
  const input = resolve(ROOT, "app/globals.css");
  const result = await postcss([tailwind({ base: ROOT })]).process(readFileSync(input, "utf8"), { from: input });
  css = result.css;
  expect(css).toContain("--background");
});

function documentFor(locale: (typeof LOCALES)[number], scenario: string): string {
  const body = readFileSync(resolve(FIXTURES, `set-off-${scenario}-${locale}.html`), "utf8");
  const dir = locale === "ar" ? "rtl" : "ltr";
  return `<!doctype html>
<html dir="${dir}" lang="${locale}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style></head>
<body class="${locale === "ar" ? "font-cairo" : "font-inter"} antialiased">
<div class="flex h-screen w-full overflow-hidden bg-slate-50 dark:bg-zinc-950/40" data-testid="shell">
  <aside class="hidden md:flex flex-col w-64 border-e border-slate-200/50 bg-white shadow-sm shrink-0"></aside>
  <div class="flex flex-col flex-1 w-full overflow-hidden">
    <header class="sticky top-0 z-30 w-full border-b border-slate-200/50 bg-white/95 backdrop-blur shadow-sm shrink-0"><div class="h-14 md:h-16 flex w-full items-center justify-between gap-2 px-3 md:px-6"></div></header>
    <main class="flex-1 overflow-y-auto p-3 sm:p-4 md:p-6 lg:p-8 relative pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:pb-8" data-testid="shell-main">${body}</main>
  </div>
</div>
</body></html>`;
}

async function paint(page: Page, locale: (typeof LOCALES)[number], scenario: string) {
  const file = resolve(RUN_DIR, `page-${scenario}-${locale}.html`);
  writeFileSync(file, documentFor(locale, scenario));
  await page.goto(`file:///${file.replace(/\\/g, "/")}`);
  // The dialog's open animation must have finished before it is judged.
  await page.waitForTimeout(450);
}

for (const scenario of SCENARIOS) {
  for (const locale of LOCALES) {
    for (const viewport of VIEWPORTS) {
      test(`${scenario} · ${locale} · ${viewport.name}px`, async ({ browser }, testInfo) => {
        const context = await newContainedContext(browser, {
          viewport: { width: viewport.width, height: viewport.height },
          colorScheme: "light",
        });
        const page = await context.newPage();
        try {
          await paint(page, locale, scenario);
          expect(await page.evaluate(() => getComputedStyle(document.documentElement).direction)).toBe(
            locale === "ar" ? "rtl" : "ltr",
          );
          if (scenario === "none") {
            // The empty state adds nothing: no strip, no button, no text.
            expect(await page.locator('[data-testid^="deal-set-off-"]').count()).toBe(0);
          } else if (scenario === "overview") {
            await expect(page.getByTestId("overview-financier-set-off")).toBeVisible();
          } else if (!MODALS.has(scenario) && scenario !== "header") {
            await expect(page.locator('[data-testid^="deal-set-off-"]').first()).toBeVisible();
          }
          if (scenario === "on-books-received") {
            await expect(page.getByTestId("set-off-on-books-received")).toBeVisible();
            expect(await page.getByTestId("set-off-on-books-due").count()).toBe(0);
          }
          if (scenario.startsWith("next-step-pending")) {
            // SCRUM-1122: the step says why the cash payment is not offered and draws no button for it; the
            // pending strip, with its own actions, sits above the step as on the real screen.
            await expect(page.getByTestId("deal-next-step")).toBeVisible();
            expect(await page.getByTestId("deal-next-step-action").count()).toBe(0);
            await expect(page.getByTestId("deal-set-off-cancel")).toBeVisible();
            const requester = scenario === "next-step-pending-requester";
            expect(await page.getByTestId("deal-set-off-approve").count()).toBe(requester ? 0 : 1);
            const stripBox = await page.getByTestId("deal-set-off-pending").boundingBox();
            const stepBox = await page.getByTestId("deal-next-step").boundingBox();
            expect(stripBox && stepBox && stripBox.y + stripBox.height <= stepBox.y).toBe(true);
          }
          if (MODALS.has(scenario)) await expect(page.getByRole("dialog")).toBeVisible();
          if (scenario === "approve-refused") await expect(page.getByRole("alert")).toBeVisible();

          // Every amount sits inside one <bdi> and reads figure then currency in that bdi's direction (names,
          // references and reasons keep their own direction on purpose, so only text carrying an amount is judged).
          // The number may be in a nested <bdi> of its own, so the amount is read across the bdi's text nodes.
          const unisolated = await page.evaluate(() => {
            const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
            const scopes = new Set<Element>();
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
              const parent = node.parentElement;
              if (!parent || !/JOD|د\.أ/.test(node.textContent ?? "")) continue;
              scopes.add(parent.closest("bdi") ?? parent);
            }
            const bad: string[] = [];
            let amounts = 0;
            for (const scope of scopes) {
              const chars: { node: Node; offset: number }[] = [];
              const inner = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
              let text = "";
              for (let node = inner.nextNode(); node; node = inner.nextNode()) {
                const value = node.textContent ?? "";
                for (let offset = 0; offset < value.length; offset += 1) chars.push({ node, offset });
                text += value;
              }
              const left = (index: number) => {
                const range = document.createRange();
                range.setStart(chars[index]!.node, chars[index]!.offset);
                range.setEnd(chars[index]!.node, chars[index]!.offset + 1);
                return range.getBoundingClientRect().left;
              };
              const label = text.trim().slice(0, 40);
              for (const match of text.matchAll(/(\d[\d,.]*)\s*(JOD|د\.أ)/g)) {
                amounts += 1;
                if (scope.tagName !== "BDI") {
                  bad.push(`not isolated: ${label}`);
                  continue;
                }
                const direction = getComputedStyle(scope).direction;
                const currency = match[2]!;
                if (currency === "JOD" && direction !== "ltr") bad.push(`JOD not left to right: ${label}`);
                const figureFirst = left(match.index) < left(match.index + match[0].length - currency.length);
                if (figureFirst !== (direction === "ltr")) bad.push(`figure and currency out of order (${direction}): ${label}`);
              }
              // A currency in a bdi with no figure beside it means the amount was split across isolates.
              if (scope.tagName === "BDI" && /\d/.test(scope.parentElement?.textContent ?? "") && !/\d/.test(text)) {
                bad.push(`figure outside its currency's bdi: ${label}`);
              }
            }
            return { bad, amounts };
          });
          expect(unisolated.bad, "an amount is not isolated or reads in the wrong order").toEqual([]);
          // The offer strip names no figure (its dialog does); the header and the empty state carry none.
          if (!["offer", "none", "header"].includes(scenario)) expect(unisolated.amounts).toBeGreaterThan(0);

          // Nothing scrolls sideways: `main` for page surfaces, the viewport for modals.
          const overflow = await page.evaluate(() => {
            const main = document.querySelector<HTMLElement>('[data-testid="shell-main"]')!;
            const vw = document.documentElement.clientWidth;
            const wide = Array.from(document.querySelectorAll<HTMLElement>("body *"))
              .filter((el) => {
                const r = el.getBoundingClientRect();
                return r.width > 0 && (r.right > vw + 1 || r.left < -1) && !el.closest("[data-scrollable]");
              })
              .slice(0, 5)
              .map((el) => `${el.tagName}.${String(el.className).slice(0, 60)}`);
            return { mainScroll: main.scrollWidth - main.clientWidth, docScroll: document.documentElement.scrollWidth - vw, wide };
          });
          expect(overflow.mainScroll, `main scrolls sideways ${JSON.stringify(overflow)}`).toBeLessThanOrEqual(0);
          if (MODALS.has(scenario)) {
            expect(overflow.wide, `modal paints outside the viewport ${JSON.stringify(overflow)}`).toEqual([]);
          }

          // Touch targets (phone only): every visible control the change adds.
          if (viewport.width < 768) {
            const small = await page.evaluate((min) => {
              const scope = document.querySelector('[role="dialog"]') ?? document.querySelector('[data-testid="shell-main"]')!;
              return Array.from(scope.querySelectorAll<HTMLElement>("button, a[href], input, textarea"))
                .filter((el) => el.getBoundingClientRect().width > 0)
                .map((el) => ({
                  name: (el.textContent || el.getAttribute("aria-label") || el.tagName).trim().slice(0, 30),
                  h: Math.round(el.getBoundingClientRect().height),
                  w: Math.round(el.getBoundingClientRect().width),
                }))
                .filter((b) => b.h < min);
            }, TOUCH_TARGET_PX);
            test.info().annotations.push({ type: "small-targets", description: JSON.stringify(small) });
            console.log(`TARGETS ${scenario} ${locale} 375: ${JSON.stringify(small)}`);
          }

          const contentBottom = MODALS.has(scenario)
            ? viewport.height
            : await page.evaluate(() => {
                const main = document.querySelector<HTMLElement>('[data-testid="shell-main"]')!;
                const last = main.lastElementChild as HTMLElement | null;
                return Math.ceil((last?.getBoundingClientRect().bottom ?? 120) + 24);
              });
          await captureWithDiagnostics(page, {
            path: resolve(SHOTS, `${scenario}-${locale}-${viewport.name}.png`),
            clip: { x: 0, y: 0, width: viewport.width, height: Math.min(viewport.height, Math.max(contentBottom, 140)) },
          }, () => testInfo.outputPath("capture-failure.json"));
        } finally {
          await context.close();
        }
      });
    }
  }
}
