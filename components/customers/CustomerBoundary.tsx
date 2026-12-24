"use client";
import { useState, type ReactNode } from "react";
import { MoneySurfaceErrorBoundary } from "@/components/accounting/MoneySurfaceErrorBoundary";
import { PageFrame, PageHead } from "@/components/page-kit/PageFrame";
import { outlineButton, panel, skeletonBar } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { cn } from "@/lib/utils";

/** The list of names could not be read: said so, never shown as an empty book. */
function CustomersFailed({ onRetry }: Readonly<{ onRetry: () => void }>) {
  const { t } = useLanguage();
  return (
    <PageFrame className="space-y-6">
      <PageHead title={t("FolkTitle")} />
      <div role="alert" className={cn(panel, "px-[18px] py-[22px] @min-[640px]:p-8")}>
        <p className="text-lg font-bold">{t("FolkFailed")}</p>
        <button type="button" onClick={onRetry} className={cn(outlineButton, "mt-4")}>
          {t("WorkRetry")}
        </button>
      </div>
    </PageFrame>
  );
}

/** `usePaginatedQuery` throws a failed read while rendering; this says it and offers another try. */
export function CustomerBoundary({ children }: Readonly<{ children: ReactNode }>) {
  const [attempt, setAttempt] = useState(0);
  return (
    <MoneySurfaceErrorBoundary key={attempt} fallback={<CustomersFailed onRetry={() => setAttempt(attempt + 1)} />}>
      {children}
    </MoneySurfaceErrorBoundary>
  );
}

/** Rows while the names load. */
export function RowBones() {
  return (
    <div aria-hidden>
      {[0, 1, 2, 3, 4].map((row) => (
        <div key={row} className="flex items-center gap-6 border-b py-4">
          <div className="flex-1 space-y-2">
            <div className={cn(skeletonBar, "h-5 w-1/2")} />
            <div className={cn(skeletonBar, "h-4 w-1/3")} />
          </div>
          <div className={cn(skeletonBar, "h-5 w-24")} />
        </div>
      ))}
    </div>
  );
}
