import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { test, expect } from "@playwright/test";
import { newContainedContext } from "../containedContext";
import { captureWithDiagnostics } from "./browserCaptureDiagnostics";

/**
 * SCRUM-831: the manager's customer-credit refunds on the Approvals page (the request on top, the
 * rows under it, and the dialog that asks once more), painted. EN and AR x 390px and 1280px, under
 * the permission sets of the shipped default MANAGER and ACCOUNTANT role templates.
 *
 * jsdom proves the wiring; it cannot prove that a request fits a phone, that the reason it cannot be
 * approved is seen, or that the page mirrors under RTL. The markup comes from
 * `components/accounting/RefundApprovalQueueVisualFixture.test.tsx` (the real Approvals page, real
 * dictionaries) and is painted under the app's own compiled `globals.css`.
 *
 * Asserted (oracle-independent): the hand-written EN/AR literals below paint; each action is there
 * or absent as the state demands and sits inside the viewport; the page never scrolls sideways; the
 * computed direction is the one asked for. A screenshot per combination goes to
 * `test-results/refund-approval-visual/`.
 *
 * Limits (a STATIC bridge, not a signed-in session): Next fonts are not loaded, the side bar and top
 * bar are not reproduced, and Convex/Clerk are stubbed in the fixture.
 */

const ROOT = resolve(__dirname, "../..");
const OUT_DIR = resolve(ROOT, "test-results/refund-approval-visual");
const FIXTURES = resolve(OUT_DIR, "fixtures");

const LOCALES = ["en", "ar"] as const;
type Locale = (typeof LOCALES)[number];
const VIEWPORTS = [
  { name: "390", width: 390, height: 844 },
  { name: "1280", width: 1280, height: 900 },
] as const;

/** Hand-written literals (lib/i18n/domains/sales/approvals.ts): independent of the render. */
const LITERAL = {
  question: { en: "Return 1,250 JOD to Layla Haddad?", ar: "نرجّع 1,250 د.أ لـ Layla Haddad؟" },
  paused: {
    en: "Returning money here is off during the pilot, so it cannot be approved now. You can refuse it, or leave it waiting.",
    ar: "رد الفلوس من هون مسكّر بالفترة التجريبية، فما بتقدر توافق هلأ. بتقدر ترفض، أو تتركه ناطر.",
  },
  others: { en: "Waiting for someone else", ar: "ناطرة حدا غيرك" },
  own: { en: "They are yours or about you, so somebody else decides them.", ar: "هدول إلك أو بخصّوك، فغيرك بيقرر فيهم." },
  ownReason: { en: "Duplicate receipt.", ar: "Duplicate receipt." },
  loading: { en: "Loading the requests…", ar: "عم نجيب الطلبات…" },
  empty: { en: "No requests are waiting for you.", ar: "ما في طلبات ناطرة قرارك." },
  unread: {
    en: "We could not read these: Money back to a customer. There may be more requests than the ones here.",
    ar: "ما قدرنا نقرأ هدول: رد فلوس لعميل. ممكن يكون في طلبات أكثر من اللي ظاهرة.",
  },
  loadFailed: {
    en: "The requests could not be loaded, so we do not know what is waiting.",
    ar: "ما قدرنا نجيب الطلبات، فما بنعرف شو ناطر.",
  },
  costs: { en: "Is it right that nothing was spent on deal D-001042?", ar: "صح إنه ما اندفع شي على الصفقة D-001042؟" },
  note: {
    en: "Team requests waiting for your decision. Payroll is approved on its own page.",
    ar: "طلبات الفريق اللي ناطرة قرارك. الرواتب بتتوافق من صفحتها.",
  },
  reason: {
    en: "Customer withdrew from the purchase and asked for the cheque amount back.",
    ar: "Customer withdrew from the purchase and asked for the cheque amount back.",
  },
} as const;
type Literal = keyof typeof LITERAL;

/** The approve button also carries the amount, so it matches by how it starts. */
const BUTTON = {
  approve: { en: /^Approve returning/, ar: /^وافق نرجّع/ },
  refuse: { en: /^Refuse$/, ar: /^ارفض$/ },
  confirmCosts: { en: /^Confirm nothing was spent$/, ar: /^أكّد، ما اندفع شي$/ },
  tryAgain: { en: /^Try again$/, ar: /^جرّب كمان مرة$/ },
} as const;
type Button = keyof typeof BUTTON;

