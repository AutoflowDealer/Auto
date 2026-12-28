// Client-safe entry point, like lib/collectionRefund.ts: components may not import convex/utils
// (guardrail components-no-convex-utils). The rule itself stays in convex/utils.
export { partnerEquityNeedsBank } from "@/convex/utils/partnerEquityBank";
