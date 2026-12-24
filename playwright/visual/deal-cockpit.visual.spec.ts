import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { test, expect, type Locator, type Page } from "@playwright/test";
import { newContainedContext } from "../containedContext";
import { captureWithDiagnostics } from "./browserCaptureDiagnostics";

/**
 * The deal page, painted. EN and AR × light and dark × 390px and 1280px.
 *
 * `DealCockpitView.test.tsx` renders into jsdom, which applies no stylesheet: it can prove the Arabic strings and the
 * `dir` attribute are there, and it cannot prove a single pixel — not that the `.dark` tokens took, not that a logical
 * margin mirrored, not that a 390px phone has no sideways scroll. The full E2E suite can, but it needs a built app,
 * two Clerk identities and a provisioned deal. This gate is the cheap middle: the SAME server-shaped fixture, rendered
 * by React to markup through a vitest bridge, under the app's OWN compiled `globals.css`, inside the SAME shell
 * geometry the dashboard gives the screen — looked at in a real engine.
 *
 * The shell is reproduced from `app/(dashboard)/[orgId]/layout.tsx`, `components/layout/Sidebar.tsx` and
 * `components/layout/TopNav.tsx` with their production classes: the `h-screen` flex row on the light/dark shell
 * background, the `md:` 16rem sidebar, the remaining flex column with the top bar, and `<main>` as the constrained
 * SCROLL CONTAINER with the responsive padding.
 *
 * What it asserts is deliberately narrow and deliberately observable:
 *   - `main` does not scroll sideways at 390px or 1280px, and nothing inside it paints outside main's own box;
 *   - the header, the steps, the step's panel and the money strip are painted inside main, in that order;
 *   - every section starts closed, and once opened nothing inside one scrolls on its own;
 *   - the theme actually took: the shell paints its production background for the theme asked for, the body paints
 *     the `--background` token, and light and dark differ;
 *   - the direction actually took: `direction: rtl` is computed for Arabic, and the back arrow mirrored.
 * A screenshot of every combination is written beside the run for a human to judge the rest.
 *
 * Limitations, stated rather than hidden: the Next `font-cairo` / `font-inter` faces are not loaded (system fallbacks
 * paint the text), the sidebar and top bar are empty boxes of the production size (their contents need queries), the
 * page is static (no queries, no dialogs, no interaction), and the fixture is one financed deal. Everything real-data
 * or interactive stays with the E2E suite.
 */

const ROOT = resolve(__dirname, "../..");
/**
 * A FRESH directory per run, never reused. The bridge writes the fixtures into it, and only files that exist there —
 * created after this run began — count. A fixed path would let markup left behind by yesterday's run make today's
 * failed bridge look green.
 */
const RUN_STARTED_AT = Date.now();
const RUN_DIR = resolve(
  ROOT,
  "test-results/deal-cockpit-visual",
  `run-${new Date(RUN_STARTED_AT).toISOString().replace(/[:.]/g, "-")}-${process.pid}`,
);
const FIXTURES = resolve(RUN_DIR, "fixtures");

const LOCALES = ["en", "ar"] as const;
const THEMES = ["light", "dark"] as const;
const VIEWPORTS = [
  { name: "390", width: 390, height: 844 },
  { name: "1280", width: 1280, height: 900 },
] as const;
const SECTIONS = ["money", "costs", "finance", "car", "papers", "log"] as const;

/**
 * S414-R2-SKEW-1: the same deal on its closing step with the readiness read failed — the close withheld with its own
 * reason. The reason is checked against a hand-written literal, not the dictionary the render used.
 */
const FINALIZE_WAITS_LITERAL: Readonly<Record<(typeof LOCALES)[number], string>> = {
  en: "Do not close yet: the check did not finish",
  ar: "لا تسكّر البيع لسا، الفحص ما اكتمل",
};

/**
 * S414-R3-1: the same closing step for a custom closer who may close but not read the finance application — no
 * readiness panel, the close withheld with the reason naming the missing access. Hand-written literal, as above.
 */
