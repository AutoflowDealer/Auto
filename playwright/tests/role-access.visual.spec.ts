import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { test, expect, type TestInfo } from "@playwright/test";
import { newContainedContext } from "../containedContext";
import { captureWithDiagnostics } from "../visual/browserCaptureDiagnostics";

// Actual component markup and compiled app CSS. No authentication, app shell,
// hydration or backend is claimed. Live role replays remain separate tests.
const ROOT = resolve(__dirname, "../..");
const STATES = ["denied-expenses", "deposit-loading", "deposit-empty", "lead-source", "sales-empty", "quote-choice", "lead-reader", "lead-reader-detail", "marketplace-reply", "lead-source-loading", "quote-status-loading", "marketplace-default"] as const;
type State = typeof STATES[number];
let fixtures = "", css = "";
test.beforeAll(async () => {
  // The fixture child has its own 120s deadline; allow CSS compilation and
  // inventory checks to finish within a separate, bounded hook deadline.
  test.setTimeout(180_000);
  fixtures = mkdtempSync(resolve(tmpdir(), "autoflow-role-paint-"));
  execFileSync(process.execPath, [resolve(ROOT, "node_modules/vitest/vitest.mjs"), "run", "--maxWorkers=1",
    "components/auth/RoleAccessVisualFixture.test.tsx"], {
    cwd: ROOT, env: { ...process.env, ROLE_ACCESS_VISUAL_FIXTURE_DIR: fixtures }, stdio: "inherit", timeout: 120_000,
  });
  const expected = [...STATES, ...Object.keys(marketText)].flatMap(state => ["en", "ar"].map(locale => `${state}-${locale}.html`)).sort();
  expect(readdirSync(fixtures).sort()).toEqual(expected);
  for (const file of expected) expect(readFileSync(resolve(fixtures, file), "utf8").trim().length).toBeGreaterThan(0);
  const here = createRequire(__filename), entry = here.resolve("@tailwindcss/postcss"), tailwindModule = here(entry);
  const tailwind = typeof tailwindModule === "function" ? tailwindModule : tailwindModule.default;
  const postcss = here(createRequire(entry).resolve("postcss")), input = resolve(ROOT, "app/globals.css");
  css = (await postcss([tailwind({ base: ROOT })]).process(readFileSync(input, "utf8"), { from: input })).css;
  expect(css).toContain("--background");
});

// Role paint uses its own two widths and a separate role-access-* artifact inventory.
const marketWidths = [320, 390, 1440] as const;

function checkMarketFrames(info: TestInfo) {
  const expected = ["market-list", "market-review", "market-empty", "market-loading", "market-failed"].flatMap(state =>
    ["en", "ar"].flatMap(locale => ["light", "dark"].flatMap(theme =>
      marketWidths.map(width => `${state}-${locale}-${theme}-${width}.png`))));
  const frames = readdirSync(info.outputDir).filter(name => name.startsWith("market-"));
  expect(frames.sort()).toEqual(expected.sort());
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  for (const name of frames) {
    const bytes = readFileSync(info.outputPath(name));
    expect(bytes.length, name).toBeGreaterThan(signature.length);
    expect(bytes.subarray(0, signature.length), name).toEqual(signature);
  }
}

const marketText = {
  "market-list": ["Synthetic Buyer", "Synthetic Buyer"],
  "market-review": ["Send the offer", "ابعت العرض"],
  "market-empty": ["No requests yet", "ما في طلبات لسا"],
  "market-loading": ["Reading the market requests…", "عم نقرأ طلبات السوق…"],
  "market-failed": ["We could not read the trade-ins.", "ما قدرنا نقرأ طلبات التبديل."],
} as const;

