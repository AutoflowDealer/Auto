/**
 * The windows that wait for the pilot switch (SCRUM-1207). They moved out of the old screen, and what they send must be
 * what it sent. The page does not show them while the switch is on, so they are opened here by themselves.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ConvexError } from "convex/values";
import type { ReactElement } from "react";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { LanguageProvider } from "@/components/providers/LanguageProvider";
import { OrgProvider } from "@/components/providers/OrgProvider";
import type { Id } from "@/convex/_generated/dataModel";
import { en, installPointerStubs } from "../__fixtures__/manualJournalScreenKit";
import { askedFor, NOW, server, SETTINGS } from "../journal/__fixtures__/booksServer";
import { pressNamed, theWindow, windowGone, words } from "../journal/__fixtures__/openBooks";
import { AddAsset } from "./AddAssetWindow";
import { ChangeAsset } from "./ChangeAssetWindows";
import { asset, BANK_OPTIONS, migrated, old, sold, usualEquipment } from "./__fixtures__/assetSamples";

/** What the reads of `useQueries` answer. The shared server answers none of them. */
const several = vi.hoisted(() => ({ answers: {} as Record<string, unknown> }));
vi.mock("convex/react", async () => ({
  ...(await (await import("../journal/__fixtures__/booksServer")).convexReact()),
  useQueries: () => several.answers,
}));
vi.mock("next/navigation", () => ({
  useParams: () => ({ orgId: "org-a" }),
  usePathname: () => "/org-a/accounting/assets",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
}));

