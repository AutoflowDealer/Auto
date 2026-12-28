// Client-safe entry point, like lib/rt11Doors.ts: components may not import convex/utils
// (guardrail components-no-convex-utils). The switch and its refusal stay in convex/utils.
export { isLegacyCollectionRefundDisabled } from "@/convex/utils/legacyCollectionRefundContainment";
