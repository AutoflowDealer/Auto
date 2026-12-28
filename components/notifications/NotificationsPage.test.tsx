import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import NotificationsPage from "@/app/(dashboard)/[orgId]/notifications/page";
import { NotificationsBell } from "@/components/layout/NotificationsBell";
import { dictionaries } from "@/lib/i18n/dictionaries";

const state = vi.hoisted(() => ({
  view: null as string | null,
  answers: {} as Record<string, unknown>,
  more: false,
  hasMore: false,
  retried: 0,
  sent: [] as { name: string; args: Record<string, unknown> }[],
  refuse: [] as string[],
  said: [] as string[],
  push: {} as { state: string; on?: boolean | "failed" },
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  const read = (ref: never, args: Record<string, unknown> | "skip") => {
    if (args === "skip") return undefined;
    const answer = state.answers[getFunctionName(ref)];
    if (answer instanceof Error) throw answer;
    return answer;
  };
  return {
    useQuery: read,
    usePaginatedQuery: (ref: never, args: never) => {
      const rows = read(ref, args) as unknown[] | undefined;
      const status = rows ? (state.more ? "CanLoadMore" : "Exhausted") : "LoadingFirstPage";
      return { results: rows ?? [], status, loadMore: () => {} };
    },
    useMutation: (ref: never) => async (args: Record<string, unknown>) => {
      const name = getFunctionName(ref);
      state.sent.push({ name, args });
      if (state.refuse.includes(name)) throw new Error("refused");
      return { archived: 1, hasMore: state.hasMore };
    },
  };
});
vi.mock("next/navigation", () => ({
  usePathname: () => "/org1/notifications",
  useSearchParams: () => new URLSearchParams(state.view ? { view: state.view } : {}),
  useRouter: () => ({ push: () => {}, replace: () => {} }),
}));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org1" }) }));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({
    locale: "en",
    isRtl: false,
    t: (key: keyof typeof dictionaries.en) => dictionaries.en[key] ?? key,
  }),
}));
vi.mock("@/hooks/usePushNotifications", () => ({
  usePushNotifications: () => ({ busy: false, enable: async () => {}, disable: async () => {}, retry: () => state.retried++, ...state.push }),
}));
vi.mock("@/components/ui/sonner", () => ({
  toast: { success: (text: string) => state.said.push(text), info: (text: string) => state.said.push(text), error: (text: string) => state.said.push(text) },
}));

const notice = (id: string, type: string, facts: object = {}) => ({
  _id: id, _creationTime: Date.now(), orgId: "org1", userId: "me", type, category: "finance", isRead: false,
  data: { actorName: "Samer", saleLabel: "Corolla", amount: 100, vehicleLabel: "Tucson" }, link: `/org1/place-${id}`, ...facts,
});
const asks = notice("asks", "approval.requested", { needsAction: true });
const settled = notice("settled", "depositRequest.created", { needsAction: false });
const informs = notice("informs", "vehicle.created", { category: "inventory", isRead: true });
const feed = (rows: unknown[]) => void (state.answers["notifications:listPage"] = rows);
const group = (name: string | RegExp) => within(screen.getByRole("region", { name }));
const sentAs = (name: string) => state.sent.filter((one) => one.name === `notifications:${name}`).map((one) => one.args);