beforeAll(installPointerStubs);
beforeEach(() => {
  usualEquipment();
  several.answers = {};
  server.permissions = ["view:finance", "manage:finance", "view:settings"];
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.stubGlobal("localStorage", { getItem: (key: string) => (key === "autoflow-locale" ? "en" : null), setItem: vi.fn() });
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const orgId = "org-a" as Id<"organizations">;
const show = (part: ReactElement) => render(<OrgProvider><LanguageProvider>{part}</LanguageProvider></OrgProvider>);
const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const send = (name: string) => pressNamed(name, theWindow()!);
const sent = async (times: number) => {
  await waitFor(() => expect(server.sent).toHaveLength(times));
  return server.sent;
};

test("adding an item sends whole minor units, and a second try after a failure is the same item", async () => {
  server.command.mockRejectedValueOnce(new Error("synthetic"));
  show(<AddAsset orgId={orgId} />);
  pressNamed(en.CapitalizeNewAsset);
  fill(en.AssetName, "  Workshop lift ");
  fill(en.PurchaseDateLabel, "2026-12-05");
  fill(en.PurchaseValue, "316.854");
  fill(en.SalvageValueLabel, "16.5");
  fill(en.UsefulLifeMonthsLabel, "48");
  send(en.CapitalizeNewAsset);
  await sent(1);
  await waitFor(() => expect(theWindow()!.querySelector("button:disabled")).toBeNull());
  send(en.CapitalizeNewAsset);
  const [first, second] = await sent(2);
  expect(first).toEqual({
    name: "fixedAssets:capitalize",
    args: {
      idempotencyKey: expect.stringMatching(/^asset-capitalize:.{36}$/), orgId, name: "Workshop lift", purchaseDate: Date.UTC(2026, 11, 5),
      costMinor: 316_854, salvageValueMinor: 16_500, usefulLifeMonths: 48, paymentMethod: "CASH", bankAccountId: undefined, notes: undefined,
    },
  });
  expect(second.args.idempotencyKey).toBe(first.args.idempotencyKey);
  await windowGone();
  expect(server.sent).toHaveLength(2);
});

/** Writes a new item and sends it once. */
async function tryToAdd(name: string, times: number) {
  pressNamed(en.CapitalizeNewAsset);
  fill(en.AssetName, name);
  fill(en.PurchaseValue, "100");
  send(en.CapitalizeNewAsset);
  const { args } = (await sent(times))[times - 1];
  await waitFor(() => expect(theWindow()?.querySelector("button:disabled") ?? null).toBeNull());
  return args.idempotencyKey;
}
async function giveUp() {
  pressNamed(en.Cancel, theWindow()!);
  await windowGone();
}
const refusal = () => new ConvexError("synthetic refusal");

test("a draft written after a refused one was closed is another item", async () => {
  server.command.mockRejectedValueOnce(refusal());
  show(<AddAsset orgId={orgId} />);
  const refused = await tryToAdd("Lift", 1);
  await giveUp();
  expect(await tryToAdd("Printer", 2)).not.toBe(refused);
});

test("a try that may have been saved keeps its identity after closing, also when a refusal follows it", async () => {
  server.command.mockRejectedValueOnce(new Error("connection lost")).mockRejectedValueOnce(refusal());
  show(<AddAsset orgId={orgId} />);
  const lost = await tryToAdd("Lift", 1);
  await giveUp();
  expect(await tryToAdd("Lift", 2)).toBe(lost);
  await giveUp();
  expect(await tryToAdd("Lift", 3)).toBe(lost);
});

test("a window closed while it is being sent keeps its identity", async () => {
  let lose = (_error: Error) => {};
  server.command.mockReturnValueOnce(new Promise((_answer, reject) => { lose = reject; }));
  show(<AddAsset orgId={orgId} />);
  pressNamed(en.CapitalizeNewAsset);
  fill(en.AssetName, "Lift");
  fill(en.PurchaseValue, "100");
  send(en.CapitalizeNewAsset);
  const first = (await sent(1))[0].args.idempotencyKey;
  fireEvent.keyDown(theWindow()!, { key: "Escape" });
  await windowGone();
  await act(async () => lose(new Error("connection lost")));
  expect(await tryToAdd("Lift", 2)).toBe(first);
});

test("a currency that cannot be read is said where the button would be", () => {
  server.permissions = ["view:finance", "manage:finance"];
  show(<AddAsset orgId={orgId} />);
  expect(words(document.body)).toBe("");
  cleanup();
  several.answers = { own: new Error("synthetic") };
  show(<AddAsset orgId={orgId} />);
  expect(screen.queryByRole("button")).toBeNull();
  expect(words(document.body)).toContain("We could not load the showroom's currency");
});

test("adding is not offered until the dealership's currency is known, and follows its decimals", async () => {
  server.answers[SETTINGS] = undefined;
  show(<AddAsset orgId={orgId} />);
  expect(screen.queryByRole("button", { name: en.CapitalizeNewAsset })).toBeNull();
  cleanup();

  server.answers[SETTINGS] = { currency: "USD", currencySymbol: "$" };
  show(<AddAsset orgId={orgId} />);
  pressNamed(en.CapitalizeNewAsset);
  fill(en.AssetName, "Printer");
  fill(en.PurchaseValue, "120.5");
  send(en.CapitalizeNewAsset);
  expect((await sent(1))[0].args.costMinor).toBe(12_050);
});

test("lowering a value sends the amount in the item's own currency, and never more than it is worth", async () => {
  server.answers[SETTINGS] = { currency: "USD", currencySymbol: "$" };
  show(<ChangeAsset orgId={orgId} asset={asset()} />);
  pressNamed(en.ImpairAsset);
  expect(words(theWindow())).toContain("3,600");
  fill(en.ImpairmentAmountLabel, "3600.001");
  send(en.ConfirmImpair);
  await waitFor(() => expect(screen.getByLabelText(en.ImpairmentAmountLabel).getAttribute("aria-invalid")).toBe("true"));
  expect(server.sent).toEqual([]);
  fill(en.ImpairmentAmountLabel, "100.125");
  send(en.ConfirmImpair);
  expect(await sent(1)).toEqual([{ name: "fixedAssets:impair", args: { orgId, assetId: "asset-lift", amountMinor: 100_125 } }]);
  await windowGone();
  expect(server.sent).toHaveLength(1);
});

test("taking an item off the books asks for the bank only when something was received", async () => {
  show(<ChangeAsset orgId={orgId} asset={asset()} />);
  pressNamed(en.DisposeAsset);
  expect(askedFor(BANK_OPTIONS)[0]).toEqual({ orgId, assetId: "asset-lift" });
  fill(en.DisposalAccountingDateLabel, "2026-12-20");
  fill(en.DisposalProceedsLabel, "3500.250");
  send(en.ConfirmDispose);
  await screen.findByRole("alert");
  expect(server.sent).toEqual([]);
  fill(en.ReceiptBankAccount, "bank_jod");
  send(en.ConfirmDispose);
  expect(await sent(1)).toEqual([{
    name: "fixedAssets:dispose",
    args: { orgId, assetId: "asset-lift", proceedsMinor: 3_500_250, bankAccountId: "bank_jod", occurredAt: Date.UTC(2026, 11, 20) },
  }]);
  await windowGone();
  expect(server.sent).toHaveLength(1);
  cleanup();

  show(<ChangeAsset orgId={orgId} asset={asset()} />);
  pressNamed(en.DisposeAsset);
  send(en.ConfirmDispose);
  expect((await sent(2))[1].args).toMatchObject({ proceedsMinor: 0, bankAccountId: undefined });
});

test.each([
  ["an active item", asset(), [en.ImpairAsset, en.DisposeAsset]],
  ["an item whose value was lowered", asset({ status: "IMPAIRED" }), [en.DisposeAsset]],
  ["an item that left the books", sold(), []],
  ["an old record", old(), []],
  ["an old record that got a cost", migrated(), [en.DisposeAsset]],
])("%s offers what the server accepts for it", (_name, item, offered) => {
  show(<ChangeAsset orgId={orgId} asset={item} />);
  expect(screen.queryAllByRole("button").map(words)).toEqual(offered);
});
