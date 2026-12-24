/** What the social inbox may not do: move a reply to another comment, or claim what the server did not say. */
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { ConvexError } from "convex/values";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { SocialQueueView } from "./SocialQueueView";

type Fields = Record<string, unknown>;
const server = vi.hoisted(() => ({
  permissions: [] as string[],
  address: "",
  answers: {} as Record<string, unknown>,
  rows: [] as unknown[],
  events: {} as Record<string, unknown>,
  /** Only the reading at a press fails, not the page. */
  pressReadFails: false,
  write: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  warning: vi.fn(),
}));
vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  const write = (ref: never) => (args: unknown) => server.write(getFunctionName(ref), args);
  const read = (ref: never, args: { customerId?: string }) => {
    const name = getFunctionName(ref);
    const answer = name === "socialInbox:listEventsForConversation" ? server.events[args.customerId ?? ""] : server.answers[name];
    if (answer instanceof Error) throw answer;
    return answer;
  };
  return {
    useAction: write,
    useMutation: write,
    useConvex: () => ({
      query: async (ref: never, args: Fields) => {
        if (server.pressReadFails) throw new Error("down");
        return read(ref, args);
      },
    }),
    usePaginatedQuery: () => ({ results: server.rows, status: "Exhausted", loadMore: vi.fn() }),
    useQuery: (ref: never, args: Fields | "skip") => (args === "skip" ? undefined : read(ref, args)),
  };
});
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(server.address) }));
vi.mock("@/components/providers/LanguageProvider", () => {
  const language = { t: (key: string) => (dictionaries.en as Record<string, string>)[key] ?? key, locale: "en", isRtl: false };
  return { useLanguage: () => language };
});
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org" }) }));
vi.mock("@/hooks/use-permissions", () => ({
  usePermissions: () => ({ hasPermission: (key: string) => server.permissions.includes(key), isLoading: false }),
}));
vi.mock("@/components/ui/sonner", () => ({
  toast: { success: server.success, error: server.error, warning: server.warning },
}));

const HOUR = 3_600_000;
const row = (customerId: string, name: string, more: Fields = {}) => ({
  customerId, leadId: null, platform: "instagram", conversationKind: "dm", conversationPostId: null, senderDisplayName: name,
  latestText: `Hello from ${name}`, latestCreationTime: Date.now() - HOUR, latestSenderHandle: customerId, vehicleSummary: null,
  vehicleCount: 0, eventCount: 1, needsReply: true, leadStage: null, ...more,
});
const event = (id: string, name: string, more: Fields = {}) => ({
  _id: id, kind: "dm", platform: "instagram", postId: null, text: `Hello from ${name}`, senderHandle: "handle", senderDisplayName: name,
  vehicleId: undefined, vehicleSummary: null, vehicleSuggestion: null, leadId: undefined, _creationTime: Date.now() - HOUR, ...more,
});
const comment = (id: string, text: string, more: Fields = {}) =>
  event(id, "Hiba", { kind: "comment", platform: "facebook", postId: "p1", text, ...more });
const answered = { manualRepliedAt: Date.now() - HOUR, manualReplyText: "We answered", manualRepliedByName: "Samer" };
const LAYAN = "with=layan&on=instagram&kind=dm";
const OMAR = "with=omar&on=instagram&kind=dm";
const COMMENTS = "with=hiba&on=facebook&kind=comment&post=p1";
const EXPIRED = "Failed to send message: Error validating access token: Session has expired";

beforeEach(() => {
  vi.clearAllMocks();
  server.permissions = ["view:leads", "edit:leads"];
  server.answers = { "aiDrafts:getAvailability": { enabled: false } };
  server.pressReadFails = false;
  server.rows = [row("layan", "Layan"), row("omar", "Omar")];
  server.events = {
    layan: [event("e1", "Layan")],
    omar: [event("e2", "Omar")],
    hiba: [comment("c1", "First"), comment("c2", "Second"), comment("c3", "Third")],
  };
  server.write.mockResolvedValue({});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const show = (address: string) => {
  server.address = address;
  const view = render(<SocialQueueView />);
  const go = (next: string) => {
    server.address = next;
    view.rerender(<SocialQueueView />);
  };
  return { go, again: () => go(server.address) };
};
const box = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: /Write/ });
const noBox = () => expect(screen.queryByRole("textbox", { name: /Write/ })).toBeNull();
const write = (text: string) => fireEvent.change(box(), { target: { value: text } });
const press = async (name: string | RegExp) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));
const answering = () => box().closest("form")?.textContent ?? "";
const chooseComment = (position: number) =>
  act(async () => void fireEvent.click(screen.getAllByRole("button", { name: "Answer this comment" })[position] as HTMLElement));
