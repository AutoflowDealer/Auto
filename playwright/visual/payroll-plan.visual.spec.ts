import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { test, expect } from "@playwright/test";
import { newContainedContext } from "../containedContext";
import { captureWithDiagnostics } from "./browserCaptureDiagnostics";

// Paint actual payroll markup with compiled application styles in the dashboard shell.
// Synthetic data and fallback fonts. Interaction assertions live in Vitest.
const ROOT = resolve(__dirname, "../..");
const RUN_DIR = resolve(
  ROOT,
  "test-results/payroll-plan-visual",
  `run-${new Date().toISOString().replace(/[:.]/g, "-")}-${process.pid}`,
);
const FIXTURES = resolve(RUN_DIR, "fixtures");
const SHOTS = resolve(RUN_DIR, "shots");

const STATES = [
  "overview",
  "advances",
  "editor",
  "review",
  "loading",
  "empty",
  "error",
] as const;
const WIDTHS = [1440, 390, 320] as const;
/** Wide fallback fonts, so a pass here is a pass on CI's Linux (see `deals-list.visual.spec.ts`). */
const WIDE_FONT = `*{animation:none!important;transition:none!important;font-family:Verdana,"DejaVu Sans",sans-serif !important}`;
let css = "";
test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  test.setTimeout(300_000);
  mkdirSync(FIXTURES, { recursive: true });
  mkdirSync(SHOTS, { recursive: true });
  execFileSync(
    process.execPath,
    [
      resolve(ROOT, "node_modules/vitest/vitest.mjs"),
      "run",
      "--maxWorkers=1",
      "components/payroll/PayrollVisualFixture.test.tsx",
    ],
    {
      cwd: ROOT,
      env: { ...process.env, PAYROLL_PLAN_FIXTURE_DIR: FIXTURES },
      stdio: "inherit",
    },
  );
  const here = createRequire(__filename);
  const entry = here.resolve("@tailwindcss/postcss");
  const tailwindModule = here(entry);
  const tailwind =
    typeof tailwindModule === "function"
      ? tailwindModule
      : tailwindModule.default;
  const postcss = here(createRequire(entry).resolve("postcss"));
  const input = resolve(ROOT, "app/globals.css");
  css = (
    await postcss([tailwind({ base: ROOT })]).process(
      readFileSync(input, "utf8"),
      { from: input },
    )
  ).css;
  expect(css).toContain("--background");
});

function documentFor(
  locale: "en" | "ar",
  theme: "light" | "dark",
  state: string,
): string {
  // A state the bridge did not write throws here, with the missing file's name.
  const page = readFileSync(
    resolve(FIXTURES, `${state}-${locale}.html`),
    "utf8",
  );
  return `<!doctype html>
<html dir="${locale === "ar" ? "rtl" : "ltr"}" lang="${locale}" class="${theme === "dark" ? "dark" : ""}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style><style>${WIDE_FONT}</style></head>
<body class="${locale === "ar" ? "font-cairo" : "font-inter"} antialiased">
<div class="flex h-screen w-full overflow-hidden bg-slate-50 dark:bg-zinc-950/40">
  <aside class="hidden md:flex flex-col w-64 border-e border-slate-200/50 bg-white dark:bg-zinc-950 shrink-0"></aside>
  <div class="flex flex-col flex-1 w-full overflow-hidden">
    <header class="w-full border-b border-slate-200/50 bg-white/95 dark:bg-zinc-950 shrink-0"><div class="h-14 md:h-16"></div></header>
    <main class="flex-1 overflow-y-auto p-3 sm:p-4 md:p-6 lg:p-8 relative pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:pb-8" data-testid="shell-main">${page}</main>
  </div>
</div>
</body></html>`;
}

for (const state of STATES) {
  for (const locale of ["en", "ar"] as const) {
    test(`payroll-plan · ${state} · ${locale}`, async ({
      browser,
    }, testInfo) => {
      for (const theme of ["light", "dark"] as const) {
        for (const width of WIDTHS) {
          const at = `${state}-${locale}-${theme}-${width}`;
          const context = await newContainedContext(browser, {
            viewport: { width, height: 900 },
            colorScheme: theme,
          });
          try {
            const page = await context.newPage();
            const file = resolve(RUN_DIR, `page-${at}.html`);
            writeFileSync(file, documentFor(locale, theme, state));
            await page.goto(`file:///${file.replace(/\\/g, "/")}`);
            await page.evaluate(() => document.fonts.ready);
            const overflows = await page.evaluate(() => {
              const main = document.querySelector<HTMLElement>("main")!;
              const modal =
                document.querySelector<HTMLElement>('[role="dialog"]');
              return [main, ...(modal ? [modal] : [])]
                .filter((el) => el.scrollWidth > el.clientWidth + 1)
                .map((el) => [el.tagName, el.scrollWidth, el.clientWidth]);
            });
            await captureWithDiagnostics(
              page,
              { path: resolve(SHOTS, `${at}.png`) },
              () => testInfo.outputPath("capture-failure.json"),
            );
            expect.soft(overflows, at).toEqual([]);
          } finally {
            await context.close();
          }
        }
      }
    });
  }
}
