// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import type { ReactNode } from "react";
import type { Id } from "@/convex/_generated/dataModel";

type Client = { closed: boolean; waiting: number };
const state = vi.hoisted(() => ({
  auth: { isLoaded: true, userId: "first" as string | null },
  inUse: null as unknown,
  /** Every client the sign-in was given to, with the person signed in at that moment. */
  given: [] as Array<[unknown, string | null]>,
}));
vi.mock("@clerk/nextjs", () => ({ useAuth: () => state.auth }));
vi.mock("convex/react", () => ({
  ConvexReactClient: class {
    closed = false;
    waiting = 0;
    connectionState() {
      if (this.closed) throw new Error("ConvexReactClient has already been closed.");
      return { inflightMutations: this.waiting };
    }
    async close() {
      this.closed = true;
    }
  },
}));
vi.mock("convex/react-clerk", () => ({
  ConvexProviderWithClerk: ({ client, children }: { client: unknown; children: ReactNode }) => {
    state.inUse = client;
    state.given.push([client, state.auth.userId]);
    return <>{children}</>;
  },
}));

import ConvexClientProvider from "./ConvexClientProvider";
import { changeBox, unsentOf } from "./messages/unsentMessages";

const SHELF = "org1:me";
const inUse = () => state.inUse as Client;
const write = () => {
  const attached = { record: { kind: "vehicle", id: "v1" as Id<"vehicles"> }, name: "2021 Hyundai Tucson" } as const;
  changeBox(SHELF, "c1", () => ({ draft: { body: "Half", attached }, outgoing: [] }));
};
/** The page as it is, then with someone else, or nobody, signed in. */
function open() {
  const { rerender } = render(<ConvexClientProvider>page</ConvexClientProvider>);
  return (userId: string | null) => {
    state.auth = { isLoaded: true, userId };
    rerender(<ConvexClientProvider>{userId ?? "signed out"}</ConvexClientProvider>);
  };
}

beforeEach(() => {
  state.auth = { isLoaded: true, userId: "first" };
  state.given = [];
});
afterEach(cleanup);

test.each([
  ["signs out", null],
  ["is replaced by another", "second"],
])("when a person %s, a write still waiting goes with their connection", (_name, next) => {
  const become = open();
  const old = inUse();
  old.waiting = 1;
  write();
  become(next);
  expect(unsentOf(SHELF)).toEqual({});
  expect(old.closed).toBe(true);
  expect(state.given).not.toContainEqual([old, next]);
  expect(inUse()).not.toBe(old);
  expect(inUse()).toMatchObject({ closed: false, waiting: 0 });
});

test("signing out with nothing waiting keeps the connection", () => {
  const become = open();
  const old = inUse();
  become(null);
  expect(inUse()).toBe(old);
  expect(old.closed).toBe(false);
});

test("while the same person is signed in, a waiting write and a draft stay", () => {
  const become = open();
  const old = inUse();
  old.waiting = 1;
  write();
  become("first");
  expect(inUse()).toBe(old);
  expect(unsentOf(SHELF)).not.toEqual({});
  old.waiting = 0;
});