/** A send that ends only when the test says so. */
function slowSend() {
  const end = { ok: () => {}, fail: (_: unknown) => {} };
  server.write.mockImplementation(
    () => new Promise<void>((resolve, reject) => { end.ok = resolve; end.fail = reject; }),
  );
  return end;
}

test("a send that finishes leaves the box with the comment the reader chose meanwhile", async () => {
  const end = slowSend();
  const { again } = show(COMMENTS);
  await chooseComment(2);
  write("To the third");
  await press("Post");
  await chooseComment(0);
  expect(answering()).toContain("First");
  await act(async () => end.ok());
  server.events.hiba = [comment("c1", "First"), comment("c2", "Second"), comment("c3", "Third", answered)];
  again();
  expect(answering()).toContain("First");
  write("To the first");
  await press("Post");
  expect(server.write).toHaveBeenLastCalledWith("facebookEngagement:replyToFacebookComment", {
    orgId: "org", facebookEventId: "c1", message: "To the first",
  });
});

test("a comment being written on is not left when a newer one comes in", () => {
  const { again } = show(COMMENTS);
  fireEvent.focus(box());
  server.events.hiba = [...(server.events.hiba as unknown[]), comment("c4", "Fourth")];
  again();
  expect(answering()).toContain("Third");
});

test("a send without an answer is never called not sent, and the same text goes again only after one more press", async () => {
  server.write.mockRejectedValue(new Error("Connection lost while action was in flight"));
  show(LAYAN);
  write("Yes");
  await press("Send");
  expect(document.body.textContent).not.toMatch(/not sent/i);
  expect(within(screen.getByRole("list", { name: "Conversations" })).getByText("We do not know if your reply was sent")).toBeTruthy();
  fireEvent.keyDown(box(), { key: "Enter" });
  expect(server.write).toHaveBeenCalledTimes(1);
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Send" }).disabled).toBe(true);
  await press("I checked. It did not arrive");
  expect(server.write).toHaveBeenCalledTimes(1);
  await press("Send");
  expect(server.write).toHaveBeenCalledTimes(2);
});

test("a send without an answer holds the next one too, whatever is written in its place", async () => {
  server.write.mockRejectedValue(new Error("Connection lost while action was in flight"));
  const { go } = show(LAYAN);
  write("Yes");
  await press("Send");
  write("");
  go(OMAR);
  expect(screen.getByText("We do not know if your reply was sent")).toBeTruthy();
  go(LAYAN);
  write("Yes, it is here");
  fireEvent.keyDown(box(), { key: "Enter" });
  expect(server.write).toHaveBeenCalledTimes(1);
  await press("I checked. It did not arrive");
  expect(screen.queryByText("We do not know if your reply was sent")).toBeNull();
  await press("Send");
  expect(server.write).toHaveBeenCalledTimes(2);
});

test("a send without an answer is over once the messages show that reply, and not for another one", async () => {
  server.write.mockRejectedValue(new Error("Connection lost while action was in flight"));
  const { again } = show(LAYAN);
  write("Yes");
  await press("Send");
  const reply = (manualReplyText: string) => [event("e1", "Layan", { manualRepliedAt: Date.now() + 1000, manualReplyText })];
  server.events.layan = reply("Something else");
  again();
  expect(screen.getByText(/We do not know if the reply was sent/)).toBeTruthy();
  server.events.layan = reply("Yes");
  again();
  expect(screen.queryByText(/We do not know if/)).toBeNull();
  expect(box().value).toBe("");
});

test("text changed after a send without an answer stays when that reply shows up, spaces included", async () => {
  server.write.mockRejectedValue(new Error("Connection lost while action was in flight"));
  const { again } = show(LAYAN);
  write("Yes");
  await press("Send");
  write("    Yes");
  server.events.layan = [event("e1", "Layan", { manualRepliedAt: Date.now() + 1000, manualReplyText: "Yes" })];
  again();
  expect(screen.queryByText(/We do not know if/)).toBeNull();
  expect(box().value).toBe("    Yes");
});

test("a send without an answer that ends after the reader left says to look first", async () => {
  const end = slowSend();
  const { go } = show(LAYAN);
  write("Yes");
  await press("Send");
  go(OMAR);
  await act(async () => end.fail(new Error("Connection lost while action was in flight")));
  expect(server.error.mock.calls).toEqual([
    ["We do not know if your reply to Layan was sent. Check the conversation on Instagram before you try again. The text was kept."],
  ]);
});

