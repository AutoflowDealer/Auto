import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { newContainedContext } from "../containedContext";
import { captureWithDiagnostics } from "./browserCaptureDiagnostics";

/**
 * SCRUM-1099 (decision SCRUM-1099#c26767): a cash deal's stage rail, painted under the app's own compiled `globals.css`
 * in EN (LTR) and AR (RTL) at a 390px phone and a 1280px desktop.
 *
 * The markup is the real `DealSteps` fed by `dealJourney`, written by its vitest suite (`writes the <locale> cash rail`).
 * Static: no queries, no click, no Next fonts; behaviour stays with the unit suite. Asserted: exactly the three steps a
 * live cash deal has are painted inside the viewport and none of the four lender stages is named; the second is the step
 * the deal is on; nothing scrolls sideways; the Arabic page computes `direction: rtl`. A screenshot of each combination
 * is written for a human to judge the rest. The labels are hand-written literals, not the dictionaries the render used.
 */
const LABELS = {
  en: {
    shown: ["Approval", "Handover", "Closing"],
    hidden: ["Credit decision", "Appraisal", "Approved purchase amount", "Confirm finance company payment"],
  },
  ar: {
    shown: ["الموافقة", "التسليم", "الإغلاق"],
    hidden: ["القرار الائتماني", "التخمين", "قيمة الشراء المعتمدة", "تأكيد صرف شركة التمويل"],
  },
} as const;

test("cash deal rail shows only its own steps, EN/AR phone and desktop", async ({ browser }, info) => {
  test.setTimeout(180_000);
  const root = resolve(__dirname, "../..");
  const directory = mkdtempSync(resolve(tmpdir(), "autoflow-cash-rail-paint-"));
  execFileSync(process.execPath, [resolve(root, "node_modules/vitest/vitest.mjs"), "run", "--maxWorkers=1",
    "components/applications/cockpit/cashDealRailHidden.test.tsx", "-t", "cash rail for the visual gate"], {
    cwd: root, env: { ...process.env, CASH_RAIL_VISUAL_FIXTURE_DIR: directory },
    stdio: "inherit", timeout: 120_000,
  });
  expect(readdirSync(directory).sort()).toEqual(["cash-rail-ar.html", "cash-rail-en.html"]);
  const here = createRequire(__filename);
  const entry = here.resolve("@tailwindcss/postcss");
  const tailwindModule = here(entry);
  const tailwind = typeof tailwindModule === "function" ? tailwindModule : tailwindModule.default;
  const postcss = here(createRequire(entry).resolve("postcss"));
  const input = resolve(root, "app/globals.css");
  const css = (await postcss([tailwind({ base: root })]).process(readFileSync(input, "utf8"), { from: input })).css;
  for (const locale of ["en", "ar"] as const) {
    for (const width of [390, 1280]) {
      const context = await newContainedContext(browser, { viewport: { width, height: 900 } });
      try {
        const page = await context.newPage();
        const rail = readFileSync(resolve(directory, `cash-rail-${locale}.html`), "utf8");
        await page.setContent(`<!doctype html><html lang="${locale}" dir="${locale === "ar" ? "rtl" : "ltr"}"><body>` +
          `<main class="p-3 sm:p-4 md:p-6">${rail}</main></body></html>`);
        await page.addStyleTag({ content: css });
        const railList = page.getByTestId("deal-steps");
        await expect(railList).toBeVisible();
        const nodes = railList.getByRole("listitem");
        await expect(nodes).toHaveCount(3);
        for (const [index, label] of LABELS[locale].shown.entries()) {
          const node = nodes.nth(index);
          await expect(node).toBeVisible();
          await expect(node).toContainText(label);
          const box = await node.boundingBox();
          if (!box) throw new Error(`step ${index + 1} has no box`);
          expect(box.x).toBeGreaterThanOrEqual(0);
          expect(box.x + box.width).toBeLessThanOrEqual(width);
        }
        for (const label of LABELS[locale].hidden) await expect(page.getByText(label)).toHaveCount(0);
        await expect(nodes.nth(1)).toHaveAttribute("aria-current", "step");
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
        expect(await railList.evaluate((node) => getComputedStyle(node).direction)).toBe(locale === "ar" ? "rtl" : "ltr");
        await captureWithDiagnostics(page, { path: info.outputPath(`cash-rail-${locale}-${width}.png`), fullPage: true, animations: "disabled" }, () => info.outputPath(`capture-failure-${locale}-${width}.json`));
      } finally { await context.close(); }
    }
  }
});
