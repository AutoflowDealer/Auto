import { useState } from "react";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { OptionalWidgetBoundary } from "@/components/layout/OptionalWidgetBoundary";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { formatMoneyAmount, moneyDisplayLabel } from "@/lib/moneyDisplay";
import { cn } from "@/lib/utils";
import type { SoldMonth } from "./types";

type Props = Readonly<{
  orgId: Id<"organizations">;
  month: SoldMonth;
  /** Undefined while a read that may state it is loading, null when none can. Its precision is never guessed. */
  currency: string | null | undefined;
}>;

/**
 * The month's recognised revenue, exactly as the sales report states it. No
 * figure at all when the report withholds it, and never a silent partial one.
 */
function Revenue({ orgId, month, currency }: Props) {
  const { t, locale } = useLanguage();
  const report = useQuery(api.reports.getSalesAndProfitReport, {
    orgId,
    startDate: month.start,
    endDate: month.end,
  });
  if (report === null) return null;
  if (report === undefined || currency === undefined)
    return <div aria-hidden className="h-7 w-20 animate-pulse rounded-full bg-(--show-idle)/60 motion-reduce:animate-none" />;
  const excluded = report.unknownMarginSaleCount;
  // The report adds up only the sales it could establish. With none of them
  // established its total is 0, which would read as a month that earned nothing.
  if (currency === null || (excluded > 0 && excluded === report.sales.length))
    return (
      <p className="text-sm text-muted-foreground">
        <span className="sr-only">{t("ShowMonthRevenue")}</span> {t("FigureUnavailable")}
      </p>
    );
  const total = formatMoneyAmount(report.totalRevenue, currency);
  return (
    <div>
      <p
        className={cn(
          "text-xl font-semibold leading-snug rtl:font-bold @min-[960px]:text-2xl",
          // Beside the cars the column is narrow: a longer figure is set smaller instead of running over them.
          total.length > 9 && "@min-[640px]:text-base @min-[960px]:text-base",
        )}
      >
        <span className="sr-only">{t("ShowMonthRevenue")}</span>{" "}
        <bdi dir="ltr">{total}</bdi>{" "}
        <small className="text-sm font-normal text-muted-foreground">{moneyDisplayLabel(currency, locale)}</small>
      </p>
      {excluded > 0 && <p className="text-sm text-(--show-amber-text)">{t("ShowRevenueIncomplete")}</p>}
    </div>
  );
}

/** Isolated from the cars beside it. A failure belongs to its month, so the next month starts afresh. */
export function MonthRevenue(props: Props) {
  const { t } = useLanguage();
  const [attempt, setAttempt] = useState(0);
  return (
    <OptionalWidgetBoundary
      widget="dashboard-month-revenue"
      resetKey={`${props.month.start}:${attempt}`}
      fallback={
        <div role="alert" className="text-sm">
          <p className="text-muted-foreground">
            <span className="sr-only">{t("ShowMonthRevenue")}</span> {t("FigureUnavailable")}
          </p>
          <button
            type="button"
            className="min-h-11 min-w-11 text-start font-medium underline decoration-(--show-pill) underline-offset-4 hover:decoration-current"
            onClick={() => setAttempt((count) => count + 1)}
          >
            {t("ReportTryAgain")}
          </button>
        </div>
      }
    >
      <Revenue {...props} />
    </OptionalWidgetBoundary>
  );
}
