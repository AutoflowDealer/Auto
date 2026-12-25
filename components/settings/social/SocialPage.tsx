"use client";
import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "convex/react";
import { Toggle } from "@/components/notifications/Toggle";
import { PageHead } from "@/components/page-kit/PageFrame";
import { CalmLine, StatusPanel } from "@/components/page-kit/StatusPanel";
import { panel, skeletonBar } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import { SettingsFrame } from "@/components/settings/SettingsFrame";
import { useDirectChange } from "@/components/settings/settingsChange";
import { usePlatformName } from "@/components/social-inbox/AccountsCheck";
import type { Platform } from "@/components/social-inbox/conversation";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { ConnectDialog, DisconnectDialog, PagesDialog } from "./AccountDialogs";
import { AccountSection, PlatformSection, Switches } from "./AccountSection";
import { NotInPlan } from "./NotInPlan";
import { Replies } from "./Replies";
import { ShareLeads } from "./ShareLeads";
import {
  backFrom,
  facebookAccount,
  instagramAccount,
  smartReplies,
  type Account,
  type Back,
  type FacebookStatus,
  type InstagramStatus,
} from "./socialFacts";
import { useReadyReplies, useSmartReplies } from "./useReplies";
import { useSocialServer, type SocialServer } from "./useSocialServer";

function Loading() {
  const { t } = useLanguage();
  return (
    <div>
      <p role="status" className="sr-only">
        {t("SetSocLoading")}
      </p>
      <div aria-hidden className="space-y-5">
        {[0, 1, 2, 3, 4].map((row) => (
          <div key={row} className="space-y-2 border-b pb-5">
            <div className={cn(skeletonBar, "h-5 w-2/5")} />
            <div className={cn(skeletonBar, "h-4 w-4/5")} />
          </div>
        ))}
      </div>
    </div>
  );
}

/** How connecting ended. "Connected" is said only when the account is: anybody can write the address. */
function BackNote({ back, account }: Readonly<{ back: Back; account: Account }>) {
  const { t } = useLanguage();
  const platform = usePlatformName()(back.platform);
  if (back.result === "ok" && account.pages.length > 0) return null;
  const result = back.result === "ok" && !account.connected ? "failed" : back.result;
  const says = interpolate(t(`SetSocBack_${result}`), { platform });
  if (result === "ok") return <CalmLine>{says}</CalmLine>;
  return (
    <p role="alert" className={cn(panel, "px-5 py-3.5 font-bold text-(--show-accent-text)")}>
      {says}
    </p>
  );
}

function AutoPosts({ on, server }: Readonly<{ on: boolean; server: SocialServer }>) {
  const { t } = useLanguage();
  const { busy, run } = useDirectChange();
  return (
    <PlatformSection title={t("SetSocPosts")}>
      <Switches>
        <Toggle
          label={t("SetSocPostsAuto")}
          note={t("SetSocPostsAutoNote")}
          on={on}
          busy={busy}
          onChange={(enabled) => void run(() => server.posts(enabled), t("SetSocSaved"))}
        />
      </Switches>
    </PlatformSection>
  );
}

type Asking = Readonly<{ what: "connect" | "disconnect" | "pages"; platform: Platform }>;

function Accounts({ orgId, instagram, facebook, back, onForgetBack }: Readonly<{
  orgId: Id<"organizations">;
  instagram: InstagramStatus;
  facebook: FacebookStatus;
  back: Back | null;
  onForgetBack: () => void;
}>) {
  const { t } = useLanguage();
  const server = useSocialServer(orgId);
  const accounts = { instagram: instagramAccount(instagram), facebook: facebookAccount(facebook) };
  const smart = useSmartReplies(smartReplies(instagram, facebook), server);
  const ready = {
    instagram: useReadyReplies(accounts.instagram, server),
    facebook: useReadyReplies(accounts.facebook, server),
  };
  const [asking, setAsking] = useState<Asking | null>(null);
  const close = () => setAsking(null);
  const all = [accounts.instagram, accounts.facebook];
  const connected = all.filter((account) => account.connected);
  const nothing = connected.length === 0 && accounts.facebook.pages.length === 0;
  const unsaved = smart.draft.hasChanges || ready.instagram.draft.hasChanges || ready.facebook.draft.hasChanges;

  return (
    <div className="space-y-9">
      {back && <BackNote back={back} account={accounts[back.platform]} />}
      {nothing && (
        <StatusPanel id="social-none" sentence={t("SetSocNoneHead")}>
          <p>{t("SetSocNoneNote")}</p>
        </StatusPanel>
      )}
      {all.map((account) => (
        <AccountSection
          key={account.platform}
          account={account}
          server={server}
          smart={smart}
          ready={ready[account.platform]}
          onAsk={(what) => setAsking({ what, platform: account.platform })}
        />
      ))}
      {connected.length > 0 && <AutoPosts on={instagram.socialAutoPostEnabled} server={server} />}
      <ShareLeads orgId={orgId} />
      {connected.length > 0 && <Replies orgId={orgId} smart={smart} ready={connected.map(({ platform }) => ready[platform])} />}
      {asking?.what === "connect" && <ConnectDialog platform={asking.platform} unsaved={unsaved} server={server} onClose={close} />}
      {asking?.what === "disconnect" && (
        <DisconnectDialog
          platform={asking.platform}
          stopsPosts={asking.platform === "instagram" && instagram.socialAutoPostEnabled}
          server={server}
          onDone={onForgetBack}
          onClose={close}
        />
      )}
      {asking?.what === "pages" && <PagesDialog pages={accounts.facebook.pages} server={server} onClose={close} />}
    </div>
  );
}

/** Asked only inside the plan: outside it the server refuses both. */
function AccountsRead(props: Readonly<{ orgId: Id<"organizations">; back: Back | null; onForgetBack: () => void }>) {
  const instagram = useQuery(api.socialIntegrations.getConnectionStatus, { orgId: props.orgId });
  const facebook = useQuery(api.facebookIntegrations.getConnectionStatus, { orgId: props.orgId });
  if (!instagram || !facebook) return <Loading />;
  return <Accounts {...props} instagram={instagram} facebook={facebook} />;
}

function Content({ orgId, back, onForgetBack }: Readonly<{ orgId: Id<"organizations">; back: Back | null; onForgetBack: () => void }>) {
  const subscription = useQuery(api.subscriptions.getMySubscription, { orgId });
  if (!subscription) return <Loading />;
  if (subscription.planDetails.gates.socialInbox) return <AccountsRead orgId={orgId} back={back} onForgetBack={onForgetBack} />;
  return (
    <>
      <NotInPlan orgId={orgId} plan={subscription.planDetails.id} />
      <ShareLeads orgId={orgId} />
    </>
  );
}

/** What Instagram and Facebook do for the showroom: messages, leads, replies and posts. For the owner only. */
export function SocialPage() {
  const { t } = useLanguage();
  const { activeOrgId } = useOrg();
  const router = useRouter();
  const path = usePathname();
  const address = useSearchParams();
  // Kept here, and taken out of the address: a reload, or a link somebody saves, is not a new result.
  const [back, setBack] = useState(() => backFrom(address));
  const isBack = address.has("connected");
  useEffect(() => {
    if (isBack) router.replace(path);
  }, [isBack, path, router]);
  return (
    <SettingsFrame title={t("DoorIntegrations")} failed={t("SetSocFailed")}>
      <PageHead title={t("DoorIntegrations")} note={t("SetSocNote")} />
      {activeOrgId ? <Content orgId={activeOrgId} back={back} onForgetBack={() => setBack(null)} /> : <Loading />}
    </SettingsFrame>
  );
}
