import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { test, expect, type Page } from "@playwright/test";
import { newContainedContext } from "../containedContext";
import { captureWithDiagnostics } from "./browserCaptureDiagnostics";

/**
 * The Deals page, painted (SCRUM-694 Gate B, SCRUM-1249): the open deals and the sold cars, in
 * every state, EN and AR x light and dark x 1440 / 390 / 320px.
 *
 * Same method as `commission-notice.visual.spec.ts`: a vitest bridge
 * (`components/deals/DealsListVisualFixture.test.tsx`) renders the REAL page with the REAL
 * dictionaries over a fake server; it is styled with the app's compiled `globals.css` inside the
 * dashboard shell's geometry (16rem sidebar from `md`, `main` with its responsive padding).
 *
 * Limitations: Cairo is not loaded, the sidebar and top bar are empty boxes, and nothing is
 * interactive (the bridge presses the buttons before it writes a state).
 *
 *   npx playwright test -c playwright.visual.config.ts deals-list.visual
 */
const ROOT = resolve(__dirname, "../..");
const RUN_DIR = resolve(
  ROOT,
  "test-results/deals-list-visual",
  `run-${new Date().toISOString().replace(/[:.]/g, "-")}-${process.pid}`,
);
const FIXTURES = resolve(RUN_DIR, "fixtures");
const SHOTS = resolve(RUN_DIR, "shots");

const LOCALES = ["en", "ar"] as const;
const THEMES = ["light", "dark"] as const;
const WIDTHS = [1440, 390, 320] as const;
type Locale = (typeof LOCALES)[number];
type Theme = (typeof THEMES)[number];

/** What each state must say on the page, written here apart from the dictionary, and how many rows it lists. */
const STATES = {
  open: { en: "9 in all", ar: "المجموع 9", rows: 6 },
  "open-part": { en: "Not every deal is shown yet", ar: "لسا ما ظهرت كل الصفقات", rows: 6 },
  "open-details": { en: "Current step", ar: "الخطوة هلأ", rows: 9 },
  "open-clear": { en: "Nothing needs us now.", ar: "ما في شي مطلوب منا هلأ.", rows: 2 },
  "open-empty": { en: "No deals yet.", ar: "ما في صفقات لسا.", rows: 0 },
  "open-empty-part": { en: "No deal is shown yet, and there is more to load.", ar: "ما ظهرت صفقات لسا، وفي كمان ما تحمّل.", rows: 0 },
  "open-loading": { en: null, ar: null, rows: 0 },
  "open-no-match": { en: "No match among those shown so far. Load more to look further.", ar: "ما لقينا بين اللي ظهر لهسا. حمّل المزيد لندوّر أبعد.", rows: 0 },
  "open-failed": { en: "The deals could not be loaded.", ar: "ما قدرنا نجيب الصفقات.", rows: 0 },
  sold: { en: "4 shown so far, and there are more", ar: "ظهر 4 لهسا، وفي كمان", rows: 4 },
  "sold-details": { en: "Delete the sale", ar: "احذف البيع", rows: 4 },
  "sold-empty": { en: "No sales found.", ar: "ما في بيوع مسجلة.", rows: 0 },
  "sold-loading": { en: null, ar: null, rows: 0 },
  "sold-no-match": { en: "No sale matches.", ar: "ما في بيع بهالمواصفات.", rows: 0 },
  "sold-failed": { en: "The sales could not be loaded.", ar: "ما قدرنا نجيب البيوع.", rows: 0 },
  "sold-delete": { en: "Delete from the lists", ar: "احذفه من القوائم", rows: 1 },
} as const;
type State = keyof typeof STATES;
const STATE_NAMES = Object.keys(STATES) as State[];

const LATIN_MONTH = /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/;
/** Every engine falls back to its own sans, and CI's (DejaVu Sans) is wide: paint wide here too, so a local pass means a CI pass. */
const WIDE_FONT = `*{font-family:Verdana,"DejaVu Sans",sans-serif !important}`;
let css = "";

