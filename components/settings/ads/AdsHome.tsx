"use client";
import { useState } from "react";
import { useQuery } from "convex/react";
import { CarShape } from "@/components/page-kit/CarShape";
import { PageHead } from "@/components/page-kit/PageFrame";
import { StatusPanel } from "@/components/page-kit/StatusPanel";
import { mainButton, outlineButton } from "@/components/page-kit/styles";
import { useNow } from "@/components/page-kit/When";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { SectionHead } from "@/components/settings/SectionHead";
import { EmptyList, ListBones } from "@/components/settings/SettingsList";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { AccountRow, Status, type StatusTone } from "./AccountRow";
import { useAdsWords } from "./adsWords";
import { AdsReadFailure, AdsUnavailable } from "./AdsUnavailable";
import { DisconnectDialog } from "./DisconnectDialog";
import { useConnection, type Connection } from "./useConnection";

type Steps = Readonly<{ onConnect: () => void; onPick: () => void }>;

/** The ads page itself. Hiding it from someone who is not the owner is only a courtesy: the server refuses them. */
export function AdsHome({ orgId, ...steps }: Readonly<{ orgId: Id<"organizations"> }> & Steps) {
  const { t } = useLanguage();
  const member = useQuery(api.memberships.getMyMembership, { orgId });
  return (
    <>
      <PageHead title={t("SetAdsTitle")} note={member?.isSystemOwnerRole && t("SetAdsNote")} />
      {member === undefined && <ListBones />}
      {member !== undefined && !member?.isSystemOwnerRole && (
        <StatusPanel id="ads-not-yours" turn={t("SetAdsNotYours")} sentence={t("SetAdsOwnerOnly")}>
          <p>{t("SetAdsOwnerOnlyNote")}</p>
        </StatusPanel>
      )}
      {member?.isSystemOwnerRole && <OwnerView orgId={orgId} {...steps} />}
    </>
  );
}

function OwnerView({ orgId, onConnect, onPick }: Readonly<{ orgId: Id<"organizations"> }> & Steps) {
  const { t } = useLanguage();
  const { connection, retry } = useConnection(orgId);
  if (retry) return <AdsReadFailure label={t("SetAdsFailed")} retry={retry} />;
  if (connection === undefined) return <ListBones />;
  if (connection === "unavailable") {
    return <AdsUnavailable orgId={orgId} />;
  }
  return (
    <>
      {connection.status === "disconnected" ? (
        <EmptyList
          picture={<CarShape shape="box" tone="outline" className="w-[120px]" />}
          title={t("SetAdsOffTitle")}
          note={t("SetAdsOffNote")}
        >
          <button type="button" onClick={onConnect} className={mainButton}>
            {t("SetAdsConnect")}
          </button>
        </EmptyList>
      ) : (
        <Connected key={connection.generation} orgId={orgId} connection={connection} onConnect={onConnect} onPick={onPick} />
      )}
    </>
  );
}

