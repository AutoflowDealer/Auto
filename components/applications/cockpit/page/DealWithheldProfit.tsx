import type { DealCockpitViewProps } from "../DealCockpitViewProps";
import type { DealCockpitData } from "../DealStagePresentation";
import { sectionNote } from "../SectionRows";
import { withheldProfitReason } from "./dealPageMoney";
import type { T } from "./dealPageText";

/** Why this person sees no profit on the deal, in one line under the figures. */
export function DealWithheldProfit({ deal, overview, t }: Readonly<{
  deal: DealCockpitData;
  overview: DealCockpitViewProps["financialOverview"];
  t: T;
}>) {
  const reason = withheldProfitReason(deal, overview);
  if (reason === undefined) return null;
  return (
    <p
      className={sectionNote}
      data-testid={reason === "ProfitOverviewWithheld" ? "deal-financial-overview-withheld" : undefined}
    >
      {t(reason)}
    </p>
  );
}
