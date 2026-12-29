/**
 * The partners page inside the real side bar and top bar, in both languages and every state (SCRUM-1207). The answers are
 * synthetic. With CASH_VISUAL_FIXTURE_DIR set, each page is also written out for a picture.
 */
import { cleanup, fireEvent, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { accountingPartnersEn } from "@/lib/i18n/domains/accountingPartners";
import { capture, drawInBars, saidByPage } from "../cash/__fixtures__/bars";
import { ACCOUNTANT, BOOKKEEPER, LOOKS_ONLY, NOW, OWN_CURRENCY, server } from "../cash/__fixtures__/cashServer";
import {
  BANKS, CONTEXT, HISTORY, openingOf, page, partner, PARTNERS, PLANS, plan, rana, SAMI, tx, UNCERTAIN, usualDay,
} from "./__fixtures__/partnersServer";

const state = vi.hoisted(() => ({ locale: "en" as "en" | "ar" }));
vi.mock("convex/react", async () => (await import("./__fixtures__/partnersServer")).convexReact());
vi.mock("next/navigation", () => ({
  useParams: () => ({ orgId: "org-a" }),
  usePathname: () => "/org-a/accounting/partners",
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
const sami = (more = {}) => partner({ partnerName: say("Sami Haddad", "سامي حداد"), ...more });
const second = (more = {}) => rana({ partnerName: say("Rana Khoury", "رنا خوري"), ...more });
const waiting = (more = {}) => plan({ supportingReference: say("Lawyer's file 12", "ملف المحامي 12"), ...more });
const moves = () => [
  tx("DRAW", 5_000_000, 20, { notes: say("House expenses", "مصاريف البيت") }),
  tx("CONTRIBUTION", 10_000_000, 3, { paymentMethod: "BANK_TRANSFER", notes: say("For the new lot", "للساحة الجديدة") }),
];
function sample() {
  usualDay();
  server.permissions = ACCOUNTANT;
  server.answers[PARTNERS] = [sami(), second()];
  server.answers[HISTORY] = ({ partnerId }: { partnerId?: string }) => (partnerId === SAMI ? moves() : []);
  server.answers[BANKS] = { banks: [{ _id: "bank-main", name: say("Main account", "الحساب الرئيسي"), currency: "JOD" }], truncated: false };
}

const all = <T extends Element>(place: string) => Array.from(document.querySelectorAll<T>(place));
const PAGE = "[data-accounting-page=partners]";
const openRow = (index: number) => {
  const row = all<HTMLDetailsElement>(`${PAGE} details`).at(index)!;
  row.open = true;
  fireEvent(row, new Event("toggle"));
};
const press = (place: string, index = 0) => { fireEvent.click(all<HTMLElement>(place).at(index)!); };
const write = (index: number, value: string) => fireEvent.change(all<HTMLInputElement>('[role=dialog] input:not([type=radio])').at(index)!, { target: { value } });
const choose = (index: number) => press("[role=dialog] input[type=radio]", index);
const next = async () => {
  press("[role=dialog] button[type=submit]");
  await waitFor(() => expect(document.querySelector("[role=dialog] [tabindex='-1']")).toBeTruthy());
};
const windowOf = (index: number) => {
  openRow(0);
  press(`${PAGE} details[open] button[aria-haspopup=dialog]`, index);
};
const add = () => press("main button[aria-haspopup=dialog]");
const settle = () => {
  openRow(-1);
  press(`${PAGE} details[open] button[aria-haspopup=dialog]`);
};

type Look = Readonly<{ set?: () => void; then?: () => void | Promise<void> }>;
const LOOKS: Record<string, Look> = {
  main: {},
  opened: { then: () => openRow(0) },
  one: { set: () => { server.answers[PARTNERS] = [sami()]; } },
  unsure: { set: () => { server.answers[PARTNERS] = [sami(), second(UNCERTAIN)]; }, then: () => openRow(1) },
  below: { set: () => { server.answers[PARTNERS] = [sami({ balanceMinor: -45_000_000 }), second()]; } },
  more: { set: () => { server.answers[PARTNERS] = page([sami(), second()], "CanLoadMore"); } },
  empty: { set: () => { server.answers[PARTNERS] = []; } },
  loading: { set: () => { for (const read of [PARTNERS, CONTEXT, PLANS]) server.answers[read] = undefined; }, then: () => openRow(-1) },
  failed: { set: () => { for (const read of [PARTNERS, CONTEXT, PLANS]) server.answers[read] = new Error("synthetic"); }, then: () => openRow(-1) },
  "moves-failed": { set: () => { server.answers[HISTORY] = new Error("synthetic"); }, then: () => openRow(0) },
  view: { set: () => { server.permissions = LOOKS_ONLY; }, then: () => openRow(0) },
  closed: { then: () => { openRow(-1); openRow(-2); } },
  "old-decide": { set: () => { server.answers[PLANS] = [waiting()]; } },
  "old-own": { set: () => { server.answers[PLANS] = [waiting({ createdBy: openingOf().actorId })]; } },
  "old-done": { set: () => { server.answers[PLANS] = [waiting({ status: "APPROVED" })]; }, then: () => openRow(-1) },
  "old-no-costs": { set: () => { server.permissions = ACCOUNTANT.filter((one) => one !== "view:cost_price"); server.answers[PLANS] = [waiting({ status: "APPROVED" })]; }, then: () => openRow(-1) },
  "window-put": { then: () => { windowOf(0); write(0, "500"); choose(1); } },
  "window-take": { then: () => windowOf(1) },
  "window-too-much": { then: async () => {
    windowOf(1); write(0, "90000"); choose(0); press("[role=dialog] button[type=submit]");
    await waitFor(() => expect(all<HTMLButtonElement>("[role=dialog] button[type=submit]")[0].disabled).toBe(false));
  } },
  "window-put-review": { then: async () => { windowOf(0); write(0, "500"); choose(0); await next(); } },
  "window-take-review": { then: async () => { windowOf(1); write(0, "500"); choose(0); await next(); } },
  "window-add": { then: () => { add(); choose(0); } },
  "window-add-review": { then: async () => { add(); write(0, say("Huda", "هدى")); choose(0); write(1, "2000"); choose(2); await next(); } },
  "window-add-no-currency": { set: () => { server.permissions = BOOKKEEPER; server.answers[OWN_CURRENCY] = new Error("synthetic"); }, then: () => { add(); choose(0); } },
  "old-parts": { set: () => { server.permissions = LOOKS_ONLY; server.answers[PLANS] = [waiting()]; }, then: () => openRow(-1) },
  "old-who": { set: () => { server.answers[PLANS] = [waiting()]; server.answers[CONTEXT] = new Error("synthetic"); } },
  "old-refused": { set: () => { server.answers[PLANS] = [waiting({ status: "REJECTED" })]; }, then: () => openRow(-1) },
  "window-settle": { then: () => { settle(); write(0, "7000"); write(1, "2026-11"); write(2, say("File 12", "ملف 12")); choose(0); } },
  "window-settle-early": { then: async () => {
    settle(); write(0, "7000"); write(1, "2026-10"); choose(1); press("[role=dialog] button[type=submit]");
    await waitFor(() => expect(document.querySelector("[role=dialog] [role=alert]")).toBeTruthy());
  } },
  "window-add-empty": { then: async () => { add(); write(0, say("Huda", "هدى")); choose(1); await next(); } },
  "window-approve": { set: () => { server.answers[PLANS] = [waiting()]; }, then: () => press(`${PAGE} button[aria-haspopup=dialog]`) },
  "window-refuse": { set: () => { server.answers[PLANS] = [waiting()]; }, then: () => press(`${PAGE} button[aria-haspopup=dialog]`, 1) },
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
  await drawInBars("partners");
  await waitFor(() => expect(document.querySelector(PAGE)).toBeTruthy());
  await LOOKS[name].then?.();
  // What was chosen is no part of the HTML by itself, and the picture is made from that.
  for (const one of all<HTMLInputElement>("input:checked")) one.setAttribute("checked", "");
  capture(`partners-${name}-${locale}`);
  const said = saidByPage();
  expect(document.querySelector("[role=dialog]") !== null).toBe(name.startsWith("window-"));
  // A missing text shows its key, and a place that was not filled shows its braces.
  expect(Object.keys(accountingPartnersEn).filter((key) => said.includes(key))).toEqual([]);
  expect(said).not.toMatch(/Books_|BooksL|BoxR|WorkRetry|WorkBack|FinancialStatementCost|ServerError|[{}[\]]|undefined|NaN/);
  if (locale === "ar") expect(said.replace(/JOD/g, "")).not.toMatch(/[A-Za-z]/);
  else expect(said).not.toMatch(/[\u0621-\u064a]/);
});
