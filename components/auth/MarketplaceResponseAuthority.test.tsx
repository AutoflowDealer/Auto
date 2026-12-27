import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { MarketplaceRequestsClient } from "@/app/(dashboard)/[orgId]/marketplace/requests/client";
import { OrgProvider } from "@/components/providers/OrgProvider";
import { LanguageProvider } from "@/components/providers/LanguageProvider";

const state = vi.hoisted(() => ({ canViewVehicles: false, respond: vi.fn(async () => undefined) }));
vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  const read = (ref: never) => {
    const name = getFunctionName(ref);
    if (name === "organizations:listMine") return [{ _id: "org-a", name: "Synthetic Dealer" }];
    if (name === "memberships:getMyMembership") return { roleName: "Synthetic marketplace responder", permissions: ["marketplace:respond", "view:org", ...(state.canViewVehicles ? ["view:vehicles"] : [])] };
    if (name === "marketplaceResponses:listForOrg") return [{ requestId: "request-a", status: "MATCHED", matchedAt: 1_700_000_000_000, buyerFirstName: "Synthetic Buyer", buyerCity: "Synthetic City", paymentType: "CASH", buyerTimeframe: "ASAP", buyerIntent: "HOT", make: "Synthetic Make", model: "Synthetic Model", latestResponse: null }];
    if (name === "marketplaceTradeIns:listForOrg") return [];
    if (name === "orgSettings:get") return null;
    if (name === "vehicles:list") {
      if (!state.canViewVehicles) throw new Error("Synthetic backend inventory visibility refusal");
      return { page: [{ _id: "vehicle-a", year: 2026, make: "Synthetic", model: "Car" }], isDone: true, continueCursor: "" };
    }
    throw new Error("Unexpected marketplace fixture query: " + name);
  };
  return {
    useConvexAuth: () => ({ isAuthenticated: true }),
    useQuery: (ref: never, args: unknown) => (args === "skip" ? undefined : read(ref)),
    useQueries: (asked: Record<string, { query: never }>) =>
      Object.fromEntries(Object.entries(asked).map(([key, { query }]) => [key, read(query)])),
    useMutation: (ref: never) => {
      if (getFunctionName(ref) !== "marketplaceResponses:respond") throw new Error("Unexpected marketplace mutation fixture");
      return state.respond;
    },
  };
});
vi.mock("next/navigation", () => ({ useParams: () => ({ orgId: "org-a" }), usePathname: () => "/org-a/marketplace/requests",
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));
beforeEach(() => {
  state.respond.mockClear();
  state.canViewVehicles = false;
  vi.stubGlobal("localStorage", { getItem: () => "en", setItem: () => {} });
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
const mount = () => render(<OrgProvider><LanguageProvider><MarketplaceRequestsClient /></LanguageProvider></OrgProvider>);
const reply = () => fireEvent.click(screen.getByRole("button", { name: "Reply to Synthetic Buyer" }));

test("an inventory-authorized marketplace responder still sees available vehicle choices", () => {
  state.canViewVehicles = true;
  mount();
  reply();
  expect(screen.getByRole("radio", { name: "We have this car" })).toBeTruthy();
  expect(screen.getByRole("option", { name: "2026 Synthetic Car" })).toBeTruthy();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

test("a responder without inventory access is not offered an exact-vehicle reply", () => {
  mount();
  reply();
  expect(screen.queryByRole("radio", { name: "We have this car" })).toBeNull();
  expect(screen.getByRole("radio", { name: "We have a similar one" })).toBeTruthy();
  expect(screen.getByRole("radio", { name: "Not available" })).toBeTruthy();
  expect(screen.queryByRole("combobox")).toBeNull();
});

test("a marketplace responder without inventory visibility can send a non-vehicle reply", async () => {
  mount();
  expect(reply).not.toThrow();
  fireEvent.click(screen.getByRole("radio", { name: "Not available" }));
  fireEvent.click(screen.getByRole("button", { name: "Save the answer" }));
  await waitFor(() => expect(state.respond).toHaveBeenCalledWith({ orgId: "org-a", requestId: "request-a", kind: "NOT_AVAILABLE", vehicleId: undefined, offerPriceJod: undefined, note: undefined }));
});
