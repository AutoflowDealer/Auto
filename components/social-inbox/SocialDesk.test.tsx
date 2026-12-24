/** The social inbox with its real words. Only Convex, the address, permissions and toasts are replaced. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ConvexError } from "convex/values";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { SocialQueueView } from "./SocialQueueView";

type Row = Record<string, unknown>;
const server = vi.hoisted(() => ({
  permissions: [] as string[],
  address: "",
  answers: {} as Record<string, unknown>,
  rows: [] as unknown[],
  status: "Exhausted",
  events: {} as Record<string, unknown[]>,
  asked: [] as { name: string; args: unknown }[],
  write: vi.fn(),
  loadMore: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));
vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  const write = (ref: never) => (args: unknown) => server.write(getFunctionName(ref), args);
  return {
    useAction: write,
    useMutation: write,
    useConvex: () => ({
      query: async (_ref: never, args: { customerId: string }) => server.events[args.customerId],
    }),
    usePaginatedQuery: (ref: never, args: { needsReply?: boolean } | "skip") => {
      server.asked.push({ name: getFunctionName(ref), args });
      const rows = server.answers.list;
      if (rows instanceof Error) throw rows;
      return { results: server.rows, status: server.status, loadMore: server.loadMore };
    },
    useQuery: (ref: never, args: { customerId?: string } | "skip") => {
      if (args === "skip") return undefined;
      const name = getFunctionName(ref);
      server.asked.push({ name, args });
      const answer = name === "socialInbox:listEventsForConversation" ? server.events[args.customerId ?? ""] : server.answers[name];
      if (answer instanceof Error) throw answer;
      return answer;
    },
  };
});
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(server.address) }));
vi.mock("next/link", () => ({
  default: ({ href, children, prefetch: _p, scroll: _s, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean; scroll?: boolean }) => (
    <a
      {...rest}
      href={href}
      onClick={(event) => {
        event.preventDefault();
        server.address = href.split("?")[1] ?? "";
      }}
    >
      {children}
    </a>
  ),
}));
vi.mock("@/components/providers/LanguageProvider", () => {
  const language = { t: (key: string) => (dictionaries.en as Record<string, string>)[key] ?? key, locale: "en", isRtl: false };
  return { useLanguage: () => language };
});
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org" }) }));
vi.mock("@/hooks/use-permissions", () => ({
  usePermissions: () => ({ hasPermission: (key: string) => server.permissions.includes(key), isLoading: false }),
}));
vi.mock("@/components/ui/sonner", () => ({ toast: { success: server.success, error: server.error, warning: vi.fn() } }));

const HOUR = 3_600_000;
const row = (customerId: string, name: string, more: Row = {}): Row => ({
  customerId, leadId: null, platform: "instagram", conversationKind: "dm", conversationPostId: null, senderDisplayName: name,
  latestText: `Hello from ${name}`, latestCreationTime: Date.now() - HOUR, latestSenderHandle: customerId, vehicleSummary: null,
  vehicleCount: 0, eventCount: 1, needsReply: true, leadStage: null, ...more,
});
const event = (id: string, name: string, more: Row = {}): Row => ({
  _id: id, kind: "dm", platform: "instagram", postId: null, text: `Hello from ${name}`, senderHandle: id, senderDisplayName: name,
  vehicleId: undefined, vehicleSummary: null, vehicleSuggestion: null, leadId: undefined, _creationTime: Date.now() - HOUR, ...more,
});
const LAYAN = "with=layan&on=instagram&kind=dm";
const OMAR = "with=omar&on=instagram&kind=dm";
const COMMENT = "with=hiba&on=facebook&kind=comment&post=p1";
const CONNECTED = { instagramConnected: true, instagramPageName: "amman.cars" };
const FB_CONNECTED = { facebookConnected: true, facebookPageName: "Amman Cars" };

beforeEach(() => {
  vi.clearAllMocks();
  server.permissions = ["view:leads", "edit:leads"];
  server.address = "";
  server.status = "Exhausted";
  server.asked = [];
  server.answers = { "aiDrafts:getAvailability": { enabled: false } };
  server.rows = [row("layan", "Layan"), row("omar", "Omar", { latestCreationTime: Date.now() - 5 * HOUR })];
  server.events = {
    layan: [event("e1", "Layan")],
    omar: [event("e2", "Omar")],
    hiba: [event("c1", "Hiba", { kind: "comment", platform: "facebook", postId: "p1", text: "How much?" })],
  };
  server.write.mockResolvedValue({});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const show = () => {
  const view = render(<SocialQueueView />);
  const go = (address: string) => {
    server.address = address;
    view.rerender(<SocialQueueView />);
  };
  return { go, again: () => go(server.address) };
};
const box = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: /Write/ });
const write = (text: string) => fireEvent.change(box(), { target: { value: text } });
const press = async (name: string | RegExp) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));

test("the page says how many people wait and offers the next one, without calling it the oldest", () => {
  show();
  expect(screen.getByText("2 conversations are waiting for a reply.")).toBeTruthy();
  expect(screen.getByRole("link", { name: "Answer the next one" }).getAttribute("href")).toBe(`/org/social-inbox?${OMAR}`);
  expect(document.body.textContent).not.toMatch(/oldest|longest/i);
});

test("a cut list gives a floor and never claims that all is answered", () => {
  server.status = "CanLoadMore";
  const { again } = show();
  expect(screen.getByText(/At least 2 conversations are waiting/)).toBeTruthy();
  server.rows = [row("layan", "Layan", { needsReply: false })];
  again();
  expect(screen.queryByText("Every conversation has been answered.")).toBeNull();
  server.status = "Exhausted";
  again();
  expect(screen.getByText("Every conversation has been answered.")).toBeTruthy();
});

test("a list that is still loading is neither empty nor all answered", () => {
  server.rows = [];
  server.status = "LoadingFirstPage";
  show();
  expect(screen.queryByText("Every conversation has been answered.")).toBeNull();
  expect(screen.queryByText("No messages yet")).toBeNull();
});

test("all is answered is not said while the list is narrowed down", () => {
  server.rows = [row("layan", "Layan", { needsReply: false })];
  show();
  expect(screen.getByText("Every conversation has been answered.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Narrow down" }));
  fireEvent.change(screen.getByRole("combobox", { name: "Platform" }), { target: { value: "facebook" } });
  expect(screen.queryByText("Every conversation has been answered.")).toBeNull();
  expect(server.asked.some(({ args }) => (args as Row).platform === "facebook")).toBe(true);
});

test("each choice asks the server for exactly those conversations", () => {
  show();
  const last = () => server.asked.filter(({ name }) => name === "socialInbox:listConversations").at(-1)?.args;
  expect(last()).toEqual({ orgId: "org" });
  fireEvent.click(screen.getByRole("button", { name: "Waiting" }));
  expect(last()).toEqual({ orgId: "org", needsReply: true });
  fireEvent.click(screen.getByRole("button", { name: "Answered" }));
  expect(last()).toEqual({ orgId: "org", needsReply: false });
  fireEvent.click(screen.getByRole("button", { name: "Narrow down" }));
  fireEvent.change(screen.getByRole("combobox", { name: "Type" }), { target: { value: "comment" } });
  fireEvent.change(screen.getByRole("combobox", { name: "Car" }), { target: { value: "without" } });
  expect(last()).toEqual({ orgId: "org", needsReply: false, kind: "comment", hasVehicle: false });
});

test("the search finds a name, a word, a car or a handle", () => {
  server.rows = [row("layan", "Layan"), row("omar", "Omar", { vehicleSummary: "2025 Toyota Camry", vehicleCount: 1 })];
  show();
  const names = () => within(screen.getByRole("list", { name: "Conversations" })).getAllByRole("listitem").map((item) => /Layan|Omar/.exec(item.textContent ?? "")?.[0]);
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "camry" } });
  expect(names()).toEqual(["Omar"]);
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "nobody" } });
  expect(screen.getByText("No conversation matches this.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Clear all filters" }));
  expect(names()).toEqual(["Layan", "Omar"]);
  expect(screen.queryByRole("button", { name: "Clear all filters" })).toBeNull();
});

test("typed text belongs to its conversation and survives going to another and back", () => {
  server.address = LAYAN;
  const { go } = show();
  write("Yes, it is here");
  go(OMAR);
  expect(box().value).toBe("");
  go(LAYAN);
  expect(box().value).toBe("Yes, it is here");
});

test("a private reply says who sees it, on which platform and account, and is sent as typed", async () => {
  server.permissions.push("view:settings");
  server.answers["socialIntegrations:getConnectionStatus"] = CONNECTED;
  server.answers["facebookIntegrations:getConnectionStatus"] = FB_CONNECTED;
  server.address = LAYAN;
  show();
  expect(screen.getByText(/only Layan sees this reply/)).toBeTruthy();
  expect(screen.getByText(/on Instagram from amman\.cars/)).toBeTruthy();
  write("Yes ");
  await press("Send");
  expect(server.write.mock.calls).toEqual([
    ["instagramEngagement:sendInstagramDirectMessage", { orgId: "org", customerId: "layan", message: "Yes " }],
  ]);
  expect(box().value).toBe("");
});

test("a public reply is called public before it is posted, and answers that comment", async () => {
  server.address = COMMENT;
  show();
  expect(screen.getByText(/everyone can see this reply/)).toBeTruthy();
  write(" 9,500 dinars ");
  await press("Post");
  expect(server.write.mock.calls).toEqual([
    ["facebookEngagement:replyToFacebookComment", { orgId: "org", facebookEventId: "c1", message: "9,500 dinars" }],
  ]);
});

test("Enter sends once, Shift+Enter does not", async () => {
  let finish = () => {};
  server.write.mockImplementation(() => new Promise<void>((resolve) => { finish = resolve; }));
  server.address = LAYAN;
  show();
  write("Yes");
  fireEvent.keyDown(box(), { key: "Enter", shiftKey: true });
  expect(server.write).not.toHaveBeenCalled();
  fireEvent.keyDown(box(), { key: "Enter" });
  fireEvent.keyDown(box(), { key: "Enter" });
  write("Yes, and more");
  await act(async () => finish());
  expect(server.write).toHaveBeenCalledTimes(1);
  expect(box().value).toBe("Yes, and more");
});

test.each([
  ["Failed to send message: Error validating access token: Session has expired on Friday", /because the sign-in had expired/],
  ["Instagram is not connected for this organization.", /because Instagram was not connected to the dealership/],
])("a refusal because of the account keeps the box and says why: %s", async (said, why) => {
  server.write.mockRejectedValue(new ConvexError(said));
  server.address = LAYAN;
  show();
  write("Yes, it is here");
  await press("Send");
  expect(screen.getByText(why)).toBeTruthy();
  expect(box().value).toBe("Yes, it is here");
  expect(document.body.textContent).not.toMatch(/access token|for this organization/);
});

test("a refusal because too much time has passed closes the box, keeps the text and says why", async () => {
  server.write.mockRejectedValue(new ConvexError("Failed to send message: (#10) This message is sent outside of allowed window."));
  server.address = LAYAN;
  show();
  write("Yes, it is here");
  await press("Send");
  expect(screen.getByText(/no longer accepts a reply to this message/)).toBeTruthy();
  expect(screen.getByText("Yes, it is here")).toBeTruthy();
  expect(screen.queryByRole("textbox", { name: /Write/ })).toBeNull();
  expect(document.body.textContent).not.toMatch(/#10/);
  await press("Try to reply again");
  expect(box().value).toBe("Yes, it is here");
});

test("a reply the platform closed opens again when the customer writes", async () => {
  server.write.mockRejectedValue(new ConvexError("Failed to send message: (#10) This message is sent outside of allowed window."));
  server.address = LAYAN;
  const { again } = show();
  write("Yes");
  await press("Send");
  server.events.layan = [event("e1", "Layan"), event("e9", "Layan", { _creationTime: Date.now() + 1000 })];
  again();
  expect(box().value).toBe("Yes");
});

test("a send that got no answer does not claim either outcome, and keeps the text", async () => {
  server.write.mockRejectedValue(new Error("Connection lost while action was in flight"));
  server.address = LAYAN;
  show();
  write("Yes");
  await press("Send");
  expect(screen.getByRole("alert").textContent).toMatch(/We do not know if the reply was sent/);
  expect(box().value).toBe("Yes");
});

test("a send that fails after the reader moved on is told by name and marked in the list", async () => {
  let fail = (_: unknown) => {};
  server.write.mockImplementation(() => new Promise((_, reject) => { fail = reject; }));
  server.address = LAYAN;
  const { go } = show();
  write("Yes");
  await press("Send");
  go(OMAR);
  await act(async () => fail(new ConvexError("Failed to send message: try later")));
  expect(server.error).toHaveBeenCalledWith("Your reply to Layan was not sent. The text was kept.");
  expect(screen.getByText("Reply not sent")).toBeTruthy();
  go(LAYAN);
  expect(box().value).toBe("Yes");
  expect(screen.getByRole("alert").textContent).toMatch(/Instagram refused it/);
});

test("someone who may read and not answer sees why there is no box", () => {
  server.permissions = ["view:leads"];
  server.address = LAYAN;
  show();
  expect(screen.getAllByText("Hello from Layan").length).toBeGreaterThan(0);
  expect(screen.getByText(/replying needs permission to edit leads/)).toBeTruthy();
  expect(screen.queryByRole("textbox", { name: /Write/ })).toBeNull();
  expect(server.asked.some(({ name }) => name === "aiDrafts:getAvailability")).toBe(false);
});

test("a disconnected account is said only once the check answered no, and closes the box", () => {
  server.permissions.push("view:settings");
  server.answers["facebookIntegrations:getConnectionStatus"] = FB_CONNECTED;
  server.address = LAYAN;
  const { again } = show();
  expect(screen.queryByText("Instagram is not connected")).toBeNull();
  expect(box()).toBeTruthy();
  server.answers["socialIntegrations:getConnectionStatus"] = { instagramConnected: false, instagramPageName: null };
  again();
  expect(screen.getByText("Instagram is not connected")).toBeTruthy();
  expect(screen.queryByRole("textbox", { name: /Write/ })).toBeNull();
  expect(screen.getAllByRole("link", { name: "Connect it again" })[0]?.getAttribute("href")).toBe("/org/settings/integrations");
});

test("a failed account check says so, and never that the account is off", () => {
  server.permissions.push("view:settings");
  server.answers["socialIntegrations:getConnectionStatus"] = new Error("down");
  server.answers["facebookIntegrations:getConnectionStatus"] = FB_CONNECTED;
  server.address = LAYAN;
  show();
  expect(screen.getByText("We could not check whether the accounts are connected.")).toBeTruthy();
  expect(screen.queryByText("Instagram is not connected")).toBeNull();
  expect(box()).toBeTruthy();
});

test("without the settings permission the accounts are not asked about", () => {
  show();
  expect(server.asked.some(({ name }) => name.endsWith("getConnectionStatus"))).toBe(false);
});

test("an empty inbox offers to connect only to someone who can", () => {
  server.rows = [];
  const { again } = show();
  // The screen check takes this mark as the page's content: this person gets no link and no button here.
  expect(screen.getByTestId("social-empty").textContent).toContain("No messages yet");
  expect(screen.queryByRole("link", { name: "Connect the accounts" })).toBeNull();
  server.permissions.push("view:settings");
  server.answers["socialIntegrations:getConnectionStatus"] = { instagramConnected: false, instagramPageName: null };
  server.answers["facebookIntegrations:getConnectionStatus"] = { facebookConnected: false, facebookPageName: null };
  again();
  expect(screen.getByRole("link", { name: "Connect the accounts" })).toBeTruthy();
});

test("a conversation that fails to load leaves the list, and a try again brings it", async () => {
  server.events.layan = new Error("down") as unknown as unknown[];
  server.address = LAYAN;
  show();
  expect(screen.getByText("We could not load this conversation.")).toBeTruthy();
  expect(screen.getByRole("list", { name: "Conversations" })).toBeTruthy();
  server.events.layan = [event("e1", "Layan")];
  await press(/try again|retry/i);
  expect(box()).toBeTruthy();
});

test("a customer's message is shown as text", () => {
  server.events.layan = [event("e1", "Layan", { text: "<img src=x onerror=alert(1)>" })];
  server.address = LAYAN;
  show();
  expect(screen.getByText("<img src=x onerror=alert(1)>")).toBeTruthy();
  expect(document.querySelector("img[src=x]")).toBeNull();
  const outside = screen.getByRole("link", { name: "Open on Instagram" });
  expect(outside.getAttribute("href")).toBe("https://ig.me/m/e1");
  expect(outside.getAttribute("rel")).toBe("noopener noreferrer");
});

test("the lead opens from the conversation, and adding one needs its permission", () => {
  server.address = LAYAN;
  const { again } = show();
  expect(screen.queryByRole("link", { name: "Add to leads" })).toBeNull();
  server.permissions.push("create:leads");
  again();
  expect(screen.getByRole("link", { name: "Add to leads" }).getAttribute("href")).toBe("/org/leads?customerId=layan");
  server.events.layan = [event("e1", "Layan", { leadId: "lead9" })];
  again();
  expect(screen.getByRole("link", { name: "Open the lead" }).getAttribute("href")).toBe("/org/leads/lead9");
});

test("a suggestion fills an empty box, is never sent by itself, and goes with the reply", async () => {
  server.answers["aiDrafts:getAvailability"] = { enabled: true };
  server.write.mockImplementation(async (name: string) => (name === "aiDrafts:requestDraft" ? { draftId: "d1" } : {}));
  server.address = LAYAN;
  const { again } = show();
  await press("Suggest a reply");
  server.answers["aiDrafts:getDraft"] = { status: "ready", text: "It is available" };
  again();
  await waitFor(() => expect(box().value).toBe("It is available"));
  expect(server.write).toHaveBeenCalledTimes(1);
  await press("Send");
  expect(server.write).toHaveBeenLastCalledWith("instagramEngagement:sendInstagramDirectMessage", {
    orgId: "org", customerId: "layan", message: "It is available", aiDraftId: "d1",
  });
  expect(box().value).toBe("");
});

test("a suggestion that comes after typing leaves the text, and comes in once the box is cleared", async () => {
  server.answers["aiDrafts:getAvailability"] = { enabled: true };
  server.write.mockResolvedValue({ draftId: "d1" });
  server.address = LAYAN;
  const { again } = show();
  await press("Suggest a reply");
  write("My own words");
  server.answers["aiDrafts:getDraft"] = { status: "ready", text: "It is available" };
  again();
  expect(box().value).toBe("My own words");
  expect(screen.getByText(/Your text was kept/)).toBeTruthy();
  write("");
  expect(box().value).toBe("");
  await press("Suggest a reply");
  expect(box().value).toBe("It is available");
  expect(server.write).toHaveBeenCalledTimes(1);
});

test("choosing the car saves it on this conversation only", async () => {
  server.permissions.push("approve:requests");
  server.answers["vehicles:listAll"] = [{ _id: "v1", year: 2025, make: "Toyota", model: "Camry" }];
  server.write.mockImplementation(async () => {
    server.events.hiba = [event("c1", "Hiba", { kind: "comment", platform: "facebook", postId: "p1", vehicleId: "v1" })];
  });
  server.address = COMMENT;
  show();
  await press("Choose the car");
  await press("Save the car");
  expect(screen.getByText("Choose a car first.")).toBeTruthy();
  expect(server.write).not.toHaveBeenCalled();
  fireEvent.change(screen.getByRole("combobox", { name: "The car" }), { target: { value: "v1" } });
  await press("Save the car");
  expect(server.write.mock.calls).toEqual([
    ["socialInbox:setConversationVehicle", {
      orgId: "org", customerId: "hiba", vehicleId: "v1", platform: "facebook", conversationKind: "comment", conversationPostId: "p1",
    }],
  ]);
  expect(server.success).toHaveBeenCalledWith("The conversation with Hiba is linked to this car.");
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("a car somebody else saved meanwhile is said, and nothing is sent", async () => {
  server.permissions.push("approve:requests");
  server.answers["vehicles:listAll"] = [{ _id: "v1", year: 2025, make: "Toyota", model: "Camry" }];
  server.address = LAYAN;
  const { again } = show();
  await press("Choose the car");
  fireEvent.change(screen.getByRole("combobox", { name: "The car" }), { target: { value: "v1" } });
  server.events.layan = [event("e1", "Layan", { vehicleId: "v7", vehicleSummary: "2024 Kia Sportage" })];
  again();
  await press("Save the car");
  expect(screen.getByText(/already have a car now/)).toBeTruthy();
  expect(server.write).not.toHaveBeenCalled();
});

test("only a manager chooses the car, also when that is taken away while the window is open", async () => {
  server.address = LAYAN;
  const { again } = show();
  expect(screen.queryByRole("button", { name: "Choose the car" })).toBeNull();
  server.permissions.push("approve:requests");
  server.answers["vehicles:listAll"] = [];
  again();
  await press("Choose the car");
  expect(screen.getByRole("dialog")).toBeTruthy();
  server.permissions = ["view:leads", "edit:leads"];
  again();
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("an empty Facebook conversation is brought once by itself, and only for someone who may", async () => {
  server.events.hiba = [event("m1", "Hiba", { platform: "facebook" })];
  server.answers["facebookEngagement:listFbMessages"] = [];
  server.write.mockResolvedValue({ synced: 3 });
  server.address = "with=hiba&on=facebook&kind=dm";
  server.permissions = ["view:leads"];
  const { again } = show();
  expect(server.write).not.toHaveBeenCalled();
  server.permissions = ["view:leads", "edit:leads"];
  await act(async () => again());
  await act(async () => again());
  expect(server.write.mock.calls).toEqual([
    ["facebookEngagement:fetchFbConversationHistory", { orgId: "org", customerId: "hiba" }],
  ]);
});

test.each([0, 3])("bringing older messages never ends in a count, in nothing new or in Facebook was asked: %i", async (synced) => {
  server.events.hiba = [event("m1", "Hiba", { platform: "facebook" })];
  server.answers["facebookEngagement:listFbMessages"] = [{ _id: "f1", timestamp: 1, direction: "in", text: "Hello" }];
  server.write.mockResolvedValue({ synced });
  server.address = "with=hiba&on=facebook&kind=dm";
  show();
  await press("Bring older messages from Facebook");
  expect(screen.getByText("If Facebook gives us older messages, they will show here.")).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/nothing new|came from Facebook|asked/);
});

test("the numbers of each platform are read only when asked for", () => {
  server.answers["socialInbox:platformStats"] = {
    instagram: { uniqueContacts: 41, comments: 12, dms: 77 }, facebook: { uniqueContacts: 8, comments: 3, dms: 9 },
  };
  show();
  expect(server.asked.some(({ name }) => name === "socialInbox:platformStats")).toBe(false);
  const numbers = screen.getByText("How many people wrote").closest("details");
  if (!numbers) throw new Error("no numbers row");
  numbers.open = true;
  fireEvent(numbers, new Event("toggle"));
  expect(screen.getByText("77")).toBeTruthy();
});
