/**
 * SCRUM-1171 S2: the Meta ads settings page, one test for each state it can be in. The real page,
 * dialog and English words; only the server is replaced. The token has its own file: AdsToken.test.tsx.
 */
import { beforeEach, expect, test, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { ConvexError } from "convex/values";
import AdsSettingsPage from "@/app/(dashboard)/[orgId]/settings/ads/page";
import { META_ADS_MESSAGES } from "@/convex/ads/metaConnectionErrors";
import { META_ADS_NOT_AVAILABLE } from "@/convex/ads/metaPilot";
import { ar, chosen, connection, en, finish, heading, MAIN, OFF, OTHER, paste, PASTED, press, SECOND, server, shown, toast, tokenField } from "@/test-utils/adsSettingsPage";

vi.mock("convex/react", async () => (await import("@/test-utils/adsSettingsPage")).convexReact);
vi.mock("@/components/ui/sonner", async () => ({ toast: (await import("@/test-utils/adsSettingsPage")).toast }));
vi.mock("next/navigation", () => ({ usePathname: () => "/org-a/settings/ads" }));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org-a" }) }));
vi.mock("@/components/providers/LanguageProvider", async () => ({ useLanguage: (await import("@/test-utils/adsSettingsPage")).useLanguage }));

const NOON = new Date(2026, 10, 25, 12).getTime();
const DAYS_AGO = new Date(2026, 10, 20, 9).getTime();
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOON });
  server.reset();
  vi.clearAllMocks();
  vi.restoreAllMocks();
  return () => vi.useRealTimers();
});

const names = () => [...document.querySelectorAll("li bdi")].map((name) => name.textContent);
const row = (name: string) => {
  const found = screen.getAllByRole("listitem").find((item) => item.querySelector("bdi")?.textContent === name);
  if (!found) throw new Error(`no account called ${name}`);
  return within(found);
};
const accountSwitch = (name: string) => screen.getByRole("switch", { name: `\u2068${name}\u2069` });
const isOn = (name: string) => accountSwitch(name).getAttribute("aria-checked");
const asked = (name: string) => server.asked.filter(([asking]) => asking === name).length;
const STATUS_READ = "ads/metaConnection:getConnectionStatus";

test.each(["membership", "connection"] as const)("says nothing about the ads while the %s is on its way", (pending) => {
  server[pending] = undefined;
  render(<AdsSettingsPage />);
  expect(screen.getByRole("status").textContent).toBe(en.SetListLoading);
  expect(heading()).toBe(en.SetAdsTitle);
  expect(screen.queryAllByRole("button")).toEqual([]);
  for (const claim of [en.SetAdsOffTitle, en.SetAdsOwnerOnly, en.SetAdsPickFirst]) expect(shown(claim)).toBe(false);
});

test("a failed read says so, and trying again shows the page", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  server.connection = new ConvexError(META_ADS_MESSAGES.unexpected);
  render(<AdsSettingsPage />);
  expect(screen.getByRole("alert").textContent).toContain(en.SetAdsFailed);
  expect(shown(en.SetAdsOffTitle)).toBe(false);
  server.connection = connection();
  expect(log).not.toHaveBeenCalled();
  press(en.WorkRetry);
  expect(await screen.findByText(en.SetAdsAccounts)).toBeTruthy();
});

test("someone who is not the owner is told whose page it is: no read of the connection, no control, no write", () => {
  server.membership = { isSystemOwnerRole: false };
  render(<AdsSettingsPage />);
  expect(shown(en.SetAdsOwnerOnly)).toBe(true);
  expect(asked("ads/metaConnection:getAvailability")).toBe(0);
  expect(asked(STATUS_READ)).toBe(0);
  expect(screen.queryAllByRole("button")).toEqual([]);
  expect(screen.queryAllByRole("switch")).toEqual([]);
  expect(server.sent).toEqual([]);
});

