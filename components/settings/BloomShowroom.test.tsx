import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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

afterEach(() => {
  cleanup();
  fixture.path = [];
  fixture.search = "previewOrgId=dealer";
  fixture.data.settings.defaultLanguage = "en";
  vi.unstubAllGlobals();
  vi.clearAllMocks();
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
  const { container } = render(<DealerSitePage />);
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
});