beforeEach(() => {
  state.view = null;
  state.more = false;
  state.hasMore = false;
  state.retried = 0;
  state.sent = [];
  state.refuse = [];
  state.said = [];
  state.push = { state: "granted", on: true };
  state.answers = {
    "users:getMe": { _id: "me", whatsappPhone: "+962 7 0000 0000" },
    "memberships:getMyMembership": { userId: "me", permissions: ["approve:requests", "view:finance", "view:vehicles"] },
    "pushSubscriptions:listMyDevices": [],
    "notificationPreferences:getMyPreferences": [
      { category: "sales", emailEnabled: false, whatsappEnabled: false, pushEnabled: true },
      { category: "team", emailEnabled: false, whatsappEnabled: false, pushEnabled: false },
    ],
  };
  feed([asks, settled, informs]);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

test("only what the server says is waiting is put under what needs you", () => {
  render(<NotificationsPage />);
  const needs = group(/needs you/);
  expect(needs.getAllByRole("listitem")).toHaveLength(1);
  expect(needs.getByText("Approval Needed")).toBeTruthy();
  const inform = group("Just so you know");
  expect(inform.getAllByRole("listitem")).toHaveLength(2);
  // Its stored sentence still asks for something, so the row says that this is over.
  expect(within(inform.getAllByRole("listitem")[0]).getByText("No longer waiting for you")).toBeTruthy();
  expect(within(inform.getAllByRole("listitem")[1]).queryByText("No longer waiting for you")).toBeNull();
});

// playwright/scenarios/cross-screen-oracle.spec.ts counts by these marks: a loading or unmarked screen is not zero.
const marks = () => {
  const list = document.querySelector("[data-notices]");
  return [list?.getAttribute("data-notices"), list?.getAttribute("data-notices-listed"), document.querySelectorAll("[data-notice]").length];
};

test("the page says how many notices it lists, and marks each of them", () => {
  const { unmount } = render(<NotificationsPage />);
  expect(marks()).toEqual(["Exhausted", "3", 3]);
  unmount();
  feed([]);
  render(<NotificationsPage />);
  expect(marks()).toEqual(["Exhausted", "0", 0]);
});

test("while the page loads, it never claims a finished list", () => {
  state.answers["notifications:listPage"] = undefined;
  render(<NotificationsPage />);
  expect(marks()[0]).not.toBe("Exhausted");
});

test("the bell tells loading apart from none unread", () => {
  const bell = () => document.querySelector("[data-bell]");
  const { unmount } = render(<NotificationsBell />);
  expect(bell()?.getAttribute("data-bell")).toBe("loading");
  unmount();
  state.answers["notifications:list"] = [];
  render(<NotificationsBell />);
  expect(bell()?.getAttribute("data-bell")).toBe("loaded");
  expect(bell()?.textContent).not.toMatch(/\d/);
});

test("a request opens where it is settled, and is marked as read on the way", () => {
  feed([asks, notice("money", "collection.approval_requested", { needsAction: true, link: "/org1/accounting", isRead: true })]);
  render(<NotificationsPage />);
  const [first, second] = group(/need you/).getAllByRole("link");
  expect(first.getAttribute("href")).toBe("/org1/place-asks");
  expect(second.getAttribute("href")).toBe("/org1/accounting/collection-requests");
  fireEvent.click(first);
  expect(sentAs("markAsRead")).toEqual([{ orgId: "org1", notificationId: "asks" }]);
});

test("what is settled on a page this person may not open is not said to need them, nor to be over", () => {
  const allow = (permissions: string[]) => void (state.answers["memberships:getMyMembership"] = { userId: "me", permissions });
  feed([
    notice("money", "collection.approval_requested", { needsAction: true, link: "/org1/accounting" }),
    notice("car", "vehicle.update_requested", { needsAction: true, link: "/org1/vehicles?approvals=true" }),
  ]);
  allow(["approve:requests", "edit:vehicles"]);
  const { unmount } = render(<NotificationsPage />);
  expect(screen.queryByRole("region", { name: /need/ })).toBeNull();
  const rows = group("Just so you know");
  expect(rows.queryAllByRole("link")).toEqual([]);
  expect(rows.getAllByText("Still waiting, on a page you do not have permission to open.")).toHaveLength(2);
  expect(screen.queryByText("No notification is waiting for you.")).toBeNull();
  unmount();

  allow(["approve:requests", "edit:vehicles", "view:finance", "view:vehicles"]);
  render(<NotificationsPage />);
  expect(group("2 need you").getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
    "/org1/accounting/collection-requests",
    "/org1/vehicles?approvals=true",
  ]);
});

test("a request about a debt has a link only for someone its own page lets in", () => {
  const seen = (permissions: string[]) => {
    state.answers["memberships:getMyMembership"] = { userId: "me", permissions };
    feed([notice("money", "collection.approval_requested", { needsAction: true, link: "/org1/accounting" })]);
    const { container, unmount } = render(<NotificationsPage />);
    const row = container.querySelector("[data-notice]")!;
    const shown = [row.querySelector("a")?.getAttribute("href") ?? null, row.textContent!.includes("Still waiting, on a page you do not have permission to open.")];
    unmount();
    return shown;
  };
  expect(seen(["view:finance"])).toEqual([null, true]);
  expect(seen(["view:finance", "approve:requests"])).toEqual(["/org1/accounting/collection-requests", false]);
  expect(seen(["view:finance", "manage:finance"])).toEqual(["/org1/accounting/collection-requests", false]);
});

test("how many need this person is an exact number only when all are listed", () => {
  const { unmount } = render(<NotificationsPage />);
  expect(group("1 needs you")).toBeTruthy();
  unmount();
  state.more = true;
  render(<NotificationsPage />);
  expect(group("At least 1 needs you")).toBeTruthy();
});

test("the page states what the cross-screen browser check reads from it", () => {
  state.more = true;
  const { container, unmount } = render(<NotificationsPage />);
  const list = () => container.querySelector("[data-notices]")!;
  expect(list().getAttribute("data-notices")).toBe("CanLoadMore");
  expect([...list().querySelectorAll(":scope > button")].map((button) => button.textContent)).toEqual(["Show more"]);
  const rows = [...list().querySelectorAll("[data-notice]")];
  expect(rows.map((row) => row.getAttribute("data-notice"))).toEqual(["unread", "unread", "read"]);
  expect(rows.every((row) => Date.parse(row.querySelector("time")!.dateTime) > 0)).toBe(true);
  unmount();
  state.more = false;
  feed([]);
  const empty = render(<NotificationsPage />).container.querySelector("[data-notices]")!;
  expect(empty.getAttribute("data-notices")).toBe("Exhausted");
  expect(empty.querySelectorAll("[data-notice]")).toHaveLength(0);
});

test("a change to very many is not said to be done while the server goes on with it", async () => {
  state.hasMore = true;
  feed([{ ...asks, isRead: false }, informs]);
  render(<NotificationsPage />);
  fireEvent.click(screen.getByRole("button", { name: "Mark all as read" }));
  await waitFor(() => expect(state.said).toEqual(["Marking them all as read. There are many, so it takes a little."]));
  fireEvent.click(screen.getByRole("button", { name: "Clear away what I read" }));
  await waitFor(() => expect(state.said.at(-1)).toBe("Clearing them away. There are many, so it takes a little."));
});

test("notifications that could not be loaded are never shown as nothing new", () => {
  state.answers["notifications:listPage"] = new Error("down");
  render(<NotificationsPage />);
  expect(screen.getByText("The notifications could not be loaded.")).toBeTruthy();
  expect(screen.queryByText(/Nothing/)).toBeNull();
  expect(screen.queryByText(/waiting for you/)).toBeNull();
});

test("nothing is waiting is said only when every notification was looked at", () => {
  const calm = "No notification is waiting for you.";
  feed([settled, informs]);
  const { unmount } = render(<NotificationsPage />);
  expect(screen.getByText(calm)).toBeTruthy();
  unmount();

  // Older ones are not loaded yet.
  state.more = true;
  const second = render(<NotificationsPage />);
  expect(screen.queryByText(calm)).toBeNull();
  second.unmount();

  // A request from before the server kept which record it asks about: nobody knows whether it still waits.
  state.more = false;
  feed([notice("before", "approval.requested"), informs]);
  render(<NotificationsPage />);
  expect(screen.queryByText(calm)).toBeNull();
  expect(group("Just so you know").getByText("Approval Needed")).toBeTruthy();
});

test("clearing away what was read warns first when some of it still needs you", async () => {
  feed([{ ...asks, isRead: true }, informs]);
  render(<NotificationsPage />);
  fireEvent.click(screen.getByRole("button", { name: "Clear away what I read" }));
  expect(sentAs("archiveRead")).toEqual([]);
  const dialog = within(screen.getByRole("dialog"));
  expect(dialog.getByText(/1 of them still needs you/)).toBeTruthy();
  fireEvent.click(dialog.getByRole("button", { name: "Clear them away" }));
  await waitFor(() => expect(sentAs("archiveRead")).toEqual([{ orgId: "org1" }]));
});

test("clearing away what was read asks nothing when none of it is waiting", async () => {
  feed([informs]);
  render(<NotificationsPage />);
  fireEvent.click(screen.getByRole("button", { name: "Clear away what I read" }));
  await waitFor(() => expect(sentAs("archiveRead")).toEqual([{ orgId: "org1" }]));
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("this device is shown as on only when it is signed up for alerts", () => {
  state.view = "reach";
  const device = () => screen.getByRole("switch", { name: /On this device/ }).getAttribute("aria-checked");
  const { unmount } = render(<NotificationsPage />);
  expect(device()).toBe("true");
  unmount();

  // The browser still allows alerts after they are turned off here.
  state.push = { state: "granted", on: false };
  const second = render(<NotificationsPage />);
  expect(device()).toBe("false");
  second.unmount();

  state.push = { state: "denied", on: false };
  render(<NotificationsPage />);
  expect(screen.getByText("Your browser blocks notifications")).toBeTruthy();
  expect(screen.queryByRole("switch", { name: /On this device/ })).toBeNull();
});

test("a device that could not be checked is neither on nor off, and can be checked again", () => {
  state.view = "reach";
  state.push = { state: "granted", on: "failed" };
  render(<NotificationsPage />);
  expect(screen.queryByRole("switch", { name: /On this device/ })).toBeNull();
  expect(screen.getByText("We could not check whether alerts are on here")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(state.retried).toBe(1);
});

test("a topic with every switch off says which ways are off, not that nothing else is sent", () => {
  state.view = "reach";
  render(<NotificationsPage />);
  expect(screen.getByRole("button", { name: /Team/ }).textContent).toContain("No email, WhatsApp or browser alerts");
  expect(screen.getByText(/The phone app has its own alerts/)).toBeTruthy();
});

test("a choice the server refused says so, and the others keep their value", async () => {
  state.view = "reach";
  state.refuse = ["notificationPreferences:setPreference"];
  render(<NotificationsPage />);
  fireEvent.click(screen.getByRole("button", { name: /Customers and sales/ }));
  fireEvent.click(screen.getByRole("switch", { name: "WhatsApp" }));
  await waitFor(() => expect(state.said).toEqual(["It was not saved. Try again."]));
  expect(state.sent.at(-1)?.args).toEqual({
    orgId: "org1", category: "sales", emailEnabled: false, whatsappEnabled: true, pushEnabled: true,
  });
  expect(screen.getByRole("switch", { name: "WhatsApp" }).getAttribute("aria-checked")).toBe("false");
});
