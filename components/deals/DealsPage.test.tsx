// @vitest-environment jsdom
/** The Deals page with its two sides, over a fake server: what is read, what each role is offered, what each button does. */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { getFunctionName, type FunctionReference } from "convex/server";
import type { Id } from "@/convex/_generated/dataModel";
import { DealsListClient } from "@/app/(dashboard)/[orgId]/deals/client";
import { dictionaries } from "@/lib/i18n/dictionaries";
import type { SoldSale } from "./SoldRow";

type Page = { results: unknown[]; status: string; loadMore: (count: number) => void };

const server = vi.hoisted(() => ({
  permissions: new Set<string>(),
  view: "",
  pages: {} as Record<string, unknown>,
  read: [] as string[],
  softDelete: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("convex/react", () => ({
  usePaginatedQuery: (ref: FunctionReference<"query">) => {
    const name = getFunctionName(ref);
    server.read.push(name);
    const page = server.pages[name];
    if (page instanceof Error) throw page;
    return page;
  },
  useQuery: () => null,
  useMutation: () => server.softDelete,
}));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(server.view) }));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org1" }) }));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ t: (key: string) => (dictionaries.en as Record<string, string>)[key] ?? key, locale: "en", isRtl: false, dir: "ltr" }),
}));
vi.mock("@/hooks/use-permissions", () => ({
  usePermissions: () => ({ hasPermission: (permission: string) => server.permissions.has(permission) }),
}));
vi.mock("@/hooks/useCurrency", () => ({
  useCurrency: () => ({ code: "JOD", displayLabel: "JOD", format: (amount: number) => `${amount} JOD` }),
}));
vi.mock("@/components/ui/sonner", () => ({ toast: server.toast }));
// The three dialogs have their own tests; here, only that the right one opens for the right sale.
vi.mock("@/components/sales/QuoteDialog", () => ({ QuoteDialog: () => <p>quote dialog</p> }));
vi.mock("@/components/sales/SaleDialog", () => ({ SaleDialog: ({ sale }: { sale: SoldSale }) => <p>edit {sale._id}</p> }));
vi.mock("@/components/sales/SaleTrailDialog", () => ({
  SaleTrailDialog: ({ saleId }: { saleId: string | null }) => (saleId ? <p>trail {saleId}</p> : null),
}));

function saleFor(id: string, overrides: Partial<SoldSale>): SoldSale {
  return {
    _id: id as Id<"sales">,
    customerName: "Layla",
    vehicleSummary: "2024 Kia Sportage",
    vehicleVin: "VIN123",
    salespersonName: "Sami",
    saleDate: Date.UTC(2026, 8, 1),
    salePrice: 100,
    status: "COMPLETED",
    ...overrides,
  } as SoldSale;
}
const SALES = [
  saleFor("s1", { customerName: "Layla", salePrice: 300, saleDate: 30 }),
  saleFor("s2", { customerName: "Omar", salePrice: 100, saleDate: 20, status: "PENDING", vehicleVin: "OTHERVIN" }),
  saleFor("s3", { customerName: "Rana", salePrice: 200, saleDate: 10, status: "CANCELLED" }),
];
const page = (results: unknown[], status = "Exhausted"): Page => ({ results, status, loadMore: vi.fn() });

