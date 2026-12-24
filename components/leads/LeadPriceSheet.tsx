import { useState } from "react";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { outlineButton } from "@/components/page-kit/styles";
import { toast } from "@/components/ui/sonner";
import { useOrgSettings } from "@/hooks/useOrgSettings";
import { downloadElementAsPdf } from "@/lib/htmlToPdf";
import { leadDate } from "./leadDates";
import { LeadQuotePrintTemplate } from "./LeadQuotePrintTemplate";
import type { Lead } from "./leadView";
import type { LeadPage } from "./useLeadReads";

const painted = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

/** A one-page paper with the car and its asking price, saved as a file. It is not a quote and is not kept. */
export function LeadPriceSheet({ page: { orgId, said }, lead, price }: Readonly<{ page: LeadPage; lead: Lead; price: number | null }>) {
  const { t, locale } = said;
  const settings = useOrgSettings();
  const logoUrl = useQuery(api.orgSettings.getLogoUrl, { orgId });
  const [printing, setPrinting] = useState(false);
  const name = lead.name || t("UnknownCustomer");
  const ready = settings !== undefined && logoUrl !== undefined;

  async function save() {
    setPrinting(true);
    try {
      // The paper is on the page only while it is being saved, so it has to be drawn first.
      await painted();
      const saved = await downloadElementAsPdf("lead-quote-pdf-content", `Quote_${name}.pdf`);
      if (saved) toast.success(t("ProspectSheetSaved"));
      else toast.error(t("ProspectSheetFailed"));
    } catch (error) {
      console.error(error);
      toast.error(t("ProspectSheetFailed"));
    } finally {
      setPrinting(false);
    }
  }

  if (price === null) return <p className="self-center text-muted-foreground">{t("PriceSheetNeedsPrice")}</p>;

  return (
    <>
      <button type="button" disabled={!ready || printing} onClick={save} className={outlineButton}>
        {t(printing ? "WorkSaving" : "ProspectSheet")}
      </button>
      {printing && (
        <LeadQuotePrintTemplate
          customerName={name}
          vehicleSummary={lead.car?.name ?? t("UnknownVehicle")}
          estimatedPrice={price}
          dateStr={leadDate(said.now, locale)}
          orgBranding={{
            name: settings?.dealershipName,
            legalName: settings?.legalCompanyName,
            logoUrl,
            primaryColor: settings?.primaryColor,
            address: settings?.dealershipAddress,
            phone: settings?.dealershipPhone,
            currencySymbol: settings?.currencySymbol,
          }}
        />
      )}
    </>
  );
}
