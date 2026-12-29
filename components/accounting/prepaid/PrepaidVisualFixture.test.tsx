/**
 * The page of costs paid in advance inside the real side bar and top bar, in both languages and every state (SCRUM-1207).
 * The answers are synthetic. With CASH_VISUAL_FIXTURE_DIR set, each page is also written out for a picture.
 */
import { act, cleanup, fireEvent } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { capture, drawInBars, saidByPage } from "../cash/__fixtures__/bars";
import {
  ACCOUNTANT, calmDay, COMPARED, compared, correction, CORRECTIONS, cost, COSTS, counted, does, failure, FAILURES, LOOKS_ONLY, NOW, people, REFUND_BANKS, request, REQUESTS,
  RUN, server, subscription,
} from "./__fixtures__/prepaidServer";

const state = vi.hoisted(() => ({ locale: "en" as "en" | "ar" }));
vi.mock("convex/react", async () => (await import("./__fixtures__/prepaidServer")).prepaidReact());
vi.mock("next/navigation", () => ({
  useParams: () => ({ orgId: "org-a" }),
  usePathname: () => "/org-a/accounting/prepaid",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  redirect: vi.fn(),
  notFound: vi.fn(),
}));
vi.mock("@clerk/nextjs", () => ({
  UserButton: () => <span className="size-9 rounded-full bg-(--show-idle)" />,
  useUser: () => ({ user: null, isLoaded: true }),
  useClerk: () => ({ signOut: vi.fn() }),
  useAuth: () => ({ isSignedIn: true, isLoaded: true }),
}));

/** Stored words are in the dealership's own language: the sample's follow the page's, so a text left untranslated shows. */
const say = (en: string, ar: string) => (state.locale === "ar" ? ar : en);
const insurance = (more: Parameters<typeof cost>[0] = {}) =>
  cost({ expenseTitle: say("Showroom insurance", "تأمين المعرض"), expenseVendor: say("Sample Insurance", "النموذج للتأمين"), ...more });
const software = (more: Parameters<typeof cost>[0] = {}) =>
  subscription({ expenseTitle: say("System subscription", "اشتراك النظام"), expenseVendor: say("Sample Software", "النموذج للبرمجيات"), ...more });
const rent = (more: Parameters<typeof cost>[0] = {}) => cost({
  _id: "cost-3" as never, expenseTitle: say("Yard rent", "إيجار الساحة"), expenseVendor: say("Sample Properties", "النموذج للعقارات"), totalMinor: 3_600_000,
  recognizedMinor: 3_600_000, monthsRecognized: 12, status: "FULLY_AMORTIZED", startYearMonth: "2025-12", lastRecognizedYearMonth: "2026-11", ...more,
});
const asked = (more: Parameters<typeof request>[0] = {}) => request({
  expenseTitle: say("Showroom insurance", "تأمين المعرض"), requestedByName: say("Sample Accountant", "محاسب النموذج"), refundMinor: 126_400, refundTaxMinor: 20_224,
  refundPaymentMethod: "CARD", reason: say("We gave up one of the two halls", "تركنا وحدة من القاعتين"), ...more,
});
function sample() {
  calmDay();
  server.permissions = ACCOUNTANT;
  server.answers[COSTS] = [insurance(), software(), rent()];
  server.answers[REFUND_BANKS] = { banks: [{ _id: "bank-main", name: say("Main account", "الحساب الرئيسي"), currency: "JOD" }], truncated: false };
  server.answers[CORRECTIONS] = [correction({ reason: say("Two months were returned", "رجعولنا شهرين"), reference: "88-41" })];
}
const behind = () => insurance({ recognizedMinor: 600_000, monthsRecognized: 6, dueMinor: 700_000, lastRecognizedYearMonth: "2026-11" });
const broken = () => insurance({ recognizedMinor: 600_000, monthsRecognized: 6, dueMinor: 700_000, openFailureCount: 2, failedMinor: 100_000, lastRecognizedYearMonth: "2026-11" });

const open = (place: number) => {
  const row = document.querySelectorAll<HTMLDetailsElement>("main details")[place]!;
  row.open = true;
  fireEvent(row, new Event("toggle"));
};
const openLast = () => open(document.querySelectorAll("main details").length - 1);
const press = (place: string, nth = 0): void => { fireEvent.click(document.querySelectorAll(place)[nth]!); };
const correcting = () => { open(0); press('main details button[aria-haspopup="dialog"]'); };
const goBack = () => press('[role="dialog"] form button[type="button"]', 1);
const TOP = 'section:has(#prepaid-status) button';
const SEND = '[role="dialog"] button[type="submit"]';
const PART = '[role="dialog"] input[type="checkbox"]';
const lost = () => Promise.reject(new Error("synthetic"));
/** Sends a refund without a clear answer. */
async function loseOne(answer: () => Promise<never> = lost) {
  correcting();
  press(PART);
  const [amount, tax] = document.querySelectorAll<HTMLInputElement>('[role="dialog"] input[inputmode="decimal"]');
  fireEvent.change(amount!, { target: { value: "126.4" } });
  fireEvent.change(tax!, { target: { value: "20.224" } });
  press('[role="dialog"] input[value="BANK_TRANSFER"]');
  fireEvent.change(document.querySelector('[role="dialog"] select')!, { target: { value: "bank-main" } });
  fireEvent.change(document.querySelector('[role="dialog"] textarea')!, { target: { value: say("Two months were returned", "رجعولنا شهرين") } });
  server.command.mockImplementationOnce(answer);
  await act(async () => { press(SEND); });
}
/** Asks for a write-off without a clear answer, and becomes the owner before it is opened again. */
async function loseWriteOff() {
  people.owner = false;
  correcting();
  press(PART, 1);
  fireEvent.change(document.querySelector('[role="dialog"] input[inputmode="decimal"]')!, { target: { value: "126.4" } });
  fireEvent.change(document.querySelector('[role="dialog"] textarea')!, { target: { value: say("The hall was closed", "سكّرنا القاعة") } });
  server.command.mockImplementationOnce(lost);
  await act(async () => { press(SEND); });
  goBack();
  people.owner = true;
  correcting();
}

