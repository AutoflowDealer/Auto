import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import DealerSitePage from "@/app/dealer-site/[[...slug]]/page";

const fixture = vi.hoisted(() => ({
  path: [] as string[],
  push: vi.fn(),
  search: "previewOrgId=dealer",
  data: {
    settings: { templateId: "bloom-showroom", defaultLanguage: "en", supportedLanguages: ["en", "ar"] },
    sections: { "vehicle.price": true, "finance.calculator": false },
    profile: { dealershipName: "Demo", phones: [], branches: [] },
    vehicles: [
      { id: "a", slug: "a", make: "Kia", model: "EV5", year: 2026, mileage: 0, price: 15000, websiteCondition: "new", imageUrls: ["a.jpg"] },
      { id: "b", slug: "b", make: "Kia", model: "Rio", year: 2020, mileage: 20000, price: 7000, websiteCondition: "used", imageUrls: [] },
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
vi.mock("convex/react", () => ({ useQuery: () => fixture.data, useAction: () => vi.fn() }));

afterEach(() => {
  cleanup();
  fixture.path = [];
  fixture.search = "previewOrgId=dealer";
  fixture.push.mockClear();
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
