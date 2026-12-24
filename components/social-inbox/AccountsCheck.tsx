"use client";
import Link from "next/link";
import { useEffect } from "react";
import { useQuery } from "convex/react";
import { Unplug } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { MoneySurfaceErrorBoundary } from "@/components/accounting/MoneySurfaceErrorBoundary";
import { leadSource } from "@/components/leads/leadDisplay";
import { outlineButton, panel } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { PLATFORMS, type Platform } from "./conversation";

export type Account = Readonly<{ connected: boolean; name: string | null }>;
/** Nothing until both checks answered: an account is called disconnected only when the server said so. */
export type Accounts = Readonly<Record<Platform, Account>> | null;

export function usePlatformName() {
  const { locale } = useLanguage();
  return (platform: Platform) => leadSource(platform === "facebook" ? "Facebook" : "Instagram", locale);
}

export const accountsHref = (orgId: string) => `/${orgId}/settings/integrations`;

function Check({ orgId, onAnswer }: { orgId: Id<"organizations">; onAnswer: (accounts: Accounts) => void }) {
  const instagram = useQuery(api.socialIntegrations.getConnectionStatus, { orgId });
  const facebook = useQuery(api.facebookIntegrations.getConnectionStatus, { orgId });
  const known = Boolean(instagram && facebook);
  const onInstagram = Boolean(instagram?.instagramConnected);
  const onFacebook = Boolean(facebook?.facebookConnected);
  const instagramName = instagram?.instagramPageName ?? null;
  const facebookName = facebook?.facebookPageName ?? null;
  useEffect(() => {
    if (!known) return;
    onAnswer({
      instagram: { connected: onInstagram, name: instagramName },
      facebook: { connected: onFacebook, name: facebookName },
    });
    return () => onAnswer(null);
  }, [known, onInstagram, onFacebook, instagramName, facebookName, onAnswer]);
  return null;
}

/**
 * Asks whether the two accounts are linked. The server answers from the keys it keeps, so a linked
 * account may still have stopped working. Only for someone who may see the settings.
 */
export function AccountsCheck(props: Readonly<{ orgId: Id<"organizations">; onAnswer: (accounts: Accounts) => void }>) {
  const { t } = useLanguage();
  return (
    <MoneySurfaceErrorBoundary fallback={<p role="status" className="text-muted-foreground">{t("SocAccountsUnchecked")}</p>}>
      <Check {...props} />
    </MoneySurfaceErrorBoundary>
  );
}

/** A platform that conversations here came from, and that is not connected any more. */
export function DisconnectedNotes({ orgId, accounts, used }: Readonly<{
  orgId: string;
  accounts: Accounts;
  used: readonly Platform[];
}>) {
  const { t } = useLanguage();
  const platformName = usePlatformName();
  return PLATFORMS.filter((platform) => accounts?.[platform].connected === false && used.includes(platform)).map((platform) => (
    <section
      key={platform}
      className={cn(panel, "flex flex-wrap items-center gap-x-4 gap-y-3 px-[18px] py-4")}
    >
      <Unplug aria-hidden className="size-6 shrink-0 text-(--show-amber-text)" />
      <div className="min-w-0 flex-[1_1_15rem]">
        <h2 className="font-extrabold">{interpolate(t("SocOffTitle"), { platform: platformName(platform) })}</h2>
        <p className="text-muted-foreground">{interpolate(t("SocOffNote"), { platform: platformName(platform) })}</p>
      </div>
      <Link href={accountsHref(orgId)} className={outlineButton}>
        {t("SocConnectAgain")}
      </Link>
    </section>
  ));
}
