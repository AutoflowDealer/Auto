import { expect, test } from "vitest";
import { getDictionary } from "@/lib/i18n/dictionaries";
import { draftWords } from "./draftWords";
import type { StoredSale } from "./readiness";

const words = (stored: StoredSale, locale: "en" | "ar" = "en") => {
  const dictionary = getDictionary(locale);
  return draftWords(stored, (key) => dictionary[key], (amount) => `${amount} JOD`);
};

test("an empty draft holds nothing, and names no zero price", () => {
  const stored = { paymentType: "INSTALLMENT", wizardData: {}, selectedCustomerId: null } as StoredSale;
  expect(words(stored)).toEqual([
    "No car yet",
    "Payment not chosen",
    "No customer yet",
  ]);
});

test("a finance draft counts as chosen once it holds a company, with one price", () => {
  const stored = {
    paymentType: "INSTALLMENT",
    wizardData: { vehicleId: "car_1", vehiclePrice: 20_000, desiredProfit: 500, selectedCompanyId: "company_1" },
    selectedCustomerId: "customer_1",
  } as StoredSale;
  expect(words(stored)).toEqual(["One car", "20500 JOD", "Through a finance company", "Customer chosen"]);
  expect(words(stored, "ar")).toEqual(["سيارة وحدة", "20500 JOD", "عن طريق شركة تمويل", "العميل محدد"]);
});

test("several cars are counted and totalled", () => {
  const stored = {
    paymentType: "CASH",
    wizardData: {
      vehicleItems: [
        { vehicleId: "car_1", unitPrice: 10_000 },
        { vehicleId: "car_2", unitPrice: 11_000 },
      ],
    },
    selectedCustomerId: null,
  } as StoredSale;
  expect(words(stored).slice(0, 2)).toEqual(["2 cars", "21000 JOD"]);
});
