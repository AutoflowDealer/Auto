"use client";

import type { ComponentProps } from "react";
import NextLink from "next/link";
import { useSearchParams } from "next/navigation";

/** Keep draft navigation on the authenticated dealer route. Published domains use their own root. */
export function dealerHref(href: string, org: string | null): string {
  if (!org || !href.startsWith("/") || href.startsWith("//")) return href;
  const url = new URL(href, "https://dealer.invalid");
  url.searchParams.set("previewOrgId", org);
  return "/dealer-site" + url.pathname + url.search + url.hash;
}

export default function DealerLink({ href, ...props }: Omit<ComponentProps<typeof NextLink>, "href"> & { href: string }) {
  const org = useSearchParams().get("previewOrgId");
  return <NextLink {...props} href={dealerHref(href, org)} />;
}

export function DealerAnchor({ href, ...props }: ComponentProps<"a"> & { href: string }) {
  const org = useSearchParams().get("previewOrgId");
  return <a {...props} href={dealerHref(href, org)} />;
}
