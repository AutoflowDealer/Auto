/**
 * The lead agent's two closed lists. Here so the schema can build its validators from them:
 * code outside a domain may import only the domain's index, which the schema cannot.
 */
export const LEAD_INTENTS = [
  "greeting",
  "availability",
  "specs",
  "location",
  "book_visit",
  "price",
  "financing",
  "discount",
  "trade_in",
  "complaint",
  "wants_person",
  "other",
] as const;

export type LeadIntent = (typeof LEAD_INTENTS)[number];

/** One per sentence in `REPLY_SENTENCES`; the type checker refuses a missing or extra one. */
export const REPLY_KEYS = [
  "firstContact",
  "greeting",
  "whichCar",
  "available",
  "notAvailable",
  "specs",
  "inspectionClause",
  "location",
  "inviteVisit",
  "askPhone",
  "visitRequested",
  "visitRequestedAfterHours",
  "visitConfirmed",
  "handover",
  "handoverAfterHours",
  "handoverRequested",
  "commentReply",
] as const;

export type ReplyKey = (typeof REPLY_KEYS)[number];
