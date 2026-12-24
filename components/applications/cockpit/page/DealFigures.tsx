import type { ComponentProps } from "react";
import type { Locale } from "@/lib/i18n/dictionaries";
import { DealMoneyRecord } from "../DealMoneyRecord";
import type { DealCockpitViewProps } from "../DealCockpitViewProps";
import type { DealCockpitData } from "../DealStagePresentation";
import { renderMoment } from "../dealCockpitDate";
import { onBooksSetOff } from "../forwardSetOffFigures";
import { sectionNote } from "../SectionRows";
import type { useDealMoneyPresentation } from "../useDealMoneyPresentation";
import { withheldProfitReason } from "./dealPageMoney";
import type { T } from "./dealPageText";

/** Every figure of the deal, for the section that holds them. */
export function DealFigures({ deal, figures, view, showProfit, supplier, locale, t }: Readonly<{
  deal: DealCockpitData;
  figures: ReturnType<typeof useDealMoneyPresentation>;
  view: Pick<DealCockpitViewProps, "financialOverview" | "custodyMoney" | "renderCommissions">;
  /** False for someone who may not see the profit. */
  showProfit: boolean;
  supplier: Readonly<{
    open: ComponentProps<typeof DealMoneyRecord>["onSettleSupplier"];
    guidance: ComponentProps<typeof DealMoneyRecord>["supplierGuidance"];
  }>;
  locale: Locale;
  t: T;
}>) {
  const { financialOverview, custodyMoney } = view;
  const { money, dealCurrency } = figures;
  // A withheld profit draws no figure and no cell, so the section says why.
  const withheld = withheldProfitReason(deal, financialOverview);
  return (
    <>
      {withheld && (
        <p
          className={sectionNote}
          data-testid={withheld === "ProfitOverviewWithheld" ? "deal-financial-overview-withheld" : undefined}
        >
          {t(withheld)}
        </p>
      )}
      <DealMoneyRecord
        deal={deal}
        denominationUnusable={figures.denominationUnusable}
        // The SERVER's own redaction, so the same person sees the same figures whichever door they open.
        handoverEvidence={"handoverEvidence" in deal ? deal.handoverEvidence : undefined}
        // The costs have a section of their own.
        hasHandoverCosts
        showProfit={showProfit}
        money={money}
        summaryMoney={figures.servedMoney}
        overview={
          financialOverview && custodyMoney
            ? {
                ...financialOverview,
                // Use the deal's marker for its currency and an explicit code otherwise.
                moneyIn: (minor: number, code: string) =>
                  code === dealCurrency ? money(minor) : custodyMoney(minor, code),
                formatDate: (ms: number) => renderMoment(ms, "d MMM yyyy", locale),
                setOffMinor: "pendingForwardSetOff" in deal ? (onBooksSetOff(deal)?.setOffMinor ?? null) : null,
              }
            : undefined
        }
        onSettleSupplier={supplier.open}
        supplierGuidance={supplier.guidance}
        renderCommissions={view.renderCommissions}
        t={t}
      />
    </>
  );
}
