import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { usePushNotifications } from "./usePushNotifications";
import type { Id } from "@/convex/_generated/dataModel";

const server = vi.hoisted(() => ({
  subscribe: async (): Promise<unknown> => "row1",
  /** What the live list of this person's devices holds now. */
  devices: undefined as { _id: string; enabled: boolean }[] | undefined,
}));
vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useQuery: () => server.devices,
    useMutation: (ref: never) => () =>
      getFunctionName(ref) === "pushSubscriptions:subscribe" ? server.subscribe() : Promise.resolve(null),
  };
});

const subscription = { endpoint: "https://push.test/1", toJSON: () => ({ keys: { p256dh: "k", auth: "a" } }), unsubscribe: async () => true };
const browser = { getSubscription: async (): Promise<unknown> => subscription, subscribe: async () => subscription };
const org = (id: string) => id as Id<"organizations">;

beforeEach(() => {
  server.subscribe = async () => "row1";
  server.devices = [{ _id: "row1", enabled: true }];
  browser.getSubscription = async () => subscription;
  vi.stubEnv("NEXT_PUBLIC_VAPID_PUBLIC_KEY", "AAAA");
  vi.stubGlobal("PushManager", class {});
  vi.stubGlobal("Notification", { permission: "granted", requestPermission: async () => "granted" });
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: { register: async () => ({}), ready: Promise.resolve({ pushManager: browser }) },
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  Reflect.deleteProperty(navigator, "serviceWorker");
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("a device is on only once the server has it for this dealership", async () => {
  let accept = () => {};
  server.subscribe = () => new Promise((resolve) => { accept = () => resolve("row1"); });
  const { result } = renderHook(() => usePushNotifications(org("o1")));
  await act(async () => {});
  expect(result.current.on).toBeUndefined();
  await act(async () => accept());
  expect(result.current.on).toBe(true);
});

test("a registration the server refused is a failed check, and checking again can turn out on", async () => {
  server.subscribe = async () => { throw new Error("refused"); };
  const { result } = renderHook(() => usePushNotifications(org("o1")));
  await waitFor(() => expect(result.current.on).toBe("failed"));
  server.subscribe = async () => "row1";
  act(() => result.current.retry());
  await waitFor(() => expect(result.current.on).toBe(true));
});

test.each([
  ["taken off", [{ _id: "another", enabled: true }]],
  ["turned off", [{ _id: "row1", enabled: false }]],
])("a device whose registration was %s from another tab is not on any more", async (_how, devices) => {
  const { result, rerender } = renderHook(() => usePushNotifications(org("o1")));
  await waitFor(() => expect(result.current.on).toBe(true));
  server.devices = devices;
  rerender();
  expect(result.current.on).toBe(false);
});

test("until the list of devices has arrived the answer is not known", async () => {
  server.devices = undefined;
  const { result, rerender } = renderHook(() => usePushNotifications(org("o1")));
  await act(async () => {});
  expect(result.current.on).toBeUndefined();
  server.devices = [{ _id: "row1", enabled: true }];
  rerender();
  expect(result.current.on).toBe(true);
});

test("a lookup that fails, or a worker that never starts, does not check forever", async () => {
  browser.getSubscription = async () => { throw new Error("no lookup"); };
  const { result, unmount } = renderHook(() => usePushNotifications(org("o1")));
  await waitFor(() => expect(result.current.on).toBe("failed"));
  unmount();

  vi.useFakeTimers();
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: { register: async () => ({}), ready: new Promise(() => {}) },
  });
  const second = renderHook(() => usePushNotifications(org("o1")));
  await act(async () => void (await vi.advanceTimersByTimeAsync(11_000)));
  expect(second.result.current.on).toBe("failed");
});

test("the answer for one dealership is not shown for another", async () => {
  const { result, rerender } = renderHook(({ id }) => usePushNotifications(org(id)), { initialProps: { id: "o1" } });
  await waitFor(() => expect(result.current.on).toBe(true));
  server.subscribe = async () => { throw new Error("refused"); };
  rerender({ id: "o2" });
  expect(result.current.on).toBeUndefined();
  await waitFor(() => expect(result.current.on).toBe("failed"));
});

test("turning it on when the server refuses says so and does not show it on", async () => {
  browser.getSubscription = async () => null;
  const { result } = renderHook(() => usePushNotifications(org("o1")));
  await waitFor(() => expect(result.current.on).toBe(false));
  server.subscribe = async () => { throw new Error("refused"); };
  await act(async () => void (await expect(result.current.enable()).rejects.toThrow("refused")));
  expect(result.current.on).toBe("failed");
});