const FINALIZE_NEEDS_ACCESS_LITERAL: Readonly<Record<(typeof LOCALES)[number], string>> = {
  en: "Your role can close deals but cannot view finance applications, so this deal's closing readiness can't be checked for you. Ask an administrator to add finance-application view access to your role.",
  ar: "دورك يسمح بإغلاق الصفقات لكنه لا يسمح بعرض طلبات التمويل، لذا لا يمكن فحص جاهزية إغلاق هذه الصفقة لك. اطلب من المسؤول إضافة صلاحية عرض طلبات التمويل إلى دورك.",
};

/** The one button the step panel may carry while the close is withheld: reading again. Hand-written literal. */
const CHECK_AGAIN_LITERAL: Readonly<Record<(typeof LOCALES)[number], string>> = {
  en: "Check again",
  ar: "افحص مرة ثانية",
};
/** Any button that would close the sale, whichever of its two names it carries. */
const CLOSE_BUTTON_NAME = /Review and close|Close the deal|راجع وسكّر البيع|إغلاق الصفقة/;

/** The withheld-close states painted below: each reason, its one button if any, and whether a readiness panel is expected. */
const WITHHELD_CLOSE_VARIANTS: ReadonlyArray<{
  suffix: string;
  title: string;
  literal: Readonly<Record<(typeof LOCALES)[number], string>>;
  action: Readonly<Record<(typeof LOCALES)[number], string>> | null;
  panelTestId: string | null;
}> = [
  {
    suffix: "-readiness-unreadable",
    title: "readiness unreadable withholds the close with its reason",
    literal: FINALIZE_WAITS_LITERAL,
    action: CHECK_AGAIN_LITERAL,
    panelTestId: "closing-readiness-service-unavailable",
  },
  {
    suffix: "-readiness-access",
    title: "no readiness access withholds the close and names the missing access",
    literal: FINALIZE_NEEDS_ACCESS_LITERAL,
    action: null,
    panelTestId: null,
  },
];

/** SCRUM-417 UX5: the page with a step just recorded — the persistent "Recorded. Next: ..." line. */
const UX5_SUFFIX = "-ux5-recorded";
/**
 * SCRUM-435: the transfer step while the dealership owes the finance company its forward. `due` offers the recording;
 * `unsettled` names who resolves it.
 */
const FORWARD_VARIANTS: ReadonlyArray<{ suffix: string; title: string; offersAction: boolean }> = [
  { suffix: "-forward-due", title: "the transfer step asks for the payment to the finance company first", offersAction: true },
  { suffix: "-forward-unsettled", title: "an unsettled payment names who resolves it and offers no action", offersAction: false },
];
const VARIANT_SUFFIXES = [
  "",
  UX5_SUFFIX,
  ...WITHHELD_CLOSE_VARIANTS.map((variant) => variant.suffix),
  ...FORWARD_VARIANTS.map((variant) => variant.suffix),
];
/** The desktop sidebar (`w-64`) at the default 16px root font size. */
const SIDEBAR_WIDTH_PX = 256;
/** Tailwind's `md` breakpoint, where the sidebar appears. */
const MD_BREAKPOINT_PX = 768;

