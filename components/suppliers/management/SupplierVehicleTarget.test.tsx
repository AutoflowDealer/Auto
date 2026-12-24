import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { getFunctionName } from "convex/server";
import { CarAttempts } from "@/components/vehicles/page/CarAttempts";
import { VehiclePage } from "@/components/vehicles/page/VehiclePage";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { SupplierVehicleTarget } from "./SupplierVehicleTarget";

type Ref = Parameters<typeof getFunctionName>[0];
type Call = { name: string; args: unknown };

const world = vi.hoisted(() => ({
  param: "supplierVehicleId",
  id: "outside-list",
  locale: "en" as "en" | "ar",
  permitted: true,
  loading: false,
  error: false,
  calls: [] as { name: string; args: unknown }[],
  went: [] as string[],
}));
const router = { push: () => {}, replace: (href: string) => void world.went.push(href) };
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(world.id ? { [world.param]: world.id } : {}),
  useParams: () => ({ vehicleId: world.id }),
  useRouter: () => router,
}));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org1" }) }));
vi.mock("@/hooks/use-permissions", () => ({
  usePermissions: () => ({
    isLoading: false,
    membership: { permissions: [] },
    hasPermission: (permission: string) => world.permitted && permission === "view:vehicles",
    hasAnyPermission: () => false,
  }),
}));
vi.mock("@/components/providers/LanguageProvider", async () => {
  const { dictionaries: messages } = await import("@/lib/i18n/dictionaries");
  return {
    useLanguage: () => ({
      locale: world.locale,
      isRtl: world.locale === "ar",
      t: (key: string) => messages[world.locale][key as keyof typeof messages.en] ?? key,
    }),
  };
});
vi.mock("convex/react", async (importOriginal) => {
  const camry = { _id: "outside-list", _creationTime: 1, orgId: "org1", make: "Toyota", model: "Camry", year: 2024, sellingPrice: 12_000, status: "AVAILABLE", sourceType: "STOCK" };
  const settings = { currency: "JOD" };
  const read = (ref: Ref, args: unknown) => {
    const name = getFunctionName(ref);
    world.calls.push({ name, args });
    if (args === "skip") return undefined;
    if (name.startsWith("orgSettings:")) return settings;
    if (name !== "vehicleLinks:getSupplierTarget" || world.loading) return undefined;
    if (world.error) return new Error("private lookup detail");
    return world.id === "invalid-link" ? null : camry;
  };
  return {
    ...(await importOriginal<typeof import("convex/react")>()),
    useQuery: read,
    useQueries: (queries: Record<string, { query: Ref; args: unknown }>) =>
      Object.fromEntries(Object.entries(queries).map(([key, { query, args }]) => [key, read(query, args)])),
    useMutation: () => vi.fn(),
    usePaginatedQuery: (ref: Ref, args: unknown) => {
      read(ref, args);
      return { results: [], status: "Exhausted", loadMore: vi.fn() };
    },
  };
});

const asked = (): Call[] => world.calls.filter((call) => call.args !== "skip");
const target = () => render(<SupplierVehicleTarget orgId={"org1" as never} />);

/** Opens the old address on the list, then the page it leads to, as the router would. */
function follow() {
  const list = target();
  expect(asked()).toEqual([]);
  expect(world.went).toHaveLength(1);
  const [, org, , car] = world.went[0]!.split("/");
  list.unmount();
  expect(org).toBe("org1");
  return render(
    <CarAttempts>
      <VehiclePage linkValue={decodeURIComponent(car!)} />
    </CarAttempts>,
  );
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  Object.assign(world, { param: "supplierVehicleId", id: "outside-list", locale: "en", permitted: true, loading: false, error: false, calls: [], went: [] });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

test("a supplier vehicle outside the loaded inventory opens directly by id without a page walk", () => {
  follow();
  expect(world.went).toEqual(["/org1/vehicles/outside-list"]);
  expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("Toyota Camry");
  expect(asked().find((call) => call.name === "vehicleLinks:getSupplierTarget")?.args).toEqual({ orgId: "org1", linkValue: "outside-list" });
  expect(world.calls.some((call) => call.name === "vehicles:list")).toBe(false);
  expect(screen.getByRole("link", { name: dictionaries.en.CarBack }).getAttribute("href")).toBe("/org1/vehicles");
});

test("a notification that named the car on the list leads to the same page, with its id kept whole", () => {
  Object.assign(world, { param: "highlightId", id: "a/b" });
  target();
  expect(world.went).toEqual(["/org1/vehicles/a%2Fb"]);
});

test("missing navigation id or vehicle permission does not query the record", () => {
  world.id = "";
  const first = target();
  expect(asked()).toEqual([]);
  first.unmount();
  Object.assign(world, { id: "outside-list", permitted: false, calls: [] });
  target();
  expect(asked()).toEqual([]);
  expect(world.went).toEqual([]);
});

test("an unresolved supplier link shows the localized error without opening a vehicle", () => {
  world.id = "invalid-link";
  follow();
  expect(screen.getByRole("heading", { level: 1 }).textContent).toContain(dictionaries.en.CarNotFound);
  expect(asked().some((call) => call.name.startsWith("vehicles:"))).toBe(false);
});

test("direct vehicle navigation has localized loading and errors in EN and AR", () => {
  for (const locale of ["en", "ar"] as const) {
    Object.assign(world, { locale, loading: true, error: false, calls: [], went: [] });
    const loading = follow();
    expect(screen.getByRole("status").textContent).toContain(dictionaries[locale].CarLoading);
    loading.unmount();
    Object.assign(world, { loading: false, error: true, calls: [], went: [] });
    const failed = follow();
    expect(screen.getByRole("alert").textContent).toContain(dictionaries[locale].CarFailed);
    expect(failed.container.textContent).not.toContain("private lookup detail");
    failed.unmount();
  }
});
