/**
 * SCRUM-810: the fixed-asset lifecycle is OFF for the pilot (SCRUM-560, owner ruling c23812 #4), and the server refuses
 * capitalize, impair and dispose. The page must therefore not offer them, not even to a person with `manage:finance`.
 * The items and each item's history are reads and stay available.
 */
import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { accountingAssetsAr, accountingAssetsEn } from "@/lib/i18n/domains/accountingAssets";
import { commonAr, commonEn } from "@/lib/i18n/domains/common";
import { beforePilotCertifyingConfig } from "@/test-utils/pilotConfigHook";
import { pageOf, server } from "../journal/__fixtures__/booksServer";
import { openPart, page, words } from "../journal/__fixtures__/openBooks";
import { ASSETS, openAsset, usualEquipment } from "./__fixtures__/assetSamples";

const state = vi.hoisted(() => ({ locale: "en" }));
vi.mock("convex/react", async () => (await import("../journal/__fixtures__/booksServer")).convexReact());
vi.mock("next/navigation", () => ({
  useParams: () => ({ orgId: "org-a" }),
  usePathname: () => "/org-a/accounting/assets",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  redirect: vi.fn(),
  notFound: vi.fn(),
}));

beforePilotCertifyingConfig(["FIXED_ASSET_LIFECYCLE_PILOT_DISABLED"]);
beforeEach(() => {
  usualEquipment();
  vi.stubGlobal("localStorage", { getItem: (key: string) => (key === "autoflow-locale" ? state.locale : null), setItem: vi.fn() });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe.each([
  ["en", commonEn, accountingAssetsEn],
  ["ar", commonAr, accountingAssetsAr],
] as const)("things we own under the pilot switch (%s)", (locale, common, own) => {
  const actions = [common.CapitalizeNewAsset, common.ImpairAsset, common.DisposeAsset];
  beforeEach(() => {
    state.locale = locale;
    server.permissions = ["view:finance", "manage:finance"];
  });

  test("offers no lifecycle action and says why, but keeps the items and their history", async () => {
    await openPart("assets");
    const row = openAsset("asset-lift");
    for (const name of actions) expect(screen.queryByRole("button", { name })).toBeNull();
    expect(within(page()).queryAllByRole("button")).toEqual([]);
    expect(words(screen.getByTestId("assets-off"))).toBe(own.OwnOff);
    expect(words(row)).toContain("Workshop lift");
    expect(words(row)).toContain(own.OwnEvent_DEPRECIATE);
  });

  test("an empty list still explains that this is off", async () => {
    server.answers[ASSETS] = pageOf([]);
    await openPart("assets");
    expect(words(page())).toContain(own.OwnNone);
    expect(words(screen.getByTestId("assets-off"))).toBe(own.OwnOff);
    for (const name of actions) expect(screen.queryByRole("button", { name })).toBeNull();
  });
});