beforeEach(() => {
  server.permissions = new Set();
  server.view = "";
  server.pages = { "applications:list": page([]), "sales:list": page(SALES) };
  server.read = [];
  server.softDelete.mockReset().mockResolvedValue(null);
  server.toast.success.mockReset();
  server.toast.error.mockReset();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const soldRows = () => screen.queryAllByTestId(/^sold-row-/).map((row) => row.dataset.testid);
function openSale(id = "s1") {
  const row = screen.getByTestId(`sold-row-${id}`);
  fireEvent.click(within(row).getByRole("button", { expanded: false }));
  return within(row);
}
function showSold() {
  server.view = "view=sold";
  return render(<DealsListClient />);
}

describe("the page", () => {
  test("the side is in the address: each choice is a link, and the current one is marked", () => {
    render(<DealsListClient />);
    const nav = within(screen.getByRole("navigation"));
    expect(nav.getByRole("link", { name: "Open" }).getAttribute("aria-current")).toBe("page");
    expect(nav.getByRole("link", { name: "Sold" }).getAttribute("href")).toBe("/org1/deals?view=sold");
    expect(soldRows()).toEqual([]);
    cleanup();
    server.read = [];
    showSold();
    expect(screen.getByRole("link", { name: "Sold" }).getAttribute("aria-current")).toBe("page");
    expect(soldRows()).toEqual(["sold-row-s1", "sold-row-s2", "sold-row-s3"]);
    // The other side is not read behind this one.
    expect(new Set(server.read)).toEqual(new Set(["sales:list"]));
  });

  test("'New sale' only for those who may create one", () => {
    render(<DealsListClient />);
    expect(screen.queryByRole("link", { name: "New sale" })).toBeNull();
    cleanup();
    server.permissions.add("create:sales");
    render(<DealsListClient />);
    expect(screen.getByRole("link", { name: "New sale" }).getAttribute("href")).toBe("/org1/sales");
  });

  test.each([
    ["", "The deals could not be loaded."],
    ["view=sold", "The sales could not be loaded."],
  ])("a failed list (%s) says so, keeps the page, and can be tried again", (view, message) => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    server.pages["sales:list"] = new Error("Synthetic failure");
    server.view = view;
    render(<DealsListClient />);
    expect(screen.getByRole("alert").textContent).toContain(message);
    expect(screen.getByRole("navigation")).toBeTruthy();
    expect(document.body.textContent).not.toContain("Synthetic");
    server.pages["sales:list"] = page(SALES);
    fireEvent.click(within(screen.getByRole("alert")).getByRole("button"));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("one source read whole and the other not: no total is given, and 'load more' asks only the unfinished one", () => {
    const sales = page(SALES, "CanLoadMore");
    const applications = page([]);
    server.pages = { "applications:list": applications, "sales:list": sales };
    render(<DealsListClient />);
    expect(document.body.textContent).not.toMatch(/open deal|in all/);
    fireEvent.click(screen.getByRole("button", { name: "Load More" }));
    expect(sales.loadMore).toHaveBeenCalledWith(100);
    expect(applications.loadMore).not.toHaveBeenCalled();
  });
});

describe("sold cars", () => {
  test("search by customer, car, VIN or salesperson; status; every order the old list had", () => {
    showSold();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "othervin" } });
    expect(soldRows()).toEqual(["sold-row-s2"]);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Sale status" }), { target: { value: "CANCELLED" } });
    expect(soldRows()).toEqual(["sold-row-s3"]);
    fireEvent.change(screen.getByRole("combobox", { name: "Sale status" }), { target: { value: "ALL" } });
    const order = screen.getByRole<HTMLSelectElement>("combobox", { name: "Order" });
    const orders: Record<string, string[]> = {};
    for (const { value } of Array.from(order.options)) {
      fireEvent.change(order, { target: { value } });
      expect(order.value).toBe(value);
      orders[value] = soldRows().map((id) => id?.replace("sold-row-", "") ?? "");
    }
    expect(orders).toEqual({
      ADDED: ["s1", "s2", "s3"],
      DATE_DESC: ["s1", "s2", "s3"],
      DATE_ASC: ["s3", "s2", "s1"],
      PRICE_DESC: ["s1", "s3", "s2"],
      PRICE_ASC: ["s2", "s3", "s1"],
      STATUS_ASC: ["s3", "s1", "s2"],
      STATUS_DESC: ["s2", "s1", "s3"],
    });
  });

  test("everyone gets the deal, the trail, the contract and a quote", () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    showSold();
    const sale = openSale();
    expect(sale.getByRole("link", { name: "Open the deal" }).getAttribute("href")).toBe("/org1/sales/s1/deal");
    fireEvent.click(sale.getByRole("button", { name: "Print the contract" }));
    expect(open).toHaveBeenCalledWith("/org1/sales/s1/print", "_blank");
    fireEvent.click(sale.getByRole("button", { name: "Sale trail" }));
    expect(screen.getByText("trail s1")).toBeTruthy();
    expect(screen.queryByText("quote dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Create Quote" }));
    expect(screen.getByText("quote dialog")).toBeTruthy();
  });

  test.each([
    [[], []],
    [["edit:sales"], ["Edit the sale"]],
    [["delete:sales"], ["Delete the sale"]],
    [["edit:sales", "delete:sales"], ["Edit the sale", "Delete the sale"]],
  ])("with %j, the buttons that change a sale are %j", (permissions, expected) => {
    server.permissions = new Set(permissions);
    showSold();
    const names = openSale().getAllByRole("button").map((button) => button.textContent);
    expect(names.filter((name) => name === "Edit the sale" || name === "Delete the sale")).toEqual(expected);
  });

  test("edit opens the chosen sale", () => {
    server.permissions.add("edit:sales");
    showSold();
    fireEvent.click(openSale("s2").getByRole("button", { name: "Edit the sale" }));
    expect(screen.getByText("edit s2")).toBeTruthy();
  });

  test("delete asks first, in true words, and then deletes that sale once", async () => {
    server.permissions.add("delete:sales");
    showSold();
    fireEvent.click(openSale("s2").getByRole("button", { name: "Delete the sale" }));
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByText("Omar")).toBeTruthy();
    expect(screen.getByRole("dialog").textContent).toContain("It stays stored in the system");
    expect(screen.getByRole("dialog").textContent).not.toMatch(/permanent/i);
    expect(server.softDelete).not.toHaveBeenCalled();
    fireEvent.click(dialog.getByRole("button", { name: "Delete from the lists" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(server.softDelete.mock.calls).toEqual([[{ orgId: "org1", saleId: "s2" }]]);
    expect(server.toast.success).toHaveBeenCalledTimes(1);
  });

  test("a delete the server refuses says so and leaves the question open", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    server.permissions.add("delete:sales");
    server.softDelete.mockRejectedValue(new Error("Cancel it first"));
    showSold();
    fireEvent.click(openSale().getByRole("button", { name: "Delete the sale" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete from the lists" }));
    await waitFor(() => expect(server.toast.error).toHaveBeenCalledTimes(1));
    expect(server.toast.success).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  test("'no sales' only once the list was read whole", () => {
    server.pages["sales:list"] = page([]);
    showSold();
    expect(screen.getByText("No sales found.")).toBeTruthy();
    cleanup();
    server.pages["sales:list"] = page([], "CanLoadMore");
    showSold();
    expect(screen.queryByText("No sales found.")).toBeNull();
    expect(screen.getByRole("button", { name: "Load More" })).toBeTruthy();
    cleanup();
    server.pages["sales:list"] = page([], "LoadingFirstPage");
    showSold();
    expect(screen.queryByText("No sales found.")).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("Loading the sales");
  });
});
