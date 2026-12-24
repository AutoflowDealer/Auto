// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import type { ReactNode } from "react";
import type { Id } from "@/convex/_generated/dataModel";

const state = vi.hoisted(() => ({ auth: { isLoaded: true, isSignedIn: true }, waiting: 0 }));
vi.mock("@clerk/nextjs", () => ({ useAuth: () => state.auth }));
vi.mock("convex/react", () => ({
  ConvexReactClient: class {
    connectionState() {
      return { inflightMutations: state.waiting };
    }
  },
}));
vi.mock("convex/react-clerk", () => ({
  ConvexProviderWithClerk: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

import ConvexClientProvider from "./ConvexClientProvider";
import { changeBox, unsentOf } from "./messages/unsentMessages";

const reload = vi.fn();
const page = <ConvexClientProvider>page</ConvexClientProvider>;

beforeEach(() => {
  state.auth = { isLoaded: true, isSignedIn: true };
  state.waiting = 0;
  reload.mockClear();
  vi.stubGlobal("location", { reload });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test("a write still waiting at sign-out goes with its page, so the next person cannot send it", () => {
  const attached = { record: { kind: "vehicle", id: "v1" as Id<"vehicles"> }, name: "2021 Hyundai Tucson" } as const;
  changeBox("org1:me", "c1", () => ({ draft: { body: "Half", attached }, outgoing: [] }));
  const { rerender } = render(page);
  state.waiting = 1;
  state.auth = { isLoaded: true, isSignedIn: false };
  rerender(<ConvexClientProvider>signed out</ConvexClientProvider>);
  expect(unsentOf("org1:me")).toEqual({});
  expect(reload).toHaveBeenCalledTimes(1);
});

test("signing out with nothing waiting leaves the page alone", () => {
  const { rerender } = render(page);
  state.auth = { isLoaded: true, isSignedIn: false };
  rerender(<ConvexClientProvider>signed out</ConvexClientProvider>);
  expect(reload).not.toHaveBeenCalled();
});

test("a page opened signed out never reloads itself, whatever is waiting", () => {
  state.waiting = 1;
  state.auth = { isLoaded: false, isSignedIn: false };
  const { rerender } = render(page);
  state.auth = { isLoaded: true, isSignedIn: false };
  rerender(<ConvexClientProvider>signed out</ConvexClientProvider>);
  expect(reload).not.toHaveBeenCalled();
});
