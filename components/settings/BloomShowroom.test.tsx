import { afterEach, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { WEBSITE_TEMPLATE_OPTIONS } from "@/lib/website/websiteTemplates";
import DealerSitePage from "@/app/dealer-site/[[...slug]]/page";

vi.hoisted(() => vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "fixture"));
const fixture = vi.hoisted(() => ({
  path: [] as string[],
  push: vi.fn(), submit: vi.fn(), error: vi.fn(), success: vi.fn(),
  search: "previewOrgId=dealer",
  data: {
    settings: { templateId: "bloom-showroom", defaultLanguage: "en", supportedLanguages: ["en", "ar"] },
    sections: { "forms.tradeIn": true, "forms.testDrive": true, "vehicle.price": true, "finance.calculator": false },
    profile: { dealershipName: "Demo", phones: [], branches: [] },
    vehicles: [
      { id: "a", slug: "a", make: "Kia", model: "EV5", year: 2026, mileage: 0, price: 15000, websiteCondition: "new", imageUrls: ["a.jpg"] },
      { id: "b", slug: "b", status: "AVAILABLE", fuelType: "Gasoline", make: "Kia", model: "Rio", year: 2020, mileage: 20000, price: 7000, websiteCondition: "used", imageUrls: [] },
      { id: "c", slug: "c", make: "Toyota", model: "Camry", year: 2023, mileage: null, price: null, websiteCondition: null, imageUrls: [] },
    ],
    legal: {},
  },
}));

vi.mock("@/app/dealer-site/[[...slug]]/themes/standard-catalog.css", () => ({}));
vi.mock("@/app/dealer-site/[[...slug]]/themes/bloom-showroom.css", () => ({}));
vi.mock("@/hooks/useSiteVisitorTracking", () => ({ useSiteVisitorTracking: () => undefined }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(fixture.search),
  useParams: () => ({ slug: fixture.path }),
  useRouter: () => ({ push: fixture.push }),
}));
vi.mock("convex/react", () => ({ useQuery: () => fixture.data, useAction: () => fixture.submit }));
vi.mock("@/components/ui/sonner", () => ({ toast: { success: fixture.success, error: fixture.error } }));
vi.mock("@/app/dealer-site/[[...slug]]/themes/bloom-showroom-verification", () => ({
  BloomVerification: () => <input type="hidden" name="cf-turnstile-response" value="fixture" />,
}));

const originalStock = fixture.data.vehicles;

