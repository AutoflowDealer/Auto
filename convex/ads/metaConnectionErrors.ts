import { ConvexError } from "convex/values";

/** Fixed texts for the Meta ads connection. They never echo the token, a Graph body or any argument. */
export const META_ADS_MESSAGES = {
  unexpected: "An unexpected error occurred. Please try again later.",
  tokenFormat: "The Meta access token format is not valid.",
  notConfigured: "Meta ads is not configured on this deployment.",
  tokenRejected: "Meta did not accept this token. Check it and try again.",
  notReadOnly: "This token has more access than needed. Issue a read-only token (ads_read) and try again.",
  missingAdsRead: "This token does not include the ads_read permission.",
  metaUnavailable: "Meta could not be reached. Please try again later.",
  stale: "The connection changed while this was running. Please try again.",
  badSelection: "The selected ad accounts are not valid for this connection.",
  accountLimit: "This organization has reached the limit of stored ad accounts.",
} as const;

/** Logs the error class only: a validator error message can carry its argument object, secrets included. */
export function logMetaAdsFailure(label: string, error: unknown): void {
  console.error(label, error instanceof Error ? error.name : "unknown");
}

export function throwStaleConnection(): never {
  throw new ConvexError(META_ADS_MESSAGES.stale);
}

export function throwBadSelection(): never {
  throw new ConvexError(META_ADS_MESSAGES.badSelection);
}
