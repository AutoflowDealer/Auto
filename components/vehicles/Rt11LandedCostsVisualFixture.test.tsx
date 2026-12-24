/** SCRUM-760 c23862: the real page of one car, its rows and input handlers before static paint. */
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { OrgProvider } from "@/components/providers/OrgProvider";
import { LanguageProvider } from "@/components/providers/LanguageProvider";
import { CarAttempts } from "@/components/vehicles/page/CarAttempts";
import { VehiclePage } from "@/components/vehicles/page/VehiclePage";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { PERMISSIONS } from "@/convex/utils/permissions";

const fixture = vi.hoisted(() => ({ state: "paid" }));
vi.mock("next/navigation", () => ({ useParams: () => ({ orgId: "org-a", vehicleId: "vehicle-a" }),
  usePathname: () => "/org-a/vehicles/vehicle-a", useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));
vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  const paid = { items: [{ label: "Synthetic paid cost", amount: 100, paymentMethod: "CASH" }], total: 100 };
  const empty: never[] = [];
  const car = { _id: "vehicle-a", _creationTime: 1, orgId: "org-a", year: 2024, make: "Toyota", model: "Camry",
    status: "AVAILABLE", sourceType: "STOCK", mileage: 1000, sellingPrice: 20000, purchasePrice: 15000,
    vin: "SYNTHETIC", color: "White", fuelType: "PETROL", transmission: "AUTOMATIC" };
  const relations = { testDrives: [], workOrders: [], leads: [], sales: [], tasks: [], expenses: [] };
  const facts = { cars: [{ vehicleId: "vehicle-a", stock: null, lastPriceChange: null, waiting: [] }], notRead: [], waitingComplete: true };
  const answer = (reference: never, args: unknown) => {
    if (args === "skip") return undefined;
    switch (getFunctionName(reference)) {
      case "organizations:listMine": return [{ _id: "org-a" }];
      case "memberships:getMyMembership": return { permissions: [PERMISSIONS.VIEW_VEHICLES, PERMISSIONS.EDIT_VEHICLES,
        PERMISSIONS.VIEW_COST_PRICE, PERMISSIONS.VIEW_VEHICLE_INFO, PERMISSIONS.VIEW_SETTINGS] };
      case "orgSettings:get": return { currency: "JOD" };
      case "subscriptions:getMySubscription": return { planDetails: { gates: { socialInbox: false } } };
      case "vehicleLinks:getSupplierTarget": return car;
      case "vehicleStock:rows": return facts;
      case "vehicles:getRelations": return relations;
      case "vehicles:getLandedCosts": return fixture.state === "loading" ? undefined : fixture.state === "empty" ? null : paid;
      case "vehicles:listAcquisitionBankOptions": return { banks: [], truncated: false };
      case "vehicles:getPricingHistory": case "vehicles:getReservationHistory": case "deposits:listByVehicle": return empty;
      default: throw new Error(`Unexpected RT11 vehicle query: ${getFunctionName(reference)}`);
    }
  };
  return { useConvexAuth: () => ({ isAuthenticated: true }), useMutation: () => vi.fn(), useAction: () => vi.fn(), useQuery: answer,
    useQueries: (queries: Record<string, { query: never; args: unknown }>) =>
      Object.fromEntries(Object.entries(queries).map(([key, { query, args }]) => [key, answer(query, args)])),
    usePaginatedQuery: () => ({ results: empty, status: "LoadingFirstPage", loadMore: vi.fn() }) };
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
test.each(["en", "ar"] as const)("RT11 landed cost markup %s", (locale) => {
  vi.stubGlobal("localStorage", { getItem: () => locale, setItem: () => {} });
  const t = dictionaries[locale];
  for (const state of ["paid", "negative", "positive", "loading", "empty"]) {
    fixture.state = state;
    render(<OrgProvider><LanguageProvider><CarAttempts><main className="p-3 sm:p-4 md:p-6 lg:p-8"><VehiclePage linkValue="vehicle-a" /></main></CarAttempts></LanguageProvider></OrgProvider>);
    const row = screen.getByText(t.CarRowCosts).closest("details")!;
    row.open = true;
    fireEvent(row, new Event("toggle"));
    expect(screen.getByRole("heading", { name: t.LandedCost })).toBeTruthy();
    if (state === "negative" || state === "positive") {
      fireEvent.click(screen.getByRole("button", { name: t.AddCostItem }));
      const amounts = screen.getAllByRole("spinbutton");
      fireEvent.change(amounts[amounts.length - 1], { target: { value: state === "negative" ? "-25" : "25" } });
    }
    expect(document.documentElement.dir).toBe(locale === "ar" ? "rtl" : "ltr");
    const directory = process.env.RT11_LANDED_FIXTURE_DIR;
    if (directory) {
      mkdirSync(directory, { recursive: true });
      writeFileSync(resolve(directory, `landed-${locale}-${state}.html`), document.body.innerHTML);
    }
    cleanup();
  }
});
