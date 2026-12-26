import { expect, test, vi } from "vitest";
import { PREMIUM_THEME_COMPONENTS } from "@/app/dealer-site/[[...slug]]/themes/theme-registry";
import { WEBSITE_TEMPLATE_OPTIONS as mobile } from "../../../apps/mobile/src/features/workspace/modules/websiteTemplateOptions";
import { settingsWebsiteAr, settingsWebsiteEn } from "@/lib/i18n/domains/settingsWebsite";
import { WEBSITE_TEMPLATE_OPTIONS as web } from "@/lib/website/websiteTemplates";
import { designKey, websiteFormsFor } from "./siteFacts";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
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

test("every signature template has a renderer and both pickers have the same unique IDs and tiers", () => {
  expect(new Set(web.map(({ id }) => id)).size).toBe(web.length);
  expect(mobile.map(({ id, tier }) => ({ id, tier }))).toEqual(web.map(({ id, tier }) => ({ id, tier })));
  expect(Object.keys(PREMIUM_THEME_COMPONENTS).sort()).toEqual(web.filter(t => t.tier === "signature").map(t => t.id).sort());
  expect(web.filter(t => t.tier === "standard").map(t => t.id)).toEqual(["modern-showroom", "classic-inventory", "premium-minimal"]);
});

test.each(web)("$id has names and request controls in both languages", ({ id, forms }) => {
  const option = mobile.find(entry => entry.id === id);
  expect(option?.labelAr).toMatch(/[\u0600-\u06ff]/);
  expect(option?.labelEn).toMatch(/[a-z]/i);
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
