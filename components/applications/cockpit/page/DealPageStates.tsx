"use client";

import type { ReactNode } from "react";
import { MoneySurfaceErrorBoundary } from "@/components/accounting/MoneySurfaceErrorBoundary";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { PageFrame } from "@/components/page-kit/PageFrame";
import { StatusPanel } from "@/components/page-kit/StatusPanel";
import { mainButton, panel, skeletonBar } from "@/components/page-kit/styles";
import { cn } from "@/lib/utils";

/** The deal page's own width, inside the app's warm surface. */
export function DealPageFrame({ children }: Readonly<{ children: ReactNode }>) {
  return <PageFrame className="max-w-[1040px] pb-10">{children}</PageFrame>;
}

export function DealPageLoading() {
  const { t } = useLanguage();
  return (
    <DealPageFrame>
      <div role="status" data-testid="deal-page-loading">
        <span className="sr-only">{t("DealPageLoading")}</span>
        <div aria-hidden>
          <div className="flex items-center gap-5">
            <div className={cn(skeletonBar, "h-10 w-16 rounded-xl @min-[640px]:w-[104px]")} />
            <div className="flex-1 space-y-2">
              <div className={cn(skeletonBar, "h-6 w-1/2")} />
              <div className={cn(skeletonBar, "h-4 w-3/4")} />
            </div>
          </div>
          <div className="mt-7 grid grid-cols-4 gap-2">
            {[0, 1, 2, 3].map((step) => (
              <div key={step} className={cn(skeletonBar, "h-[5px]")} />
            ))}
          </div>
          <div className={cn(panel, "mt-10 space-y-4 px-[18px] py-[22px] @min-[640px]:p-8")}>
            <div className={cn(skeletonBar, "h-4 w-1/4")} />
            <div className={cn(skeletonBar, "h-9 w-3/4")} />
            <div className={cn(skeletonBar, "h-4 w-2/3")} />
            <div className={cn(skeletonBar, "h-[54px] w-44")} />
          </div>
          <div className={cn(skeletonBar, "mt-10 h-28 w-full rounded-[22px]")} />
        </div>
      </div>
    </DealPageFrame>
  );
}

/** The server answers the same for a deal that does not exist and one of another dealership, so this does too. */
export function DealPageNotFound() {
  const { t } = useLanguage();
  return (
    <DealPageFrame>
      <p className={cn(panel, "px-5 py-10 text-center font-semibold text-muted-foreground")}>{t("SaleRecordNotFound")}</p>
    </DealPageFrame>
  );
}

function DealPageFailed() {
  const { t } = useLanguage();
  return (
    <DealPageFrame>
      <div role="alert" data-testid="deal-page-failed">
        <StatusPanel id="deal-failed-title" turn={t("DealPageFailedTurn")} sentence={t("DealPageFailedTitle")}>
          <p className="-mt-2 max-w-[62ch] @min-[640px]:-mt-3">{t("DealPageFailedWhy")}</p>
          <button
            type="button"
            className={cn(mainButton, "mt-5 min-h-[54px] w-full px-[30px] text-lg @min-[640px]:w-auto")}
            onClick={() => window.location.reload()}
          >
            {t("DealPageTryAgain")}
          </button>
        </StatusPanel>
      </div>
    </DealPageFrame>
  );
}

/** The deal's own read failed: say so in the page's words instead of losing the whole app screen. Keyed by deal. */
export function DealPageBoundary({ children }: Readonly<{ children: ReactNode }>) {
  return <MoneySurfaceErrorBoundary fallback={<DealPageFailed />}>{children}</MoneySurfaceErrorBoundary>;
}

/** One section's own read failed. The rest of the page still works. */
export function DealPartBoundary({ children, onFailure }: Readonly<{ children: ReactNode; onFailure?: () => void }>) {
  const { t } = useLanguage();
  return (
    <MoneySurfaceErrorBoundary
      onError={onFailure}
      fallback={
        <p role="alert" className="font-semibold text-(--show-amber-text)">
          {t("DealPagePartFailed")}
        </p>
      }
    >
      {children}
    </MoneySurfaceErrorBoundary>
  );
}
