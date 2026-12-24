/**
 * The issued deal number ("D-000123") as screens show it and people type it. Components do not import
 * convex/utils directly (guardrail components-no-convex-utils); this seam is the one place it comes through.
 */
export { formatDealNumber, parseDealNumberQuery } from "@/convex/utils/dealNumberFormat";