test.each([["en", en], ["ar", ar]] as const)("an unavailable owner sees no account data or connection action in %s", (locale, words) => {
  server.locale = locale;
  server.availability = false;
  const page = render(<AdsSettingsPage />);
  expect(screen.getByRole("heading", { name: words.SetAdsNotAvailable })).toBeTruthy();
  expect(screen.getByRole("link", { name: words.GoToDashboard }).getAttribute("href")).toBe("/org-a/dashboard");
  expect(screen.queryByRole("button")).toBeNull();
  expect(asked(STATUS_READ)).toBe(0);
  expect(server.sent).toEqual([]);

  server.availability = true;
  page.rerender(<AdsSettingsPage />);
  expect(shown(words.SetAdsAccounts)).toBe(true);
  server.availability = false;
  page.rerender(<AdsSettingsPage />);
  expect(screen.queryByText(MAIN.name)).toBeNull();
  expect(shown(words.SetAdsNotAvailable)).toBe(true);
});

test("an availability failure keeps the real retry path", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  server.availability = new ConvexError(META_ADS_MESSAGES.unexpected);
  render(<AdsSettingsPage />);
  expect(screen.getByRole("alert").textContent).toContain(en.SetAdsFailed);
  expect(shown(en.SetAdsNotAvailable)).toBe(false);
  expect(asked(STATUS_READ)).toBe(0);
  server.availability = true;
  expect(log).not.toHaveBeenCalled();
  press(en.WorkRetry);
  expect(await screen.findByText(en.SetAdsAccounts)).toBeTruthy();
});

test("a dealership outside the pilot is told so, without a retry that cannot work", () => {
  server.connection = new ConvexError(META_ADS_NOT_AVAILABLE);
  render(<AdsSettingsPage />);
  expect(shown(en.SetAdsNotAvailable)).toBe(true);
  expect(screen.queryAllByRole("button")).toEqual([]);
});

test("not connected: one button, and none of the accounts of an earlier connection", () => {
  server.connection = { ...OFF, generation: 3, accounts: [chosen(MAIN)] };
  render(<AdsSettingsPage />);
  expect(shown(en.SetAdsOffTitle)).toBe(true);
  expect(shown(MAIN.name)).toBe(false);
  expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual([en.SetAdsConnect]);
});

test("connected: each account with its currency, and no figure or time before its spending was read", () => {
  server.connection = connection({ accounts: [chosen(MAIN), chosen(SECOND), chosen(OTHER, { status: "lost", reasonCode: "deselected" })] });
  render(<AdsSettingsPage />);
  expect(names()).toEqual([MAIN.name, SECOND.name]);
  expect(row(MAIN.name).getByText(en.SetAdsInDinars)).toBeTruthy();
  expect(row(SECOND.name).getByText(en.SetAdsInDollars)).toBeTruthy();
  expect(screen.getAllByText(en.SetAdsNotRead)).toHaveLength(2);
  expect(shown("Working, checked today")).toBe(true);
  expect(document.body.textContent).not.toMatch(/\b0\b/);
});

test("connected: once the spending was read, the day it was read", () => {
  server.connection = connection({ accounts: [chosen(MAIN, { lastSpendSyncAt: DAYS_AGO }), chosen(OTHER, { lastSpendSyncAt: NOON })] });
  render(<AdsSettingsPage />);
  expect(row(MAIN.name).getByText("Spending read on 20 Nov 2026")).toBeTruthy();
  expect(row(OTHER.name).getByText("Spending read today")).toBeTruthy();
  expect(row(OTHER.name).getByText("Currency: Kuwaiti Dinar")).toBeTruthy();
  expect(shown(en.SetAdsNotRead)).toBe(false);
});

test("in Arabic: its own words and the month's Arabic name", () => {
  server.locale = "ar";
  server.connection = connection({ accounts: [chosen(SECOND, { lastSpendSyncAt: DAYS_AGO })] });
  render(<AdsSettingsPage />);
  expect(heading()).toBe(ar.SetAdsTitle);
  expect(row(SECOND.name).getByText(ar.SetAdsInDollars)).toBeTruthy();
  expect(row(SECOND.name).getByText("قرأنا مصروفه يوم 20 نوفمبر 2026")).toBeTruthy();
});