test("a certain refusal can be sent again at once", async () => {
  server.write.mockRejectedValue(new ConvexError("Failed to send message: (#100) no"));
  show(LAYAN);
  write("Yes");
  await press("Send");
  expect(screen.getByRole("alert").textContent).toMatch(/was not sent/);
  await press("Send");
  expect(server.write).toHaveBeenCalledTimes(2);
});

test("a comment that has its reply offers no box, and the platform instead", () => {
  server.events.hiba = [comment("c1", "First", answered)];
  show(COMMENTS);
  noBox();
  expect(screen.queryByRole("button", { name: "Answer this comment" })).toBeNull();
  expect(screen.getByText(/Every comment here has been answered/)).toBeTruthy();
  expect(screen.getAllByRole("link", { name: "Open on Facebook" }).at(-1)?.getAttribute("href")).toBe("https://www.facebook.com/p1");
});

const thirdAnswered = () => [comment("c1", "First"), comment("c2", "Second"), comment("c3", "Third", answered)];

test("text for a comment that somebody else answered stays, and goes only as another public reply", async () => {
  const { again } = show(COMMENTS);
  write("My words");
  server.events.hiba = thirdAnswered();
  again();
  expect(box().value).toBe("My words");
  expect(answering()).toMatch(/already answered this comment.*We answered/);
  fireEvent.keyDown(box(), { key: "Enter" });
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Post" }).disabled).toBe(true);
  expect(server.write).not.toHaveBeenCalled();
  await press("Send another public reply");
  expect(server.write.mock.calls).toEqual([
    ["facebookEngagement:replyToFacebookComment", { orgId: "org", facebookEventId: "c3", message: "My words" }],
  ]);
});

test("an answer that came just before the press stops the reply", async () => {
  show(COMMENTS);
  write("My words");
  server.events.hiba = thirdAnswered();
  await press("Post");
  expect(server.write).not.toHaveBeenCalled();
  expect(box().value).toBe("My words");
  expect(answering()).toMatch(/was not sent.*We answered/);
  // One more answer after the one that was shown stops it again.
  server.events.hiba = [comment("c3", "Third", { ...answered, manualRepliedAt: Date.now(), manualReplyText: "And once more" })];
  await press("Send another public reply");
  expect(server.write).not.toHaveBeenCalled();
  expect(answering()).toContain("And once more");
});

test("a comment that cannot be read at the press is not answered", async () => {
  show(COMMENTS);
  write("My words");
  server.pressReadFails = true;
  await press("Post");
  expect(server.write).not.toHaveBeenCalled();
  expect(box().value).toBe("My words");
  expect(screen.getByRole("alert").textContent).toBe("The reply was not sent. Your text is still here.");
});

test("text for a comment survives the server filling in its post", () => {
  server.events.hiba = [comment("c1", "First", { postId: null })];
  const { go } = show("with=hiba&on=facebook&kind=comment");
  write("My words");
  server.events.hiba = [comment("c1", "First")];
  go(COMMENTS);
  expect(box().value).toBe("My words");
});

