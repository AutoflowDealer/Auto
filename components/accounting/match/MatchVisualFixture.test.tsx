/**
 * The page that matches a bank statement inside the real side bar and top bar, in both languages and every state
 * (SCRUM-1207). The answers are synthetic. With CASH_VISUAL_FIXTURE_DIR set, each page is also written out for a picture.
 */
import { cleanup, fireEvent, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { capture, drawInBars, saidByPage } from "../cash/__fixtures__/bars";
import { ACCOUNTANT, december, LOOKS_ONLY, NOW, server } from "../cash/__fixtures__/cashServer";
import { chosen, CHOSEN, found, FOUND, line, LINES, ours, REFUND, RETURNS, usualStatement } from "./__fixtures__/matchServer";

const state = vi.hoisted(() => ({ locale: "en" as "en" | "ar" }));
vi.mock("convex/react", async () => (await import("../cash/__fixtures__/cashServer")).convexReact());
vi.mock("next/navigation", () => ({
  useParams: () => ({ orgId: "org-a" }),
  usePathname: () => "/org-a/accounting/match",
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

function sample() {
  usualStatement();
  const rent = line("rent", -350_000, { description: say("Transfer out 7731", "حوالة صادرة 7731") });
  const deposit = line("deposit", 1_500_000, { description: say("Cash deposit at the branch", "إيداع نقدي بالفرع"), statementDate: december(21) });
  const fee = line("fee", -2_500, { description: say("Account fee", "عمولة حساب"), statementDate: december(22) });
  const cards = line("cards", 90_000, { description: say("Card sales", "مبيعات بطاقات"), status: "MATCHED", matchedJournalLineId: "j-9" });
  const back = line("back", 200_000, {
    description: say("Transfer returned", "حوالة راجعة"), status: "MATCHED", matchedJournalLineId: "j-8", openingDepositRefundReturnEventId: "event-1",
  });
  const stamp = line("stamp", -1_000, { description: say("Stamp", "طوابع"), status: "IGNORED", ignoreReason: say("Belongs to the owner's account", "لحساب صاحب المعرض") });
  Object.assign(server.answers, {
    [CHOSEN]: chosen({ name: say("Main account", "الحساب الرئيسي") }),
    [LINES]: [rent, deposit, fee, cards, back, stamp],
    [FOUND]: [
      found(rent, ours("j-1", say("Showroom rent", "إيجار المعرض"))),
      found(deposit, ours("j-2", say("Sale of a car", "بيع سيارة")), ours("j-3", "", 21)),
      found(fee),
    ],
  });
}

const LEFT = 'section[aria-labelledby="match-left"] li';
const press = (place: string): void => { fireEvent.click(document.querySelector(place)!); };
const pressLast = (place: string): void => { fireEvent.click([...document.querySelectorAll(place)].at(-1)!); };
const openRows = () => {
  for (const row of document.querySelectorAll<HTMLDetailsElement>("main details")) {
    row.open = true;
    fireEvent(row, new Event("toggle"));
  }
};
const settled = () => {
  server.answers[LINES] = (server.answers[LINES] as ReturnType<typeof line>[]).filter(({ status }) => status !== "UNMATCHED");
  server.answers[FOUND] = [];
};
/** What the server finds for the deposit, and nothing for the other lines. */
const depositHas = (...ofOurs: Parameters<typeof ours>[]) => () => {
  const [rent, deposit, fee] = server.answers[LINES] as ReturnType<typeof line>[];
  server.answers[FOUND] = [found(rent!), found(deposit!, ...ofOurs.map((one) => ours(...one))), found(fee!)];
};
const many = () => {
  const names = [say("Sale of a car", "بيع سيارة"), say("Customer payment", "دفعة زبون"), say("Deposit", "عربون"), say("Late payment", "دفعة متأخرة"), say("Transfer", "حوالة"), say("Refund", "ردّ")];
  depositHas(...names.map((name, index): Parameters<typeof ours> => [`j-${index}`, name, 21 - index]))();
};
const alike = () => {
  const sale = say("Sale of a car", "بيع سيارة");
  depositHas(["j-2", sale, 20], ["j-3", say("Customer payment", "دفعة زبون"), 20], ["j-4", sale, 20])();
};
/** Opens the upload window with a file, and waits until its columns can be chosen. */
async function openFile(text: string) {
  press("main button[aria-haspopup]");
  fireEvent.change(document.querySelector('[role="dialog"] input[type="file"]')!, { target: { files: [new File([text], say("bank.csv", "2026-12.csv"))] } });
  await waitFor(() => expect(document.querySelectorAll('[role="dialog"] select')).toHaveLength(3));
  // What is chosen in a list is not part of the written page by itself.
  for (const { options, selectedIndex } of document.querySelectorAll<HTMLSelectElement>('[role="dialog"] select')) options[selectedIndex]!.setAttribute("selected", "");
}
async function chooseFile() {
  await openFile(say(
    "Date,Description,Amount\n2026-12-23,Transfer in,1250.500\n2026-12-24,Fee,-2.5\n2026-12-25,Reference,1e308\n,Total,1248\n",
    "التاريخ,البيان,المبلغ\n2026-12-23,حوالة واردة,1250.500\n2026-12-24,عمولة,-2.5\n2026-12-25,رقم مرجعي,1e308\n,المجموع,1248\n",
  ));
  expect(document.querySelectorAll('[role="dialog"] li')).toHaveLength(2);
}
/** A file with two columns only, so the amount has none until a person chooses it. */
const chooseNarrowFile = () => openFile(say("Date,Reference\n2026-12-23,12345\n", "التاريخ,رقم المرجع\n2026-12-23,12345\n"));

type Look = Readonly<{ set?: () => void; then?: () => void | Promise<void> }>;
const LOOKS: Record<string, Look> = {
  ready: {},
  returns: { set: () => { server.permissions = RETURNS; }, then: openRows },
  opened: { then: openRows },
  settled: { set: settled },
  "no-search": { set: () => { server.answers[FOUND] = new Error("synthetic"); } },
  looking: { set: () => { server.answers[FOUND] = undefined; } },
  empty: { set: () => { Object.assign(server.answers, { [LINES]: [], [FOUND]: [] }); } },
  "no-bank": { set: () => { server.answers[CHOSEN] = null; } },
  failed: { set: () => { server.answers[LINES] = new Error("synthetic"); } },
  loading: { set: () => { server.answers[CHOSEN] = undefined; } },
  view: { set: () => { server.permissions = LOOKS_ONLY; } },
  "view-empty": { set: () => { server.permissions = LOOKS_ONLY; Object.assign(server.answers, { [LINES]: [], [FOUND]: [] }); } },
  "window-match": { then: () => press("section:has(#match-status) button") },
  "window-pick": { then: () => press(`${LEFT}:nth-child(2) button`) },
  many: { set: many },
  "window-many": { set: many, then: () => press(`${LEFT}:nth-child(2) button`) },
  "window-alike": { set: alike, then: () => press(`${LEFT}:nth-child(2) button`) },
  "window-skip": { then: () => pressLast(`${LEFT}:nth-child(3) button`) },
  "window-undo": { then: () => { openRows(); press("main details li button"); } },
  "window-upload": { then: () => press("main button[aria-haspopup]") },
  "window-file": { then: chooseFile },
  "window-column": { then: chooseNarrowFile },
  "window-column-asked": {
    then: async () => {
      await chooseNarrowFile();
      press('[role="dialog"] button[type="submit"]');
      await waitFor(() => expect(document.querySelectorAll('[role="dialog"] [role="alert"]')).toHaveLength(1));
    },
  },
  "window-refund": {
    set: () => { server.permissions = RETURNS; server.answers[REFUND] = new Error("synthetic"); },
    then: () => { openRows(); press("main details li:nth-child(2) button"); },
  },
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

test.each(CASES)("%s match %s is whole: every text exists, in its own language", async (locale, name) => {
  Object.assign(state, { locale });
  sample();
  server.permissions = ACCOUNTANT;
  LOOKS[name].set?.();
  await drawInBars("match");
  await LOOKS[name].then?.();
  capture(`match-${name}-${locale}`);
  expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(name.startsWith("window-") ? 1 : 0);
  const said = saidByPage();
  // A missing text shows its key, and a place that was not filled shows its braces.
  expect(said).not.toMatch(/Match[A-Z]|Books[A-Z_]|OpeningRefund|CashPage|WorkRetry|ServerError|[{}[\]]|undefined|NaN/);
  if (locale === "ar") expect(said.replace(/JOD|CSV|\.csv|\.xlsx/g, "")).not.toMatch(/[A-Za-z]/);
  else expect(said).not.toMatch(/[\u0621-\u064a]/);
});
