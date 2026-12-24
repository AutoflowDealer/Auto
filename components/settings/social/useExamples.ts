import { useMemo } from "react";
import { useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useSideReadResult } from "@/components/applications/cockpit/useSideReadResult";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { buildSmartReplyText, calculateFinancingEstimate } from "@/convex/utils/smartReplyBuilder";
import type { ReplyLanguage, ReplyText } from "./socialFacts";

export type Company = FunctionReturnType<typeof api.finance.listCompanies>[number];
type Settings = FunctionReturnType<typeof api.orgSettings.get>;

/** Stored the way a car's own page stores it, in English whatever the customer writes in. */
const CAR = {
  model: "Elantra",
  year: 2022,
  sellingPrice: 9800,
  status: "AVAILABLE",
  mileage: 42000,
  color: "White",
  fuelType: "Gasoline",
  transmission: "Automatic",
} as const;

/** What the customer asked, and about which car, for the server to answer with each text. */
const ASKED = {
  priceAvailable: ["price", "AVAILABLE"],
  availableYes: ["availability", "AVAILABLE"],
  availableSold: ["availability", "SOLD"],
  availableUnclear: ["availability", "RESERVED"],
  vehicleInfo: ["vehicleInfo", "AVAILABLE"],
  greeting: ["greeting", "AVAILABLE"],
  location: ["location", "AVAILABLE"],
  locationFallback: ["location", "AVAILABLE"],
  financingCalculated: ["financing", "AVAILABLE"],
  financingGeneric: ["financing", "AVAILABLE"],
} as const satisfies Record<ReplyText, readonly [string, string]>;

/** The terms a figure is worked out on. */
export type Terms = Readonly<{ percent: number | undefined; company: Company | null }>;

/**
 * The two reads the reply texts can live without: the finance companies, and the showroom's own name
 * and address for the examples. Without the second there are no examples; the texts still work.
 */
export function useReplyReads(orgId: Id<"organizations">) {
  const queries = useMemo(
    (): RequestForQueries => ({
      companies: { query: api.finance.listCompanies, args: { orgId } },
      settings: { query: api.orgSettings.get, args: { orgId } },
    }),
    [orgId],
  );
  const reads = useQueries(queries);
  const companies: Company[] | Error | undefined = reads.companies;
  const settings: Settings | Error | undefined = reads.settings;
  return { companies: useSideReadResult(companies), settings: useSideReadResult(settings).data };
}

/** Whether the server can work out a figure for an available car on these terms. */
export const canWorkOut = ({ percent, company }: Terms) =>
  calculateFinancingEstimate({
    vehicle: CAR,
    orgSettings: { smartReplyFinancingMode: "calculated", smartReplyDefaultDownPaymentPercent: percent },
    financeCompany: company,
  }) !== null;

/** What a customer would read, made by the function the server itself answers with. Null when it cannot be known. */
export function useExample(settings: Settings | undefined, terms: Terms) {
  const { t } = useLanguage();
  return (reply: ReplyText, language: ReplyLanguage, text: string): string | null => {
    if (settings === undefined) return null;
    if (reply === "financingCalculated" && !canWorkOut(terms)) return null;
    const [intent, status] = ASKED[reply];
    const own = JSON.stringify({ [reply]: text });
    return buildSmartReplyText({
      intent,
      locale: language,
      vehicle: { ...CAR, status },
      financeCompany: terms.company,
      orgSettings: {
        dealershipName: settings?.dealershipName,
        dealershipPhone: settings?.dealershipPhone,
        dealershipAddress: reply === "location" ? settings?.dealershipAddress || t("SetSocExampleAddress") : undefined,
        currency: settings?.currency,
        currencySymbol: settings?.currencySymbol,
        smartReplyCustomTemplatesAr: language === "ar" ? own : undefined,
        smartReplyCustomTemplatesEn: language === "en" ? own : undefined,
        smartReplyFinancingMode: reply === "financingCalculated" ? "calculated" : "generic",
        smartReplyDefaultDownPaymentPercent: terms.percent,
      },
    });
  };
}
export type Example = ReturnType<typeof useExample>;
