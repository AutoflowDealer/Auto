import { getErrorMessage } from "@/lib/errors";
import { isShut, type MarketRow } from "./marketRows";

/** Why nothing was sent, in the page's own words. The server's text never reaches the screen. */
export type Refusal =
  | "SoukNo_answered"
  | "SoukNo_offered"
  | "SoukNo_closed"
  | "SoukNo_unread"
  | "SoukNo_gone"
  | "SoukNo_car"
  | "SoukNo_quota"
  | "SoukNo_founding"
  | "SoukNo_plan"
  | "SoukNo_access"
  | "SoukNo_other";

/** The texts of convex/marketplaceResponses.ts and convex/marketplaceTradeIns.ts, whole. */
const KNOWN: Readonly<Record<string, Refusal>> = {
  "This request is no longer open.": "SoukNo_closed",
  "Your dealership already answered this request.": "SoukNo_answered",
  "Request not found.": "SoukNo_gone",
  "This request was not routed to your dealership.": "SoukNo_gone",
  "Trade-in request not found.": "SoukNo_gone",
  "This trade-in request already has an offer.": "SoukNo_offered",
  "Vehicle not found.": "SoukNo_car",
  // Both ask for an upgrade, but the first ends by itself when the package's 30 days turn over.
  "Upgrade required: you've used all the marketplace leads in your current package this period. Upgrade your AutoFlow plan for more.":
    "SoukNo_quota",
  "Upgrade required: your Founding Dealer window has ended. Upgrade your AutoFlow plan to keep receiving marketplace leads.":
    "SoukNo_founding",
};

export function refusalOf(error: unknown): Refusal {
  const said = getErrorMessage(error);
  if (Object.hasOwn(KNOWN, said)) return KNOWN[said];
  if (said.startsWith("Upgrade required:")) return "SoukNo_plan";
  if (said.startsWith("Forbidden:") || said.startsWith("Unauthorized:")) return "SoukNo_access";
  return "SoukNo_other";
}

/**
 * Show changes since opening the dialog. Both mutations recheck for duplicate answers on the server.
 */
export function blockOf(opened: MarketRow, live: MarketRow | null): Refusal | null {
  if (!live) return "SoukNo_unread";
  if (live.kind === "trade") return live.tradeIn.status === "PENDING" ? null : "SoukNo_offered";
  const before = opened.kind === "buyer" ? opened.request.latestResponse?.createdAt : undefined;
  if (live.request.latestResponse?.createdAt !== before) return "SoukNo_answered";
  return isShut(live.request) ? "SoukNo_closed" : null;
}
