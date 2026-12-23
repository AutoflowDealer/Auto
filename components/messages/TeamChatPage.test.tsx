import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { MessagesPageClient } from "@/components/messages/MessagesPageClient";
import type { Id } from "@/convex/_generated/dataModel";
import { dictionaries } from "@/lib/i18n/dictionaries";

const state = vi.hoisted(() => ({
  permissions: [] as string[],
  chat: null as string | null,
  answers: {} as Record<string, unknown>,
  sent: [] as { name: string; args: Record<string, unknown> }[],
  refuse: [] as string[],
  went: [] as string[],
  resized: () => {},
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  const read = (ref: never, args: Record<string, unknown> | "skip") => {
    if (args === "skip") return undefined;
    const name = getFunctionName(ref);
    if (name === "users:getMe") return { _id: "me", name: "Rami" };
    if (name === "memberships:getMyMembership") return { userId: "me", permissions: state.permissions };
    const answer = state.answers[name];
    if (answer instanceof Error) throw answer;
    return answer;
  };
  return {
    useQuery: read,
    usePaginatedQuery: (ref: never, args: never) => {
      const rows = read(ref, args) as unknown[] | undefined;
      return { results: rows ?? [], status: rows ? "Exhausted" : "LoadingFirstPage", loadMore: () => {} };
    },
    useMutation: (ref: never) => async (args: Record<string, unknown>) => {
      const name = getFunctionName(ref);
      state.sent.push({ name, args });
      if (state.refuse.includes(name)) throw new Error("refused");
      return "new-chat";
    },
  };
});
vi.mock("next/navigation", () => ({
  usePathname: () => "/org1/messages",
  useSearchParams: () => new URLSearchParams(state.chat ? { chat: state.chat } : {}),
  useRouter: () => ({ push: (href: string) => state.went.push(href), replace: () => {} }),
}));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org1" }) }));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({
    locale: "en",
    isRtl: false,
    t: (key: keyof typeof dictionaries.en) => dictionaries.en[key] ?? key,
  }),
}));
vi.mock("@/lib/messageSounds", () => ({ playSound: () => {} }));

