"use client";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { monthName, type Wording } from "@/components/dashboard/showroom/wording";
import { ClosedRow } from "@/components/page-kit/ClosedRow";
import { LoadBoundary } from "@/components/page-kit/LoadBoundary";
import type { Id } from "@/convex/_generated/dataModel";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { figures, wholeDay } from "../journal/bits";
import { minorMoney } from "../page/minorMoney";
import { Fact, facts, MinorAmount } from "../page/MoneyLine";
import { AssetHistory } from "./AssetHistory";
import { bookOf, costOf, leftTheBooks, monthsOf, type Asset } from "./assetView";
import { ChangeAsset } from "./ChangeAssetWindows";

/** "2026-11", as the server keeps the last month that it wrote off. */
function monthOf(locale: Wording["locale"], yearMonth: string): string {
  const [year, month] = yearMonth.split("-");
  return `${monthName(locale, Number(year), Number(month))} ${year}`;
}

/** What is left of an item's life, with a bar, or the words for why there is nothing left to count. */
function Life({ asset }: Readonly<{ asset: Asset }>) {
  const { t } = useLanguage();
  if (leftTheBooks(asset)) return null;
  if (!bookOf(asset)) return <span className="text-muted-foreground">{t(asset.costMinor === undefined ? "OwnNoValue" : "OwnValueUnknown")}</span>;
  if (asset.status === "IMPAIRED") return <span className="text-(--show-accent-text)">{t("OwnLowered")}</span>;
  const months = monthsOf(asset);
  if (!months) return null;
  if (months.left === 0) return <span className="text-muted-foreground">{t("OwnAtEnd")}</span>;
  return (
    <span className="block">
      {interpolate(t("OwnMonthsLeft"), months)}
      <span aria-hidden className="mt-1.5 block h-2 overflow-hidden rounded-full bg-(--show-idle)">
        <span className="block h-full rounded-full bg-[#2c664c] dark:bg-[#93d3b2]" style={{ width: `${(100 * months.left) / months.life}%` }} />
      </span>
    </span>
  );
}

function Line({ asset }: Readonly<{ asset: Asset }>) {
  const { t, locale } = useLanguage();
  const said = { t, locale };
  const book = leftTheBooks(asset) ? null : bookOf(asset);
  const cost = leftTheBooks(asset) ? null : costOf(asset);
  const day = leftTheBooks(asset) && asset.disposedAt !== undefined
    ? interpolate(t("OwnLeft"), { day: wholeDay(locale, asset.disposedAt) })
    : interpolate(t("OwnBought"), { day: wholeDay(locale, asset.purchaseDate) });
  return (
    <span className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-5 gap-y-2 [overflow-wrap:anywhere] @min-[760px]:grid-cols-[minmax(0,1fr)_17rem_11rem]">
      <span className="min-w-0">
        <bdi className="block text-[1.0625rem] font-extrabold">{asset.name}</bdi>
        <span className="block text-[0.9375rem] text-muted-foreground">{day}</span>
      </span>
      <span className="order-last col-span-2 text-[0.9375rem] font-semibold empty:hidden @min-[760px]:order-none @min-[760px]:col-span-1 @min-[760px]:empty:block">
        <Life asset={asset} />
      </span>
      <span className="text-end">
        {book && <span className="block text-[1.0625rem] font-extrabold"><MinorAmount amount={book.worth} said={said} /></span>}
        {" "}
        {cost && (
          <span className="block text-[0.9375rem] text-muted-foreground">
            {interpolate(t(book ? "OwnOfCost" : "OwnCost"), { cost: minorMoney(said, cost) })}
          </span>
        )}
      </span>
    </span>
  );
}

