import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { MessagesPageClient } from "@/components/messages/MessagesPageClient";
import { changeBox, forgetUnsent } from "@/components/messages/unsentMessages";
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
  membership: { userId: "me" } as { userId: string } | null | undefined,
  endInView: true,
  olderPending: false,
  olderFails: false,
  olderHeld: false,
  stoppedEarly: false,
  olderReads: [] as boolean[],
  looked: (() => {}) as (inView: boolean) => void,
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  const read = (ref: never, args: Record<string, unknown> | "skip") => {
    if (args === "skip") return undefined;
    const name = getFunctionName(ref);
    if (name === "users:getMe") return { _id: "me", name: "Rami" };
    if (name === "memberships:getMyMembership") return state.membership && { ...state.membership, permissions: state.permissions };
    const answer = state.answers[name];
    if (answer instanceof Error) throw answer;
    if (name === "directMessages:listMyConversations" && Array.isArray(answer)) {
      const limit = args.limit as number;
      if (limit > 100 && state.olderPending) return undefined;
      const hasMore = answer.length > limit || state.stoppedEarly;
      return { conversations: answer.slice(0, limit), hasMore, unreadCount: 0, unreadIsExact: !state.stoppedEarly };
    }
    return answer;
  };
  return {
    useQuery: read,
    // As the real one: a failure is handed back, and kept until a render lets the read go.
    useQueries: (queries: Record<string, { query: never; args: Record<string, unknown> }>) => {
      const asked = "older" in queries;
      state.olderReads.push(asked);
      state.olderHeld = asked && (state.olderHeld || state.olderFails);
      return Object.fromEntries(
        Object.entries(queries).map(([key, { query, args }]) => [key, state.olderHeld ? new Error("down") : read(query, args)]),
      );
    },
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
  forgetUnsent();
  state.membership = { userId: "me" };
  state.endInView = true;
  Object.assign(state, { olderPending: false, olderFails: false, olderHeld: false, stoppedEarly: false, olderReads: [] });
  vi.stubGlobal("IntersectionObserver", class {
    constructor(private readonly changed: (seen: { isIntersecting: boolean }[]) => void) {}
    observe() {
      state.looked = (isIntersecting) => act(() => this.changed([{ isIntersecting }]));
      this.changed([{ isIntersecting: state.endInView }]);
    }
    disconnect() {}
  });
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
    "directMessages:listMyConversations": [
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

test("what is new is counted for the chats shown here only, since older ones may not be among them", () => {
  const { unmount } = mount();
  expect(screen.getByText("1 of these chats has something new")).toBeTruthy();
  unmount();
  state.answers["directMessages:listMyConversations"] = [chat("c1")];
  mount();
  expect(screen.getByText("Nothing new in these chats")).toBeTruthy();
});

test("a chat with something new is shown even when it is an older one, and the count is of what is shown", () => {
  state.answers["directMessages:listMyConversations"] = [
    ...Array.from({ length: 9 }, (_, index) => chat(`read${index}`)),
    chat("old", { hasUnread: true }),
  ];
  mount();
  const rows = within(screen.getByRole("list", { name: "Chats" })).getAllByRole("listitem");
  expect(rows.map((row) => within(row).getByRole("link").getAttribute("href")?.split("chat=")[1])).toEqual([
    ...Array.from({ length: 8 }, (_, index) => `read${index}`), "old",
  ]);
  expect(screen.getByText("1 of these chats has something new")).toBeTruthy();

  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Last of read1" } });
  expect(screen.getByText("Nothing new in these chats")).toBeTruthy();
});

const manyChats = (count: number) => Array.from({ length: count }, (_, index) => chat(`chat${index}`, { name: `Group ${index}`, type: "GROUP" }));
const listed = () => screen.queryAllByRole("listitem").length;
const someUnlisted = "Some of your chats may not be listed here.";
const showMore = () => fireEvent.click(screen.getByRole("button", { name: "Show more" }));

test("the older chats come after the first hundred, and the list keeps its place while they do", () => {
  state.answers["directMessages:listMyConversations"] = manyChats(120);
  state.olderPending = true;
  const { rerender } = mount();
  expect(listed()).toBe(8);
  showMore();
  expect(listed()).toBe(100);
  showMore();
  expect(listed()).toBe(100);
  expect(screen.getByText("Getting the older chats")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();

  state.olderPending = false;
  rerender(<MessagesPageClient orgId={"org1" as Id<"organizations">} />);
  expect(listed()).toBe(120);
  expect(screen.queryByText("Getting the older chats")).toBeNull();
  expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
  expect(screen.queryByText(/Only your newest/)).toBeNull();
});

test("a search looks through the older chats, and says there is no match only after they came", () => {
  state.answers["directMessages:listMyConversations"] = manyChats(120);
  state.olderPending = true;
  const { rerender } = mount();
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Group 119" } });
  expect(screen.queryByText("No chat matches.")).toBeNull();
  expect(screen.queryByText("Nothing new in these chats")).toBeNull();
  expect(screen.getByText("Getting the older chats")).toBeTruthy();
  state.olderPending = false;
  rerender(<MessagesPageClient orgId={"org1" as Id<"organizations">} />);
  expect(screen.getByText("Group 119")).toBeTruthy();
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Group 555" } });
  expect(screen.getByText("No chat matches.")).toBeTruthy();
});

test("more chats than the server lists are not passed over in silence", () => {
  state.answers["directMessages:listMyConversations"] = manyChats(310);
  mount();
  showMore();
  showMore();
  expect(listed()).toBe(300);
  expect(screen.getByText(someUnlisted)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
});

test.each([[0, null], [1, null], [2, "Group 9"]])("a list of %i that the server cut short is not called whole", (count, search) => {
  state.answers["directMessages:listMyConversations"] = manyChats(count);
  state.stoppedEarly = true;
  mount();
  if (search) fireEvent.change(screen.getByRole("searchbox"), { target: { value: search } });
  expect(screen.getByText(someUnlisted)).toBeTruthy();
  expect(screen.queryByText("No chats yet")).toBeNull();
  expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
  expect(state.olderReads).not.toContain(true);
});

test("when only the older chats fail, the rest stay and trying again asks for them anew", () => {
  state.answers["directMessages:listMyConversations"] = manyChats(120);
  state.olderFails = true;
  mount();
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Group 11" } });
  expect(screen.getByText("The older chats could not be loaded.")).toBeTruthy();
  expect(listed()).toBe(1);
  state.olderFails = false;
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(screen.queryByText("The older chats could not be loaded.")).toBeNull();
  expect(listed()).toBe(8);
});

test("chats that could not be loaded are never shown as no chats", () => {
  state.answers["directMessages:listMyConversations"] = new Error("down");
  mount();
  expect(screen.getByText("The chats could not be loaded.")).toBeTruthy();
  expect(screen.queryByText("No chats yet")).toBeNull();
  expect(screen.queryByText("Nothing new in these chats")).toBeNull();

  state.answers["directMessages:listMyConversations"] = [];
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
  expect(sentAs("markRead")).toEqual([{ conversationId: "c1", seenMessageId: "m1" }]);
});

test("a message is read only with the end of the chat in view and the tab in front", () => {
  state.chat = "c1";
  state.endInView = false;
  const tab = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  mount();
  expect(sentAs("markRead")).toEqual([]);

  // Scrolled to the end, but behind another tab.
  state.looked(true);
  expect(sentAs("markRead")).toEqual([]);
  tab.mockReturnValue("visible");
  fireEvent(document, new Event("visibilitychange"));
  expect(sentAs("markRead")).toEqual([{ conversationId: "c1", seenMessageId: "m1" }]);
});

test("a message that arrives while the reader is further up is not read", () => {
  state.chat = "c1";
  const { rerender } = mount();
  expect(sentAs("markRead")).toHaveLength(1);
  // The end is pushed out of view by the new message itself: nothing said so before it came.
  state.endInView = false;
  state.answers["directMessages:listMessages"] = [message("m2"), message("m1")];
  rerender(<MessagesPageClient orgId={"org1" as Id<"organizations">} />);
  expect(sentAs("markRead")).toHaveLength(1);
  state.looked(true);
  expect(sentAs("markRead").slice(1)).toEqual([{ conversationId: "c1", seenMessageId: "m2" }]);
});

test("a chat of another dealership is not opened, read or written to from this one", () => {
  state.chat = "c1";
  state.answers["directMessages:getConversation"] = { ...chat("c1", { orgId: "org2" }), typingUsers: [] };
  mount();
  expect(screen.getByText("This chat is not open to you.")).toBeTruthy();
  expect(screen.queryByText("Text m1")).toBeNull();
  expect(screen.queryByRole("textbox", { name: "Write a message" })).toBeNull();
  expect(sentAs("markRead")).toEqual([]);
});

/** A page whose window ends at 800 px, and a chat in it that ends at `chatEnd` from the top of the page. */
function pageWithChat(chatEnd: number) {
  const page = document.body.appendChild(document.createElement("main"));
  const at = { chatEnd };
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    return { bottom: this === page ? 800 : at.chatEnd - page.scrollTop } as DOMRect;
  });
  // The list beside the chat makes the page far longer than the chat.
  Object.defineProperties(page, { scrollHeight: { value: 5000 }, clientHeight: { value: 800 } });
  return { page, at };
}

test("a chat opens at its own end and stays there as it grows, unless the reader went up", () => {
  state.chat = "c1";
  const { page, at } = pageWithChat(1000);
  render(<MessagesPageClient orgId={"org1" as Id<"organizations">} />, { container: page });
  expect(page.scrollTop).toBe(200);

  at.chatEnd = 1060;
  state.resized();
  expect(page.scrollTop).toBe(260);

  page.scrollTop = 50;
  fireEvent.scroll(page);
  at.chatEnd = 1120;
  state.resized();
  expect(page.scrollTop).toBe(50);
  page.remove();
});

test("older messages that load above leave what is being read in its place", () => {
  state.chat = "c1";
  const { page, at } = pageWithChat(1000);
  const { rerender } = render(<MessagesPageClient orgId={"org1" as Id<"organizations">} />, { container: page });
  page.scrollTop = 20;
  fireEvent.scroll(page);

  at.chatEnd = 1900;
  state.answers["directMessages:listMessages"] = [message("m1"), message("m0")];
  rerender(<MessagesPageClient orgId={"org1" as Id<"organizations">} />);
  expect(page.scrollTop).toBe(920);
  page.remove();
});

test("sending goes back to the end of the chat, not of the page", () => {
  state.chat = "c1";
  const { page, at } = pageWithChat(1000);
  render(<MessagesPageClient orgId={"org1" as Id<"organizations">} />, { container: page });
  page.scrollTop = 0;
  fireEvent.scroll(page);
  at.chatEnd = 1070;
  write("Call me");
  expect(page.scrollTop).toBe(270);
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
  // The button that opened the dialog is gone, so the keyboard goes on where the message is written.
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Write a message" })));
  write("Any news?");
  await waitFor(() =>
    expect(sentAs("sendMessage")).toEqual([
      { conversationId: "c1", body: "Any news?", record: { kind: "vehicle", id: "v1" } },
    ]),
  );
});

test("a car chosen earlier is no longer named once this person may not see cars, and can still be taken off", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  state.chat = "c1";
  state.answers["vehicles:selectorOptions"] = [{ _id: "v1", year: 2021, make: "Hyundai", model: "Tucson", vin: "VIN1" }];
  const attach = async () => {
    fireEvent.click(screen.getByRole("button", { name: "Add a car, customer or deal" }));
    fireEvent.change(within(screen.getByRole("dialog")).getByRole("searchbox"), { target: { value: "tuc" } });
    await act(async () => void (await vi.advanceTimersByTimeAsync(400)));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /2021 Hyundai Tucson/ }));
  };
  const { unmount } = mount();
  state.refuse = ["directMessages:sendMessage"];
  await attach();
  write("Any news?");
  expect(await screen.findByText("Not sent")).toBeTruthy();
  await attach();
  expect(screen.getAllByText("2021 Hyundai Tucson")).toHaveLength(2);
  unmount();

  state.permissions = ["view:customers"];
  mount();
  expect(within(screen.getByRole("log")).getByText("Any news?")).toBeTruthy();
  expect(document.body.innerHTML).not.toContain("Tucson");
  expect(screen.getAllByText("Something you can no longer open")).toHaveLength(2);
  fireEvent.click(screen.getByRole("button", { name: /^Remove/ }));
  expect(screen.queryByRole("button", { name: /^Remove/ })).toBeNull();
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