test("the car window names whose messages it changes, and closes with the conversation", async () => {
  server.permissions.push("approve:requests");
  server.answers["vehicles:listAll"] = [];
  const { go } = show(LAYAN);
  await press("Choose the car");
  expect(screen.getByRole("dialog").textContent).toMatch(/Layan · Instagram, private message.*Hello from Layan/);
  go(OMAR);
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("a car that the messages do not show after saving is called neither saved nor unchanged", async () => {
  server.permissions.push("approve:requests");
  server.answers["vehicles:listAll"] = [{ _id: "v1", year: 2025, make: "Toyota", model: "Camry" }];
  show(LAYAN);
  await press("Choose the car");
  fireEvent.change(screen.getByRole("combobox", { name: "The car" }), { target: { value: "v1" } });
  await press("Save the car");
  expect(server.write).toHaveBeenCalledTimes(1);
  expect(server.success).not.toHaveBeenCalled();
  expect(document.body.textContent).not.toMatch(/nothing (was )?changed/i);
  expect(server.warning.mock.calls[0]?.[0]).toMatch(/could not confirm that the car was saved for Layan/);
});

test("a car that was saved only on a message that came meanwhile is called linked", async () => {
  server.permissions.push("approve:requests");
  server.answers["vehicles:listAll"] = [{ _id: "v1", year: 2025, make: "Toyota", model: "Camry" }];
  server.write.mockImplementation(async () => {
    server.events.layan = [event("e1", "Layan", { vehicleId: "v7" }), event("e9", "Layan", { vehicleId: "v1" })];
  });
  show(LAYAN);
  await press("Choose the car");
  fireEvent.change(screen.getByRole("combobox", { name: "The car" }), { target: { value: "v1" } });
  await press("Save the car");
  expect(server.success).toHaveBeenCalledWith("The conversation with Layan is linked to this car.");
});

test("a car that could not be checked after saving is not called saved", async () => {
  server.permissions.push("approve:requests");
  server.answers["vehicles:listAll"] = [{ _id: "v1", year: 2025, make: "Toyota", model: "Camry" }];
  server.write.mockImplementation(async () => {
    server.events.layan = new Error("down");
  });
  show(LAYAN);
  await press("Choose the car");
  fireEvent.change(screen.getByRole("combobox", { name: "The car" }), { target: { value: "v1" } });
  await press("Save the car");
  expect(server.success).not.toHaveBeenCalled();
  expect(server.warning.mock.calls[0]?.[0]).toMatch(/could not confirm that the car was saved for Layan/);
});

test("cars that fail to load leave the typed reply", async () => {
  server.permissions.push("approve:requests");
  server.answers["vehicles:listAll"] = new Error("down");
  show(LAYAN);
  write("My words");
  await press("Choose the car");
  expect(screen.getByText("We could not load the cars.")).toBeTruthy();
  await press("Close");
  expect(box().value).toBe("My words");
});

const LINKED = { instagramConnected: true, instagramPageName: "amman.cars" };
const FB_LINKED = { facebookConnected: true, facebookPageName: "Amman Cars" };
test.each([
  ["the Instagram check is pending", undefined, FB_LINKED],
  ["the Facebook check is pending", LINKED, undefined],
  ["a check failed", new Error("down"), FB_LINKED],
])("an empty inbox says nothing about the accounts while %s", (_, instagram, facebook) => {
  server.permissions.push("view:settings");
  server.rows = [];
  server.answers["socialIntegrations:getConnectionStatus"] = instagram;
  server.answers["facebookIntegrations:getConnectionStatus"] = facebook;
  show("");
  expect(screen.getByText("No messages yet")).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/linked|arrive/);
});

test("an empty inbox says only that both accounts are linked, not that messages arrive", () => {
  server.permissions.push("view:settings");
  server.rows = [];
  server.answers["socialIntegrations:getConnectionStatus"] = LINKED;
  server.answers["facebookIntegrations:getConnectionStatus"] = FB_LINKED;
  show("");
  expect(screen.getByText("Instagram and Facebook are linked to the dealership.")).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/arrive|working/);
});

const signIn = () => screen.queryByText(/Instagram refused a reply because the sign-in had expired/);

test("an expired sign-in warns in every conversation of that platform, closes no box, and is over with a reply that goes out", async () => {
  server.permissions.push("view:settings");
  server.answers["socialIntegrations:getConnectionStatus"] = LINKED;
  server.answers["facebookIntegrations:getConnectionStatus"] = FB_LINKED;
  server.write.mockRejectedValueOnce(new ConvexError(EXPIRED));
  const { go } = show(LAYAN);
  write("Yes");
  await press("Send");
  expect(box().value).toBe("Yes");
  go(COMMENTS);
  expect(signIn()).toBeNull();
  go(OMAR);
  expect(signIn()).toBeTruthy();
  expect(screen.getByRole("link", { name: "Connect it again" }).getAttribute("href")).toBe("/org/settings/integrations");
  // The same account was connected again: the account check still answers as before.
  write("Hello");
  await press("Send");
  expect(signIn()).toBeNull();
  go(LAYAN);
  expect(signIn()).toBeNull();
});

test("the reader can close the warning about the sign-in", async () => {
  server.write.mockRejectedValue(new ConvexError(EXPIRED));
  show(LAYAN);
  write("Yes");
  await press("Send");
  expect(screen.getByText(/Ask a manager to connect it/)).toBeTruthy();
  await press("Close the warning");
  expect(signIn()).toBeNull();
  expect(box().value).toBe("Yes");
});

test("a conversation that fails to load keeps the way back to the list", () => {
  server.events.layan = new Error("down");
  show(LAYAN);
  expect(screen.getByText("We could not load this conversation.")).toBeTruthy();
  expect(screen.getByRole("link", { name: "All messages" }).getAttribute("href")).toBe("/org/social-inbox");
});

test("each Instagram comment links to the profile of who wrote it", () => {
  server.events.hiba = [event("i1", "Hiba", { kind: "comment", postId: "p1", senderHandle: "hiba.cars" })];
  show("with=hiba&on=instagram&kind=comment&post=p1");
  const profile = screen.getByRole("link", { name: "@hiba.cars on Instagram" });
  expect(profile.getAttribute("href")).toBe("https://www.instagram.com/hiba.cars/");
  expect(profile.getAttribute("rel")).toBe("noopener noreferrer");
});
