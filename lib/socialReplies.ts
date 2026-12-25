// Client-safe entry point for the text of the automatic replies, like lib/orgBusinessDay.ts for the
// calendar: components import it from here instead of reaching into convex/utils (guardrail
// components-no-convex-utils), so an example on the screen is built by the code that sends the reply.
export { DEFAULT_MOBILE_RECEIVED_AUTO_REPLY } from "@/convex/utils/socialMobileReply";
export { buildSmartReplyText, calculateFinancingEstimate } from "@/convex/utils/smartReplyBuilder";