test.beforeAll(async () => {
  test.setTimeout(420_000);
  mkdirSync(FIXTURES, { recursive: true });
  mkdirSync(SHOTS, { recursive: true });
  execFileSync(
    process.execPath,
    [resolve(ROOT, "node_modules/vitest/vitest.mjs"), "run", "--maxWorkers=1", "--testTimeout=120000", "components/deals/DealsListVisualFixture.test.tsx"],
    {
      cwd: ROOT,
      env: { ...process.env, DEALS_LIST_VISUAL_FIXTURE: "1", DEALS_LIST_VISUAL_FIXTURE_DIR: FIXTURES },
      stdio: "inherit",
    },
  );
  expect(readdirSync(FIXTURES).sort()).toEqual(
    STATE_NAMES.flatMap((state) => LOCALES.map((locale) => `${state}-${locale}.html`)).sort(),
  );
  const here = createRequire(__filename);
  const tailwindEntry = here.resolve("@tailwindcss/postcss");
  const tailwindModule = here(tailwindEntry);
  const tailwind = typeof tailwindModule === "function" ? tailwindModule : tailwindModule.default;
  const postcss = here(createRequire(tailwindEntry).resolve("postcss"));
  const input = resolve(ROOT, "app/globals.css");
  css = (await postcss([tailwind({ base: ROOT })]).process(readFileSync(input, "utf8"), { from: input })).css;
  expect(css).toContain("--background");
});

function documentFor(state: State, locale: Locale, theme: Theme): string {
  const body = readFileSync(resolve(FIXTURES, `${state}-${locale}.html`), "utf8");
  return `<!doctype html>
<html dir="${locale === "ar" ? "rtl" : "ltr"}" lang="${locale}" class="${theme === "dark" ? "dark" : ""}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style><style>${WIDE_FONT}</style></head>
<body class="${locale === "ar" ? "font-cairo" : "font-inter"} antialiased">
<div class="flex h-screen w-full overflow-hidden bg-slate-50 dark:bg-zinc-950/40">
  <aside class="hidden md:flex flex-col w-64 border-e border-slate-200/50 bg-white dark:bg-zinc-950 shadow-sm shrink-0"></aside>
  <div class="flex flex-col flex-1 w-full overflow-hidden">
    <header class="sticky top-0 z-30 w-full border-b border-slate-200/50 bg-white/95 dark:bg-zinc-950 shrink-0"><div class="h-14 md:h-16"></div></header>
    <main class="flex-1 overflow-y-auto p-3 sm:p-4 md:p-6 lg:p-8 relative pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:pb-8" data-testid="shell-main">${body}</main>
  </div>
</div>
</body></html>`;
}

/** Opens a state with a window as tall as the page, so all of it is painted and can be hit. */
async function paint(page: Page, state: State, locale: Locale, theme: Theme, width: number) {
  // One file per worker process, so two workers never write the page the other one is reading.
  const file = resolve(RUN_DIR, `page-${process.pid}-${state}-${locale}-${theme}.html`);
  writeFileSync(file, documentFor(state, locale, theme));
  await page.goto(`file:///${file.replaceAll("\\", "/")}`);
  await page.evaluate(() => document.fonts.ready);
  const height = await page.getByTestId("shell-main").evaluate((main) => main.scrollHeight + 80);
  await page.setViewportSize({ width, height: Math.max(844, height) });
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
}

