import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import DealerSitePage from "@/app/dealer-site/[[...slug]]/page";
import { heroDescription } from "@/app/dealer-site/[[...slug]]/themes/vehicle-copy";

vi.mock("@/app/dealer-site/[[...slug]]/themes/standard-catalog.css", () => ({}));
vi.mock("@/app/dealer-site/[[...slug]]/themes/bloom-showroom.css", () => ({}));
const site = vi.hoisted(() => ({ slug: [] as string[], response: {} as Record<string, unknown>, org: "sample" }));
vi.mock("@/hooks/useSiteVisitorTracking", () => ({ useSiteVisitorTracking: () => undefined }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams({ previewOrgId: site.org }),
  useParams: () => ({ slug: site.slug }),
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("convex/react", () => ({ useQuery: () => site.response, useAction: () => vi.fn() }));

function load(templateId: string, makes: string[], lang = "en", heroSubtitle = "") {
  site.response = {
    settings: { templateId, primaryColor: "#fff", secondaryColor: "#fff", defaultLanguage: lang, supportedLanguages: ["en", "ar"] },
    sections: { "forms.contact": true },
    profile: { dealershipName: "Example Motors", heroTitle: "Example Motors", heroSubtitle, phones: [], branches: [] },
    vehicles: makes.map(make => ({ id: make, slug: make, make, model: "Sedan", year: 2026, status: "AVAILABLE", price: null, mileage: 0, imageUrls: [] })),
    financeCompany: null, legal: {},
  };
}
afterEach(() => {
  cleanup();
  site.slug = [];
  site.org = "sample";
  sessionStorage.clear();
});

test.each(["modern-showroom", "classic-inventory", "premium-minimal"])("%s drops a make no longer in stock", id => {
  site.slug = id === "classic-inventory" ? [] : ["inventory"];
  load(id, ["Kia", "Mazda"]);
  const view = render(<DealerSitePage />);
  fireEvent.change(screen.getByRole("combobox", { name: "Make" }), { target: { value: "Kia" } });
  expect(view.container.querySelectorAll(".dc-grid a")).toHaveLength(1);
  for (const makes of [["Mazda"], [], ["Hyundai"]]) {
    load(id, makes);
    view.rerender(<DealerSitePage />);
    expect(view.container.querySelectorAll(".dc-grid a")).toHaveLength(makes.length);
    if (makes.length) expect((screen.getByRole("button", { name: "Clear" }) as HTMLButtonElement).disabled).toBe(true);
  }
});

test("empty subtitles stay empty and a headline can match the dealer name", () => {
  expect(heroDescription("", "Placeholder")).toBe("");
  load("modern-showroom", []);
  const view = render(<DealerSitePage />);
  expect(view.container.querySelector(".dc-intro h1")?.textContent).toBe("Example Motors");
  expect(view.container.querySelector(".dc-intro p")).toBeNull();
});

test.each(["modern-showroom", "prestige", "velocity", "avant", "kinetic-sales", "prism-motion", "bloom-showroom"])("%s localizes the seeded Arabic subtitle and preserves dealer copy", id => {
  const seeded = "Browse our public inventory and contact our team.";
  load(id, [], "ar", seeded);
  const view = render(<DealerSitePage />);
  expect(view.container.textContent?.includes(seeded)).toBe(false);
  for (const lang of ["ar", "en"]) {
    load(id, [], lang, "Dealer-selected description");
    view.rerender(<DealerSitePage />);
    expect(view.container.textContent?.includes("Dealer-selected description")).toBe(true);
  }
});

test("a language choice survives navigation but stays with its dealer", () => {
  load("modern-showroom", ["Kia"]);
  const first = render(<DealerSitePage />);
  fireEvent.click(screen.getByRole("button", { name: "العربية" }));
  first.unmount();
  for (const path of [["inventory"], ["inventory", "Kia"], []]) {
    site.slug = path;
    const next = render(<DealerSitePage />);
    expect(next.container.querySelector("[lang]")?.getAttribute("lang")).toBe("ar");
    next.unmount();
  }
  site.org = "other";
  expect(render(<DealerSitePage />).container.querySelector("[lang]")?.getAttribute("lang")).toBe("en");
});

test.each(["modern-showroom", "classic-inventory", "premium-minimal", "prestige", "velocity", "avant"])(
  "%s avoids white-on-white navigation with a white brand", id => {
    load(id, []);
    const view = render(<DealerSitePage />);
    const style = view.container.querySelector("style")?.textContent ?? "";
    if (id === "prestige") expect(style).toMatch(/pt-btn-primary[^}]+background: #ffffff; color: #000;/);
    else if (id === "velocity") expect(style).toMatch(/vl-btn-primary[^}]+background: #666666; color: #fff;/);
    else if (id === "avant") expect(style).toMatch(/av-btn-primary[^}]+background: #666666; color: #fff;/);
    else {
      const action = view.container.querySelector<HTMLElement>('header a[style*="background-color"]');
      expect(action).toBeTruthy();
      expect(action?.style.backgroundColor).not.toBe("rgb(255, 255, 255)");
    }
  },
);
