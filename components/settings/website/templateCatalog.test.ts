import { expect, test, vi } from "vitest";
import { PREMIUM_THEME_COMPONENTS } from "@/app/dealer-site/[[...slug]]/themes/theme-registry";
import { settingsWebsiteAr, settingsWebsiteEn } from "@/lib/i18n/domains/settingsWebsite";
import { WEBSITE_TEMPLATE_OPTIONS as web } from "@/lib/website/websiteTemplates";
import { designKey, websiteFormsFor } from "./siteFacts";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { accentColors } from "@/app/dealer-site/[[...slug]]/themes/showcase-colors";
import { filterKineticInventory } from "@/app/dealer-site/[[...slug]]/themes/kinetic-filters";
import { dealerHref } from "@/app/dealer-site/[[...slug]]/dealer-link";
import DealerSitePage from "@/app/dealer-site/[[...slug]]/page";

const fixture = vi.hoisted(() => ({
  slug: [] as string[],
  response: {} as Record<string, unknown>,
}));
vi.mock("@/app/dealer-site/[[...slug]]/themes/standard-catalog.css", () => ({}));
vi.mock("@/app/dealer-site/[[...slug]]/themes/bloom-showroom.css", () => ({}));
vi.mock("@/hooks/useSiteVisitorTracking", () => ({ useSiteVisitorTracking: () => undefined }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams("previewOrgId=sample"),
  useParams: () => ({ slug: fixture.slug }),
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("convex/react", () => ({ useQuery: () => fixture.response, useAction: () => vi.fn() }));

test("draft links keep query and fragment while public and external URLs stay unchanged", () => {
  expect(dealerHref("/inventory?q=Sedan#results", "org-a")).toBe("/dealer-site/inventory?q=Sedan&previewOrgId=org-a#results");
  for (const url of ["https://example.org", "//example.org", "tel:123", "#contact"]) expect(dealerHref(url, "org-a")).toBe(url);
  expect(dealerHref("/inventory/sample", null)).toBe("/inventory/sample");
});

test("every signature template has a renderer and the web picker has unique IDs and known tiers", () => {
  expect(new Set(web.map(({ id }) => id)).size).toBe(web.length);
  expect(Object.keys(PREMIUM_THEME_COMPONENTS).sort()).toEqual(web.filter(t => t.tier === "signature").map(t => t.id).sort());
  expect(web.filter(t => t.tier === "standard").map(t => t.id)).toEqual(["modern-showroom", "classic-inventory", "premium-minimal"]);
});

test.each(web)("$id has names and request controls in both languages", ({ id, forms }) => {
  expect(websiteFormsFor(id)).toEqual(forms);
  for (const key of [designKey(id), ...forms.map(form => "SiteForm_" + form)]) {
    const labels: Record<string, string>[] = [settingsWebsiteAr, settingsWebsiteEn];
    expect(labels[0][key]).toMatch(/[\u0600-\u06ff]/);
    expect(labels[1][key]).toMatch(/[a-z]/i);
  }
});

test.each(web)("$id renders both languages with empty inventory and a partial listing", ({ id, forms }) => {
  const car = { id: "sample", slug: "sample", make: "Sample", model: "Sedan", year: 2025,
    imageUrls: [], price: null, financePrice: null, mileage: null, status: "AVAILABLE" };
  for (const language of ["ar", "en"]) {
    for (const path of ["", "inventory", "inventory/sample", "finance", "contact"]) {
      fixture.slug = path ? path.split("/") : [];
      fixture.response = {
        settings: { templateId: id, defaultLanguage: language, supportedLanguages: ["en", "ar"] },
        sections: { "forms.contact": true, "forms.vehicleInquiry": true, "forms.financing": true },
        profile: { dealershipName: "Example Motors", branches: [], phones: [] },
        vehicles: path === "inventory/sample" ? [car] : [],
        financeCompany: null, legal: {},
      };
      const html = renderToStaticMarkup(createElement(DealerSitePage));
      expect(html, language + "/" + path).toContain(language === "ar" ? 'dir="rtl"' : 'dir="ltr"');
      expect(html).toMatch(new RegExp(`<(?:main|div) [^>]*lang="${language}"[^>]*>`));
      if (path === "" && web.find(template => template.id === id)?.tier === "standard") {
        expect(html.includes('data-catalog="' + id + '"')).toBe(true);
      }
      if (language === "ar" && ["prestige", "velocity", "avant"].includes(id)) {
        expect(html).not.toMatch(/Ready to find|Speak with our team|Call us|Visit us|Your next vehicle|Response time/);
      }
      const links = [...html.matchAll(/<a\b[^>]*?\shref="(\/[^"]*)"/g)].map(match => match[1].replaceAll("&amp;", "&"));
      expect(links.length, id + " " + path).toBeGreaterThan(0);
      const lostPreview = links.filter(link => {
        const url = new URL(link, "https://example.test");
        return !/^\/dealer-site(?:\/|$)/.test(url.pathname) || url.searchParams.get("previewOrgId") !== "sample";
      });
      expect(lostPreview, id + " " + path).toEqual([]);
      if (path === "inventory/sample" && forms.some(name => name === "vehicle_inquiry")) {
        fixture.response.vehicles = [{ ...car, mileage: 0, websiteCondition: "new" }];
        const zero = renderToStaticMarkup(createElement(DealerSitePage)).replaceAll(/<[^>]*>/g, " ");
        expect((language === "ar" ? /[0٠]\s*كم/ : /0\s*km/).test(zero), id + " zero mileage").toBe(true);
      }
      const form = path === "inventory/sample" ? "vehicle_inquiry" : path === "finance" ? "financing" : path;
      if (form && forms.some(name => name === form)) {
        expect(html.includes("<form"), id + " " + path + " on").toBe(true);
        const key = form === "vehicle_inquiry" ? "forms.vehicleInquiry" : "forms." + form;
        fixture.response.sections = { [key]: false };
        const disabled = renderToStaticMarkup(createElement(DealerSitePage));
        expect(disabled.includes("<form"), id + " " + path + " off").toBe(false);
        if (disabled.includes('href="#vehicle-lead-form"')) expect(disabled.includes('id="vehicle-lead-form"')).toBe(true);
      }
      expect(html.includes("NaN"), language + "/" + path).toBe(false);
    }
  }
});

test("brand backgrounds keep the dealer color while prices and labels stay legible", () => {
  expect(accentColors("#16304b", "#b5965a", ["#080908", "#111310"])).toEqual({
    fill: "#16304b", text: "#b5965a", onFill: "#fff",
  });
  expect(accentColors("#fff", "#fff", ["#ffffff"])).toEqual({
    fill: "#fff", text: "var(--wf-text)", onFill: "#000",
  });
  expect(accentColors("#fffff", "#111111", ["#fff"]).fill).toBe("#111111");
});

test("a Kinetic price ceiling only includes known prices, and hiding all prices clears its effect", () => {
  const car = { id: "a", slug: "a", trim: null, make: "Test", model: "City", year: 2025, status: "AVAILABLE",
    imageUrls: [], mileage: 0, price: 15000, financePrice: null };
  const hidden = { ...car, id: "b", price: null };
  const higher = {...car, price: 17000};
  expect(filterKineticInventory([car, hidden, higher], "2025", "Test", 15000).results).toEqual([car]);
  expect(filterKineticInventory([car, hidden], "", "all", 12000).results).toEqual([]);
  expect(filterKineticInventory([hidden], "", "all", 12000).results).toEqual([hidden]);
  expect(filterKineticInventory([car, hidden], "", "all", null).results).toEqual([car, hidden]);
  expect(filterKineticInventory([car, hidden], "", "Missing", 20000).results).toEqual([car, hidden]);
});

test.each(["ar", "en"])("the standard inventory sorts makes for %s and removes duplicates", language => {
  fixture.slug = ["inventory"];
  const makes = ["Toyota", "أودي", "Audi", "Toyota", "بي إم"];
  fixture.response = {
    settings: { templateId: "modern-showroom", defaultLanguage: language, supportedLanguages: [language] },
    sections: {}, profile: { dealershipName: "Test", branches: [], phones: [] },
    vehicles: makes.map((make, i) => ({ id: String(i), slug: String(i), make, model: "Test", year: 2025,
      imageUrls: [], status: "AVAILABLE" })),
    financeCompany: null, legal: {},
  };
  const page = new DOMParser().parseFromString(renderToStaticMarkup(createElement(DealerSitePage)), "text/html");
  const choices = Array.from(page.querySelectorAll("option"), option => option.value).filter(Boolean);
  expect(choices).toEqual(language === "ar" ? ["أودي", "بي إم", "Audi", "Toyota"] : ["Audi", "Toyota", "أودي", "بي إم"]);
});

function renderedWords(root: Element) {
  const elements = [root, ...root.querySelectorAll("*")];
  return elements.flatMap(element => Array.from(element.childNodes))
    .filter(node => node.nodeType === Node.TEXT_NODE).map(node => node.textContent).join(" ");
}

function checkAvailability(page: Document, path: string, kinetic: boolean, ar: boolean) {
  const labels = [
    { slug: "sold", status: "SOLD", label: ar ? "مباعة" : "Sold" },
    { slug: "stock", status: "AVAILABLE", label: ar ? "متوفرة" : "Available" },
  ];
  for (const { slug, status, label } of labels) {
    if (path === "inventory") {
      const selector = 'a[href^="/dealer-site/inventory/' + slug + '?"]';
      const card = page.querySelector(selector);
      const badge = kinetic ? card?.querySelector("span.bg-secondary") : card?.closest("article")?.querySelector(".wf-status");
      expect(badge?.textContent, slug).toBe(label);
      if (!kinetic) expect(page.querySelector('option[value="' + status + '"]')?.textContent).toBe(label);
    } else if (path === "inventory/" + slug) {
      const badge = kinetic ? page.querySelector("h1")?.parentElement?.querySelector("span")
        : page.querySelector(".wf-detail-info .wf-status--static");
      expect(badge?.textContent, path).toBe(label);
    }
  }
}

const inventoryThemes = web.filter(({id}) => ![
  "modern-showroom", "classic-inventory", "premium-minimal", "prestige", "velocity", "avant", "bloom-showroom",
].includes(id));

test.each(inventoryThemes)("$id keeps availability localized and never advertises a sold car as available", ({id}) => {
  const sold = { id: "sold", slug: "sold", make: "Sample", model: "SoldModel", year: 2025,
    imageUrls: [], price: 12345, financePrice: 12345, mileage: 0, status: "SOLD", websiteCondition: "new" };
  const available = { ...sold, id: "stock", slug: "stock", model: "StockModel", status: "AVAILABLE",
    price: null, financePrice: null };
  for (const ar of [true, false]) {
    fixture.response = {
      settings: { templateId: id, defaultLanguage: ar ? "ar" : "en", supportedLanguages: ["en", "ar"],
        primaryColor: "#16304b", secondaryColor: "#ffffff" },
      sections: { "finance.calculator": true },
      profile: { dealershipName: "Example Motors", branches: [], phones: [] },
      vehicles: [sold, available], financeCompany: null, legal: {},
    };
    for (const path of ["inventory", "inventory/sold", "inventory/stock"]) {
      fixture.slug = path.split("/");
      const markup = renderToStaticMarkup(createElement(DealerSitePage));
      const page = new DOMParser().parseFromString(markup, "text/html");
      for (const element of page.querySelectorAll("style, script")) element.remove();
      const visible = renderedWords(page.body);
      expect(visible.match(/\b(?:SOLD|AVAILABLE)\b/), path).toBeNull();
      if (path === "inventory" && !id.startsWith("kinetic-")) {
        const soldCard = Array.from(page.querySelectorAll("article"))
          .find(entry => entry.textContent?.includes("SoldModel"))?.outerHTML;
        expect(soldCard).toBeDefined();
        expect(soldCard).not.toContain("wf-card-solar-ribbon");
        expect(soldCard).not.toMatch(/متاح الآن|Available now|تمويل متاح|Finance available/i);
      }
      checkAvailability(page, path, id.startsWith("kinetic-"), ar);
      if (path === "inventory/sold") expect(visible).not.toMatch(/is available now|متوفرة الآن/);
      if (id.startsWith("kinetic-") && path !== "inventory") {
        expect(visible.includes(ar ? "حاسبة التمويل" : "Finance Calculator")).toBe(false);
        expect(visible).toMatch(ar ? /[0٠]\s*كم/ : /0\s*km/);
      }
    }
  }
});