let css = "";

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  // 0. A directory that did not exist before this run.
  expect(existsSync(RUN_DIR), `run directory already exists: ${RUN_DIR}`).toBe(false);
  mkdirSync(FIXTURES, { recursive: true });

  // 1. The markup, from the vitest bridge. Spawned here so one command runs the whole gate; the bridge is skipped in
  //    the ordinary suite. The bridge is told exactly where to write, and generation is opted into with the literal "1".
  execFileSync(
    process.execPath,
    [
      resolve(ROOT, "node_modules/vitest/vitest.mjs"),
      "run",
      "components/applications/cockpit/DealCockpitVisualFixture.test.tsx",
    ],
    {
      cwd: ROOT,
      env: {
        ...process.env,
        DEAL_COCKPIT_VISUAL_FIXTURE: "1",
        DEAL_COCKPIT_VISUAL_FIXTURE_DIR: FIXTURES,
      },
      stdio: "inherit",
    },
  );
  for (const locale of LOCALES) {
    for (const suffix of VARIANT_SUFFIXES) {
      const file = resolve(FIXTURES, `deal-cockpit-${locale}${suffix}.html`);
      expect(existsSync(file), `bridge did not write ${file}`).toBe(true);
      expect(
        statSync(file).mtimeMs,
        `${file} predates this run — a stale artifact, not this bridge's output`,
      ).toBeGreaterThanOrEqual(RUN_STARTED_AT - 1_000);
    }
  }

  // 2. The stylesheet, compiled exactly as the app compiles it: PostCSS with `@tailwindcss/postcss` over
  //    `app/globals.css`, so the tokens, the `dark` custom variant and the utilities are the production ones.
  // `postcss` is not a root dependency under pnpm's strict layout; it is resolved from where `@tailwindcss/postcss`
  // — which IS one — finds it, so the gate compiles with exactly the PostCSS the app's build uses.
  const here = createRequire(__filename);
  const tailwindEntry = here.resolve("@tailwindcss/postcss");
  const tailwindModule = here(tailwindEntry);
  const tailwind = typeof tailwindModule === "function" ? tailwindModule : tailwindModule.default;
  const postcss = here(createRequire(tailwindEntry).resolve("postcss"));
  const input = resolve(ROOT, "app/globals.css");
  const result = await postcss([tailwind({ base: ROOT })]).process(readFileSync(input, "utf8"), {
    from: input,
  });
  css = result.css;
  expect(css).toContain("--background");
});

function documentFor(locale: (typeof LOCALES)[number], theme: (typeof THEMES)[number], variant: string): string {
  const body = readFileSync(resolve(FIXTURES, `deal-cockpit-${locale}${variant}.html`), "utf8");
  const dir = locale === "ar" ? "rtl" : "ltr";
  // `<html dir lang class>` and `<body class>` as `app/layout.tsx` and the LanguageProvider set them (the body's
  // background comes from the `@layer base` rule in `globals.css`, as in production, not from a class). The shell
  // markup and classes are copied VERBATIM from `app/(dashboard)/[orgId]/layout.tsx`, `Sidebar.tsx` and
  // `TopNav.tsx`; the sidebar and top bar are empty because their contents need live queries, and only their geometry
  // matters to what is measured here.
  return `<!doctype html>
<html dir="${dir}" lang="${locale}" class="${theme === "dark" ? "dark" : ""}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style></head>
<body class="${locale === "ar" ? "font-cairo" : "font-inter"} antialiased">
<div class="flex h-screen w-full overflow-hidden bg-slate-50 dark:bg-zinc-950/40" data-testid="shell">
  <aside class="hidden md:flex flex-col w-64 border-e border-slate-200/50 bg-white shadow-sm shrink-0" data-testid="shell-sidebar"></aside>
  <div class="flex flex-col flex-1 w-full overflow-hidden">
    <header class="sticky top-0 z-30 w-full border-b border-slate-200/50 bg-white/95 backdrop-blur shadow-sm shrink-0" data-testid="shell-topnav"><div class="h-14 md:h-16 flex w-full items-center justify-between gap-2 px-3 md:px-6"></div></header>
    <main class="flex-1 overflow-y-auto p-3 sm:p-4 md:p-6 lg:p-8 relative pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:pb-8" data-testid="shell-main">${body}</main>
  </div>
</div>
<div id="probe" style="background: var(--background); position: fixed; top: 0; left: 0; width: 1px; height: 1px; opacity: 0; pointer-events: none"></div>
</body></html>`;
}

async function paint(page: Page, locale: (typeof LOCALES)[number], theme: (typeof THEMES)[number], variant = "") {
  const file = resolve(RUN_DIR, `page-${locale}-${theme}${variant}.html`);
  writeFileSync(file, documentFor(locale, theme, variant));
  await page.goto(`file:///${file.replace(/\\/g, "/")}`);
  await expect(page.getByTestId("deal-header")).toBeVisible();
}

