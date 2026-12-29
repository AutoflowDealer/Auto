/**
 * The things we own inside the real side bar and top bar, in both languages and every state (SCRUM-1207). The answers are
 * synthetic. With BOOKS_VISUAL_FIXTURE_DIR set, each page is also written out for a picture.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import AccountingPartPage from "@/app/(dashboard)/[orgId]/accounting/[part]/page";
import { Sidebar } from "@/components/layout/Sidebar";
import { TopNav } from "@/components/layout/TopNav";
import { MessengerProvider } from "@/components/messages/MessengerContext";
import { LanguageProvider } from "@/components/providers/LanguageProvider";
import { OrgProvider } from "@/components/providers/OrgProvider";
import { accountingFrontStandard } from "@/lib/i18n/standardArabic/accountingFront";
import { installPointerStubs } from "../__fixtures__/manualJournalScreenKit";
import { NOW, pageOf, server } from "../journal/__fixtures__/booksServer";
import { asset, ASSETS, desk, event, HISTORY, migrated, old, openAsset, sold, usualEquipment } from "./__fixtures__/assetSamples";

/** `standard` is Arabic in its Standard Arabic wording. */
const state = vi.hoisted(() => ({ locale: "en" as "en" | "ar", standard: false }));
vi.mock("convex/react", async () => (await import("../journal/__fixtures__/booksServer")).convexReact());
vi.mock("next/navigation", () => ({
  useParams: () => ({ orgId: "org-a" }),
  usePathname: () => "/org-a/accounting/assets",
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
const lift = (more = {}) => asset({ name: say("Workshop lift", "رافعة الورشة"), ...more });
const reception = (more = {}) => desk({ name: say("Reception desk", "مكتب الاستقبال"), notes: say("By the front door", "عند الباب الرئيسي"), ...more });
const cameras = (more = {}) =>
  asset({
    _id: "asset-cameras" as never, name: say("Security cameras and their recorder", "كاميرات المراقبة وجهاز التسجيل"), purchaseDate: Date.UTC(2024, 0, 14),
    costMinor: 1_260_000, salvageValueMinor: 60_000, usefulLifeMonths: 48, accumulatedDepreciationMinor: 850_000, monthsDepreciated: 34, ...more,
  });
const van = () => sold({ name: say("Delivery van", "باص التوصيل") });
const printer = () => old({ name: say("Old printer", "طابعة قديمة") });
const tyres = () => migrated({ name: say("Tyre machine", "ماكينة الإطارات") });
const show = (...assets: unknown[]) => { server.answers[ASSETS] = pageOf(assets); };

type Look = Readonly<{ set?: () => void; then?: () => unknown }>;
const LOOKS: Record<string, Look> = {
  main: {},
  opened: { then: () => openAsset("asset-lift") },
  "long-history": {
    set: () => { server.answers[HISTORY] = Array.from({ length: 24 }, (_, back) => event("DEPRECIATE", 58_333, Date.UTC(2026, 10 - back, 28))); },
    then: () => openAsset("asset-lift"),
  },
  currencies: { set: () => show(reception({ currency: "USD", costMinor: 120_050 }), lift()) },
  more: { set: () => { server.answers[ASSETS] = pageOf([reception(), lift()], "CanLoadMore"); } },
  ends: { set: () => show(lift({ status: "IMPAIRED" }), cameras({ monthsDepreciated: 48, accumulatedDepreciationMinor: 1_200_000 })) },
  gone: {
    set: () => {
      show(lift(), van());
      server.answers[HISTORY] = [
        event("DISPOSE", 4_250_500, Date.UTC(2026, 9, 12)),
        event("DEPRECIATE", 125_000, Date.UTC(2026, 8, 30)),
        event("CAPITALIZE", 9_000_000, Date.UTC(2024, 11, 5)),
      ];
    },
    then: () => openAsset("asset-van"),
  },
  "old-record": { set: () => { show(lift(), printer()); server.answers[HISTORY] = []; }, then: () => openAsset("asset-old") },
  "drop-unknown": {
    set: () => { show(lift(), tyres(), printer()); server.answers[HISTORY] = []; },
    then: () => openAsset("asset-migrated"),
  },
  "none-known": { set: () => show(tyres(), reception({ currency: undefined }), printer()), then: () => openAsset("asset-desk") },
  "none-valued": { set: () => show(printer()) },
  loading: { set: () => { server.answers[ASSETS] = undefined; } },
  empty: { set: () => show() },
  failed: { set: () => { server.answers[ASSETS] = new Error("synthetic"); } },
  "history-failed": { set: () => { server.answers[HISTORY] = new Error("synthetic"); }, then: () => openAsset("asset-lift") },
};

beforeAll(installPointerStubs);
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => ({ "autoflow-locale": state.locale, "autoflow-arabic": state.standard ? "standard" : null })[key] ?? null,
    setItem: vi.fn(),
  });
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Draws the page. The wrapper markup is that of app/(dashboard)/[orgId]/layout.tsx. */
async function drawInBars() {
  const address = await AccountingPartPage({ params: Promise.resolve({ orgId: "org-a", part: "assets" }) });
  render(
    <LanguageProvider>
      <OrgProvider>
        <MessengerProvider>
          <div className="flex h-screen w-full overflow-hidden bg-slate-50 dark:bg-zinc-950/40">
            <Sidebar />
            <div className="flex flex-col flex-1 w-full overflow-hidden">
              <TopNav />
              <main className="flex-1 overflow-y-auto p-3 sm:p-4 md:p-6 lg:p-8 relative pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:pb-8">{address}</main>
            </div>
          </div>
        </MessengerProvider>
      </OrgProvider>
    </LanguageProvider>,
  );
  const title = state.standard ? accountingFrontStandard.Books_assets : "";
  await waitFor(() => expect(document.querySelector("main h1")?.textContent).toContain(title), { timeout: 20_000 });
}
function capture(name: string) {
  const dir = process.env.BOOKS_VISUAL_FIXTURE_DIR;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  writeFileSync(resolve(dir, `${name}.html`), document.body.innerHTML);
}

const CASES = (["en", "ar", "standard-ar"] as const).flatMap((wording) => Object.keys(LOOKS).map((name) => [wording, name] as const));

test.each(CASES)("%s %s is whole: every text exists, in its own language", async (wording, name) => {
  const locale = wording === "en" ? "en" : "ar";
  state.locale = locale;
  state.standard = wording === "standard-ar";
  usualEquipment();
  show(reception(), cameras(), lift());
  LOOKS[name].set?.();
  await drawInBars();
  await LOOKS[name].then?.();
  capture(`assets-${name}-${wording}`);
  const said = document.querySelector("main")!.textContent!;
  // A missing text shows its key, and a place that was not filled shows its braces.
  expect(said).not.toMatch(/Own[A-Z]|Jour[A-Z]|Books_|BooksB|WorkRetry|[{}[\]]|undefined|NaN/);
  if (locale === "ar") expect(said.replace(/JOD|USD/g, "")).not.toMatch(/[A-Za-z]/);
  else expect(said).not.toMatch(/[\u0621-\u064a]/);
});
