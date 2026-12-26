import { expect, test } from "vitest";
import { WEBSITE_TEMPLATE_OPTIONS } from "@/lib/website/websiteTemplates";
import { websiteControls, controlLabel, routingControls } from "../../../apps/mobile/src/features/workspace/modules/websiteControls";
import { SWITCHES } from "./siteFacts";

const saved = {
  sections: [
    { sectionKey: "forms.contact", enabled: true, configJson: { preserve: "custom" } },
    { sectionKey: "forms.vehicleInquiry", enabled: true },
    { sectionKey: "forms.support", enabled: true },
  ],
  routing: [{ formType: "vehicle_inquiry", createTask: false, notifyByEmail: true, notifyByWhatsApp: false }],
};

test.each(WEBSITE_TEMPLATE_OPTIONS)("$id only shows supported mobile requests, including missing rows", ({ id, forms }) => {
  const { visibleSections, visibleRouting, sections, routing } = websiteControls(id, saved, {}, {});
  expect(visibleSections.filter(row => row.sectionKey.startsWith("forms.")).map(row => row.sectionKey))
    .toEqual(forms.map(form => SWITCHES[form]));
  expect(visibleRouting.map(row => row.formType)).toEqual(forms);
  for (const row of visibleSections) expect(controlLabel(row.sectionKey, "ar")).toMatch(/[ء-ي]/);
  expect(visibleSections.some(row => row.sectionKey === "finance.calculator")).toBe(id === "bloom-showroom");
  expect(sections).toEqual([]);
  expect(routing).toEqual([]);
});

test("switching templates only saves visible edits and preserves section configuration", () => {
  const flags = { "forms.contact": false, "forms.vehicleInquiry": false, "forms.testDrive": true };
  const changes = { vehicle_inquiry: { createTask: true }, trade_in: { notifyByEmail: true } };
  const bloom = websiteControls("bloom-showroom", saved, flags, changes);
  expect(bloom.sections).toEqual([{ ...saved.sections[0], enabled: false }, { sectionKey: "forms.testDrive", enabled: true }]);
  expect(bloom.routing).toEqual([{ formType: "trade_in", createTask: false, notifyByEmail: true, notifyByWhatsApp: false }]);
  const regular = websiteControls("prestige", saved, flags, changes);
  expect(regular.sections.map(row => row.sectionKey)).toEqual(["forms.contact", "forms.vehicleInquiry"]);
  expect(routingControls(regular.routing[0], "ar").map(item => item.label)).toEqual(["مهمة · نعم", "البريد الإلكتروني · نعم", "واتساب · لا"]);
  expect(regular.routing).toEqual([{ ...saved.routing[0], createTask: true }]);
  expect(websiteControls("future", undefined, {}, {}).visibleRouting.map(row => row.formType))
    .toEqual(WEBSITE_TEMPLATE_OPTIONS[0].forms);
  expect(bloom.visibleSections.find(row => row.sectionKey === "dealership.phone")?.enabled).toBe(true);
  expect(regular.visibleSections.some(row => row.sectionKey.startsWith("dealership."))).toBe(false);
});