/** The figures of an item with a cost in the books. Its value stands there only if what came off was recorded. */
function Figures({ asset }: Readonly<{ asset: Asset }>) {
  const { t, locale } = useLanguage();
  const said = { t, locale };
  const cost = costOf(asset);
  if (!cost) return null;
  const { currency } = cost;
  const book = bookOf(asset);
  const gone = leftTheBooks(asset);
  return (
    <>
      <Fact name={t("OwnPrice")}><MinorAmount amount={cost} said={said} /></Fact>
      <Fact name={t("OwnComeOff")}>{book ? <MinorAmount amount={book.gone} said={said} /> : t("OwnNotRecorded")}</Fact>
      {book && <Fact name={t(gone ? "OwnWorthThen" : "OwnWorthNow")}><MinorAmount amount={book.worth} said={said} /></Fact>}
      {asset.salvageValueMinor !== undefined && (
        <Fact name={t("OwnWorthAtEnd")}><MinorAmount amount={{ minor: asset.salvageValueMinor, currency }} said={said} /></Fact>
      )}
      {asset.usefulLifeMonths !== undefined && <Fact name={t("OwnLife")}>{asset.usefulLifeMonths}</Fact>}
      {asset.lastDepreciatedYearMonth && <Fact name={t("OwnLastMonth")}>{monthOf(locale, asset.lastDepreciatedYearMonth)}</Fact>}
      {gone && (
        <>
          <Fact name={t("OwnLeftOn")}>{asset.disposedAt === undefined ? t("OwnNotRecorded") : wholeDay(locale, asset.disposedAt)}</Fact>
          <Fact name={t("OwnReceived")}><Received minor={asset.disposalProceedsMinor} currency={currency} /></Fact>
        </>
      )}
    </>
  );
}

function Received({ minor, currency }: Readonly<{ minor: number | undefined; currency: string }>) {
  const { t, locale } = useLanguage();
  if (minor === undefined) return t("OwnNotRecorded");
  if (minor === 0) return t("OwnNothingReceived");
  return <MinorAmount amount={{ minor, currency }} said={{ t, locale }} />;
}

/** The price of an old record, as it was typed. Its currency was never kept, so none is written beside it. */
function OldPrice({ asset }: Readonly<{ asset: Asset }>) {
  const { t, locale } = useLanguage();
  if (asset.costMinor !== undefined) return null;
  return (
    <Fact name={t("OwnPrice")}>
      {asset.purchaseValue === undefined
        ? t("OwnNotRecorded")
        : <bdi dir="ltr">{new Intl.NumberFormat(figures(locale), { maximumFractionDigits: 3 }).format(asset.purchaseValue)}</bdi>}
    </Fact>
  );
}

function whyNoValue(asset: Asset) {
  if (asset.costMinor === undefined) return "OwnOldRecord";
  if (!costOf(asset)) return "OwnNoCurrency";
  return bookOf(asset) ? null : "OwnNoDrop";
}

/** One item: its name, what is left of its life and its value, and the rest once opened. */
export function AssetRow({ orgId, asset, mayChange }: Readonly<{ orgId: Id<"organizations">; asset: Asset; mayChange: boolean }>) {
  const { t, locale } = useLanguage();
  const why = whyNoValue(asset);
  return (
    <div data-asset-id={asset._id}>
      {/* One at a time: each open row keeps reading its history. */}
      <ClosedRow group="assets" line={<Line asset={asset} />}>
        {why && <p>{t(why)}</p>}
        {/* An item has up to ten facts, so a phone shows them two by two. */}
        <dl className={cn(facts, "gap-x-4 @min-[340px]:grid-cols-2 @min-[480px]:gap-x-8")}>
          <Fact name={t("OwnBoughtOn")}>{wholeDay(locale, asset.purchaseDate)}</Fact>
          <OldPrice asset={asset} />
          <Figures asset={asset} />
          {asset.notes && <Fact name={t("OwnNotes")}><bdi>{asset.notes}</bdi></Fact>}
        </dl>
        {mayChange && <ChangeAsset orgId={orgId} asset={asset} />}
        <h3 className="pt-2 font-extrabold">{t("OwnHistory")}</h3>
        <LoadBoundary failed={t("OwnHistoryUnread")}>
          <AssetHistory orgId={orgId} assetId={asset._id} />
        </LoadBoundary>
      </ClosedRow>
    </div>
  );
}