/**
 * Opens every section. The page is static markup (no React handlers), so the change is applied to the DOM the way the
 * handler does it: aria-expanded on the button and the `hidden` attribute off the body. The handler itself is
 * exercised in the jsdom suite.
 */
async function openSections(page: Page) {
  await page.evaluate((keys) => {
    for (const key of keys) {
      document.getElementById(`deal-section-${key}-button`)?.setAttribute("aria-expanded", "true");
      const body = document.getElementById(`deal-section-${key}`);
      if (body) body.hidden = false;
    }
  }, SECTIONS);
}

async function expectInsideMain(main: Locator, block: Locator, name: string) {
  const mainBox = (await main.boundingBox())!;
  const box = await block.boundingBox();
  expect(box, `${name} has no box`).not.toBeNull();
  expect(box!.x, name).toBeGreaterThanOrEqual(mainBox.x - 0.5);
  expect(box!.x + box!.width, name).toBeLessThanOrEqual(mainBox.x + mainBox.width + 0.5);
  return box!;
}

/**
 * No sideways scroll IN MAIN, and nothing painted outside it. A horizontal scrollbar on a phone is how a figure ends
 * up off screen entirely; the document itself is `overflow-hidden` in the shell and can never scroll, so measuring it
 * would prove nothing.
 */
async function expectNoSidewaysScroll(main: Locator, width: number) {
  const overflow = await main.evaluate((el) => {
    const box = el.getBoundingClientRect();
    // Named so a failure says WHICH block leaked, not just that one did. A `sr-only` element is a 1px clip.
    const culprits = Array.from(el.querySelectorAll<HTMLElement>("*"))
      .map((node) => ({ node, rect: node.getBoundingClientRect() }))
      .filter(({ rect }) => rect.width > 1 && (rect.left < box.left - 1 || rect.right > box.right + 1))
      .slice(0, 8)
      .map(
        ({ node, rect }) =>
          `${node.tagName.toLowerCase()}.${String(node.className).split(" ").slice(0, 4).join(".")} [${Math.round(rect.left)}..${Math.round(rect.right)}]`,
      );
    return { scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, culprits };
  });
  expect(overflow.scrollWidth, `main scrolls sideways at ${width}px (${JSON.stringify(overflow)})`).toBeLessThanOrEqual(
    overflow.clientWidth,
  );
  expect(overflow.culprits, `blocks painted outside main at ${width}px`).toEqual([]);
}

/** The owner's rule: no scroll bar inside a page section. Content wraps or grows instead. */
async function expectNoInnerScroll(main: Locator) {
  const scrollers = await main.evaluate((el) =>
    Array.from(el.querySelectorAll<HTMLElement>("*"))
      .filter((node) => {
        const style = getComputedStyle(node);
        const scrolls = (value: string) => value === "auto" || value === "scroll";
        return (
          (scrolls(style.overflowX) && node.scrollWidth > node.clientWidth + 1) ||
          (scrolls(style.overflowY) && node.scrollHeight > node.clientHeight + 1)
        );
      })
      .map((node) => `${node.tagName.toLowerCase()}.${String(node.className).split(" ").slice(0, 4).join(".")}`),
  );
  expect(scrollers, "a section scrolls on its own").toEqual([]);
}

async function expectDirection(element: Locator, locale: (typeof LOCALES)[number]) {
  expect(await element.evaluate((el) => getComputedStyle(el).direction)).toBe(locale === "ar" ? "rtl" : "ltr");
}

