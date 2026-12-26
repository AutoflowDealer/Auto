"use client";

import { createContext, useContext, useEffect, useState, type ComponentProps, type ReactNode } from "react";
import NextLink from "next/link";
import { useSearchParams } from "next/navigation";

import { isDealerWebsiteHost } from "@/lib/dealerHost";

type DealerAddress = {
  browserHost: string | null;
  fallbackHost: string | null;
  org: string | null;
};

const Address = createContext<DealerAddress>({ browserHost: null, fallbackHost: null, org: null });

export function useDealerAddress() {
  return useContext(Address);
}

/** A rewrite leaves the browser URL intact. Only a platform page uses the route query. */
export function DealerRoute({ children }: Readonly<{ children: ReactNode }>) {
  const search = useSearchParams();
  const [browserHost, setBrowserHost] = useState<string | null>(null);
  useEffect(() => {
    const hostname = window.location.hostname;
    setBrowserHost(isDealerWebsiteHost(hostname) ? hostname : "");
  }, []);
  const org = browserHost ? null : search.get("previewOrgId") || null;
  const fallbackHost = browserHost === "" && !org ? search.get("host")?.trim() || null : null;
  const identity = org ? "draft:" + org : "public:" + (browserHost || fallbackHost || "");
  return <Address.Provider key={identity} value={{ browserHost, fallbackHost, org }}>{children}</Address.Provider>;
}

export function dealerHref(href: string, org: string | null, fallbackHost: string | null = null): string {
  if ((!org && !fallbackHost) || !href.startsWith("/") || href.startsWith("//")) return href;
  const url = new URL(href, "https://dealer.invalid");
  if (org) url.searchParams.set("previewOrgId", org);
  else if (fallbackHost) url.searchParams.set("host", fallbackHost);
  return "/dealer-site" + url.pathname + url.search + url.hash;
}

export default function DealerLink({ href, ...props }: Omit<ComponentProps<typeof NextLink>, "href"> & { href: string }) {
  const { org, fallbackHost } = useDealerAddress();
  return <NextLink {...props} href={dealerHref(href, org, fallbackHost)} />;
}

export function DealerAnchor({ href, ...props }: ComponentProps<"a"> & { href: string }) {
  const { org, fallbackHost } = useDealerAddress();
  return <a {...props} href={dealerHref(href, org, fallbackHost)} />;
}
