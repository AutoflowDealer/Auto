/** A lead's chat: what each button sends, and to whom. What the pages send is in LeadPageAuthority and LeadWorkspaceAuthority. */
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { beforeEach, afterEach, test, expect, vi } from "vitest";
import type { Id } from "@/convex/_generated/dataModel";
import { toast } from "@/components/ui/sonner";
import { SocialConversationDialog } from "./SocialConversationDialog";

const fixture = vi.hoisted(() => ({
  permissions: new Set<string>(),
  write: vi.fn(),
  read: vi.fn(),
  platform: "instagram",
  events: null as Record<string, unknown>[] | null,
}));
vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  const command = (ref: never) => (args: unknown) =>
    fixture.write(getFunctionName(ref), args);
  return {
    useMutation: command,
    useAction: command,
    useQuery: (ref: never, args: unknown) => {
      if (args === "skip") return;
      const name = getFunctionName(ref);
      fixture.read(name, args);
      switch (name) {
        case "vehicles:listAll":
          return [{ _id: "v1", year: 2025, make: "Kia", model: "K5", status: "AVAILABLE", sellingPrice: 10000 }];
        case "aiDrafts:getAvailability":
          return { enabled: true };
        case "aiDrafts:getDraft":
          return { status: "ready", text: "Hello" };
        case "facebookEngagement:listFbMessages":
          return [];
        case "socialInbox:listEventsForCustomer":
          return fixture.events ?? ["dm", "comment"].map((kind) => ({
            _id: kind,
            platform: fixture.platform,
            kind,
            text: "Hello",
            _creationTime: 1,
          }));
        default:
          return null;
      }
    },
  };
});
vi.mock("@/hooks/use-permissions", () => ({
  usePermissions: () => ({
    hasPermission: (p: string) => fixture.permissions.has(p),
  }),
}));
vi.mock("@/components/providers/OrgProvider", () => ({
  useOrg: () => ({ activeOrgId: "org1" }),
}));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ locale: "en", t: (k: string) => k }),
}));
vi.mock("@/components/ui/sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));
const orgId = "org1" as Id<"organizations">,
  customerId = "c1" as Id<"customers">;
beforeEach(() => {
  vi.clearAllMocks();
  fixture.write.mockResolvedValue({ draftId: "draft1" });
  fixture.permissions = new Set(["view:leads", "edit:leads", "approve:requests"]);
  fixture.platform = "instagram";
  fixture.events = null;
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const click = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));
const change = (node: HTMLElement, value: string) =>
  fireEvent.change(node, { target: { value } });
async function sent(name: string, args: unknown) {
  await waitFor(() =>
    expect(fixture.write.mock.calls).toStrictEqual([[name, args]]),
  );
}
const conversation = () =>
  render(
    <SocialConversationDialog
      open
      customerId={customerId}
      onOpenChange={vi.fn()}
    />,
  );
test.each(["facebook", "instagram"])("public reply %s", async (platform) => {
  fixture.platform = platform;
  conversation();
  change(screen.getByPlaceholderText("WriteAReply"), "  Thanks  ");
  click("WriteAReply");
  await sent(
    platform +
      "Engagement:replyTo" +
      (platform === "facebook" ? "Facebook" : "Instagram") +
      "Comment",
    { orgId, [platform + "EventId"]: "comment", message: "Thanks" },
  );
});
test.each(["facebook", "instagram"])("private reply %s", async (platform) => {
  fixture.platform = platform;
  conversation();
  change(screen.getByPlaceholderText("WriteAMessage"), "  Hello  ");
  click("SendMessage");
  await sent(
    platform +
      "Engagement:send" +
      (platform === "facebook" ? "Facebook" : "Instagram") +
      "DirectMessage",
    { orgId, customerId, message: "  Hello  " },
  );
});
test.each(["facebook", "instagram"])("AI suggestion on %s is separate from sending", async (platform) => {
  fixture.platform = platform;
  conversation();
  click("SocialAiSuggestReply");
  await sent("aiDrafts:requestDraft", { orgId, customerId, platform });
  await waitFor(() =>
    expect(
      (screen.getByPlaceholderText("WriteAMessage") as HTMLTextAreaElement)
        .value,
    ).toBe("Hello"),
  );
  fixture.write.mockClear();
  click("SendMessage");
  await sent(
    platform === "instagram"
      ? "instagramEngagement:sendInstagramDirectMessage"
      : "facebookEngagement:sendFacebookDirectMessage",
    { orgId, customerId, message: "Hello", aiDraftId: "draft1" },
  );
});
test("manager links all customer events without inbox thread arguments", async () => {
  conversation();
  fireEvent.keyDown(screen.getByRole("combobox", { name: "SelectVehicle" }), {
    key: "ArrowDown",
  });
  fireEvent.click(screen.getByRole("option", { name: /Kia/ }));
  await sent("socialInbox:setConversationVehicle", {
    orgId,
    customerId,
    vehicleId: "v1",
  });
});
test("someone who may only look reads the chat and is offered nothing the server refuses them", () => {
  fixture.permissions = new Set(["view:leads"]);
  conversation();
  expect(screen.getAllByText("Hello")).toHaveLength(2);
  expect(screen.queryByRole("combobox")).toBeNull();
  expect(screen.queryByRole("textbox")).toBeNull();
  const asked = fixture.read.mock.calls.map(([name]) => name);
  expect(asked).not.toContain("vehicles:listAll");
  expect(asked).not.toContain("aiDrafts:getAvailability");
});
const comment = (id: string, more: Record<string, unknown> = {}) => ({
  _id: id,
  platform: "instagram",
  kind: "comment",
  text: id,
  senderDisplayName: id,
  _creationTime: 1,
  ...more,
});
const dialogNow = () => (
  <SocialConversationDialog open customerId={customerId} onOpenChange={vi.fn()} />
);
test("what was typed while a public reply was on its way stays when the comment turns replied", async () => {
  let arrived = () => {};
  fixture.write.mockImplementationOnce(
    () => new Promise<void>((done) => (arrived = done)),
  );
  fixture.events = [comment("A")];
  const view = render(dialogNow());
  change(screen.getByPlaceholderText("WriteAReply"), "Thanks");
  fireEvent.click(screen.getByRole("button", { name: /LeadPublic/ }));
  change(screen.getByPlaceholderText("WriteAReply"), "And one more thing");
  fixture.events = [comment("A", { manualRepliedAt: 2, manualReplyText: "Thanks" })];
  view.rerender(dialogNow());
  arrived();
  await waitFor(() => expect(toast.success).toHaveBeenCalled());
  expect(
    screen.getByPlaceholderText<HTMLInputElement>("WriteAReply").value,
  ).toBe("And one more thing");
});
test("a stopped chat offers no car to link", () => {
  render(
    <SocialConversationDialog open stopped="Gone" customerId={customerId} onOpenChange={vi.fn()} />,
  );
  expect(screen.queryByRole("combobox", { name: "SelectVehicle" })).toBeNull();
});
test("a stopped chat fetches no history, by itself or by a button", () => {
  render(
    <SocialConversationDialog
      open
      stopped="Gone"
      conversationKey={{ customerId, platform: "facebook", conversationKind: "dm", conversationPostId: null }}
      onOpenChange={vi.fn()}
    />,
  );
  expect(screen.queryByRole("button", { name: "ChatInboxSync" })).toBeNull();
  expect(fixture.write).not.toHaveBeenCalled();
});
test("a reply on its way cannot be sent again by starting another one", () => {
  fixture.write.mockImplementation(() => new Promise(() => {}));
  fixture.events = [comment("A"), comment("B")];
  conversation();
  const [boxA, boxB] = screen.getAllByPlaceholderText("WriteAReply");
  const [sendA, sendB] = screen.getAllByRole<HTMLButtonElement>("button", {
    name: /LeadPublic/,
  });
  change(boxA, "To A");
  fireEvent.click(sendA);
  change(boxB, "To B");
  fireEvent.click(sendB);
  expect(sendA.disabled).toBe(true);
  fireEvent.click(sendA);
  expect(fixture.write).toHaveBeenCalledTimes(2);
});
