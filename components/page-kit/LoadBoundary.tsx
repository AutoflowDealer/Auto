"use client";
import { useState, type ReactNode } from "react";
import { MoneySurfaceErrorBoundary } from "@/components/accounting/MoneySurfaceErrorBoundary";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { cn } from "@/lib/utils";
import { outlineButton, panel } from "./styles";

/**
 * A part of a page whose reads may fail (`useQuery` throws a failure while rendering). It then says
 * what could not be loaded and offers another try, and the rest of the page stands. Key it by what
 * it shows, so that moving to something else is a fresh start.
 */
export function LoadBoundary({ failed, children }: Readonly<{
  /** What could not be loaded, in one sentence. */
  failed: string;
  children: ReactNode;
}>) {
  const { t } = useLanguage();
  const [attempt, setAttempt] = useState(0);
  return (
    <MoneySurfaceErrorBoundary
      key={attempt}
      fallback={
        <div role="alert" className={cn(panel, "px-[18px] py-[22px]")}>
          <p className="font-bold">{failed}</p>
          <button type="button" onClick={() => setAttempt(attempt + 1)} className={cn(outlineButton, "mt-3")}>
            {t("WorkRetry")}
          </button>
        </div>
      }
    >
      {children}
    </MoneySurfaceErrorBoundary>
  );
}
