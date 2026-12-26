import { expect, test, vi } from "vitest";
import { PREMIUM_THEME_COMPONENTS } from "@/app/dealer-site/[[...slug]]/themes/theme-registry";
import { WEBSITE_TEMPLATE_OPTIONS as mobile } from "../../../apps/mobile/src/features/workspace/modules/websiteTemplateOptions";
import { settingsWebsiteAr, settingsWebsiteEn } from "@/lib/i18n/domains/settingsWebsite";
import { WEBSITE_TEMPLATE_OPTIONS as web } from "@/lib/website/websiteTemplates";
import { designKey, websiteFormsFor } from "./siteFacts";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import DealerSitePage from "@/app/dealer-site/[[...slug]]/page";

const fixture = vi.hoisted(() => ({
  slug: [] as string[],
  response: {} as Record<string, unknown>,
}));
vi.mock("@/app/dealer-site/[[...slug]]/themes/bloom-showroom.css", () => ({}));
vi.mock("@/hooks/useSiteVisitorTracking", () => ({ useSiteVisitorTracking: () => undefined }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams("previewOrgId=sample"),
  useParams: () => ({ slug: fixture.slug }),
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("convex/react", () => ({ useQuery: () => fixture.response, useAction: () => vi.fn() }));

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

test.each(web)("$id renders both languages with empty inventory and a partial listing", ({ id }) => {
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
      expect(html.includes("NaN"), language + "/" + path).toBe(false);
    }
  }
});