/** What is wrong with the painted page. Every list must be empty. */
function faults(page: Page) {
  return page.getByTestId("shell-main").evaluate((main) => {
    const viewport = document.documentElement.clientWidth;
    const shown = (el: Element) => {
      const box = el.getBoundingClientRect();
      return box.width > 1 && box.height > 1;
    };
    const name = (el: Element) => `${el.tagName} ${(el.getAttribute("aria-label") ?? el.textContent ?? "").slice(0, 40)}`;
    const every = Array.from(main.querySelectorAll<HTMLElement>("*")).filter(shown);
    const rows = Array.from(main.querySelectorAll<HTMLElement>('[data-testid^="deal-row-"][data-turn]')).filter(shown);
    const scrolls = (style: string) => style === "auto" || style === "scroll";
    return {
      sideways: main.scrollWidth > main.clientWidth ? [`main by ${main.scrollWidth - main.clientWidth}px`] : [],
      outside: every
        .filter((el) => {
          const box = el.getBoundingClientRect();
          return box.right > viewport + 1 || box.left < -1;
        })
        .map(name),
      innerScrollBars: every
        .filter((el) => {
          const style = getComputedStyle(el);
          return (
            (scrolls(style.overflowX) && el.scrollWidth > el.clientWidth + 1) ||
            (scrolls(style.overflowY) && el.scrollHeight > el.clientHeight + 1)
          );
        })
        .map(name),
      tooSmallText: every
        .filter((el) => Array.from(el.childNodes).some((node) => node.nodeType === 3 && node.textContent?.trim()))
        .filter((el) => Number.parseFloat(getComputedStyle(el).fontSize) < 14)
        .map(name),
      tooSmallToTouch: every
        .filter((el) => el.matches("button, select, input, nav a") && !el.closest('[role="dialog"]'))
        .filter((el) => el.getBoundingClientRect().height < 43.5)
        .map(name),
      missingFacts: rows.flatMap((row) =>
        ["kind", "need", "who", "price"]
          .filter((fact) => !Array.from(row.querySelectorAll(`[data-fact="${fact}"]`)).some(shown))
          .map((fact) => `${row.dataset.testid}: no ${fact}`),
      ),
      brokenPrices: rows
        .flatMap((row) => Array.from(row.querySelectorAll<HTMLElement>('[data-fact="price"] bdi')))
        .filter((el) => new Set(Array.from(el.getClientRects()).map((box) => Math.round(box.top / 4))).size > 1)
        .map(name),
      // The whole line opens its own deal: what is under its middle must be its own link.
      wrongTarget: rows
        .filter((row) => {
          const link = row.querySelector("a");
          const line = (link?.closest(".relative") ?? row).getBoundingClientRect();
          const hit = document.elementFromPoint(line.left + line.width / 2, line.top + line.height / 2)?.closest("a");
          return !link || hit !== link;
        })
        .map(name),
      // A name in the other script still starts where its line starts.
      namesOffStart: Array.from(main.querySelectorAll<HTMLElement>('[data-testid^="sold-row-"] button span > bdi'))
        .filter((el) => el.previousSibling === null)
        .filter((el) => {
          const line = el.parentElement!.getBoundingClientRect();
          const text = document.createRange();
          text.selectNodeContents(el);
          const box = text.getBoundingClientRect();
          return Math.abs(getComputedStyle(main).direction === "rtl" ? line.right - box.right : line.left - box.left) > 2;
        })
        .map(name),
    };
  });
}

for (const state of STATE_NAMES) {
  for (const locale of LOCALES) {
    test(`deals-list ${state} ${locale}`, async ({ browser, browserName }, testInfo) => {
      const expected = STATES[state];
      for (const theme of THEMES) {
        for (const width of WIDTHS) {
          const context = await newContainedContext(browser, { viewport: { width, height: 844 }, colorScheme: theme });
          try {
            const page = await context.newPage();
            await paint(page, state, locale, theme, width);
            const shot = `${state}-${locale}-${theme}-${width}`;
            await captureWithDiagnostics(
              page,
              { path: resolve(SHOTS, `${browserName}-${shot}.png`), animations: "disabled" },
              () => testInfo.outputPath(`capture-failure-${shot}.json`),
            );
            expect(await page.evaluate(() => getComputedStyle(document.body).direction)).toBe(locale === "ar" ? "rtl" : "ltr");
            const text = expected[locale];
            if (text === null) {
              // Loading: grey bars, and not a word that could be read as "none".
              await expect(page.getByRole("status")).toHaveCount(1);
              await expect(page.locator("main").getByText(/No |ما في/)).toHaveCount(0);
            } else {
              await expect(page.getByText(text, { exact: true }).filter({ visible: true }).first()).toBeVisible();
            }
            await expect(page.getByTestId(/^(deal|sold)-row-(app|sale)_[a-z0-9_]+$/).filter({ visible: true })).toHaveCount(expected.rows);
            expect.soft(await faults(page), shot).toEqual({
              sideways: [],
              outside: [],
              innerScrollBars: [],
              tooSmallText: [],
              tooSmallToTouch: [],
              missingFacts: [],
              brokenPrices: [],
              wrongTarget: [],
              namesOffStart: [],
            });
            if (locale === "ar") expect(await page.locator("main").innerText()).not.toMatch(LATIN_MONTH);
          } finally {
            await context.close();
          }
        }
      }
    });
  }
}
