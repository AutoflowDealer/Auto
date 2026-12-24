import { useSyncExternalStore, type ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { getFunctionName } from "convex/server";
import VehicleRoute from "@/app/(dashboard)/[orgId]/vehicles/[vehicleId]/page";
import VehiclesLayout from "@/app/(dashboard)/[orgId]/vehicles/layout";
import VehiclesPage from "@/app/(dashboard)/[orgId]/vehicles/page";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { SupplierRelationshipsView } from "./SupplierRelationshipsSection";

type Ref = Parameters<typeof getFunctionName>[0];
type Call = { name: string; args: unknown };

const world = vi.hoisted(() => ({
  /** The address the browser shows. */
  at: "/org1/suppliers/sup1",
  moved: new Set<() => void>(),
  locale: "en" as "en" | "ar",
  permitted: true,
  loading: false,
  error: false,
  calls: [] as { name: string; args: unknown }[],
  went: [] as string[],
}));
function go(href: string) {
  world.went.push(href);
  world.at = href;
  world.moved.forEach((tell) => tell());
}
const router = { push: go, replace: go };
const listen = (tell: () => void) => {
  world.moved.add(tell);
  return () => void world.moved.delete(tell);
};
const address = () => new URL(world.at, "https://autoflow.test");
const carIn = (path: string) => /^\/org1\/vehicles\/([^/]+)$/.exec(path)?.[1];
vi.mock("next/navigation", () => ({
  useSearchParams: () => address().searchParams,
  usePathname: () => address().pathname,
  useParams: () => ({ orgId: "org1", vehicleId: carIn(address().pathname) }),
  useRouter: () => router,
}));
vi.mock("next/link", () => ({
  default: ({ href, children, prefetch: _prefetch, ...rest }: { href: string; children: ReactNode; prefetch?: boolean }) => (
    <a
      {...rest}
      href={href}
      onClick={(event) => {
        event.preventDefault();
        go(href);
      }}
    >
      {children}
    </a>
  ),
}));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org1" }) }));
vi.mock("@/components/providers/LanguageProvider", async () => {
  const { dictionaries: messages } = await import("@/lib/i18n/dictionaries");
  return {
    useLanguage: () => ({
      locale: world.locale,
      dir: world.locale === "ar" ? "rtl" : "ltr",
      isRtl: world.locale === "ar",
      t: (key: string) => messages[world.locale][key as keyof typeof messages.en] ?? key,
    }),
  };
});
vi.mock("convex/react", async (importOriginal) => {
  const camry = { _id: "outside-list", _creationTime: 1, orgId: "org1", make: "Toyota", model: "Camry", year: 2024, sellingPrice: 12_000, status: "AVAILABLE", sourceType: "STOCK" };
  const settings = { currency: "JOD" };
  const nothing: never[] = [];
  const read = (ref: Ref, args: unknown) => {
    const name = getFunctionName(ref);
    if (name === "memberships:getMyMembership") return { userId: "me", permissions: world.permitted ? ["view:vehicles"] : [], isSystemOwnerRole: false };
    world.calls.push({ name, args });
    if (args === "skip") return undefined;
    if (name.startsWith("orgSettings:")) return settings;
    if (name !== "vehicleLinks:getSupplierTarget" || world.loading) return undefined;
    if (world.error) return new Error("private lookup detail");
    return (args as { linkValue: string }).linkValue === "outside-list" ? camry : null;
  };
  return {
    ...(await importOriginal<typeof import("convex/react")>()),
    useQuery: read,
    useQueries: (queries: Record<string, { query: Ref; args: unknown }>) =>
      Object.fromEntries(Object.entries(queries).map(([key, { query, args }]) => [key, read(query, args)])),
    useMutation: () => vi.fn(),
    useConvex: () => ({ query: async () => null }),
    usePaginatedQuery: (ref: Ref, args: unknown) => {
      read(ref, args);
      return { results: nothing, status: "Exhausted", loadMore: vi.fn() };
    },
  };
});

const asked = (): Call[] => world.calls.filter((call) => call.args !== "skip");
const listRead = () => asked().some((call) => call.name === "vehicles:list");
/** Answered already, so the page does not wait for its own address. */
const given = (vehicleId: string) => Object.assign(Promise.resolve({ vehicleId }), { status: "fulfilled", value: { vehicleId } });
const group = (href?: string) => ({
  rows: href ? [{ id: "outside-list", label: "2024 Toyota Camry", href, model: "OWNED", status: "AVAILABLE" }] : [],
  status: "Exhausted",
  loadMore: () => {},
});

/** A supplier's page with a car's link on it, and the real pages of the cars behind their real layout. */
function App({ href }: Readonly<{ href: string }>) {
  const { pathname } = new URL(useSyncExternalStore(listen, () => world.at), "https://autoflow.test");
  const car = carIn(pathname);
  if (pathname.includes("/suppliers/")) return <SupplierRelationshipsView sourced={group() as never} owned={group(href) as never} />;
  return <VehiclesLayout>{car ? <VehicleRoute key={car} params={given(decodeURIComponent(car))} /> : <VehiclesPage />}</VehiclesLayout>;
}

/** Presses a car's link on the supplier's page and lands wherever it leads. */
function follow(car = "outside-list", param = "supplierVehicleId") {
  world.at = "/org1/suppliers/sup1";
  const opened = render(<App href={`/org1/vehicles?${param}=${encodeURIComponent(car)}`} />);
  fireEvent.click(screen.getByRole("link", { name: "2024 Toyota Camry" }));
  return opened;
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  Object.assign(world, { at: "/org1/suppliers/sup1", locale: "en", permitted: true, loading: false, error: false, calls: [], went: [] });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

test("a supplier vehicle outside the loaded inventory opens directly by id without a page walk", () => {
  follow();
  expect(world.went).toEqual(["/org1/vehicles?supplierVehicleId=outside-list", "/org1/vehicles/outside-list"]);
  expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("Toyota Camry");
  expect(asked().find((call) => call.name === "vehicleLinks:getSupplierTarget")?.args).toEqual({ orgId: "org1", linkValue: "outside-list" });
  expect(listRead()).toBe(false);
  fireEvent.click(screen.getByRole("link", { name: dictionaries.en.CarBack }));
  expect(world.at).toBe("/org1/vehicles");
  expect(screen.getByRole("heading", { level: 1 }).textContent).not.toContain("Toyota Camry");
  expect(listRead()).toBe(true);
});

test("a notification that named the car on the list leads to the same page, with its id kept whole", () => {
  follow("a/b", "highlightId");
  expect(world.went.at(-1)).toBe("/org1/vehicles/a%2Fb");
  expect(listRead()).toBe(false);
});

test("missing navigation id or vehicle permission does not query the record", () => {
  world.at = "/org1/vehicles";
  const list = render(<App href="" />);
  expect(asked().some((call) => call.name.startsWith("vehicleLinks:"))).toBe(false);
  expect(world.went).toEqual([]);
  list.unmount();
  Object.assign(world, { at: "/org1/vehicles?supplierVehicleId=outside-list", permitted: false, calls: [] });
  render(<App href="" />);
  expect(asked()).toEqual([]);
  expect(world.went).toEqual([]);
});

test("an unresolved supplier link shows the localized error without opening a vehicle", () => {
  follow("invalid-link");
  expect(screen.getByRole("heading", { level: 1 }).textContent).toContain(dictionaries.en.CarNotFound);
  expect(asked().some((call) => call.name.startsWith("vehicles:"))).toBe(false);
});

test("direct vehicle navigation has localized loading and errors in EN and AR", () => {
  for (const locale of ["en", "ar"] as const) {
    Object.assign(world, { locale, loading: true, error: false });
    const loading = follow();
    expect(screen.getByRole("status").textContent).toContain(dictionaries[locale].CarLoading);
    loading.unmount();
    Object.assign(world, { loading: false, error: true });
    const failed = follow();
    expect(screen.getByRole("alert").textContent).toContain(dictionaries[locale].CarFailed);
    expect(failed.container.textContent).not.toContain("private lookup detail");
    failed.unmount();
  }
});