test("connected with nothing picked: picking is what is needed", () => {
  server.connection = connection({ accounts: [] });
  render(<AdsSettingsPage />);
  expect(shown(en.SetAdsNeeded)).toBe(true);
  expect(shown(en.SetAdsPickFirst)).toBe(true);
  press(en.SetAdsPick);
  expect(heading()).toBe(en.SetAdsPick);
});

test("one account the token can no longer see: only that one is marked, with what to do", () => {
  server.connection = connection({
    accounts: [chosen(MAIN), chosen(SECOND, { status: "lost", reasonCode: "account_unavailable", lastSpendSyncAt: DAYS_AGO })],
    pendingAccounts: [MAIN],
  });
  render(<AdsSettingsPage />);
  expect(row(SECOND.name).getByText(en.SetAdsUnseen)).toBeTruthy();
  expect(row(SECOND.name).getByText(en.SetAdsUnseenNote)).toBeTruthy();
  expect(row(SECOND.name).getByText("Spending read on 20 Nov 2026")).toBeTruthy();
  expect(row(MAIN.name).queryByText(en.SetAdsUnseen)).toBeNull();
  expect(shown(en.SetAdsNeeded)).toBe(false);
});

test("lost: when we found out, one way back, and the accounts are not offered for changing", () => {
  server.connection = connection({
    status: "lost", reasonCode: "token_invalid", lastCheckedAt: DAYS_AGO,
    accounts: [chosen(MAIN, { status: "lost", reasonCode: "token_invalid" })],
  });
  render(<AdsSettingsPage />);
  expect(screen.getByRole("heading", { level: 2, name: "The connection dropped. We found out on 20 Nov 2026" })).toBeTruthy();
  expect(row(MAIN.name).getByText(en.SetAdsStopped)).toBeTruthy();
  expect(shown(en.SetAdsDead)).toBe(true);
  expect(shown(en.SetAdsChangeLater)).toBe(true);
  expect(screen.queryByRole("button", { name: en.SetAdsChange })).toBeNull();
  expect(screen.queryByRole("button", { name: en.SetAdsReplace })).toBeNull();
  press(en.SetAdsAgain);
  expect(heading()).toBe(en.SetAdsConnect);
});

test("a failed check does not claim the token stopped working", () => {
  server.connection = connection({ status: "failed", reasonCode: "transient" });
  render(<AdsSettingsPage />);
  expect(screen.getByRole("heading", { level: 2, name: "We could not check the token today" })).toBeTruthy();
  expect(shown(en.SetAdsCheckFailedNote)).toBe(true);
  expect(screen.getAllByText(en.SetAdsUnchecked)).toHaveLength(2);
  expect(shown(en.SetAdsTokenUnchecked)).toBe(true);
  expect(shown(en.SetAdsDead)).toBe(false);
  expect(screen.getByRole("button", { name: en.SetAdsAgain })).toBeTruthy();
});

const buttons = () => screen.getAllByRole("button").map((button) => button.textContent);

test("our server is not set up: nothing is asked of the owner, and no way to a token it would refuse", () => {
  server.connection = connection({ status: "failed", reasonCode: "not_configured" });
  render(<AdsSettingsPage />);
  expect(shown(en.SetAdsOurs)).toBe(true);
  expect(shown(en.SetAdsOursNote)).toBe(true);
  expect(shown(en.SetAdsNeeded)).toBe(false);
  expect(buttons()).toEqual([en.SetAdsDisconnect]);
});

test("the saved token cannot be opened any more: our fault, and pasting a token again fixes it", () => {
  server.connection = connection({ status: "failed", reasonCode: "decrypt_failed" });
  render(<AdsSettingsPage />);
  expect(buttons()).toEqual([en.SetAdsAgain, en.SetAdsDisconnect]);
  expect(shown(en.SetAdsOurs)).toBe(true);
  expect(shown(en.SetAdsUnopenedNote)).toBe(true);
  expect(shown(en.SetAdsOursNote)).toBe(false);
  expect(shown(en.SetAdsCheckFailedNote)).toBe(false);
  press(en.SetAdsAgain);
  expect(heading()).toBe(en.SetAdsConnect);
});

