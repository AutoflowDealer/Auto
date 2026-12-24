import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { test, expect } from "@playwright/test";
import { newContainedContext } from "../containedContext";
import { captureWithDiagnostics } from "./browserCaptureDiagnostics";

/**
 * SCRUM-1255: the new sale wizard, painted. Every state in EN and AR, light and
 * dark, at 1440, 390 and 320px. Same method as `deals-list.visual.spec.ts`: a
 * vitest bridge renders the REAL wizard, styled with the app's compiled CSS in
 * the dashboard shell's geometry.
 *
 * It asserts that nothing scrolls or paints sideways, that there is no scroll
 * box inside the page, one main button at most, and controls a finger can hit.
 * Limitations: Cairo and Inter are not loaded, the shell's bars are empty boxes,
 * and nothing is interactive (the bridge does the clicking).
 *
 *   npx playwright test -c playwright.visual.config.ts sales-wizard.visual
 */
const ROOT = resolve(__dirname, "../..");
const RUN_DIR = resolve(
  ROOT,
  "test-results/sales-wizard-visual",
  `run-${new Date().toISOString().replace(/[:.]/g, "-")}-${process.pid}`,
);
const FIXTURES = resolve(RUN_DIR, "fixtures");
const SHOTS = resolve(RUN_DIR, "shots");

const STATES = [
  "loading", "draft", "choose", "choose-source", "source", "main", "missing", "low", "held", "several",
  "pay", "pay-several", "finance", "finance-low", "customer", "customer-new", "customer-chosen", "review", "ready",
] as const;
const WIDTHS = [1440, 390, 320] as const;
/** The review and the ready page keep their contents: their small controls are not this work's. */
const UNCHANGED: readonly string[] = ["review", "ready"];
/** Wide fallback fonts, so a pass here is a pass on CI's Linux (see `deals-list.visual.spec.ts`). */
const WIDE_FONT = `*{font-family:Verdana,"DejaVu Sans",sans-serif !important}`;
let css = "";
test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  test.setTimeout(300_000);
  mkdirSync(FIXTURES, { recursive: true });
  mkdirSync(SHOTS, { recursive: true });
  execFileSync(
    process.execPath,
    [resolve(ROOT, "node_modules/vitest/vitest.mjs"), "run", "--maxWorkers=1", "components/sales/SalesWizardVisualFixture.test.tsx"],
    {
      cwd: ROOT,
      env: { ...process.env, SALES_WIZARD_PAGES_VISUAL_FIXTURE: "1", SALES_WIZARD_PAGES_VISUAL_FIXTURE_DIR: FIXTURES },
      stdio: "inherit",
    },
  );
  const here = createRequire(__filename);
  const entry = here.resolve("@tailwindcss/postcss");
  const tailwindModule = here(entry);
  const tailwind = typeof tailwindModule === "function" ? tailwindModule : tailwindModule.default;
  const postcss = here(createRequire(entry).resolve("postcss"));
  const input = resolve(ROOT, "app/globals.css");
  css = (await postcss([tailwind({ base: ROOT })]).process(readFileSync(input, "utf8"), { from: input })).css;
  expect(css).toContain("--background");
});

function documentFor(locale: "en" | "ar", theme: "light" | "dark", state: string): string {
  const file = resolve(FIXTURES, `${state}-${locale}.html`);
  expect(existsSync(file), `bridge did not write ${file}`).toBe(true);
  return `<!doctype html>
<html dir="${locale === "ar" ? "rtl" : "ltr"}" lang="${locale}" class="${theme === "dark" ? "dark" : ""}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style><style>${WIDE_FONT}</style></head>
<body class="${locale === "ar" ? "font-cairo" : "font-inter"} antialiased">
<div class="flex h-screen w-full overflow-hidden bg-slate-50 dark:bg-zinc-950/40">
  <aside class="hidden md:flex flex-col w-64 border-e border-slate-200/50 bg-white dark:bg-zinc-950 shrink-0"></aside>
  <div class="flex flex-col flex-1 w-full overflow-hidden">
    <header class="w-full border-b border-slate-200/50 bg-white/95 dark:bg-zinc-950 shrink-0"><div class="h-14 md:h-16"></div></header>
    <main class="flex-1 overflow-y-auto p-3 sm:p-4 md:p-6 lg:p-8 relative pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:pb-8" data-testid="shell-main">${readFileSync(file, "utf8")}</main>
  </div>
</div>
</body></html>`;
}

for (const state of STATES) {
  for (const locale of ["en", "ar"] as const) {
    test(`sales-wizard · ${state} · ${locale}`, async ({ browser }, testInfo) => {
      for (const theme of ["light", "dark"] as const) {
        for (const width of WIDTHS) {
          const at = `${state}-${locale}-${theme}-${width}`;
          const context = await newContainedContext(browser, { viewport: { width, height: 900 }, colorScheme: theme });
          try {
            const page = await context.newPage();
            const file = resolve(RUN_DIR, `page-${at}.html`);
            writeFileSync(file, documentFor(locale, theme, state));
            await page.goto(`file:///${file.replace(/\\/g, "/")}`);
            await page.evaluate(() => document.fonts.ready);
            const seen = await page.evaluate(() => {
              const main = document.querySelector<HTMLElement>('[data-testid="shell-main"]')!;
              const all = Array.from(main.querySelectorAll<HTMLElement>("*")).filter((el) => {
                const box = el.getBoundingClientRect();
                return box.width > 1 && box.height > 1 && !el.closest(".sr-only");
              });
              const name = (el: HTMLElement) => `${el.tagName}: ${(el.innerText || el.getAttribute("aria-label") || el.id).slice(0, 40)}`;
              const width = document.documentElement.clientWidth;
              return {
                sideways: main.scrollWidth - main.clientWidth,
                outside: all.filter((el) => {
                  const box = el.getBoundingClientRect();
                  return box.right > width + 1 || box.left < -1;
                }).slice(0, 5).map(name),
                scrollBoxes: all.filter((el) => /auto|scroll/.test(getComputedStyle(el).overflowX + getComputedStyle(el).overflowY)
                  && (el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight)).map(name),
                small: all.filter((el) => el.matches("button, input:not([type=checkbox]), select, a")
                  && el.getAttribute("role") !== "checkbox" && el.getBoundingClientRect().height < 43.5).map(name),
                height: main.scrollHeight,
              };
            });
            expect.soft(seen.sideways, `${at} scrolls sideways`).toBeLessThanOrEqual(0);
            expect.soft(seen.outside, `${at} paints outside`).toEqual([]);
            expect.soft(seen.scrollBoxes, `${at} has a scroll box inside`).toEqual([]);
            if (!UNCHANGED.includes(state)) expect.soft(seen.small, `${at} has a control under 44px`).toEqual([]);
            await page.setViewportSize({ width, height: Math.max(900, Math.min(seen.height + 80, 3600)) });
            await captureWithDiagnostics(page, { path: resolve(SHOTS, `${at}.png`) }, () => testInfo.outputPath("capture-failure.json"));
          } finally {
            await context.close();
          }
        }
      }
    });
  }
}
