"use client";
import { useState, type ReactNode } from "react";
import { MoneySurfaceErrorBoundary } from "@/components/accounting/MoneySurfaceErrorBoundary";
import { PageFrame, PageHead } from "@/components/page-kit/PageFrame";
import { outlineButton, panel } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { cn } from "@/lib/utils";

/** A whole page that could not be read: said so, never shown as an empty list. */
export function LeadFailure({ back, onRetry }: Readonly<{ back?: ReactNode; onRetry: () => void }>) {
  const { t } = useLanguage();
  return (
    <PageFrame className="space-y-6">
      <div>
        {back}
        <PageHead title={t("ProspectTitle")} />
      </div>
      <div role="alert" className={cn(panel, "px-[18px] py-[22px] @min-[640px]:p-8")}>
        <p className="text-lg font-bold">{t("ProspectFailed")}</p>
        <button type="button" onClick={onRetry} className={cn(outlineButton, "mt-4")}>
          {t("WorkRetry")}
        </button>
      </div>
    </PageFrame>
  );
}

/** `usePaginatedQuery` throws a failed read while rendering; this says it and offers another try. */
export function LeadBoundary({ children }: Readonly<{ children: ReactNode }>) {
  const [attempt, setAttempt] = useState(0);
  return (
    <MoneySurfaceErrorBoundary key={attempt} fallback={<LeadFailure onRetry={() => setAttempt(attempt + 1)} />}>
      {children}
    </MoneySurfaceErrorBoundary>
  );
}