test("market requests fit the shell and show an exact trade-in review", async ({ browser }, info) => {
  test.setTimeout(180_000);
  for (const locale of ["en", "ar"]) {
    const dir = locale === "ar" ? "rtl" : "ltr";
    for (const width of marketWidths) {
      const context = await newContainedContext(browser, { viewport: { width, height: 900 } });
      try {
        const page = await context.newPage();
        for (const [state, labels] of Object.entries(marketText)) {
          const body = readFileSync(resolve(fixtures, `${state}-${locale}.html`), "utf8");
          await page.setContent(`<!doctype html><html lang="${locale}" dir="${dir}"><head><style>${css}</style></head><body>${body}</body></html>`);
          await expect(page.getByText(labels[locale === "ar" ? 1 : 0]).first()).toBeAttached();
          if (state === "market-review") {
            await expect(page.getByRole("dialog")).toContainText("8,249.999");
            await expect(page.getByRole("dialog")).toContainText(locale === "ar" ? "120,000 كم" : "120,000 km");
            await expect(page.getByRole("dialog")).toHaveCSS("direction", dir);
          }
          if (state === "market-list") await expect(page.locator("summary")).toHaveCount(2);
          for (const theme of ["light", "dark"]) {
            await page.evaluate(dark => document.documentElement.classList.toggle("dark", dark), theme === "dark");
            const id = `${state}-${locale}-${theme}-${width}`;
            const overflow = await page.evaluate(() => [...document.querySelectorAll("html,main,summary,[role=dialog]")]
              .filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.tagName));
            expect(overflow, id).toEqual([]);
            await captureWithDiagnostics(page, {
              path: info.outputPath(`${id}.png`), fullPage: true, animations: "disabled",
            }, () => info.outputPath(`failure-${id}.json`));
          }
        }
      } finally { await context.close(); }
    }
  }
  checkMarketFrames(info);
});

// Literals are written independently of the markup and dictionary producer.
const COPY = {
  "denied-expenses": { en: "Access Not Allowed", ar: "الوصول غير مسموح" },
  "deposit-empty": { en: "No requests are waiting for you.", ar: "ما في طلبات ناطرة قرارك." },
  "sales-empty": { en: "No sales found.", ar: "ما في بيوع مسجلة." },
  "lead-source": { en: "How they reached us", ar: "كيف وصلنا" },
  "quote-choice": { en: "Synthetic eligibility", ar: "Synthetic eligibility" },
  "lead-reader": { en: "There is nobody to follow up.", ar: "ما في حدا لازم تتابعوه." },
  "lead-reader-detail": { en: "Synthetic Buyer", ar: "Synthetic Buyer" },
  "marketplace-reply": { en: "Not available", ar: "مش متوفرة" },
  "lead-source-loading": { en: "How they reached us", ar: "كيف وصلنا" },
  "quote-status-loading": { en: "Loading customer statuses…", ar: "جارٍ تحميل حالات العميل…" },
  "marketplace-default": { en: "We have a similar one", ar: "عنا سيارة مشابهة" },
} as const;