const people = [{ _id: "me", name: "Rami" }, { _id: "hiba", name: "Hiba" }, { _id: "lina", name: "Lina" }];
const chat = (id: string, facts: object = {}) => ({
  _id: id, _creationTime: 1, orgId: "org1", type: "DM", memberIds: ["me", "hiba"], members: people.slice(0, 2),
  createdBy: "me", lastMessageAt: Date.now(), lastMessageBody: `Last of ${id}`, lastMessageSenderId: "hiba",
  hasUnread: false, isMuted: false, lastDeliveredAt: 0, ...facts,
});
const message = (id: string, facts: object = {}) => ({
  _id: id, _creationTime: Date.now(), conversationId: "c1", senderId: "hiba", senderName: "Hiba", body: `Text ${id}`,
  status: "received", seenBy: [], ...facts,
});
const mount = () => render(<MessagesPageClient orgId={"org1" as Id<"organizations">} />);
const sentAs = (name: string) => state.sent.filter((one) => one.name === `directMessages:${name}`).map((one) => one.args);
const write = (text: string) => {
  fireEvent.change(screen.getByRole("textbox", { name: "Write a message" }), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
};

beforeEach(() => {
  state.resized = () => {};
  vi.stubGlobal("ResizeObserver", class {
    constructor(changed: () => void) { state.resized = changed; }
    observe() {}
    disconnect() {}
  });
  state.permissions = ["view:vehicles", "view:customers", "view:sales"];
  state.chat = null;
  state.sent = [];
  state.refuse = [];
  state.went = [];
  state.answers = {
    "directMessages:listConversations": [
      chat("c1", { hasUnread: true }),
      chat("c2", { type: "GROUP", name: "Sales team", members: people, lastMessageSenderId: "me" }),
    ],
    "directMessages:getConversation": { ...chat("c1"), typingUsers: [] },
    "directMessages:listMessages": [message("m1")],
    "directMessages:getOrgMembers": [
      { _id: "hiba", name: "Hiba", email: "hiba@example.test", roleName: "ACCOUNTANT" },
      { _id: "lina", name: "Lina", email: "lina@example.test", roleName: "SALES" },
    ],
  };
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test("a chat with something new says so in words, and one that was read does not", () => {
  mount();
  const rows = within(screen.getByRole("list", { name: "Chats" })).getAllByRole("listitem");
  expect(within(rows[0]).getByText("New")).toBeTruthy();
  expect(within(rows[1]).queryByText("New")).toBeNull();
  expect(within(rows[1]).getByRole("link").getAttribute("href")).toBe("/org1/messages?chat=c2");
});

test("chats that could not be loaded are never shown as no chats", () => {
  state.answers["directMessages:listConversations"] = new Error("down");
  mount();
  expect(screen.getByText("The chats could not be loaded.")).toBeTruthy();
  expect(screen.queryByText("No chats yet")).toBeNull();
  expect(screen.queryByText("No new messages")).toBeNull();

  state.answers["directMessages:listConversations"] = [];
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(screen.getByText("No chats yet")).toBeTruthy();
});

test("a chat that could not be opened is not marked as read, and the other chats stay", () => {
  state.chat = "c1";
  state.answers["directMessages:listMessages"] = new Error("down");
  mount();
  expect(screen.getByText("The messages could not be loaded.")).toBeTruthy();
  expect(screen.getByText("Sales team")).toBeTruthy();
  expect(sentAs("markRead")).toEqual([]);
});

test("an open chat is marked as read once its messages are there", () => {
  state.chat = "c1";
  state.answers["directMessages:listMessages"] = undefined;
  const { rerender } = mount();
  expect(sentAs("markRead")).toEqual([]);
  state.answers["directMessages:listMessages"] = [message("m1")];
  rerender(<MessagesPageClient orgId={"org1" as Id<"organizations">} />);
  expect(sentAs("markRead")).toEqual([{ conversationId: "c1" }]);
});

test("a chat stays at its newest message as it grows, unless the reader went up", () => {
  state.chat = "c1";
  const page = document.body.appendChild(document.createElement("main"));
  let height = 1000;
  Object.defineProperties(page, { scrollHeight: { get: () => height }, clientHeight: { value: 400 } });
  render(<MessagesPageClient orgId={"org1" as Id<"organizations">} />, { container: page });
  expect(page.scrollTop).toBe(1000);

  height = 1060;
  state.resized();
  expect(page.scrollTop).toBe(1060);

  page.scrollTop = 100;
  fireEvent.scroll(page);
  height = 1120;
  state.resized();
  expect(page.scrollTop).toBe(100);
  page.remove();
});

test("a message links to its car, customer or deal, and carries nothing when the server sent none", () => {
  state.chat = "c1";
  state.answers["directMessages:listMessages"] = [
    message("m5"),
    message("m4", { record: { kind: "application", id: "a1" } }),
    message("m3", { record: { kind: "sale", id: "s1", dealNumber: 26 } }),
    message("m2", { record: { kind: "customer", id: "k1", label: "Customer B" } }),
    message("m1", { record: { kind: "vehicle", id: "v1", label: "2021 Hyundai Tucson" } }),
  ];
  mount();
  const log = screen.getByRole("log");
  expect(within(log).getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
    ["2021 Hyundai Tucson", "/org1/vehicles?highlightId=v1"],
    ["Customer B", "/org1/customers?highlightId=k1"],
    ["Deal D-000026", "/org1/sales/s1/deal"],
    ["Deal", "/org1/applications/a1/deal"],
  ]);
  expect(within(log).getByText("Text m5")).toBeTruthy();
});

test("only what a person may see can be added to a message, and it goes with the message", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  state.chat = "c1";
  state.permissions = ["view:vehicles", "view:customers"];
  state.answers["vehicles:selectorOptions"] = [{ _id: "v1", year: 2021, make: "Hyundai", model: "Tucson", vin: "VIN1" }];
  mount();
  fireEvent.click(screen.getByRole("button", { name: "Add a car, customer or deal" }));
  const dialog = screen.getByRole("dialog");
  expect(within(dialog).getAllByRole("radio").map((one) => (one as HTMLInputElement).value)).toEqual(["vehicle", "customer"]);
  fireEvent.change(within(dialog).getByRole("searchbox"), { target: { value: "tuc" } });
  await act(async () => void (await vi.advanceTimersByTimeAsync(400)));
  fireEvent.click(within(dialog).getByRole("button", { name: /2021 Hyundai Tucson/ }));
  expect(screen.queryByRole("dialog")).toBeNull();
  write("Any news?");
  await waitFor(() =>
    expect(sentAs("sendMessage")).toEqual([
      { conversationId: "c1", body: "Any news?", record: { kind: "vehicle", id: "v1" } },
    ]),
  );
});

test("someone who may open no record is not offered to add one", () => {
  state.chat = "c1";
  state.permissions = ["view:tasks"];
  mount();
  expect(screen.getByRole("textbox", { name: "Write a message" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Add a car, customer or deal" })).toBeNull();
});

test("a message that was not sent stays in the chat, says so, and can be sent again", async () => {
  state.chat = "c1";
  state.refuse = ["directMessages:sendMessage"];
  mount();
  write("Call me");
  expect(await screen.findByText("Not sent")).toBeTruthy();
  expect(within(screen.getByRole("log")).getByText("Call me")).toBeTruthy();

  state.refuse = [];
  fireEvent.click(screen.getByRole("button", { name: "Send it again" }));
  await waitFor(() => expect(screen.queryByText("Not sent")).toBeNull());
  expect(sentAs("sendMessage")).toEqual([
    { conversationId: "c1", body: "Call me" },
    { conversationId: "c1", body: "Call me" },
  ]);
});

test("picking a person starts the chat and opens it", async () => {
  mount();
  fireEvent.click(screen.getByRole("button", { name: "New chat" }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /Lina/ }));
  await waitFor(() => expect(state.went).toEqual(["/org1/messages?chat=new-chat"]));
  expect(sentAs("getOrCreateDm")).toEqual([{ orgId: "org1", otherUserId: "lina" }]);
});

test("a group needs a name and two other people before anything is sent", async () => {
  mount();
  fireEvent.click(screen.getByRole("button", { name: "New group" }));
  const dialog = screen.getByRole("dialog");
  fireEvent.click(within(dialog).getByRole("checkbox", { name: /Hiba/ }));
  fireEvent.click(within(dialog).getByRole("button", { name: "Make the group" }));
  expect(await within(dialog).findByText("Write a name for the group.")).toBeTruthy();
  expect(within(dialog).getByText("Choose two people or more.")).toBeTruthy();
  expect(sentAs("createGroup")).toEqual([]);

  fireEvent.change(within(dialog).getByRole("textbox", { name: "Group name" }), { target: { value: " Showroom " } });
  fireEvent.click(within(dialog).getByRole("checkbox", { name: /Lina/ }));
  fireEvent.click(within(dialog).getByRole("button", { name: "Make the group" }));
  await waitFor(() =>
    expect(sentAs("createGroup")).toEqual([{ orgId: "org1", name: "Showroom", memberIds: ["hiba", "lina"] }]),
  );
});