for (const locale of LOCALES) {
  for (const theme of THEMES) {
    for (const viewport of VIEWPORTS) {
      test(`${locale} · ${theme} · ${viewport.name}px: paints on-screen, in theme, in direction, in the shell, without sideways scroll`, async ({
        browser,
      }, testInfo) => {
        const context = await newContainedContext(browser, {
          viewport: { width: viewport.width, height: viewport.height },
          colorScheme: theme,
        });
        const page = await context.newPage();
        try {
          await paint(page, locale, theme);

          // The shell geometry is the production one: at `md` and above the sidebar takes its 16rem and `main` gets
          // the rest; below it, `main` has the whole width. Measured, so a broken shell fails here rather than
          // quietly relaxing every assertion below.
          const main = page.getByTestId("shell-main");
          const sidebar = page.getByTestId("shell-sidebar");
          const mainBox = await main.boundingBox();
          expect(mainBox).not.toBeNull();
          const sidebarBox = await sidebar.boundingBox();
          if (viewport.width >= MD_BREAKPOINT_PX) {
            expect(sidebarBox?.width).toBe(SIDEBAR_WIDTH_PX);
            expect(mainBox!.width).toBe(viewport.width - SIDEBAR_WIDTH_PX);
          } else {
            expect(sidebarBox).toBeNull();
            expect(mainBox!.width).toBe(viewport.width);
          }
          // `main` is the scroll container, not the document.
          expect(await main.evaluate((el) => getComputedStyle(el).overflowY)).toBe("auto");

          // Direction took — computed, not read back off the attribute.
          const header = page.getByTestId("deal-header");
          await expectDirection(header, locale);
          // The back arrow mirrors under RTL (`rtl:rotate-180`), and only there. Tailwind v4 emits the standalone
          // `rotate` property, not a `transform` matrix.
          const arrow = header.getByRole("link").locator("svg");
          const rotate = await arrow.evaluate((el) => getComputedStyle(el).rotate);
          expect(rotate).toBe(locale === "ar" ? "180deg" : "none");

          // Theme took, twice over. The body paints the `--background` token the theme defines, and the token is not
          // the same colour in both themes; the shell paints its own production background over it — opaque
          // `slate-50` in light, a translucent `zinc-950/40` in dark.
          const bodyBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
          const tokenBg = await page.evaluate(
            () => getComputedStyle(document.getElementById("probe")!).backgroundColor,
          );
          expect(bodyBg).toBe(tokenBg);
          expect(bodyBg).not.toBe("rgba(0, 0, 0, 0)");
          const isDarkPaint = await page.evaluate(() => {
            const [r, g, b] = getComputedStyle(document.body)
              .backgroundColor.match(/\d+/g)!
              .map(Number);
            return (r + g + b) / 3 < 128;
          });
          expect(isDarkPaint).toBe(theme === "dark");
          // Tailwind v4 emits these as oklch / color-mix, which Chromium reports back in that space, so the colour is
          // resolved to 8-bit sRGB by painting one pixel of it, and judged as lightness and alpha.
          const shellRgba = await page.getByTestId("shell").evaluate((el) => {
            const canvas = document.createElement("canvas");
            canvas.width = 1;
            canvas.height = 1;
            const ctx = canvas.getContext("2d")!;
            ctx.fillStyle = getComputedStyle(el).backgroundColor;
            ctx.fillRect(0, 0, 1, 1);
            return Array.from(ctx.getImageData(0, 0, 1, 1).data);
          });
          const [sr, sg, sb, sa] = shellRgba;
          if (theme === "dark") {
            expect(sa, `dark shell alpha ${JSON.stringify(shellRgba)}`).toBeGreaterThanOrEqual(96);
            expect(sa, `dark shell alpha ${JSON.stringify(shellRgba)}`).toBeLessThanOrEqual(108);
            expect((sr + sg + sb) / 3, `dark shell paint ${JSON.stringify(shellRgba)}`).toBeLessThan(40);
          } else {
            expect(sa, `light shell alpha ${JSON.stringify(shellRgba)}`).toBe(255);
            expect((sr + sg + sb) / 3, `light shell paint ${JSON.stringify(shellRgba)}`).toBeGreaterThan(240);
          }

          // What the operator sees on arrival, top to bottom: which deal, where it is, what to do, and the money.
          const blocks = ["deal-header", "deal-steps", "deal-next-step", "deal-money-cells"];
          let bottom = mainBox!.y;
          for (const testId of blocks) {
            const block = page.getByTestId(testId);
            await expect(block, testId).toBeVisible();
            const box = await expectInsideMain(main, block, testId);
            expect(box.y, `${testId} overlaps the block above it`).toBeGreaterThanOrEqual(bottom - 0.5);
            bottom = box.y + box.height;
          }
          await expect(page.getByTestId("deal-steps").locator('[aria-current="step"]')).toHaveCount(1);
          // The step is what the screen is for: it starts inside the first screen at every width.
          const nextStepBox = (await page.getByTestId("deal-next-step").boundingBox())!;
          expect(nextStepBox.y, "the step panel starts inside the first screen").toBeLessThan(viewport.height);
          test.info().annotations.push({
            type: "first-screen",
            description: `next-step y=${Math.round(nextStepBox.y)} h=${Math.round(nextStepBox.height)} viewport=${viewport.height}`,
          });

          // Every section starts closed: hidden, not removed.
          for (const key of SECTIONS) {
            await expect(page.locator(`#deal-section-${key}-button`)).toHaveAttribute("aria-expanded", "false");
            await expect(page.locator(`#deal-section-${key}`)).toBeHidden();
          }
          await expect(page.getByTestId("deal-financial-overview")).toBeHidden();
          await expectNoSidewaysScroll(main, viewport.width);
          await captureWithDiagnostics(page, {
            path: resolve(RUN_DIR, `deal-cockpit-${locale}-${theme}-${viewport.name}-top.png`),
          }, () => testInfo.outputPath("capture-failure-top.json"));

          // STATIC EXPANDED-LAYOUT COVERAGE, not an interaction test.
          await openSections(page);
          for (const testId of ["deal-financial-overview", "deal-custody", "deal-closing-checklist"]) {
            const block = page.getByTestId(testId);
            await expect(block, testId).toBeVisible();
            await expectInsideMain(main, block, testId);
          }
          await expectNoSidewaysScroll(main, viewport.width);
          await expectNoInnerScroll(main);
          await page.getByTestId("deal-section-money").scrollIntoViewIfNeeded();
          await captureWithDiagnostics(page, {
            path: resolve(RUN_DIR, `deal-cockpit-${locale}-${theme}-${viewport.name}-expanded-top.png`),
          }, () => testInfo.outputPath("capture-failure-expanded-top.json"));
          await main.evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
          await captureWithDiagnostics(page, {
            path: resolve(RUN_DIR, `deal-cockpit-${locale}-${theme}-${viewport.name}-bottom.png`),
          }, () => testInfo.outputPath("capture-failure-bottom.json"));
        } finally {
          await context.close();
        }
      });
    }
  }
}

