import { monthName, type Wording } from "@/components/dashboard/showroom/wording";
import { wholeDay } from "./bits";

type Period = Readonly<{ fiscalYear: number; periodNumber: number; startDate: number; endDate: number }>;

const DAY_MS = 86_400_000;

/** The year and month a period covers, when it is exactly one month of the calendar. */
function onlyMonth({ startDate, endDate }: Period): { year: number; month: number } | null {
  const start = new Date(startDate);
  const year = start.getUTCFullYear();
  const month = start.getUTCMonth() + 1;
  const after = Date.UTC(year, month, 1);
  return startDate === Date.UTC(year, month - 1, 1) && endDate < after && endDate >= after - DAY_MS ? { year, month } : null;
}

/** "November 2026", or its first and last day, and then the number the books give it. */
export function PeriodName({ period, locale }: Readonly<{ period: Period; locale: Wording["locale"] }>) {
  const only = onlyMonth(period);
  return (
    <>
      <bdi>
        {only
          ? `${monthName(locale, only.year, only.month)} ${only.year}`
          : `${wholeDay(locale, period.startDate)} – ${wholeDay(locale, period.endDate)}`}
      </bdi>{" "}
      <bdi dir="ltr" className="text-muted-foreground">({period.fiscalYear}-P{period.periodNumber})</bdi>
    </>
  );
}
