"use client";

import { useLanguage } from "@/components/providers/LanguageProvider";
import type { ReportDatesProblem } from "@/lib/reportRange";

/**
 * SCRUM-1210: why an accounting report is not being asked for, shown beside its date fields.
 * `single` is for a report with one date.
 */
export function ReportDatesAlert({
  problem,
  single = false,
}: Readonly<{ problem: ReportDatesProblem | null; single?: boolean }>) {
  const { t } = useLanguage();
  if (!problem) return null;
  const notValid = single ? "ReportDateNotValid" : "ReportRangeNotValid";
  return (
    <p role="alert" className="text-sm text-destructive">
      {t(problem === "REVERSED" ? "ReportRangeReversed" : notValid)}
    </p>
  );
}