type Look = Readonly<{ set?: () => void; then?: () => void | Promise<void> }>;
const LOOKS: Record<string, Look> = {
  calm: {},
  opened: { then: () => open(0) },
  missing: { set: () => { server.answers[COSTS] = [behind(), software()]; } },
  failed: {
    set: () => {
      server.answers[COSTS] = [broken(), software()];
      server.answers[FAILURES] = [failure("f-2", "2026-12", "source_expense_not_posted")];
    },
    then: () => open(0),
  },
  waiting: { set: () => { server.answers[REQUESTS] = [asked(), asked({ _id: "request-2" as never, requestedBy: "me" as never, refundMinor: 0, refundTaxMinor: 0 })]; } },
  mine: { set: () => { server.answers[REQUESTS] = [asked({ requestedBy: "me" as never })]; } },
  opening: { set: () => { server.answers[COSTS] = [insurance({ sourceKind: "OPENING" }), software()]; }, then: () => open(0) },
  part: { set: () => { server.answers[COSTS] = [insurance({ sourceKind: "UNAVAILABLE" }), software()]; }, then: () => open(0) },
  unread: { set: () => { server.answers[COSTS] = new Error("synthetic"); } },
  "reads-failed": { set: () => { for (const read of [REQUESTS, COMPARED, CORRECTIONS]) server.answers[read] = new Error("synthetic"); }, then: () => open(0) },
  loading: { set: () => { for (const read of [COSTS, REQUESTS, COMPARED]) server.answers[read] = undefined; } },
  none: { set: () => { server.answers[COSTS] = []; server.answers[COMPARED] = { currencies: [], byCurrency: {}, isReconciled: true }; } },
  "none-different": { set: () => { server.answers[COSTS] = []; server.answers[COMPARED] = compared(0, 19_500); } },
  stopped: { set: () => { server.answers[COSTS] = [insurance({ status: "CANCELLED" }), rent()]; }, then: () => open(0) },
  finished: { set: () => { server.answers[COSTS] = [rent()]; }, then: () => open(0) },
  different: { set: () => { server.answers[COMPARED] = compared(800_000, 780_500); }, then: openLast },
  view: { set: () => { server.permissions = LOOKS_ONLY; server.answers[COSTS] = [broken(), software()]; }, then: () => open(1) },
  "window-count": { set: () => { server.answers[COSTS] = [behind(), software()]; }, then: () => press(TOP) },
  "window-check": { then: () => press(TOP) },
  "window-results": {
    set: () => {
      server.answers[COSTS] = [behind(), software()];
      does[RUN] = counted({
        posted: [{ scheduleId: "cost-2" as never, title: software().expenseTitle!, monthsPosted: 2 }],
        blocked: [{ scheduleId: "cost-1" as never, title: insurance().expenseTitle!, reason: "source_expense_not_posted" }],
        upToDateCount: 3,
      });
    },
    then: async () => { press(TOP); await act(async () => { press(SEND); }); },
  },
  "window-approve": { set: () => { server.answers[REQUESTS] = [asked()]; }, then: () => press("[data-request] button") },
  "window-correct": { then: () => { correcting(); press(PART); } },
  "window-correct-all": {
    then: () => {
      correcting();
      for (const nth of [0, 1, 2]) press(PART, nth);
      press(SEND);
    },
  },
  "window-changed": {
    then: () => {
      correcting();
      server.answers[COSTS] = [insurance({ recognizedMinor: 800_000, monthsRecognized: 8 }), software(), rent()];
      press(PART, 2);
      press(SEND);
    },
  },
  "window-unanswered": { then: () => loseOne() },
  // Opened again while the first window still waits for its answer.
  "window-waits": { then: async () => { await loseOne(() => new Promise(() => {})); press(TOP); correcting(); } },
  "under-way": { then: async () => { await loseOne(() => new Promise(() => {})); press(TOP); press('[role="dialog"] form button[type="button"]'); } },
  "window-role": { then: loseWriteOff },
  unanswered: { then: async () => { await loseOne(); goBack(); } },
};

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.hasPointerCapture ??= () => false;
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.stubGlobal("localStorage", { getItem: (key: string) => (key === "autoflow-locale" ? state.locale : null), setItem: vi.fn() });
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const CASES = (["en", "ar"] as const).flatMap((locale) => Object.keys(LOOKS).map((name) => [locale, name] as const));

test.each(CASES)("%s %s is whole: every text exists, in its own language", async (locale, name) => {
  state.locale = locale;
  sample();
  LOOKS[name].set?.();
  await drawInBars("prepaid");
  await LOOKS[name].then?.();
  if (name.startsWith("window")) expect(document.querySelector('[role="dialog"]')).toBeTruthy();
  capture(`prepaid-${name}-${locale}`);
  const said = saidByPage();
  // A missing text shows its key, and a place that was not filled shows its braces.
  expect(said).not.toMatch(/Ahead[A-Z]|Books[A-Z_]|OpeningPrepaid|PaymentMethod_|WorkRetry|[{}[\]]|undefined|NaN/);
  if (locale === "ar") expect(said.replace(/JOD/g, "")).not.toMatch(/[A-Za-z]/);
  else expect(said).not.toMatch(/[\u0621-\u064a]/);
});
