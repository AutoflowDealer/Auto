// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import type { ReactNode } from "react";
import type { Id } from "@/convex/_generated/dataModel";

type Client = { closed: boolean };
const state = vi.hoisted(() => ({
  auth: { isLoaded: true, userId: "first" as string | null },
  inUse: null as unknown,
  /** How the client in use asks for its sign-in token. */
  askToken: (async () => null) as (options: object) => Promise<string | null>,
  /** Every client the sign-in was given to, with the person signed in at that moment. */
  given: [] as Array<[unknown, string | null]>,
}));
/** Like Clerk: the token of whoever is signed in when it answers. */
const tokenOf = (person: string | null) => (person ? `head.${btoa(JSON.stringify({ sub: person }))}.sign` : null);
vi.mock("@clerk/nextjs", () => ({
  useAuth: () => ({ ...state.auth, getToken: async () => tokenOf(state.auth.userId) }),
}));
vi.mock("convex/react", () => ({
  ConvexReactClient: class {
    closed = false;
    async close() {
      this.closed = true;
    }
  },
}));
vi.mock("convex/react-clerk", () => ({
  ConvexProviderWithClerk: ({ client, useAuth, children }: {
    client: unknown;
    useAuth: () => { getToken: (options: object) => Promise<string | null> };
    children: ReactNode;
  }) => {
    state.inUse = client;
    state.askToken = useAuth().getToken;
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
])("when a person %s, their connection goes with them, also when nothing is waiting on it yet", (_name, next) => {
  const become = open();
  const old = inUse();
  write();
  become(next);
  expect(unsentOf(SHELF)).toEqual({});
  expect(old.closed).toBe(true);
  expect(state.given).not.toContainEqual([old, next]);
  expect(inUse()).not.toBe(old);
  expect(inUse().closed).toBe(false);
});

test("a connection never gets the token of the next person", async () => {
  const become = open();
  const oldAsks = state.askToken;
  expect(await oldAsks({})).toBe(tokenOf("first"));
  // Clerk has changed the person and the page has not heard of it yet.
  state.auth = { isLoaded: true, userId: "second" };
  expect(await oldAsks({})).toBeNull();
  // While Clerk is loading the next person, the old connection is still the one in use.
  state.auth = { isLoaded: false, userId: "second" };
  expect(await state.askToken({})).toBeNull();
  become("second");
  expect(await oldAsks({})).toBeNull();
  expect(await state.askToken({})).toBe(tokenOf("second"));
});

test("a person who signs in on a connection nobody had gets their token there", async () => {
  state.auth = { isLoaded: true, userId: null };
  const become = open();
  const first = inUse();
  const asks = state.askToken;
  expect(await asks({})).toBeNull();
  become("first");
  expect(inUse()).toBe(first);
  // Convex keeps the way to ask from an earlier render.
  expect(await asks({})).toBe(tokenOf("first"));
});

test("while the same person is signed in, their connection and a draft stay", () => {
  const become = open();
  const old = inUse();
  write();
  become("first");
  expect(inUse()).toBe(old);
  expect(unsentOf(SHELF)).not.toEqual({});
});