test.each([
  // Spending is not read yet, a failed check may have reached Facebook, and the same token may be pasted again.
  ["SetAdsNote", "spending", "المصروف"],
  ["SetAdsOffNote", "spending", "المصروف"],
  ["SetAdsOffline", "reach Facebook", "نوصل لفيسبوك"],
  ["SetAdsDisconnectNote", "new token", "رمز جديد"],
] as const)("%s does not claim more than happens, in either language", (key, english, arabic) => {
  expect(en[key]).not.toContain(english);
  expect(ar[key]).not.toContain(arabic);
});

test("while the accounts are being read the pick step claims nothing about the token, and the title keeps the keyboard", () => {
  const page = render(<AdsSettingsPage />);
  press(en.SetAdsChange);
  expect(shown(en.SetAdsPickNote)).toBe(true);
  server.connection = undefined;
  page.rerender(<AdsSettingsPage />);
  expect(screen.getByRole("status").textContent).toBe(en.SetListLoading);
  expect(shown(en.SetAdsPickNote)).toBe(false);
  expect(heading()).toBe(en.SetAdsPick);
  expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
  server.connection = connection();
  page.rerender(<AdsSettingsPage />);
  expect(shown(en.SetAdsPickNote)).toBe(true);
});

test("a save that answers after the owner went back does not move them, and keeps what they typed since", async () => {
  const answer = server.hold();
  render(<AdsSettingsPage />);
  press(en.SetAdsChange);
  press(en.SetAdsPickSave);
  press(en.SetAdsTitle);
  press(en.SetAdsReplace);
  paste();
  await answer({ selected: 2 });
  expect(heading()).toBe(en.SetAdsConnect);
  expect(tokenField().value).toBe(PASTED);
  // It was saved, and that is still said.
  expect(toast.success).toHaveBeenCalledWith(en.SetAdsPickSaved);
});

test("while the accounts are being saved a second submit sends nothing", async () => {
  const answer = server.hold();
  render(<AdsSettingsPage />);
  press(en.SetAdsChange);
  const form = screen.getByRole("group").closest("form")!;
  fireEvent.submit(form);
  fireEvent.submit(form);
  expect(server.sent).toHaveLength(1);
  await answer({ selected: 2 });
});

test("the first pick starts with nothing chosen, and saves the ids with the generation that was read", async () => {
  server.connection = connection({ accounts: [], generation: 7 });
  render(<AdsSettingsPage />);
  press(en.SetAdsPick);
  for (const { name } of [MAIN, SECOND, OTHER]) expect(isOn(name)).toBe("false");
  fireEvent.click(accountSwitch(SECOND.name));
  fireEvent.click(accountSwitch(OTHER.name));
  fireEvent.click(accountSwitch(OTHER.name));
  await finish(en.SetAdsPickSave);
  expect(heading()).toBe(en.SetAdsTitle);
  expect(server.sent).toEqual([["ads/metaConnection:selectAccounts", { orgId: "org-a", generation: 7, accountIds: [SECOND.accountId] }]]);
  expect(toast.success).toHaveBeenCalledWith(en.SetAdsPickSaved);
});

test("nothing picked is answered here, and nothing is sent", () => {
  render(<AdsSettingsPage />);
  press(en.SetAdsChange);
  for (const { name } of [MAIN, SECOND]) fireEvent.click(accountSwitch(name));
  press(en.SetAdsPickSave);
  const alert = screen.getByRole("alert");
  expect(alert.textContent).toBe(en.SetAdsPickOne);
  expect(screen.getByRole("group").getAttribute("aria-describedby")).toBe(alert.id);
  expect(server.sent).toEqual([]);
  fireEvent.click(accountSwitch(MAIN.name));
  expect(screen.queryByRole("alert")).toBeNull();
});

