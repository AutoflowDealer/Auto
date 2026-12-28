// Client-safe entry point, like lib/collectionRefund.ts: components may not import convex/utils
// (guardrail components-no-convex-utils). The switch and its refusal stay in convex/utils.
export { isClearedChequeReturnDisabled } from "@/convex/utils/postDeliveryDoorContainment";
