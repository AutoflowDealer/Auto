"use client";
import Link from "next/link";
import { counted } from "@/components/dashboard/showroom/wording";
import { CarShape, type CarTone } from "@/components/page-kit/CarShape";
import { StatusPanel, withValues } from "@/components/page-kit/StatusPanel";
import { mainButton, outlineButton, panel, skeletonBar } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { RowMark, type Ask, type OrdersPage } from "./OrderRowItem";
import { isFromBefore, openedAtOf, paidThisMonth, type Account, type AccountRow, type Row } from "./orderRows";
import type { Next } from "./orderTop";
import { customerOf, daysSince, daysText, minorText, supplierOf, supplierText, type Said } from "./orderWords";

/** Cars drawn in one part of the road. The lists below have every one. */
const DRAWN = 3;

type Told = Readonly<{
  /** What the texts name. Stored names go in after the text is read for its marks. */
  values: Record<string, string>;
  /** The key of the line over the sentence. */
  turn: string;
  sentence: string;
  calm?: boolean;
  since?: string;
  /** The main button, for someone who may do it. */
  button?: { text: string; ask: Ask };
  /** The key of the line that says who does it, for everyone else. */
  who?: string;
}>;

/** The sentences for a balance from before the system leave the car out. */
const accountValues = (account: Account, said: Said) => ({
  supplier: supplierText(account, said),
  amount: minorText(said, account.settlementAmountMinor, account.currency),
  car: account.vehicleDesc,
});

function payTold({ row, count, longest }: Extract<Next, { kind: "pay" }>, { said, canPay }: OrdersPage): Told {
  const { account } = row;
  const openedAt = openedAtOf(account);
  const many = counted(said, longest ? "OrdHeadPay" : "OrdHeadPayFirst", count);
  return {
    values: accountValues(account, said),
    turn: canPay ? "OrdTurnPay" : "OrdTurnPayOther",
    sentence: count === 1 && isFromBefore(account) ? said.t("OrdHeadPayOld") : many,
    since: openedAt === null ? undefined : interpolate(said.t("OrdPaySince"), { time: daysText(said, daysSince(said, openedAt)) }),
    button: canPay ? { text: "OrdPayName", ask: { kind: "pay", key: row.key } } : undefined,
    who: canPay ? undefined : "OrdPayOther",
  };
}

function comingTold({ row, count, forCustomer }: Extract<Next, { kind: "coming" }>, { said, canArrive }: OrdersPage): Told {
  const { order } = row;
  return {
    values: { supplier: supplierText(order, said), car: order.vehicleDesc, customer: customerOf(order) ?? "" },
    turn: supplierOf(order) ? "OrdTurnAsk" : "OrdTurnAskNoName",
    sentence: counted(said, forCustomer ? "OrdHeadCustomer" : "OrdHeadComing", count),
    since: interpolate(said.t("OrdSince"), { time: daysText(said, order.daysWaiting) }),
    button: canArrive ? { text: "OrdArriveNow", ask: { kind: "arrive", key: row.key } } : undefined,
    who: canArrive ? undefined : "OrdArriveOther",
  };
}

function openTold({ row: { account } }: Extract<Next, { kind: "open" }>, { said }: OrdersPage): Told {
  const sentence = account.status === "DISPUTED" ? "OrdHeadDispute" : "OrdHeadPart";
  return {
    values: accountValues(account, said),
    turn: "OrdTurnOpen",
    sentence: said.t(isFromBefore(account) ? `${sentence}Old` : sentence),
  };
}

function costTold({ cost }: Extract<Next, { kind: "cost" }>, { said, canPay }: OrdersPage): Told {
  return {
    values: { supplier: supplierText(cost, said), amount: minorText(said, cost.remainingMinor, cost.currency) },
    turn: canPay ? "OrdTurnCost" : "OrdTurnCostOther",
    sentence: said.t("OrdHeadCost"),
    button: canPay ? { text: "OrdCollectName", ask: { kind: "collect", key: cost._id } } : undefined,
    who: canPay ? undefined : "OrdCostOther",
  };
}

function toldOf(next: Next, page: OrdersPage): Told {
  const { t } = page.said;
  switch (next.kind) {
    case "pay":
      return payTold(next, page);
    case "coming":
      return comingTold(next, page);
    case "open":
      return openTold(next, page);
    case "cost":
      return costTold(next, page);
    case "calm":
      return { values: {}, turn: "OrdTurnCalm", sentence: t("OrdHeadCalm"), calm: true };
    case "wait":
      return { values: {}, turn: "OrdTurnWait", sentence: t("OrdHeadWait") };
    default:
      return { values: {}, turn: "OrdTurnUnsure", sentence: t("OrdHeadUnsure") };
  }
}

type WasRead = Readonly<{ orders: boolean; accounts: boolean }>;

