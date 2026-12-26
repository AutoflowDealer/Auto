/// <reference types="jest" />
import { render } from "@testing-library/react-native";
import { useMutation, useQuery } from "convex/react";
import * as SecureStore from "expo-secure-store";
import { api } from "../../../convexApi";
import { LocaleProvider } from "../../../providers/LocaleProvider";
import { ThemeProvider } from "../../../providers/ThemeProvider";
import { websiteTemplateOptions } from "./moduleShared";
import { controlLabel, routingControls, websiteControls } from "./websiteControls";
import { WebsiteModule } from "./website";

jest.mock("convex/react", () => ({ useMutation: jest.fn(), useQuery: jest.fn() }));
jest.mock("expo-router", () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn() }) }));

const ids = (status?: object | null) => websiteTemplateOptions("en", status).map(option => option.value);

test("the native template picker requires an explicit Bloom grant, even for older responses", () => {
  for (const status of [undefined, null, {}, { canUseBloom: "true" }, { canUseBloom: false }]) {
    expect(ids(status)).not.toContain("bloom-showroom");
    expect(ids(status)).toContain("modern-showroom");
  }
  expect(ids({ canUseBloom: true })).toEqual([...ids(), "bloom-showroom"]);
  expect(websiteTemplateOptions("ar", { canUseBloom: true })).toContainEqual(
    expect.objectContaining({ value: "bloom-showroom", label: "معرض بلوم" }),
  );
});

test.each([true, false])("the native setup summary counts only permitted designs, grant %s", async canUseBloom => {
  const status = { canUseBloom, settings: null, sections: [], routing: [], domains: [] };
  jest.mocked(SecureStore.getItemAsync).mockImplementation(async key => key === "autoflow-mobile-locale" ? "en" : null);
  jest.mocked(useMutation).mockImplementation(() => Object.assign(jest.fn(), {
    withOptimisticUpdate: () => { throw new Error("Unexpected optimistic update"); },
  }));
  jest.mocked(useQuery).mockImplementation((...args) => {
    const [ref] = args;
    if (ref === api.subscriptions.getMySubscription) return { planDetails: { gates: { websiteBuilder: true } } };
    if (ref === api.websites.getStatus) return status;
    return [];
  });
  const screen = await render(<ThemeProvider><LocaleProvider><WebsiteModule orgId="dealer" /></LocaleProvider></ThemeProvider>);
  expect(await screen.findByText("Templates")).toBeTruthy();
  expect(screen.getByText(String(ids(status).length))).toBeTruthy();
});

test("mobile only submits edits active in the selected template and retains existing settings", () => {
  const saved = {
    sections: [
      { sectionKey: "dealership.phone", enabled: false, configJson: { selected: true } },
      { sectionKey: "vehicle.vinChassis", enabled: true },
    ],
    routing: [{ formType: "trade_in", createTask: true, notifyByEmail: false, notifyByWhatsApp: false }],
  };
  const switches = { "dealership.phone": true, "forms.vehicleInquiry": false };
  const edits = { trade_in: { notifyByWhatsApp: true } };
  const bloom = websiteControls("bloom-showroom", saved, switches, edits);
  expect(bloom.sections).toEqual([{ ...saved.sections[0], enabled: true }]);
  expect(bloom.routing).toEqual([{ ...saved.routing[0], notifyByWhatsApp: true }]);
  expect(bloom.visibleSections.find(row => row.sectionKey === "vehicle.vinChassis")?.enabled).toBe(true);
  expect(controlLabel("dealership.phone", "ar")).toBe("عرض روابط الاتصال");
  expect(controlLabel("dealership.phone", "en")).toBe("Show phone links");
  expect(routingControls(bloom.routing[0], "ar").map(entry => entry.label)).toEqual(["مهمة · نعم", "البريد الإلكتروني · لا", "واتساب · نعم"]);
  expect(routingControls(bloom.routing[0], "en").map(entry => entry.label)).toEqual(["Task · Yes", "Email · No", "WhatsApp · Yes"]);
  const fallback = websiteControls("unrecognized", saved, switches, edits);
  expect(fallback.sections).toEqual([{ sectionKey: "forms.vehicleInquiry", enabled: false }]);
  expect(fallback.routing).toEqual([]);
});
