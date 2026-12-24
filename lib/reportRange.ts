/** Longest span an interactive report may request. The server enforces it; the reports screen uses the same number. */
export const MAX_REPORT_RANGE_MS = 366 * 24 * 60 * 60 * 1000;

export type ReportDatesProblem = "NOT_VALID" | "REVERSED";
export type ReportRangeProblem = ReportDatesProblem | "TOO_LONG";

/**
 * Whether the dates can be asked at all, with no length limit (the accounting reports). A report with one date
 * passes it as both ends.
 */
export function reportDatesProblem(startDate: number, endDate: number): ReportDatesProblem | null {
  if (!Number.isFinite(startDate) || !Number.isFinite(endDate)) return "NOT_VALID";
  if (startDate > endDate) return "REVERSED";
  return null;
}

/** The one rule for an acceptable report range, shared by the query and the screen that calls it. */
export function reportRangeProblem(startDate: number, endDate: number): ReportRangeProblem | null {
  return reportDatesProblem(startDate, endDate) ?? (endDate - startDate > MAX_REPORT_RANGE_MS ? "TOO_LONG" : null);
}