/** `buttons` are shown and can be pressed; every other button of the table must not render at all. */
const STATES: ReadonlyArray<{ name: string; shows: readonly Literal[]; absent?: readonly Literal[]; buttons: readonly Button[] }> = [
  { name: "cash-no-cost-approval-only", shows: ["costs"], absent: ["empty"], buttons: ["confirmCosts"] },
  { name: "manager-pilot", shows: ["question", "paused", "reason", "others"], buttons: ["refuse"] },
  { name: "manager-pilot-refuse", shows: ["question", "reason"], buttons: ["refuse"] },
  { name: "manager-own", shows: ["own", "ownReason", "empty"], absent: ["paused"], buttons: [] },
  { name: "manager-open", shows: ["question", "reason", "others"], absent: ["paused"], buttons: ["approve", "refuse"] },
  { name: "manager-open-approve", shows: ["question", "reason"], absent: ["paused"], buttons: ["approve"] },
  { name: "manager-empty", shows: ["empty"], absent: ["paused", "others", "question"], buttons: [] },
  // The words are for screen readers; what is seen is the grey shape of a request.
  { name: "manager-loading", shows: ["loading"], absent: ["empty", "question"], buttons: [] },
  { name: "manager-refunds-unread", shows: ["unread"], absent: ["empty"], buttons: [] },
  { name: "manager-failed", shows: ["loadFailed"], absent: ["empty", "question"], buttons: ["tryAgain"] },
  { name: "accountant", shows: ["note", "empty"], absent: ["question", "paused", "others"], buttons: [] },
];
let css = "";

test.beforeAll(async () => {
  mkdirSync(FIXTURES, { recursive: true });
  execFileSync(
    process.execPath,
    [
      resolve(ROOT, "node_modules/vitest/vitest.mjs"),
      "run",
      "components/accounting/RefundApprovalQueueVisualFixture.test.tsx",
      "--maxWorkers=1",
    ],
    {
      cwd: ROOT,
      env: { ...process.env, REFUND_APPROVAL_VISUAL_FIXTURE: "1", REFUND_APPROVAL_VISUAL_FIXTURE_DIR: FIXTURES },
      stdio: "inherit",
    },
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

/** The page cancels the shell's padding, so the shell's own padding steps stand around it here too. */
function documentFor(name: string, locale: Locale): string {
  const file = resolve(FIXTURES, `${name}-${locale}.html`);
  expect(existsSync(file), `bridge did not write ${file}`).toBe(true);
  const body = readFileSync(file, "utf8");
  const dir = locale === "ar" ? "rtl" : "ltr";
  return `<!doctype html>
<html dir="${dir}" lang="${locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style></head>
<body class="${locale === "ar" ? "font-cairo" : "font-inter"} antialiased"><main class="p-3 sm:p-4 md:p-6 lg:p-8" data-testid="surface">${body}</main></body></html>`;
}

for (const locale of LOCALES) {
  for (const viewport of VIEWPORTS) {
    for (const state of STATES) {
      test(`${state.name} · ${locale} · ${viewport.name}px`, async ({ browser }, testInfo) => {
        const context = await newContainedContext(browser, { viewport: { width: viewport.width, height: viewport.height } });
        const page = await context.newPage();
        try {
          const file = resolve(FIXTURES, `page-${state.name}-${locale}-${viewport.name}.html`);
          writeFileSync(file, documentFor(state.name, locale));
          await page.goto(`file:///${file.replace(/\\/g, "/")}`);

          const dir = locale === "ar" ? "rtl" : "ltr";
          expect(await page.evaluate(() => getComputedStyle(document.body).direction)).toBe(dir);

          for (const key of state.shows) {
            await expect(page.getByText(LITERAL[key][locale], { exact: true }).filter({ visible: true }).first(), `${key} paints`).toBeVisible();
          }
          for (const key of state.absent ?? []) {
            await expect(page.getByText(LITERAL[key][locale], { exact: true }), `${key} is absent`).toHaveCount(0);
          }
          // No raw server English ever reaches the operator.
          await expect(page.getByText("(server English)")).toHaveCount(0);

          for (const key of Object.keys(BUTTON) as Button[]) {
            const buttons = page.getByRole("button", { name: BUTTON[key][locale] });
            if (!state.buttons.includes(key)) {
              await expect(buttons, `${key} is not offered`).toHaveCount(0);
              continue;
            }
            const first = buttons.first();
            await expect(first, `${key} is shown`).toBeVisible();
            await expect(first, `${key} can be pressed`).toBeEnabled();
            // A decision control must be fully reachable on a phone, not clipped by its request.
            const box = await first.boundingBox();
            expect(box, `${key} has a box`).not.toBeNull();
            expect(box!.x, `${key} starts inside the viewport`).toBeGreaterThanOrEqual(0);
            expect(box!.x + box!.width, `${key} ends inside the viewport`).toBeLessThanOrEqual(viewport.width);
          }

          const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
          );
          expect(overflow, "sideways scroll").toBeLessThanOrEqual(0);

          await captureWithDiagnostics(page, {
            path: resolve(OUT_DIR, `shot-${state.name}-${locale}-${viewport.name}.png`),
            fullPage: true,
          }, () => testInfo.outputPath("capture-failure.json"));
        } finally {
          await context.close();
        }
      });
    }
  }
}
