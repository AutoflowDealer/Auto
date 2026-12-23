import { useState, type ReactNode } from "react";
import { outlineButton, panel } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { OptionalWidgetBoundary } from "@/components/layout/OptionalWidgetBoundary";
import type { Read } from "./types";

function Unavailable({ label, onRetry }: { label: string; onRetry: () => void }) {
  const { t } = useLanguage();
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
      <p>
        <span className="font-bold">{label}</span>{" "}
        <span className="text-muted-foreground">{t("FigureUnavailable")}</span>
      </p>
      <button
        type="button"
        className={outlineButton}
        onClick={onRetry}
      >
        {t("ReportTryAgain")}
      </button>
    </div>
  );
}

/** Hands the error to the shared boundary, which reports it exactly as a thrown query would be. */
function Rethrow({ error }: { error: Error }): never {
  throw error;
}

/** A read that failed: said as unavailable with a way to try again, never as an empty list or a zero. */
export function ReadFailure({ widget, label, read, as: Tag = "div" }: Readonly<{
  widget: string;
  label: string;
  read: Extract<Read<unknown>, { state: "failed" }>;
  as?: "div" | "li";
}>) {
  return (
    <Tag className={Tag === "li" ? "border-t py-3.5 last:border-b" : `${panel} px-[18px] py-[22px] @min-[640px]:px-8`}>
      <OptionalWidgetBoundary widget={widget} fallback={<Unavailable label={label} onRetry={read.retry} />}>
        <Rethrow error={read.error} />
      </OptionalWidgetBoundary>
    </Tag>
  );
}

/** Isolates one part of the dashboard: if it throws, only that part is replaced. */
export function DashboardPanel({ label, children }: Readonly<{ label: string; children: ReactNode }>) {
  const [attempt, setAttempt] = useState(0);
  return (
    <OptionalWidgetBoundary
      widget="dashboard-panel"
      resetKey={String(attempt)}
      fallback={
        <div className="rounded-[22px] border bg-card p-6">
          <Unavailable label={label} onRetry={() => setAttempt((count) => count + 1)} />
        </div>
      }
    >
      {children}
    </OptionalWidgetBoundary>
  );
}
