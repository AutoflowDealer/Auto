"use client";
import { usePaginatedQuery } from "convex/react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import { ClosedRows } from "@/components/page-kit/ClosedRow";
import { LoadBoundary } from "@/components/page-kit/LoadBoundary";
import { PageFrame, PageHead } from "@/components/page-kit/PageFrame";
import { StatusPanel } from "@/components/page-kit/StatusPanel";
import { outlineButton, panel } from "@/components/page-kit/styles";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { usePermissions } from "@/hooks/use-permissions";
import { interpolate } from "@/lib/i18n/interpolate";
import { isPilotSwitchOn } from "@/lib/pilotCapabilityManifest";
import { cn } from "@/lib/utils";
import { NothingHere } from "../journal/ByDay";
import { Reading } from "../journal/Reading";
import { listed, minorMoney } from "../page/minorMoney";
import { BackToAccounting } from "../page/parts";
import { AddAsset } from "./AddAssetWindow";
import { AssetRow } from "./AssetRow";
import { leftTheBooks, worthOf, type Asset } from "./assetView";

const PAGE = 100;

/** The things we own and use: what they are worth in the books, one row for each, and what happened to it. */
export function AssetsPage() {
  const { activeOrgId } = useOrg();
  return activeOrgId ? <Assets key={activeOrgId} orgId={activeOrgId} /> : null;
}

function Assets({ orgId }: Readonly<{ orgId: Id<"organizations"> }>) {
  const { t, locale } = useLanguage();
  const { isLoading, canManageFinance } = usePermissions();
  // SCRUM-810 / SCRUM-560: the server refuses to add, lower and take off an item while this is off for the pilot, so none
  // is offered. The items and their history are reads.
  const lifecycleOff = isPilotSwitchOn("FIXED_ASSET_LIFECYCLE_PILOT_DISABLED");
  const mayChange = !lifecycleOff && !isLoading && canManageFinance;
  return (
    <PageFrame className="space-y-5">
      <BackToAccounting orgId={orgId} said={{ t, locale }} />
      <PageHead title={t("Books_assets")} note={t("Books_assets_hint")} action={mayChange && <AddAsset orgId={orgId} />} />
      <div data-accounting-page="assets" className="space-y-5">
        <LoadBoundary failed={t("OwnUnread")}>
          <Items orgId={orgId} mayChange={mayChange} />
        </LoadBoundary>
        {lifecycleOff && <p data-testid="assets-off" className={cn(panel, "px-5 py-4")}>{t("OwnOff")}</p>}
      </div>
    </PageFrame>
  );
}

function Items({ orgId, mayChange }: Readonly<{ orgId: Id<"organizations">; mayChange: boolean }>) {
  const { t } = useLanguage();
  const { results, status, loadMore } = usePaginatedQuery(api.fixedAssets.list, { orgId }, { initialNumItems: PAGE });
  if (status === "LoadingFirstPage") return <Reading label={t("Loading")} />;
  const whole = status === "Exhausted";
  if (whole && results.length === 0) return <NothingHere title={t("OwnNone")}>{t("OwnNoneHint")}</NothingHere>;
  const rows = (assets: readonly Asset[]) =>
    assets.map((asset) => <AssetRow key={asset._id} orgId={orgId} asset={asset} mayChange={mayChange} />);
  const ours = results.filter((asset) => !leftTheBooks(asset));
  const gone = results.filter(leftTheBooks);
  return (
    <>
      <Worth assets={results} whole={whole} />
      {ours.length > 0 && <ClosedRows>{rows(ours)}</ClosedRows>}
      {gone.length > 0 && (
        <section aria-labelledby="gone-title" data-testid="gone-assets">
          <h2 id="gone-title" className="mb-1.5 px-1 font-bold text-muted-foreground">{t("OwnGone")}</h2>
          <ClosedRows>{rows(gone)}</ClosedRows>
        </section>
      )}
      {!whole && (
        <button type="button" disabled={status !== "CanLoadMore"} onClick={() => loadMore(PAGE)} className={cn(outlineButton, "disabled:opacity-60")}>
          {t(status === "LoadingMore" ? "JourLoadingMore" : "JourMore")}
        </button>
      )}
    </>
  );
}

/** What it is all worth, in one sentence. A sum is given only over the whole list, and never over two currencies. */
function Worth({ assets, whole }: Readonly<{ assets: readonly Asset[]; whole: boolean }>) {
  const { t, locale } = useLanguage();
  if (!whole) {
    return <StatusPanel id="assets-worth" sentence={t("OwnTotalLater")}><p>{t("OwnTotalLaterHow")}</p></StatusPanel>;
  }
  const said = { t, locale };
  // The list keeps the page's direction. On its own it would take that of its first letter, which can be a currency code.
  const inOrder = (list: string) => `${locale === "ar" ? "\u2067" : "\u2066"}${list}\u2069`;
  const { books, ours, noValue, unknown } = worthOf(assets);
  const leftOut = (
    <>
      {noValue > 0 && <p className="text-muted-foreground">{interpolate(t("OwnLeftOut"), { n: noValue })}</p>}
      {unknown > 0 && <p className="text-muted-foreground">{interpolate(t("OwnLeftOutUnknown"), { n: unknown })}</p>}
    </>
  );
  if (ours === 0) return <StatusPanel id="assets-worth" sentence={t("OwnAllGone")}>{null}</StatusPanel>;
  if (books.length === 0) {
    return (
      <StatusPanel id="assets-worth" sentence={t(unknown > 0 ? "OwnNoneKnown" : "OwnNoneValued")}>
        <div className="space-y-1">{leftOut}</div>
      </StatusPanel>
    );
  }
  return (
    <StatusPanel
      id="assets-worth"
      sentence={t(noValue > 0 || unknown > 0 ? "OwnWorthKnown" : "OwnWorth")}
      values={{ amount: inOrder(listed(locale, books.map(({ worth }) => minorMoney(said, worth)))) }}
    >
      <div className="space-y-1">
        {books.map(({ cost, gone }) => (
          <p key={cost.currency}>
            {interpolate(t(gone.minor === 0 ? "OwnCostNothingGone" : "OwnCostAndGone"), {
              cost: minorMoney(said, cost),
              gone: minorMoney(said, gone),
            })}
          </p>
        ))}
        {leftOut}
      </div>
    </StatusPanel>
  );
}
