// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

const sends = vi.hoisted(() => ({ refuse: (() => undefined) as () => void }));
vi.mock("@/convex/_generated/api", () => ({ api: { directMessages: { sendMessage: "sendMessage" } } }));
vi.mock("convex/react", () => ({
  useQuery: () => ({ type: "DM", members: [{ _id: "other", name: "Layan" }], typingUsers: [] }),
  useMutation: (name: string) => () =>
    name === "sendMessage"
      ? new Promise((_, reject) => {
          sends.refuse = () => reject(new Error("refused"));
        })
      : Promise.resolve(null),
  usePaginatedQuery: () => ({ results: [], status: "Exhausted", loadMore: vi.fn() }),
}));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ t: (key: string) => key, isRtl: false, locale: "en" }),
}));
vi.mock("@/lib/messageSounds", () => ({ playSound: vi.fn() }));
vi.mock("@/components/ui/sonner", () => ({ toast: { error: vi.fn() } }));
vi.mock("./MessengerContext", () => ({
  useMessenger: () => ({ closeChat: vi.fn(), toggleMinimize: vi.fn(), minimizedChats: [] }),
}));

import { ChatThread } from "./ChatThread";
import { FloatingChatWindow } from "./FloatingChatWindow";
import { forgetUnsent } from "./unsentMessages";

vi.stubGlobal(
  "IntersectionObserver",
  class {
    observe() {}
    disconnect() {}
  },
);
afterEach(() => {
  cleanup();
  forgetUnsent();
});

const text = () => screen.getByRole<HTMLTextAreaElement>("textbox");
const chats = [
  ["the thread", ChatThread],
  ["the small window", FloatingChatWindow],
] as const;
const props = { orgId: "org1" as never, conversationId: "c1" as never, currentUserId: "me" as never, index: 0 };

test.each(chats)("a message refused after %s was closed is there when it opens again", async (_name, Chat) => {
  const { unmount } = render(<Chat {...props} />);
  fireEvent.change(text(), { target: { value: "First" } });
  fireEvent.keyDown(text(), { key: "Enter" });
  unmount();
  await act(async () => sends.refuse());
  render(<Chat {...props} />);
  expect(text().value).toBe("First");
});

test.each(chats)("a refused message comes back to %s beside what was written since", async (_name, Chat) => {
  render(<Chat {...props} />);
  fireEvent.change(text(), { target: { value: "First" } });
  fireEvent.keyDown(text(), { key: "Enter" });
  expect(text().value).toBe("");
  fireEvent.change(text(), { target: { value: "Second" } });
  await act(async () => sends.refuse());
  expect(text().value).toBe("First Second");
});
