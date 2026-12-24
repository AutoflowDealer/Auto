import { expect, test } from "vitest";
import { showroomLinks } from "@/components/dashboard/showroom/links";
import { isVehicleSavedView, readVehicleListLink } from "./vehicleListView";

const link = (query: string) => readVehicleListLink(new URLSearchParams(query));

test("the dashboard's stock link opens available cars, oldest first, from the age it counted", () => {
  const { searchParams } = new URL(showroomLinks.stock("org", 39), "https://example.test");
  expect(readVehicleListLink(searchParams)).toEqual({ status: "AVAILABLE", minAgeDays: 39, oldestFirst: true });
});

test("no parameters open the ordinary list", () => {
  expect(link("")).toEqual({ status: "ALL", minAgeDays: null, oldestFirst: false });
});

test.each(["-5", "1.5", "abc", "", "99999", "1e3"])("minAge=%s is ignored", (value) => {
  expect(link(`minAge=${value}&status=AVAILABLE`)).toEqual({ status: "AVAILABLE", minAgeDays: null, oldestFirst: false });
});

test("an unknown status or sort is ignored", () => {
  expect(link("status=available&sort=price")).toEqual({ status: "ALL", minAgeDays: null, oldestFirst: false });
});

test.each(["UNSOLD", "LONG"])("the choice %s works in a link and in a saved view", (status) => {
  expect(link(`status=${status}`).status).toBe(status);
  expect(isVehicleSavedView({ id: "1", name: "Mine", search: "", status, aging: "ALL", view: "table", sortDir: "desc" })).toBe(true);
});

test("views saved before the age floor existed still load, and a broken floor does not", () => {
  const saved = { id: "1", name: "Mine", search: "", status: "ALL", aging: "ALL", view: "table", sortDir: "desc" };
  expect(isVehicleSavedView(saved)).toBe(true);
  expect(isVehicleSavedView({ ...saved, minAgeDays: 39 })).toBe(true);
  expect(isVehicleSavedView({ ...saved, minAgeDays: "39" })).toBe(false);
});