/** Whose turn it is, over which car, one main button, and on a wide screen where every car stands. */
export function OrdersTop({ next, rows, read, page }: Readonly<{
  next: Next;
  rows: readonly Row[];
  /** Which of the two lists were read. A part of the road that was not says so. */
  read: WasRead;
  page: OrdersPage;
}>) {
  const { said, supplierHref, onAsk } = page;
  const { t } = said;
  const { values, turn, sentence, calm, since, button, who } = toldOf(next, page);
  const accountHref = next.kind === "pay" || next.kind === "open" ? supplierHref(next.row.account.supplierId) : null;
  const hasButtons = Boolean(button || accountHref);
  return (
    <StatusPanel id="orders-now" calm={calm} turn={withValues(t(turn), values)} sentence={sentence} values={values}>
      {since && <p className="-mt-2 mb-4 text-muted-foreground">{since}</p>}
      {hasButtons && (
        <div className="flex flex-wrap gap-2.5">
          {button && (
            <button type="button" aria-haspopup="dialog" onClick={() => onAsk(button.ask)} className={mainButton}>
              <span>{withValues(t(button.text), values)}</span>
            </button>
          )}
          {accountHref && <Link href={accountHref} className={outlineButton}>{t("OrdSupplierAccount")}</Link>}
        </div>
      )}
      {who && <p className={cn("text-muted-foreground", hasButtons && "mt-3")}>{t(who)}</p>}
      {rows.length > 0 && <Road rows={rows} read={read} said={said} />}
    </StatusPanel>
  );
}

type Stop = Readonly<{
  name: "coming" | "here" | "open" | "paid";
  /** The colour of its line, which its name repeats in words. */
  line: string;
  tone: CarTone;
  rows: readonly Row[];
  known: boolean;
}>;

function Road({ rows, read, said }: Readonly<{ rows: readonly Row[]; read: WasRead; said: Said }>) {
  const { t, now, timeZone } = said;
  const at = (place: Row["place"]) => rows.filter((row) => row.place === place);
  const paid = rows.filter((row): row is AccountRow => row.kind === "account" && paidThisMonth(row.account, now, timeZone));
  const stops: Stop[] = [
    { name: "coming", line: "border-(--show-past-strong)", tone: "past", rows: at("coming"), known: read.orders },
    { name: "here", line: "border-(--show-accent)", tone: "sold", rows: at("here"), known: read.orders },
    { name: "open", line: "border-[#d79a3a]", tone: "waiting", rows: at("open"), known: read.accounts },
    { name: "paid", line: "border-[#4f9674]", tone: "pastStrong", rows: paid, known: read.accounts },
  ];
  return (
    <section aria-label={t("OrdRoad")} className="mt-7 hidden gap-5 [--car-surface:var(--show-panel)] @min-[760px]:grid @min-[760px]:grid-cols-4">
      {stops.map((stop) => (
        <RoadStop key={stop.name} stop={stop} said={said} />
      ))}
    </section>
  );
}

function RoadStop({ stop, said }: Readonly<{ stop: Stop; said: Said }>) {
  const { t } = said;
  const { name, line, tone, rows, known } = stop;
  const family = name === "coming" || name === "here" ? "OrdCars" : "OrdAccounts";
  return (
    <div className={cn("min-w-0 border-t-[5px] pt-2.5 [overflow-wrap:anywhere]", line)}>
      <h3 className="font-extrabold">{t(`OrdRoad_${name}`)}</h3>
      <p className="text-[0.9375rem] text-muted-foreground">{known ? counted(said, family, rows.length) : t("OrdNoCheck")}</p>
      {rows.length > 0 && (
        <ul className="mt-3 space-y-2.5">
          {rows.slice(0, DRAWN).map((row) => {
            const car = row.kind === "order" ? row.order : row.account;
            const who = row.kind === "order" ? customerOf(row.order) : supplierOf(row.account);
            return (
              <li key={row.key} className="flex items-center gap-3">
                <span aria-hidden className="w-12 shrink-0">
                  <RowMark row={row} tone={tone} />
                </span>
                <span className="min-w-0 text-[0.9375rem] leading-snug">
                  <b className="block"><bdi>{car.vehicleDesc}</bdi></b>
                  {who && <span className="block text-muted-foreground"><bdi>{who}</bdi></span>}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {rows.length > DRAWN && (
        <p className="mt-2 text-[0.9375rem] text-muted-foreground">{interpolate(t("OrdMore"), { n: rows.length - DRAWN })}</p>
      )}
    </div>
  );
}

/** Nothing was ever ordered. Said only once both lists were read. */
export function OrdersEmpty() {
  const { t } = useLanguage();
  return (
    <section className={cn(panel, "flex flex-col items-center px-[18px] py-10 text-center @min-[640px]:px-8")}>
      <span aria-hidden className="mb-3 w-20">
        <CarShape shape="mini" tone="outline" />
      </span>
      <h2 className="text-balance text-[1.375rem] font-extrabold leading-[1.35]">{t("OrdEmpty")}</h2>
      {/* The mark tells the screen check that a page with no button or link is ready. */}
      <p data-testid="calm-line" className="mt-1 max-w-[32rem] text-pretty">{t("OrdEmptyNote")}</p>
    </section>
  );
}

/** The page while it loads: what is needed, then rows. */
export function OrdersBones() {
  const { t } = useLanguage();
  return (
    <>
      <output className="sr-only">{t("OrdWait")}</output>
      <div aria-hidden className={cn(panel, "space-y-4 px-[18px] py-[22px] @min-[640px]:p-8")}>
        {["h-5 w-1/3", "h-9 w-4/5", "h-11 w-40"].map((size) => (
          <div key={size} className={cn(skeletonBar, size)} />
        ))}
      </div>
      <ul aria-hidden className="border-t">
        {[0, 1, 2, 3].map((row) => (
          <li key={row} className="flex min-h-16 items-center border-b px-1">
            <span className={cn(skeletonBar, "h-5 w-2/5")} />
            <span className={cn(skeletonBar, "ms-auto h-4 w-24")} />
          </li>
        ))}
      </ul>
    </>
  );
}
