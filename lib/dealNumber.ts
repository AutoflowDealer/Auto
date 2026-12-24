// Client-safe entry point, like lib/permissions.ts: components may not import convex/utils
// (guardrail components-no-convex-utils). The rules of a deal number stay in convex/utils.
export { formatDealNumber, parseDealNumberQuery } from "@/convex/utils/dealNumberFormat";