test("a message that was not sent is still there after another page, for the same person and dealership only", async () => {
  state.chat = "c1";
  state.refuse = ["directMessages:sendMessage"];
  const leaving = () => fireEvent(window, new Event("beforeunload", { cancelable: true }));
  const { unmount } = mount();
  expect(leaving()).toBe(true);
  write("Call me");
  expect(await screen.findByText("Not sent")).toBeTruthy();
  unmount();

  // The browser asks before the tab closes, also from another page, and the text is not in its storage.
  expect(leaving()).toBe(false);
  expect(JSON.stringify([{ ...localStorage }, { ...sessionStorage }])).not.toContain("Call me");

  state.membership = { userId: "lina" };
  const other = mount();
  expect(screen.queryByText("Call me")).toBeNull();
  other.unmount();

  state.membership = { userId: "me" };
  state.answers["directMessages:getConversation"] = { ...chat("c1", { orgId: "org2" }), typingUsers: [] };
  const elsewhere = render(<MessagesPageClient orgId={"org2" as Id<"organizations">} />);
  expect(screen.queryByText("Call me")).toBeNull();
  elsewhere.unmount();

  state.answers["directMessages:getConversation"] = { ...chat("c1"), typingUsers: [] };
  state.refuse = [];
  mount();
  expect(screen.getByText("Not sent")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Send it again" }));
  await waitFor(() => expect(screen.queryByText("Call me")).toBeNull());
  expect(leaving()).toBe(true);
});

test("the browser asks before the tab closes while something written is not sent yet", () => {
  state.chat = "c1";
  mount();
  const text = screen.getByRole("textbox", { name: "Write a message" });
  fireEvent.change(text, { target: { value: "Half a sentence" } });
  expect(fireEvent(window, new Event("beforeunload", { cancelable: true }))).toBe(false);
  fireEvent.change(text, { target: { value: "" } });
  expect(fireEvent(window, new Event("beforeunload", { cancelable: true }))).toBe(true);

  // A chosen car with no words yet is also something to lose.
  const attached = { record: { kind: "vehicle", id: "v1" as Id<"vehicles"> }, name: "2021 Hyundai Tucson" } as const;
  act(() => changeBox("me:org1", "c1", (box) => ({ ...box, draft: { body: "", attached } })));
  expect(fireEvent(window, new Event("beforeunload", { cancelable: true }))).toBe(false);
});

test("signing out forgets what was not sent", async () => {
  state.chat = "c1";
  state.refuse = ["directMessages:sendMessage"];
  mount();
  write("Call me");
  expect(await screen.findByText("Not sent")).toBeTruthy();
  act(() => forgetUnsent());
  expect(screen.queryByText("Call me")).toBeNull();
  expect(fireEvent(window, new Event("beforeunload", { cancelable: true }))).toBe(true);
});

test("the page says that it is loading, and that it is not open to someone who is not in the dealership", () => {
  state.membership = undefined;
  const { unmount } = mount();
  expect(screen.getByRole("status").textContent).toBe("Loading the chats");
  unmount();
  state.membership = null;
  mount();
  expect(screen.getByText("The team chat of this dealership is not open to you.")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "New chat" })).toBeNull();
});

