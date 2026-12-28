"use client";
import { useState } from "react";
import Link from "next/link";
import { dataOf } from "@/components/leads/useLeadReads";
import { PageFrame, PageHead } from "@/components/page-kit/PageFrame";
import { outlineButton } from "@/components/page-kit/styles";
import { useNow } from "@/components/page-kit/When";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import type { Id } from "@/convex/_generated/dataModel";
import { usePermissions } from "@/hooks/use-permissions";
import { PERMISSIONS as P } from "@/lib/permissions";
import { MarketList } from "./MarketList";
import type { Ask } from "./MarketRow";
import { LIST_LIMIT, marketRows, type MarketRow } from "./marketRows";
import { stopOf } from "./marketStop";
import { MarketBones, MarketEmpty, MarketNotice, MarketTop } from "./MarketTop";
import { OfferDialog } from "./OfferDialog";
import { ReplyDialog } from "./ReplyDialog";
import { MARKET_CURRENCY } from "./replyForm";
import { useMarketReads } from "./useMarketReads";

/** Buyers' requests and trade-ins that reached this dealership, and how to answer them. */
export function MarketRequests() {
  const { t } = useLanguage();
  const { activeOrgId } = useOrg();
  const { isLoading } = usePermissions();
  return (
    <PageFrame className="space-y-7">
      <PageHead title={t("SoukTitle")} note={t("SoukNote")} />
      {activeOrgId && !isLoading ? <MarketDesk key={activeOrgId} orgId={activeOrgId} /> : <MarketBones />}
    </PageFrame>
  );
}

function MarketDesk({ orgId }: Readonly<{ orgId: Id<"organizations"> }>) {
  const { t, locale } = useLanguage();
  const { hasPermission, isOwner } = usePermissions();
  const now = useNow();
  const reads = useMarketReads(orgId, { seesProfile: hasPermission(P.MARKETPLACE_SETTINGS) });
  const [asked, setAsked] = useState<{ row: MarketRow; ask: Ask } | null>(null);
  // The page waits for both lists once. After that, reading one of them again leaves the other in view.
  const [settled, setSettled] = useState(false);
  const { requests, tradeIns } = reads;
  if (!settled && requests.state !== "loading" && tradeIns.state !== "loading") setSettled(true);

  const buyers = dataOf(requests);
  const trades = dataOf(tradeIns);
  const rows = marketRows(buyers ?? [], trades ?? []);
  const cut = [buyers, trades].some((list) => list && list.length >= LIST_LIMIT);
  // Without both lists to their end, no number is the number and nobody can be called the last one.
  const whole = Boolean(buyers && trades) && !cut;
  // A profile that was read and is not there means "not listed"; one nobody read means nothing.
  const stopped = reads.profile.state === "ready" ? stopOf(reads.profile.data, now) : null;
  // Clocks can disagree at renewal. Showing the controls does not send a reply.
  const [showReplies, setShowReplies] = useState(false);
  const showOptions = () => setShowReplies(true);
  const repliesPaused = !showReplies && (stopped === "founding" || stopped === "quota");
  const seesCars = hasPermission(P.VIEW_VEHICLES);
  const currency = dataOf(reads.settings)?.currency;
  const otherCurrency = currency && currency !== MARKET_CURRENCY ? currency : null;
  const said = { t, locale, now };
  const onAsk = (row: MarketRow, ask: Ask) => setAsked({ row, ask });
  const close = () => setAsked(null);
  const live = rows.find(({ key }) => key === asked?.row.key) ?? null;
  // The settings pages open for the owner alone.
  const settings = (page: string) => (isOwner ? `/${orgId}/settings/${page}` : null);

  function failure() {
    const failed = [requests, tradeIns].find((read) => read.state === "failed");
    const missingBuyers = trades ? "SoukFailBuyers" : "SoukFailAll";
    const text = buyers ? "SoukFailTrades" : missingBuyers;
    return (
      <MarketNotice text={t(text)}>
        {failed?.state === "failed" ? (
          <button type="button" onClick={failed.retry} className={outlineButton}>{t("WorkRetry")}</button>
        ) : (
          <output>{t("WorkLooking")}</output>
        )}
      </MarketNotice>
    );
  }
  function body() {
    if (!settled || (requests.state === "loading" && tradeIns.state === "loading")) return <MarketBones />;
    if (!buyers && !trades) return failure();
    const billing = settings("billing");
    const market = settings("marketplace");
    return (
      <>
        {!(buyers && trades) && failure()}
        {stopped && (
          <MarketNotice text={t(`SoukStop_${stopped}`)}>
            {repliesPaused && rows.some(row => row.kind === "buyer" && row.place === "waiting") && (
              <button type="button" className={outlineButton} onClick={showOptions}>{t("SoukShowReplies")}</button>
            )}
            {stopped === "off"
              ? market && <Link href={market} className={outlineButton}>{t("SoukSettings")}</Link>
              : billing && <Link href={billing} className={outlineButton}>{t("SoukBilling")}</Link>}
          </MarketNotice>
        )}
        {whole && rows.length === 0 ? (
          <MarketEmpty settingsHref={stopped === "off" ? null : market} />
        ) : (
          <MarketTop repliesPaused={repliesPaused} waiting={rows.filter(({ place }) => place === "waiting")} whole={whole} said={said} onAsk={onAsk} />
        )}
        {!seesCars && rows.length > 0 && <p className="text-muted-foreground">{t("SoukNoCars")}</p>}
        {cut && <p className="font-bold">{t("SoukNewestOnly")}</p>}
        {rows.length > 0 && (
          <>
            <MarketList rows={rows} whole={whole} page={{ said, repliesPaused, leadsHref: hasPermission(P.VIEW_LEADS) ? `/${orgId}/leads` : null, onAsk }} />
            <p className="text-muted-foreground">{t("SoukFooter")}</p>
          </>
        )}
      </>
    );
  }

  return (
    <>
      {body()}
      {/* Outside the lists: reading one of them again must not close a dialog with something written in it. */}
      {asked?.row.kind === "buyer" && (
        <ReplyDialog
          orgId={orgId}
          opened={asked.row}
          live={live}
          startAs={asked.ask === "pass" ? "NOT_AVAILABLE" : undefined}
          seesCars={seesCars}
          otherCurrency={otherCurrency}
          paused={repliesPaused ? stopped : null}
          showOptions={showOptions}
          onClose={close}
        />
      )}
      {asked?.row.kind === "trade" && (
        <OfferDialog orgId={orgId} opened={asked.row} live={live} otherCurrency={otherCurrency} onClose={close} />
      )}
    </>
  );
}
