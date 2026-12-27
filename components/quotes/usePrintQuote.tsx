"use client";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { cashPriceEnabled } from "@/convex/utils/cashPricePolicy";
import { useConvex } from "convex/react";
import { customerQuotePaymentType, customerQuoteTotalAmount } from "@/components/customers/customerQuotePresentation";
import type { Wording } from "@/components/dashboard/showroom/wording";
import { QuotePrintTemplate, type OrgBranding } from "@/components/sales/QuotePrintTemplate";
import type { WizardData } from "@/components/sales/wizard/types";
import { toast } from "@/components/ui/sonner";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { useOrgSettings } from "@/hooks/useOrgSettings";
import { downloadElementAsPdf } from "@/lib/htmlToPdf";
import type { OpenQuote } from "./quoteWords";

/** `car` is the quote's car when the screen already holds it. It is not read again: a removed car has no read of its own. */
type Asked = Pick<OpenQuote, "quoteId" | "customerId"> & { car?: Doc<"vehicles"> | null };
type Sheet = Omit<Parameters<typeof QuotePrintTemplate>[0], "orgBranding" | "wizardData"> & { logoUrl: string | null };

/**
 * Makes the quote's file, the same paper the sales wizard gives. What it needs is read only when it
 * is asked for, once. It does not mark the quote as sent: the person says that.
 */
export function usePrintQuote(orgId: Id<"organizations">, { t, locale }: Wording) {
  const convex = useConvex();
  const settings = useOrgSettings();
  const [printing, setPrinting] = useState<Id<"quotes"> | null>(null);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const here = useRef(false);
  useEffect(() => {
    here.current = true;
    return () => { here.current = false; };
  }, []);

  async function read({ quoteId, customerId, car }: Asked): Promise<Sheet> {
    if (!customerId) throw new Error("The quote has no customer to print it for");
    const [quote, customer, logoUrl] = await Promise.all([
      convex.query(api.quotes.get, { orgId, quoteId, ...(cashPriceEnabled() ? { forIssue: true } : {}) }),
      convex.query(api.customers.get, { orgId, customerId }),
      convex.query(api.orgSettings.getLogoUrl, { orgId }),
    ]);
    if (!customer || quote.customerId !== customerId) throw new Error("The customer could not be read");
    const lines = quote.vehicleItems ?? [{ vehicleId: quote.vehicleId, unitPrice: quote.vehiclePrice }];
    const vehicles = await Promise.all(
      lines.map(async ({ vehicleId, unitPrice }) => ({
        vehicle: car?._id === vehicleId ? car : await convex.query(api.vehicles.get, { orgId, vehicleId }),
        unitPrice,
      })),
    );
    return {
      paymentType: customerQuotePaymentType(quote),
      selectedVehicle: vehicles[0]?.vehicle,
      selectedVehicles: vehicles.length > 1 ? vehicles : undefined,
      selectedCustomer: customer,
      selectedResult: {
        totalFinancedAmount: customerQuoteTotalAmount(quote),
        recipientName: quote.recipientName || `${customer.firstName} ${customer.lastName}`,
      },
      dateStr: new Date(quote.createdAt).toLocaleDateString(locale === "ar" ? "ar-JO" : "en-GB"),
      logoUrl,
    };
  }

  async function print(quote: Asked) {
    setPrinting(quote.quoteId);
    try {
      const next = await read(quote);
      flushSync(() => setSheet(next));
      // Two frames: the paper is laid out and painted before it is captured.
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      // The paper is found by its id: once this screen is left, the one with that id is another screen's.
      if (!here.current) return;
      if (!(await downloadElementAsPdf("pdf-quote-content", `Quote_${next.selectedCustomer.firstName}.pdf`)))
        throw new Error("The quote's file was not made");
      toast.success(t("QuotePDFGenerated"));
    } catch (error) {
      console.error(error);
      if (here.current) toast.error(t("QuoPrintFailed"));
    } finally {
      setSheet(null);
      setPrinting(null);
    }
  }

  const branding: OrgBranding = {
    name: settings?.dealershipName,
    legalName: settings?.legalCompanyName,
    logoUrl: sheet?.logoUrl ?? undefined,
    primaryColor: settings?.primaryColor,
    address: settings?.dealershipAddress,
    phone: settings?.dealershipPhone,
    currencySymbol: settings?.currencySymbol,
  };
  return {
    printing,
    print: (quote: Asked) => void print(quote),
    paper: sheet && <QuotePrintTemplate {...sheet} wizardData={{} as WizardData} orgBranding={branding} />,
  };
}