afterEach(() => {
  fixture.data.settings.templateId = "bloom-showroom";
  fixture.data.vehicles = originalStock;
  fixture.data.sections["vehicle.price"] = true;
  fixture.data.sections["finance.calculator"] = false;
  cleanup();
  fixture.path = [];
  fixture.search = "previewOrgId=dealer";
  fixture.data.settings.defaultLanguage = "en";
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

test.each(WEBSITE_TEMPLATE_OPTIONS.map(option => option.id))("%s accepts Arabic and Persian digits in vehicle searches", templateId => {
  fixture.data.settings.templateId = templateId;
  fixture.data.settings.defaultLanguage = "ar";
  fixture.path = ["inventory"];
  render(<DealerSitePage />);
  const field = screen.getByRole("searchbox");
  for (const query of ["٢٠٢٦", "EV۵", "٢٠۲6"]) {
    fireEvent.change(field, { target: { value: query } });
    expect(screen.getAllByText(/EV5/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Camry/)).toBeNull();
  }
  fireEvent.change(field, { target: { value: "" } });
  expect(screen.getAllByText(/Camry/).length).toBeGreaterThan(0);
});

test("counts include unclassified stock only under All and follow brand and search filters", () => {
  render(<DealerSitePage />);
  expect(screen.getByRole("button", { name: "All (3)" })).toBeTruthy();
  fireEvent.change(screen.getByRole("combobox", { name: "Brand" }), { target: { value: "Kia" } });
  expect(screen.getByRole("button", { name: "All (2)" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Used (1)" }));
  fireEvent.click(screen.getByRole("button", { name: "Show cars (1)" }));
  expect(fixture.push).toHaveBeenCalledWith("/dealer-site/inventory?previewOrgId=dealer&condition=used&make=Kia");
  cleanup();
  fixture.path = ["inventory"];
  fixture.search = "previewOrgId=dealer&condition=used&make=Kia&payment=monthly&budget=1";
  render(<DealerSitePage />);
  expect(screen.getAllByRole("article")).toHaveLength(1);
  expect(screen.getByRole("article").textContent).toContain("Rio");
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "ev5" } });
  expect(screen.getByRole("button", { name: "Used (0)" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "New (1)" }));
  expect(screen.getByRole("article").textContent).toContain("EV5");
});

test("home drops unavailable choices and hidden prices before counting and navigating", () => {
  fixture.search = "previewOrgId=dealer&make=BMW&fuel=Diesel&sort=price&budget=1000";
  fixture.data.sections["vehicle.price"] = false;
  render(<DealerSitePage />);
  expect(screen.getByRole("button", { name: "All (3)" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Show cars (3)" }));
  expect(fixture.push).toHaveBeenCalledWith("/dealer-site/inventory?previewOrgId=dealer");
});

test("live stock changes keep the visible controls, counts, results and links in sync", () => {
  fixture.path = ["inventory"];
  fixture.search = "previewOrgId=dealer&sort=price";
  const { rerender } = render(<DealerSitePage />);
  const brand = () => screen.getByRole<HTMLSelectElement>("combobox", { name: "Brand" });
  fireEvent.change(brand(), { target: { value: "Kia" } });
  fireEvent.click(screen.getByRole("button", { name: "Gasoline" }));
  expect(screen.getByRole("article").textContent).toContain("Rio");

  fixture.data.vehicles = originalStock.slice(2);
  fixture.data.sections["vehicle.price"] = false;
  rerender(<DealerSitePage />);
  expect(brand().value).toBe("");
  expect(screen.getByRole<HTMLSelectElement>("combobox", { name: "Sort by" }).value).toBe("");
  expect(screen.getByRole("button", { name: "All (1)" })).toBeTruthy();
  const article = screen.getByRole("article");
  expect(article.textContent).toContain("Camry");
  expect(within(article).getByRole("link").getAttribute("href")).toBe("/dealer-site/inventory/c?previewOrgId=dealer");

  fireEvent.click(screen.getByRole("button", { name: "New (0)" }));
  fixture.data.vehicles = [];
  rerender(<DealerSitePage />);
  expect(screen.getByRole("button", { name: "All (0)" })).toBeTruthy();
  fixture.data.vehicles = originalStock;
  rerender(<DealerSitePage />);
  expect(screen.getByRole("button", { name: "All (3)" })).toBeTruthy();
  expect(screen.getByRole("article").textContent).toContain("EV5");
});

test("detail return links keep valid selections and omit stale choices", () => {
  fixture.path = ["inventory", "c"];
  fixture.search = "previewOrgId=dealer&make=BMW&fuel=Diesel&sort=bogus&q=Camry";
  render(<DealerSitePage />);
  expect(screen.getByRole("link", { name: "All cars" }).getAttribute("href"))
    .toBe("/dealer-site/inventory?previewOrgId=dealer&q=Camry");
});

test.each([
  ["cash", 8249, 8000, "&budget=8000"],
  ["cash", 8250, 8500, "&budget=8500"],
  ["cash", 499999, 400000, ""],
  ["monthly", 12, 50, "&payment=monthly&budget=50"],
  ["monthly", 555, 560, "&payment=monthly&budget=560"],
  ["monthly", 5000, 5000, "&payment=monthly"],
] as const)("home uses the visible %s range for a budget of %i", (payment, requested, shown, expected) => {
  fixture.data.sections["finance.calculator"] = true;
  fixture.search = `previewOrgId=dealer&budget=${requested}&payment=${payment}&q=unseen`;
  render(<DealerSitePage />);
  const slider = screen.getByRole<HTMLInputElement>("slider", { name: /Budget/ });
  expect(slider.valueAsNumber).toBe(shown);
  expect(slider.getAttribute("aria-valuetext")).toBe(slider.closest("label")?.querySelector("bdi")?.textContent);
  if (!expected.includes("budget=")) expect(slider.getAttribute("aria-valuetext")).toBe("Any budget");
  fireEvent.click(screen.getByRole("button", { name: /Show cars/ }));
  expect(fixture.push).toHaveBeenCalledWith("/dealer-site/inventory?previewOrgId=dealer" + expected);
});

test("home counts use the rounded amount but an inventory bookmark keeps its precise budget", () => {
  fixture.data.vehicles = originalStock.map(car => car.slug === "b" && car.price != null ? { ...car, price: 8100 } : car);
  fixture.search = "previewOrgId=dealer&budget=8249";
  render(<DealerSitePage />);
  expect(screen.getByRole("button", { name: "All (0)" })).toBeTruthy();
  cleanup();
  fixture.path = ["inventory"];
  render(<DealerSitePage />);
  const link = within(screen.getByRole("article")).getByRole("link");
  expect(link.getAttribute("href")).toBe("/dealer-site/inventory/b?previewOrgId=dealer&budget=8249");
  cleanup();
  fixture.path = ["inventory", "b"];
  render(<DealerSitePage />);
  expect(screen.getByRole("link", { name: "All cars" }).getAttribute("href"))
    .toBe("/dealer-site/inventory?previewOrgId=dealer&budget=8249");
});

test("gallery arrow keys move focus and activation and mobile links close their menu", () => {
  fixture.path = ["inventory", "a"];
  const { container } = render(<DealerSitePage />);
  const tabs = within(screen.getByRole("tablist"));
  const photos = tabs.getByRole("tab", { name: /Photos/ });
  const wear = tabs.getByRole("tab", { name: "Wear and marks" });
  fireEvent.keyDown(photos, { key: "ArrowRight" });
  expect(document.activeElement).toBe(wear);
  expect(wear.getAttribute("aria-selected")).toBe("true");
  fireEvent.keyDown(wear, { key: "Home" });
  expect(document.activeElement).toBe(photos);
  expect(photos.tabIndex).toBe(0);
  expect(wear.tabIndex).toBe(-1);
  const button = screen.getByRole("button", { name: "Menu" });
  fireEvent.click(button);
  const menu = container.querySelector<HTMLElement>("#menu");
  if (!menu) throw new Error("Missing mobile menu");
  const cars = within(menu).getByRole("link", { name: "Cars" });
  cars.addEventListener("click", event => event.preventDefault());
  fireEvent.click(cars);
  expect(button.getAttribute("aria-expanded")).toBe("false");
});

test("Bloom keeps inventory filters on the card and the return link", () => {
  fixture.path = ["inventory"];
  fixture.search = "previewOrgId=dealer&condition=used&make=Kia&fuel=Gasoline&budget=8000&sort=price";
  render(<DealerSitePage />);
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Rio" } });
  const query = "previewOrgId=dealer&condition=used&make=Kia&fuel=Gasoline&budget=8000&q=Rio&sort=price";
  expect(within(screen.getByRole("article")).getByRole("link").getAttribute("href")).toBe("/dealer-site/inventory/b?" + query);
  cleanup();
  fixture.path = ["inventory", "b"];
  fixture.search = query;
  render(<DealerSitePage />);
  expect(screen.getByRole("link", { name: "All cars" }).getAttribute("href")).toBe("/dealer-site/inventory?" + query);
});

test.each([
  ["en", "tradeVehicle", "Other car", /not sent/],
  ["ar", "driveDay", "2027-04-12", /لم تُرسل/],
] as const)("Bloom retains duplicate details in %s", async (lang, field, value, warning) => {
  vi.stubGlobal("localStorage", { getItem: () => "fixture" });
  fixture.search = "host=dealer.example";
  fixture.data.settings.defaultLanguage = lang;
  if (field === "driveDay") fixture.path = ["inventory", "b"];
  fixture.submit.mockResolvedValueOnce({ success: true, duplicate: true });
  const { container, rerender } = render(<DealerSitePage />);
  if (field === "driveDay") fireEvent.click(container.querySelector("button.full[aria-expanded]")!);
  const input = container.querySelector<HTMLInputElement>(`input[name="${field}"]`)!;
  fireEvent.change(input, { target: { value } });
  const phone = container.querySelector<HTMLInputElement>('input[type="tel"]')!;
  fireEvent.change(phone, { target: { value: "0791111111" } });
  fireEvent.submit(input.form!);
  await waitFor(() => expect(fixture.error).toHaveBeenCalledWith(expect.stringMatching(warning)));
  expect(fixture.submit).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining(value) }));
  expect(fixture.success).not.toHaveBeenCalled();
  expect(input.isConnected && input.value).toBe(value);
  expect(phone.value).toBe("0791111111");
  fixture.search = "host=another.example";
  rerender(<DealerSitePage />);
  expect(phone.isConnected).toBe(false);
  expect(container.querySelector('input[value="0791111111"]')).toBeNull();
});

test("a late lead response cannot confirm submission for the next dealer", async () => {
  vi.stubGlobal("localStorage", { getItem: () => "fixture" });
  fixture.search = "host=dealer.example";
  let resolve!: () => void;
  const pending = new Promise<void>(done => { resolve = done; });
  fixture.submit.mockReturnValueOnce(pending);
  const { container, rerender } = render(<DealerSitePage />);
  const phone = container.querySelector<HTMLInputElement>('input[type="tel"]')!;
  fireEvent.change(phone, { target: { value: "0791111111" } });
  fireEvent.submit(phone.form!);
  expect(fixture.submit).toHaveBeenCalledWith(expect.objectContaining({ host: "dealer.example" }));
  fixture.search = "host=second.example";
  rerender(<DealerSitePage />);
  await act(async () => { resolve(); await pending; });
  expect(fixture.success).not.toHaveBeenCalled();
  expect(container.querySelector<HTMLInputElement>('input[type="tel"]')?.value).toBe("");
});