test("a list that changed meanwhile: the owner looks again at the new one before anything is saved", async () => {
  server.connection = connection({ accounts: [], generation: 4 });
  const page = render(<AdsSettingsPage />);
  press(en.SetAdsPick);
  fireEvent.click(accountSwitch(MAIN.name));
  fireEvent.click(accountSwitch(SECOND.name));
  // Another window replaced the token. What is being picked from does not move under the hand.
  server.connection = connection({ accounts: [], generation: 5, pendingAccounts: [MAIN, OTHER] });
  page.rerender(<AdsSettingsPage />);
  expect(isOn(SECOND.name)).toBe("true");
  server.answer = async () => { throw new ConvexError(META_ADS_MESSAGES.badSelection); };
  await finish(en.SetAdsPickSave);
  expect(screen.getByRole("alert").textContent).toBe(en.SetAdsPickMoved);
  expect(document.activeElement).toBe(screen.getByRole("alert"));
  expect(screen.queryByRole("switch", { name: `\u2068${SECOND.name}\u2069` })).toBeNull();
  expect([isOn(MAIN.name), isOn(OTHER.name)]).toEqual(["true", "false"]);

  server.answer = async () => ({ selected: 1 });
  await finish(en.SetAdsPickSave);
  expect(server.sent.map(([, args]) => args.generation)).toEqual([4, 5]);
  expect(server.sent[1][1].accountIds).toEqual([MAIN.accountId]);
});

test.each([
  [META_ADS_MESSAGES.accountLimit, en.SetAdsPickLimit],
  ["Something raw", en.SetAdsUnknown],
])("a refused selection (%s) is said in our words and what was picked stays", async (said, words) => {
  render(<AdsSettingsPage />);
  press(en.SetAdsChange);
  fireEvent.click(accountSwitch(OTHER.name));
  server.answer = async () => { throw new ConvexError(said); };
  await finish(en.SetAdsPickSave);
  expect(screen.getByRole("alert").textContent).toBe(words);
  expect(isOn(OTHER.name)).toBe("true");
});

test("an account in use that the token no longer sees is named before saving takes it off", () => {
  server.connection = connection({
    accounts: [chosen(MAIN), chosen(SECOND, { status: "lost", reasonCode: "account_unavailable" })], pendingAccounts: [MAIN, OTHER],
  });
  render(<AdsSettingsPage />);
  press(en.SetAdsChange);
  expect(shown(en.SetAdsPickGone)).toBe(true);
  expect(names()).toEqual([SECOND.name]);
  expect(isOn(MAIN.name)).toBe("true");
});

test("two accounts with one name are told apart by their numbers", () => {
  server.connection = connection({ pendingAccounts: [MAIN, { ...SECOND, name: MAIN.name }, OTHER], accounts: [] });
  render(<AdsSettingsPage />);
  press(en.SetAdsPick);
  expect(screen.getAllByText(/account \u2068/).map((note) => note.textContent)).toEqual([
    expect.stringContaining(MAIN.accountId), expect.stringContaining(SECOND.accountId),
  ]);
});

test("a token that sees no account: what to give it, and no empty list to save", () => {
  server.connection = connection({ pendingAccounts: [], accounts: [] });
  render(<AdsSettingsPage />);
  expect(shown(en.SetAdsNoneSeen)).toBe(true);
  expect(screen.queryByRole("button", { name: en.SetAdsPick })).toBeNull();
  press(en.SetAdsAgain);
  expect(heading()).toBe(en.SetAdsConnect);
});

test("changing accounts when the token sees none any more: the same words, and nothing to save", () => {
  server.connection = connection({ pendingAccounts: [], accounts: [chosen(MAIN, { status: "lost", reasonCode: "account_unavailable" })] });
  render(<AdsSettingsPage />);
  press(en.SetAdsChange);
  expect(shown(en.SetAdsNoneSeen)).toBe(true);
  // There is nothing to pick, so the page does not ask for a pick.
  expect(shown(en.SetAdsPickNote)).toBe(false);
  expect(screen.queryByRole("button", { name: en.SetAdsPickSave })).toBeNull();
  press(en.SetAdsAgain);
  expect(heading()).toBe(en.SetAdsConnect);
});

test("a connection that dropped while picking brings the owner back to what happened", () => {
  const page = render(<AdsSettingsPage />);
  press(en.SetAdsChange);
  server.connection = connection({ status: "lost", reasonCode: "token_invalid" });
  page.rerender(<AdsSettingsPage />);
  expect(screen.queryAllByRole("switch")).toEqual([]);
  expect(heading()).toBe(en.SetAdsTitle);
  expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
  expect(shown(en.SetAdsChangeLater)).toBe(true);
});

