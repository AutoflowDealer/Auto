import { useConvex, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cashPriceEnabled } from "@/lib/cashPricePolicy";
import { toast } from "@/components/ui/sonner";
import { useOrg } from "@/components/providers/OrgProvider";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { downloadElementAsPdf } from "@/lib/htmlToPdf";
import { getLocalizedErrorMessage } from "@/lib/errors";

export function useQuoteDownload(quoteId: Id<"quotes">, paymentType: string, firstName: string) {
  const { activeOrgId } = useOrg();
  const { t } = useLanguage();
  const convex = useConvex();
  const markQuoteShared = useMutation(api.quotes.updateQuoteStatus);
  return async () => {
    if (cashPriceEnabled() && paymentType === "CASH") {
      if (!activeOrgId) return;
      try {
        await convex.query(api.quotes.get, { orgId: activeOrgId, quoteId, forIssue: true });
      } catch (error) {
        toast.error(getLocalizedErrorMessage(error, t));
        return;
      }
    }
    const saved = await downloadElementAsPdf("pdf-quote-content", `Quote_${firstName}.pdf`);

    // Downloading the quote means it's being handed to the customer — mark it
    // SHARED so the originating lead (if any) advances to NEGOTIATION. The PDF
    // already saved successfully, so a failure here shouldn't surface as an error.
    if (saved && activeOrgId) {
      markQuoteShared({ orgId: activeOrgId, quoteId, status: "SHARED" }).catch(() => {});
    }
  };
}