function Connected({ orgId, connection, onConnect, onPick }: Readonly<{ orgId: Id<"organizations">; connection: Connection }> & Steps) {
  // A confirmation belongs only to this uninterrupted view of this connection.
  const [asking, setAsking] = useState(false);
  const { t } = useLanguage();
  const words = useAdsWords();
  const now = useNow();
  const { status, reasonCode } = connection;
  const accounts = connection.accounts.filter((account) => account.reasonCode !== "deselected");
  const checked = words.day(connection.lastCheckedAt, now);
  const healthy = status === "healthy";
  // Two checks stop on our side. A saved token we can no longer open is replaced by pasting one; while our
  // server is not set up it refuses every token.
  const unopened = status === "failed" && reasonCode === "decrypt_failed";
  const notSetUp = status === "failed" && reasonCode === "not_configured";
  const ours = unopened || notSetUp;
  const oursNote = unopened ? "SetAdsUnopenedNote" : "SetAdsOursNote";
  const nonePicked = healthy && accounts.length === 0;
  const noneSeen = nonePicked && connection.pendingAccounts.length === 0;
  const token: Record<string, { tone: StatusTone; text: string }> = {
    healthy: { tone: "good", text: interpolate(t("SetAdsWorks"), { day: checked }) },
    lost: { tone: "bad", text: t("SetAdsDead") },
    failed: { tone: "unknown", text: t("SetAdsTokenUnchecked") },
  };
  const connectAgain = (
    <button type="button" onClick={onConnect} className={bigButton}>
      {t("SetAdsAgain")}
    </button>
  );
  return (
    <>
      {noneSeen && (
        <StatusPanel id="ads-none-seen" turn={t("SetAdsNeeded")} sentence={t("SetAdsNoneSeen")}>
          <p>{t("SetAdsNoneSeenNote")}</p>
          {connectAgain}
        </StatusPanel>
      )}
      {nonePicked && !noneSeen && (
        <StatusPanel id="ads-pick-first" turn={t("SetAdsNeeded")} sentence={t("SetAdsPickFirst")}>
          <p>{t("SetAdsPickFirstNote")}</p>
          <button type="button" onClick={onPick} className={bigButton}>
            {t("SetAdsPick")}
          </button>
        </StatusPanel>
      )}
      {status === "lost" && (
        <StatusPanel id="ads-lost" turn={t("SetAdsNeeded")} sentence={t("SetAdsLost")} values={{ day: checked }}>
          <p>{t("SetAdsLostNote")}</p>
          {connectAgain}
        </StatusPanel>
      )}
      {status === "failed" && (
        <StatusPanel
          id="ads-failed"
          turn={ours ? t("SetAdsOurs") : t("SetAdsNeeded")}
          sentence={t("SetAdsCheckFailed")}
          values={{ day: checked }}
        >
          <p>{t(ours ? oursNote : "SetAdsCheckFailedNote")}</p>
          {!notSetUp && connectAgain}
        </StatusPanel>
      )}
      {accounts.length > 0 && (
        <section aria-labelledby="ads-accounts">
          <SectionHead
            id="ads-accounts"
            title={t("SetAdsAccounts")}
            action={
              healthy && (
                <button type="button" onClick={onPick} className={outlineButton}>
                  {t("SetAdsChange")}
                </button>
              )
            }
          />
          <ul className="border-t">
            {accounts.map((account) => (
              <AccountRow key={account.accountId} account={account} all={accounts} connection={status} now={now} />
            ))}
          </ul>
          {!healthy && <p className="mt-3 text-muted-foreground">{t("SetAdsChangeLater")}</p>}
        </section>
      )}
      <section aria-labelledby="ads-connection">
        <SectionHead id="ads-connection" title={t("SetAdsConnection")} />
        <div className="grid items-center gap-x-5 gap-y-3 border-y py-4 @min-[640px]:grid-cols-[minmax(0,1fr)_auto]">
          <div>
            <p className="text-[1.0625rem] font-bold">{t("SetAdsToken")}</p>
            <Status {...token[status]} />
          </div>
          <div className="flex flex-wrap gap-2.5">
            {/* In every other state the panel above asks for the token, or no token would be accepted. */}
            {healthy && !noneSeen && (
              <button type="button" onClick={onConnect} className={rowButton}>
                {t("SetAdsReplace")}
              </button>
            )}
            <button type="button" onClick={() => setAsking(true)} className={cn(rowButton, "text-(--show-accent-text)")}>
              {t("SetAdsDisconnect")}
            </button>
          </div>
        </div>
      </section>
      {asking && <DisconnectDialog orgId={orgId} onClose={() => setAsking(false)} />}
    </>
  );
}

const bigButton = cn(mainButton, "mt-5 min-h-[54px] w-full px-7 text-lg @min-[640px]:w-auto");
const rowButton = cn(outlineButton, "flex-auto px-3 @min-[640px]:flex-none @min-[640px]:px-5");
