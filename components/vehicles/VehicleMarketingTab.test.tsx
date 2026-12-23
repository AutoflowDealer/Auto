/**
 * "Not connected" is a claim about both accounts, so it waits until both have answered.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

const state = vi.hoisted(() => ({
  instagram: undefined as { instagramConnected: boolean } | undefined,
  facebook: undefined as { facebookConnected: boolean } | undefined,
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useQuery: (reference: never) => {
      const name = getFunctionName(reference);
      if (name === "vehicles:get") {
        return { _id: "veh_1", year: 2024, make: "Toyota", model: "Camry", sellingPrice: 1, mileage: 1, imageIds: ["img_1"] };
      }
      if (name === "socialIntegrations:getConnectionStatus") return state.instagram;
      if (name === "facebookIntegrations:getConnectionStatus") return state.facebook;
      return [];
    },
    useMutation: () => async () => undefined,
    useAction: () => async () => undefined,
  };
});
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org_1" }) }));
vi.mock("@/components/providers/LanguageProvider", () => ({ useLanguage: () => ({ t: (key: string) => key }) }));

import { VehicleMarketingTab } from "./VehicleMarketingTab";

const open = () => render(<VehicleMarketingTab vehicleId={"veh_1" as never} />);

beforeEach(() => {
  state.instagram = undefined;
  state.facebook = undefined;
});
afterEach(cleanup);

describe("VehicleMarketingTab connection state", () => {
  test.each([
    ["neither has answered", undefined, undefined],
    ["Instagram is not connected and Facebook has not answered", { instagramConnected: false }, undefined],
    ["Facebook is not connected and Instagram has not answered", undefined, { facebookConnected: false }],
    ["Instagram is connected and Facebook has not answered", { instagramConnected: true }, undefined],
  ])("says loading while %s", (_case, instagram, facebook) => {
    state.instagram = instagram;
    state.facebook = facebook;
    open();
    expect(screen.getByText("Loading")).toBeTruthy();
    expect(screen.queryByText("InstagramNotConnected")).toBeNull();
  });

  test("says not connected once both have answered so", () => {
    state.instagram = { instagramConnected: false };
    state.facebook = { facebookConnected: false };
    open();
    expect(screen.getByText("InstagramNotConnected")).toBeTruthy();
  });

  test("offers posting once both have answered and one is connected", () => {
    state.instagram = { instagramConnected: false };
    state.facebook = { facebookConnected: true };
    open();
    expect(screen.getByRole("button", { name: /PostToFacebook/ })).toBeTruthy();
  });
});