async function paint(browser: Parameters<typeof newContainedContext>[0], info: TestInfo, states: readonly State[]) {
  for (const locale of ["en", "ar"] as const) {
    for (const width of [375, 1440]) {
      for (const state of states) {
        const context = await newContainedContext(browser, { viewport: { width, height: 900 } });
        try {
          const page = await context.newPage(), body = readFileSync(resolve(fixtures, `${state}-${locale}.html`), "utf8");
          await page.setContent(`<!doctype html><html lang="${locale}" dir="${locale === "ar" ? "rtl" : "ltr"}"><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style></head><body class="antialiased">${body}</body></html>`);
          expect(await page.locator("body").evaluate(node => getComputedStyle(node).direction)).toBe(locale === "ar" ? "rtl" : "ltr");
          if (state === "deposit-loading") {
            await expect(page.getByTestId("approvals-loading")).toBeVisible();
            await expect(page.getByText(COPY["deposit-empty"][locale], { exact: true })).toHaveCount(0);
          } else {
            // Some screens paint a hidden counterpart for another width; require
            // the actual painted copy rather than choosing the first DOM node.
            await expect(page.getByText(COPY[state][locale], { exact: true }).filter({ visible: true }).first()).toBeVisible();
          }
          if (state === "deposit-empty") await expect(page.getByTestId("approvals-loading")).toHaveCount(0);
          if (state === "sales-empty") await expect(page.getByRole("dialog", { includeHidden: true })).toHaveCount(0);
          if (state === "lead-reader") {
            await expect(page.getByRole("button", { name: locale === "en" ? "Add a lead" : "ضيف مهتم" })).toHaveCount(0);
            await expect(page.getByRole("dialog", { includeHidden: true })).toHaveCount(0);
          }
          if (state === "lead-reader-detail") {
            await expect(page.getByRole("heading", { name: "Synthetic Buyer", exact: true })).toBeVisible();
            await expect(page.getByRole("dialog", { includeHidden: true })).toHaveCount(0);
          }
          if (state === "marketplace-reply") {
            await expect(page.getByRole("button", { name: locale === "en" ? "Save the answer" : "سجّل الرد", exact: true })).toBeEnabled();
            await expect(page.getByRole("radio", { name: COPY[state][locale], exact: true })).toBeChecked();
            // The kind is the only choice: no car and no price goes with this answer.
            await expect(page.getByRole("dialog").getByRole("combobox")).toHaveCount(0);
            await expect(page.getByRole("dialog").getByRole("textbox")).toHaveCount(1);
          }
          if (state === "lead-source-loading") {
            await expect(page.getByRole("dialog")).toBeVisible();
            await expect(page.getByRole("combobox", { name: COPY[state][locale] }).locator("option")).toHaveCount(0);
          }
          if (state === "quote-status-loading") {
            await expect(page.getByText(locale === "en" ? "No customer statuses configured yet — set them up in Settings, under Lead sources." : "لم يتم تكوين حالات العميل بعد — قم بإعدادها في الإعدادات، في صفحة «من وين بيجوا المهتمين».", { exact: true })).toHaveCount(0);
          }
          if (state === "marketplace-default") {
            await expect(page.getByRole("radio", { name: COPY[state][locale], exact: true })).toBeChecked();
            await expect(page.getByRole("radio", { name: locale === "en" ? "We have this car" : "عنا نفس السيارة", exact: true })).toHaveCount(0);
          }
          if (state === "lead-source") {
            await expect(page.getByRole("dialog")).toHaveCSS("opacity", "1");
            await expect(page.getByRole("combobox", { name: COPY[state][locale] }).locator("option", { hasText: "Synthetic configured channel" })).toHaveCount(1);
          }
          expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${state} fits ${width}px`).toBe(true);
          await captureWithDiagnostics(page, {
            path: info.outputPath(`role-access-${state}-${locale}-${width}.png`), fullPage: true, animations: "disabled",
          }, () => info.outputPath(`capture-failure-role-access-${state}-${locale}-${width}.json`));
        } finally { await context.close(); }
      }
    }
  }
}

test("PR screen paint refuses expenses before protected subscriptions", async ({ browser }, info) => {
  await paint(browser, info, ["denied-expenses"]);
});
test("PR screen paint distinguishes loading and empty deposit queues", async ({ browser }, info) => {
  await paint(browser, info, ["deposit-loading", "deposit-empty"]);
});
test("PR screen paint preserves Reception configured lead sources", async ({ browser }, info) => {
  await paint(browser, info, ["lead-source"]);
});
test("PR screen paint preserves accountant sales and quote choices", async ({ browser }, info) => {
  await paint(browser, info, ["sales-empty", "quote-choice"]);
});
test("PR screen paint keeps lead readers out of create actions", async ({ browser }, info) => {
  await paint(browser, info, ["lead-reader"]);
});
test("PR screen paint opens a marketplace-only non-vehicle reply", async ({ browser }, info) => {
  await paint(browser, info, ["marketplace-reply"]);
});
test("PR screen paint does not invent lead choices while loading", async ({ browser }, info) => {
  await paint(browser, info, ["lead-source-loading"]);
});
test("PR screen paint distinguishes quote status loading from empty", async ({ browser }, info) => {
  await paint(browser, info, ["quote-status-loading"]);
});
test("PR screen paint gives inventory-free responders a non-vehicle default", async ({ browser }, info) => {
  await paint(browser, info, ["marketplace-default"]);
});

test("PR screen paint opens a lead detail for a reader without edit pickers", async ({ browser }, info) => {
  await paint(browser, info, ["lead-reader-detail"]);
});
