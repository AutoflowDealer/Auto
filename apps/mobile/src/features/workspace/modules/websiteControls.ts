import { WEBSITE_TEMPLATE_OPTIONS } from "../../../../../../lib/website/websiteTemplates";
import type { MobileWebsiteRouting, MobileWebsiteStatus } from "../../../convexApi";

const keys = {
  contact: "forms.contact",
  vehicle_inquiry: "forms.vehicleInquiry",
  financing: "forms.financing",
  test_drive: "forms.testDrive",
  trade_in: "forms.tradeIn",
} as const;

const labels: Record<string, [string, string]> = {
  "vehicle.price": ["Prices", "الأسعار"],
  "vehicle.photos": ["Photos", "الصور"],
  "inventory.soldVehicles": ["Include sold vehicles", "عرض السيارات المباعة"],
  "inventory.hideMissingPhotos": ["Hide vehicles without photos", "إخفاء السيارات دون صور"],
  "inventory.hideMissingPrice": ["Hide vehicles without a price", "إخفاء السيارات دون سعر"],
  "vehicle.trim": ["Trim", "الفئة"],
  "vehicle.mileage": ["Mileage", "المسافة المقطوعة"],
  "vehicle.transmission": ["Transmission", "ناقل الحركة"],
  "vehicle.fuelType": ["Fuel", "نوع الوقود"],
  "vehicle.exteriorColor": ["Exterior color", "اللون الخارجي"],
  "vehicle.vinChassis": ["Chassis number", "رقم الشاصي"],
  "dealership.phone": ["Show phone links", "عرض روابط الاتصال"],
  "dealership.whatsapp": ["Show WhatsApp links", "عرض روابط واتساب"],
  "dealership.address": ["Show showroom addresses", "عرض عناوين المعرض"],
  "finance.calculator": ["Finance calculator", "حاسبة التمويل"],
  "forms.contact": ["Contact", "التواصل"],
  "forms.vehicleInquiry": ["Vehicle inquiry", "استفسار عن سيارة"],
  "forms.financing": ["Financing", "التمويل"],
  "forms.testDrive": ["Test drive", "تجربة قيادة"],
  "forms.tradeIn": ["Trade-in", "استبدال سيارة"],
};

type Rule = Pick<MobileWebsiteRouting, "createTask" | "notifyByEmail" | "notifyByWhatsApp">;
export type RoutingEdits = Record<string, Partial<Rule>>;

export function controlLabel(key: string, locale: string) {
  return labels[key]?.[locale === "ar" ? 1 : 0] ?? key;
}

export function websiteControls(
  id: string,
  status: Pick<MobileWebsiteStatus, "sections" | "routing"> | null | undefined,
  toggles: Record<string, boolean>,
  edits: RoutingEdits,
) {
  const forms = WEBSITE_TEMPLATE_OPTIONS.find(template => template.id === id)?.forms ?? WEBSITE_TEMPLATE_OPTIONS[0].forms;
  const original = new Map((status?.sections ?? []).map(row => [row.sectionKey, row]));
  // Chassis numbers can only be switched off here, as on the web.
  const common = Object.keys(labels).filter(key => {
    if (key === "vehicle.vinChassis") return original.get(key)?.enabled === true;
    if (key === "finance.calculator" || key.startsWith("dealership.")) return id === "bloom-showroom";
    return !key.startsWith("forms.");
  });
  const active = [...common, ...forms.map(form => keys[form])];
  const visibleSections = active.map(sectionKey => {
    const row = original.get(sectionKey);
    const enabled = row?.enabled ?? (sectionKey.startsWith("dealership.") ||
      ["forms.contact", "forms.vehicleInquiry", "forms.financing"].includes(sectionKey));
    return { sectionKey, enabled: toggles[sectionKey] ?? enabled, original: enabled };
  });
  const sections = visibleSections.filter(row => row.enabled !== row.original).map(({ sectionKey, enabled }) => {
    const row = original.get(sectionKey);
    return row && "configJson" in row ? { sectionKey, enabled, configJson: row.configJson } : { sectionKey, enabled };
  });
  const visibleRouting = forms.map(formType => {
    const row = status?.routing?.find(route => route.formType === formType);
    const originalRule = {
      createTask: row?.createTask ?? false,
      notifyByEmail: row?.notifyByEmail ?? false,
      notifyByWhatsApp: row?.notifyByWhatsApp ?? false,
    };
    const rule = { ...originalRule, ...edits[formType] };
    const changed = (Object.keys(originalRule) as (keyof Rule)[]).some(key => rule[key] !== originalRule[key]);
    return { formType, ...rule, changed, labelKey: keys[formType] };
  });
  const routing = visibleRouting.filter(row => row.changed).map(({ formType, createTask, notifyByEmail, notifyByWhatsApp }) =>
    ({ formType, createTask, notifyByEmail, notifyByWhatsApp }));
  return { visibleSections, visibleRouting, sections, routing };
}

export function routingControls(rule: Rule, locale: string) {
  const ar = locale === "ar";
  const fields = [
    ["createTask", ar ? "مهمة" : "Task"],
    ["notifyByEmail", ar ? "البريد الإلكتروني" : "Email"],
    ["notifyByWhatsApp", ar ? "واتساب" : "WhatsApp"],
  ] as const;
  const on = ar ? "نعم" : "Yes";
  const off = ar ? "لا" : "No";
  return fields.map(([key, title]) => ({ key, label: title + " · " + (rule[key] ? on : off) }));
}