/** SCRUM-417 UX5, painted: the "Recorded. Next:" line sits inside main with its dismiss control. */
for (const locale of LOCALES) {
  for (const theme of THEMES) {
    for (const viewport of VIEWPORTS) {
      test(`${locale} · ${theme} · ${viewport.name}px: UX5 recorded line`, async ({ browser }, testInfo) => {
        const context = await newContainedContext(browser, {
          viewport: { width: viewport.width, height: viewport.height },
          colorScheme: theme,
        });
        const page = await context.newPage();
        try {
          await paint(page, locale, theme, UX5_SUFFIX);
          const main = page.getByTestId("shell-main");
          const recorded = page.getByTestId("deal-recorded-feedback");
          await expect(recorded).toBeVisible();
          await expectInsideMain(main, recorded, "recorded line");
          await expectDirection(recorded, locale);
          await expect(page.getByTestId("deal-recorded-feedback-dismiss")).toBeVisible();
          await expectNoSidewaysScroll(main, viewport.width);
          await captureWithDiagnostics(page, {
            path: resolve(RUN_DIR, `deal-cockpit-${locale}-${theme}-${viewport.name}${UX5_SUFFIX}.png`),
          }, () => testInfo.outputPath("cockpit-capture-failure.json"));
        } finally {
          await context.close();
        }
      });
    }
  }
}

/**
 * S414-R2-SKEW-1 and S414-R3-1, painted. The step panel carries the withheld close's own reason and no close button;
 * the readiness panel names a failed read, and is absent for a caller who cannot read it; nothing leaks sideways.
 */
