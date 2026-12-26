"use client";

import { useSyncExternalStore } from "react";
import { isDealerWebsiteHost } from "@/lib/dealerHost";

// Changing the hostname loads a new document, so no live subscription is needed.
const subscribeHost = () => () => {};
const readHost = () => window.location.hostname;
const serverHost = () => null;

export function useDealerWebsiteHost(hostParam: string | null): string | null {
  const hostname = useSyncExternalStore<string | null>(subscribeHost, readHost, serverHost);
  // Wait for the browser address before resolving a dealer or using an application preview link.
  if (hostname === null) return null;
  return isDealerWebsiteHost(hostname) ? hostname : hostParam;
}