test("every name of a large group can be seen", () => {
  state.chat = "c2";
  const team = Array.from({ length: 9 }, (_, at) => ({ _id: `p${at}`, name: `Person ${at}` }));
  state.answers["directMessages:getConversation"] = {
    ...chat("c2", { type: "GROUP", name: "Sales team", members: [people[0], ...team] }), typingUsers: [],
  };
  mount();
  expect(screen.queryByText("Person 8")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "See all 10" }));
  expect(within(screen.getByRole("dialog")).getByText("Person 8")).toBeTruthy();
});

test("every colleague with the same name can be reached", () => {
  state.answers["directMessages:getOrgMembers"] = Array.from({ length: 12 }, (_, at) => ({
    _id: `p${at}`, name: "Mohammad", email: `m${at}@example.test`, roleName: "SALES",
  }));
  mount();
  fireEvent.click(screen.getByRole("button", { name: "New chat" }));
  const dialog = within(screen.getByRole("dialog"));
  fireEvent.change(dialog.getByRole("searchbox"), { target: { value: "moh" } });
  expect(dialog.getAllByRole("button", { name: /Mohammad/ })).toHaveLength(8);
  fireEvent.click(dialog.getByRole("button", { name: "Show more" }));
  // guardrail-4-fixture: the twelve colleagues made above
  expect(dialog.getAllByRole("button", { name: /Mohammad/ })).toHaveLength(12);
  // Nothing else tells two people with one name and one role apart.
  expect(dialog.getByRole("button", { name: /m3@example\.test/ })).toBeTruthy();
});

test("a colleague whose name and role are nobody else's is shown without the email", () => {
  mount();
  fireEvent.click(screen.getByRole("button", { name: "New chat" }));
  expect(within(screen.getByRole("dialog")).getByRole("button", { name: /Lina/ }).textContent).not.toContain("@");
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
