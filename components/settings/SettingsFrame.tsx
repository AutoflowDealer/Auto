"use client";
import { useState, type ReactNode } from "react";
import { MoneySurfaceErrorBoundary } from "@/components/accounting/MoneySurfaceErrorBoundary";
import { PageFrame, PageHead } from "@/components/page-kit/PageFrame";
import { outlineButton, panel } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { cn } from "@/lib/utils";
import { BackToSettings } from "./BackToSettings";

/**
 * A redesigned settings page: the way back to Settings, then what the page shows, starting with its
 * <PageHead>. `useQuery` throws a failed read while rendering; the page then keeps its title, says
 * what could not be loaded and offers another try.
 *
 * settings/layout.tsx puts a way back above every page. `data-settings-frame` right after it hides
 * that one (see BackToSettings), so pages in the old design keep it. The marked element has no box
 * of its own: <PageFrame> still measures itself against <main>.
 */
export function SettingsFrame({ title, failed, wide, back, children }: Readonly<{
  title: string;
  /** What could not be loaded, in one sentence. */
  failed: string;
  /** For a page that holds a table. */
  wide?: boolean;
  /** A way back that leads somewhere else than to Settings. */
  back?: ReactNode;
  children: ReactNode;
}>) {
  const { t } = useLanguage();
  const [attempt, setAttempt] = useState(0);
  return (
    <div data-settings-frame className="contents">
      <PageFrame className={cn("pb-10", wide ? "max-w-[1040px]" : "max-w-[760px]")}>
        {back ?? <BackToSettings />}
        <MoneySurfaceErrorBoundary
          key={attempt}
          fallback={
            <div className="space-y-6">
              <PageHead title={title} />
              <div role="alert" className={cn(panel, "px-[18px] py-[22px] @min-[640px]:p-8")}>
                <p className="text-lg font-bold">{failed}</p>
                <button type="button" onClick={() => setAttempt(attempt + 1)} className={cn(outlineButton, "mt-4")}>
                  {t("WorkRetry")}
                </button>
              </div>
            </div>
          }
        >
          <div className="space-y-6">{children}</div>
        </MoneySurfaceErrorBoundary>
      </PageFrame>
    </div>
  );
}
