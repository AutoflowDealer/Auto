/// <reference types="vitest/jsdom" />
import { afterEach, expect, test, vi } from "vitest";
import { renderToString } from "react-dom/server";
import { cleanup, render } from "@testing-library/react";
import { getFunctionName } from "convex/server";
import DealerSitePage from "@/app/dealer-site/[[...slug]]/page";

// This suite exercises host selection during SSR and hydration, independent of theme styles.
vi.mock("@/app/dealer-site/[[...slug]]/themes/standard-catalog.css", () => ({}));
vi.mock("@/app/dealer-site/[[...slug]]/themes/bloom-showroom.css", () => ({}));

const requests = vi.hoisted(() => vi.fn());
vi.mock("convex/react", () => ({
  useAction: () => vi.fn(),
  useQuery: (ref: Parameters<typeof getFunctionName>[0], args: unknown) => {
    if (args !== "skip") requests(getFunctionName(ref), args);
    return undefined;
  },
}));
vi.mock("next/navigation", () => ({
  useParams: () => ({}),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

const initialUrl = window.location.href;
afterEach(() => {
  cleanup();
  requests.mockClear();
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