test.each([OFF, connection({ generation: 6 })])("retry never reopens a disconnect prompt for generation $generation", async (next) => {
  const page = render(<AdsSettingsPage />);
  press(en.SetAdsDisconnect);
  expect(screen.getByRole("dialog")).toBeTruthy();
  server.connection = new ConvexError(META_ADS_MESSAGES.unexpected);
  page.rerender(<AdsSettingsPage />);
  server.connection = next;
  press(en.WorkRetry);
  await screen.findByText(next === OFF ? en.SetAdsOffTitle : en.SetAdsAccounts);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(server.sent).toEqual([]);
});

test.each(["withdrawal", "replacement"])("disconnect expires after %s", (change) => {
  const page = render(<AdsSettingsPage />);
  press(en.SetAdsDisconnect);
  expect(screen.getByRole("dialog")).toBeTruthy();
  if (change === "withdrawal") {
    server.availability = false;
    page.rerender(<AdsSettingsPage />);
    server.availability = true;
  } else {
    server.connection = connection({ generation: 8 });
  }
  page.rerender(<AdsSettingsPage />);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(server.sent).toEqual([]);
});

test("the account picker retains a keyboard destination through failure and retry", async () => {
  const page = render(<AdsSettingsPage />);
  press(en.SetAdsChange);
  accountSwitch(MAIN.name).focus();
  server.connection = new ConvexError(META_ADS_MESSAGES.unexpected);
  page.rerender(<AdsSettingsPage />);
  expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
  screen.getByRole("button", { name: en.WorkRetry }).focus();
  server.connection = connection();
  press(en.WorkRetry);
  await screen.findAllByRole("switch");
  expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
  expect(server.sent).toEqual([]);
});

test("disconnecting asks first, says what stops and what stays, and then it is done once", async () => {
  const page = render(<AdsSettingsPage />);
  press(en.SetAdsDisconnect);
  const dialog = within(screen.getByRole("dialog", { name: en.SetAdsDisconnectAsk }));
  expect(dialog.getByText(en.SetAdsStopsWhat)).toBeTruthy();
  expect(dialog.getByText(en.SetAdsStaysWhat)).toBeTruthy();
  expect(server.sent).toEqual([]);
  server.answer = async () => {
    server.connection = OFF;
    return { disconnected: true };
  };
  await finish(en.SetAdsDisconnectOk);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(server.sent).toEqual([["ads/metaConnection:disconnect", { orgId: "org-a" }]]);
  expect(toast.success).toHaveBeenCalledWith(en.SetAdsDisconnected);
  // Deliver the subscription update explicitly. The fake server has no live notifications.
  page.rerender(<AdsSettingsPage />);
  expect(shown(en.SetAdsOffTitle)).toBe(true);
});

test("a disconnect update arriving before the response still reports success once", async () => {
  const page = render(<AdsSettingsPage />);
  const answer = server.hold();
  press(en.SetAdsDisconnect);
  press(en.SetAdsDisconnectOk);
  server.connection = OFF;
  page.rerender(<AdsSettingsPage />);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(shown(en.SetAdsOffTitle)).toBe(true);
  await answer({ disconnected: true });
  expect(toast.success).toHaveBeenCalledTimes(1);
  expect(toast.success).toHaveBeenCalledWith(en.SetAdsDisconnected);
  expect(server.sent).toEqual([["ads/metaConnection:disconnect", { orgId: "org-a" }]]);
});

test("a disconnect that failed says we do not know, never the raw words, and the dialog stays", async () => {
  render(<AdsSettingsPage />);
  press(en.SetAdsDisconnect);
  server.answer = async () => { throw new ConvexError("Something raw"); };
  await finish(en.SetAdsDisconnectOk);
  expect(screen.getByRole("alert").textContent).toBe(en.SetAdsDisconnectUnknown);
  expect(screen.getByRole("dialog")).toBeTruthy();
  expect(shown("Something raw")).toBe(false);
});