for (const variant of WITHHELD_CLOSE_VARIANTS) {
  for (const locale of LOCALES) {
    for (const theme of THEMES) {
      for (const viewport of VIEWPORTS) {
        test(`${locale} · ${theme} · ${viewport.name}px: ${variant.title}`, async ({
          browser,
        }, testInfo) => {
          const context = await newContainedContext(browser, {
            viewport: { width: viewport.width, height: viewport.height },
            colorScheme: theme,
          });
          const page = await context.newPage();
          try {
            await paint(page, locale, theme, variant.suffix);
            const main = page.getByTestId("shell-main");

            const nextStep = page.getByTestId("deal-next-step");
            await expect(nextStep).toBeVisible();
            // Withheld: the panel never offers the close (at most the button that reads again), and the reason reads
            // exactly the literal.
            const stepAction = nextStep.getByTestId("deal-next-step-action");
            await expect(stepAction).toHaveCount(variant.action ? 1 : 0);
            if (variant.action) await expect(stepAction).toHaveText(variant.action[locale]);
            await expect(nextStep.getByRole("button", { name: CLOSE_BUTTON_NAME })).toHaveCount(0);
            const reason = nextStep.getByText(variant.literal[locale]);
            await expect(reason).toBeVisible();
            await expectInsideMain(main, reason, "withheld reason");
            await expectDirection(reason, locale);

            await expectNoSidewaysScroll(main, viewport.width);
            await nextStep.scrollIntoViewIfNeeded();
            await captureWithDiagnostics(page, {
              path: resolve(RUN_DIR, `deal-cockpit-${locale}-${theme}-${viewport.name}${variant.suffix}-next-step.png`),
            }, () => testInfo.outputPath("capture-failure-next-step.json"));

            await openSections(page);
            const panel = page.getByTestId("closing-readiness-service-unavailable");
            if (variant.panelTestId) {
              await expect(panel).toBeVisible();
              await panel.scrollIntoViewIfNeeded();
              await captureWithDiagnostics(page, {
                path: resolve(RUN_DIR, `deal-cockpit-${locale}-${theme}-${viewport.name}${variant.suffix}-panel.png`),
              }, () => testInfo.outputPath("capture-failure-panel.json"));
            } else {
              await expect(panel).toHaveCount(0);
            }
          } finally {
            await context.close();
          }
        });
      }
    }
  }
}

/**
 * SCRUM-435, painted. The step is the live one, shows the action only when the server would accept it, and nothing
 * leaks sideways in either direction or theme.
 */
for (const variant of FORWARD_VARIANTS) {
  for (const locale of LOCALES) {
    for (const theme of THEMES) {
      for (const viewport of VIEWPORTS) {
        test(`${locale} · ${theme} · ${viewport.name}px: ${variant.title}`, async ({ browser }, testInfo) => {
          const context = await newContainedContext(browser, {
            viewport: { width: viewport.width, height: viewport.height },
            colorScheme: theme,
          });
          const page = await context.newPage();
          try {
            await paint(page, locale, theme, variant.suffix);
            const main = page.getByTestId("shell-main");
            const nextStep = page.getByTestId("deal-next-step");
            await expect(nextStep).toBeVisible();
            await expect(nextStep.getByTestId("deal-next-step-action")).toHaveCount(variant.offersAction ? 1 : 0);
            await expect(page.getByTestId("deal-steps").locator('[aria-current="step"]')).toHaveCount(1);
            await expectDirection(nextStep, locale);
            await expectNoSidewaysScroll(main, viewport.width);
            await nextStep.scrollIntoViewIfNeeded();
            await captureWithDiagnostics(page, {
              path: resolve(RUN_DIR, `deal-cockpit-${locale}-${theme}-${viewport.name}${variant.suffix}.png`),
            }, () => testInfo.outputPath("capture-failure-page.json"));
          } finally {
            await context.close();
          }
        });
      }
    }
  }
}
