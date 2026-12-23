import type { ComponentProps } from "react";
import type { DealCockpitViewProps } from "../DealCockpitViewProps";
import { DealPreRailNotices } from "../DealPreRailNotices";
import { rowWarning } from "../SectionRows";
import { SettlementRouteControl } from "../SettlementRouteControl";
import type { useDealMoneyPresentation } from "../useDealMoneyPresentation";
import type { T } from "./dealPageText";

export const DEPOSITS_ID = "deal-stopped-deposits";

/** What stops a deal outside its steps, and the forms the panel's own question opens. Empty on most deals. */
export function DealPanelExceptions({
  figures,
  decidingDeposit,
  correctAdvice,
  adviceDisabled,
  settlementRoute,
  view,
  formatDepositAmount,
  deal,
  t,
}: Readonly<{
  deal: ComponentProps<typeof DealPreRailNotices>["deal"];
  figures: ReturnType<typeof useDealMoneyPresentation>;
  /** The form that settles a stopped deal's deposit was opened from the panel's button. */
  decidingDeposit: boolean;
  correctAdvice: (() => void) | undefined;
  adviceDisabled: boolean;
  /** Present only while the panel itself asks who the finance company pays. */
  settlementRoute: DealCockpitViewProps["settlementRoute"];
  view: DealCockpitViewProps;
  formatDepositAmount: (amount: number) => string;
  t: T;
}>) {
  const canCorrectAdvice = view.canCorrectAdvice ?? false;
  return (
    <div id={DEPOSITS_ID} className="mt-5 space-y-4 empty:hidden">
      {view.failedReads?.actions && <p role="alert" className={rowWarning}>{t("DealPageButtonsOff")}</p>}
      <DealPreRailNotices
        deal={deal}
        advice={deal.settlementAdviceRequiresReconciliation ? {
          figures: figures.discrepancy ? {
            recorded: figures.adviceRecordedLabel,
            approved: figures.adviceApprovedLabel,
            difference: figures.adviceDifferenceLabel,
          } : null,
          onCorrectAdvice: canCorrectAdvice ? correctAdvice : undefined,
          pilotDisabled: adviceDisabled,
        } : undefined}
        depositRequests={view.depositRequests}
        // The panel's sentence says a deposit is waiting; its form opens from the panel's button.
        depositAwaitingResolution={false}
        // Someone who cannot resolve them has no button to open them with, so the rows are shown, read-only.
        deposits={decidingDeposit || !view.depositAwaitingResolution || view.deposits?.canResolve === false
          ? view.deposits
          : undefined}
        orgId={view.orgId}
        formatDepositAmount={formatDepositAmount}
        fcCheque={view.fcCheque}
        canCorrectAdvice={canCorrectAdvice}
        canRegisterPayment={view.canRegisterPayment ?? false}
        onRegisterCheque={() => view.expectedPayment?.onOpenChange(true)}
        formatDealMoney={figures.denominationUnusable ? undefined : figures.money}
        t={t}
      />
      {settlementRoute && (
        <SettlementRouteControl
          route={settlementRoute.route}
          canSettleDirectToSupplier={settlementRoute.canSettleDirectToSupplier}
          directRouteRefusal={settlementRoute.directRouteRefusal}
          supplierName={settlementRoute.supplierName}
          disabled={settlementRoute.locked}
          t={t}
          onChoose={settlementRoute.onChoose}
        />
      )}
    </div>
  );
}
