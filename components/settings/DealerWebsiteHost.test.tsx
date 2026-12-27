/// <reference types="vitest/jsdom" />
import { afterEach, expect, test, vi } from "vitest";
import { renderToString } from "react-dom/server";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { getFunctionName } from "convex/server";
import DealerSitePage from "@/app/dealer-site/[[...slug]]/page";

// This suite exercises host selection during SSR and hydration, independent of theme styles.
vi.mock("@/app/dealer-site/[[...slug]]/themes/standard-catalog.css", () => ({}));
vi.mock("@/app/dealer-site/[[...slug]]/themes/bloom-showroom.css", () => ({}));

vi.mock("@/hooks/useSiteVisitorTracking", () => ({ useSiteVisitorTracking: () => undefined }));
const requests = vi.hoisted(() => vi.fn());
const push = vi.hoisted(() => vi.fn());
const path = vi.hoisted(() => ({ slug: [] as string[] }));
vi.mock("convex/react", () => ({
  useAction: () => vi.fn(),
  useQuery: (ref: Parameters<typeof getFunctionName>[0], args: unknown) => {
    if (args !== "skip") return requests(getFunctionName(ref), args);
    return undefined;
  },
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
  useParams: () => path,
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

const initialUrl = window.location.href;
afterEach(() => {
  cleanup();
  requests.mockReset();
  push.mockReset();
  path.slug = [];
  jsdom.reconfigure({ url: initialUrl });
});

function hydrateAt(url: string) {
  jsdom.reconfigure({ url });
  const container = document.createElement("div");
  document.body.appendChild(container);
  container.innerHTML = renderToString(<DealerSitePage />);
  expect(requests.mock.calls.filter(([name]) => name === "websites:resolveDomain")).toHaveLength(0);
  return render(<DealerSitePage />, { container, hydrate: true });
}

test.each(["dealer.example", "www.dealer.example", "bloomcars.autoflowdealer.com"])(
  "the browser address %s takes precedence over other host parameters throughout hydration",
  (host) => {
    hydrateAt("https://" + host + "/inventory?host=other.example");
    expect(requests).toHaveBeenCalledWith("websites:resolveDomain", { host });
    for (const args of requests.mock.calls) expect(args).toEqual(["websites:resolveDomain", { host }]);
  },
);

test("the application can still display a public website by host", () => {
  hydrateAt("https://www.autoflowdealer.com/dealer-site?host=www.dealer.example");
  expect(requests).toHaveBeenCalledWith("websites:resolveDomain", { host: "www.dealer.example" });
});

test("a platform preview follows its current query without resolving a blank address", () => {
  const view = hydrateAt("https://www.autoflowdealer.com/dealer-site");
  expect(requests).not.toHaveBeenCalled();
  window.history.replaceState(null, "", "/dealer-site?host=dealer.example");
  view.rerender(<DealerSitePage />);
  expect(requests).toHaveBeenLastCalledWith("websites:resolveDomain", { host: "dealer.example" });
  requests.mockClear();
  window.history.replaceState(null, "", "/dealer-site?host=");
  view.rerender(<DealerSitePage />);
  expect(requests).not.toHaveBeenCalled();
});

test("authenticated previews only request the draft", () => {
  hydrateAt("https://www.autoflowdealer.com/dealer-site?previewOrgId=org1&host=other.example");
  expect(requests).toHaveBeenCalledWith("websites:preview", { orgId: "org1" });
  for (const args of requests.mock.calls) expect(args).toEqual(["websites:preview", { orgId: "org1" }]);
});

function showSite(templateId: string) {
  requests.mockReturnValue({
    settings: { templateId, defaultLanguage: "en", supportedLanguages: ["en"] },
    profile: { dealershipName: "Test Dealer", phones: [], branches: [] },
    sections: {}, legal: {},
    vehicles: [{ id: "sample", slug: "sample", make: "Kia", model: "Rio", year: 2026,
      websiteCondition: "used", imageUrls: [], price: null, mileage: null, status: "AVAILABLE" }],
  });
}

test.each(["modern-showroom", "bloom-showroom", "prestige"])(
  "%s keeps the exact platform host in rendered inventory links",
  (template) => {
    showSite(template);
    const { container } = hydrateAt("https://www.autoflowdealer.com/dealer-site?host=www.dealer.example");
    const inventory = Array.from(container.querySelectorAll("a")).filter(link => link.pathname.endsWith("/inventory"));
    expect(inventory.length).toBeGreaterThan(0);
    const target = "/dealer-site/inventory?host=www.dealer.example";
    const links = inventory.map(link => link.getAttribute("href"));
    expect(links).toContain(target);
    if (template === "bloom-showroom") expect(links).toContain(target + "&make=Kia");
    for (const link of links) expect([target, target + "&make=Kia"]).toContain(link);
  },
);

test.each(["host=unrelated.example", "host=", "previewOrgId=elsewhere"])(
  "live Bloom links and filtered searches stay at the dealer root with %s",
  (query) => {
    showSite("bloom-showroom");
    const { container, getByRole } = hydrateAt("https://www.dealer.example/?" + query);
    expect(requests.mock.calls).toEqual([["websites:resolveDomain", { host: "www.dealer.example" }]]);
    expect(container.querySelector('a[href="/inventory"]')).toBeTruthy();
    expect(container.querySelector('a[href^="/dealer-site"]')).toBeNull();
    fireEvent.click(getByRole("button", { name: /Used/i }));
    fireEvent.submit(container.querySelector("form")!);
    expect(push).toHaveBeenCalledWith("/inventory?condition=used");
  },
);

test("a missing platform address settles without a lookup", () => {
  const { getByText } = hydrateAt("https://www.autoflowdealer.com/dealer-site?host=");
  expect(requests).not.toHaveBeenCalled();
  expect(getByText("Website not found")).toBeTruthy();
});

test("a draft never shares a public listing from a competing host parameter", () => {
  showSite("prism-motion");
  path.slug = ["inventory", "sample"];
  const { container } = hydrateAt("https://www.autoflowdealer.com/dealer-site/inventory/sample?previewOrgId=org1&host=wrong.example");
  expect(container.querySelector('a[href*="wrong.example"]')).toBeNull();
  expect(container.querySelector('a[href^="https://wa.me/?text="]')).toBeNull();
  expect(container.querySelector('a[href="/dealer-site/inventory?previewOrgId=org1"]')).toBeTruthy();
});

test("published listing shares the exact dealer origin", () => {
  showSite("prism-motion");
  path.slug = ["inventory", "sample"];
  const { container } = hydrateAt("https://www.dealer.example/inventory/sample?host=wrong.example");
  const share = container.querySelector<HTMLAnchorElement>('a[href^="https://wa.me/?text="]');
  expect(decodeURIComponent(share?.href ?? "")).toContain("https://www.dealer.example/inventory/sample");
});
