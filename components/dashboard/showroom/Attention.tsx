import { Fragment, type ReactNode } from "react";
import { CarShape, PersonShape } from "@/components/page-kit/CarShape";
import { CalmLine } from "@/components/page-kit/StatusPanel";
import { TodoRow, TodoRowSkeleton } from "@/components/page-kit/TodoRow";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { interpolate } from "@/lib/i18n/interpolate";
import { comma, DealCars, FactLines, Facts, PartialRow, sentenceWithName, ShareBar, StoredName } from "./AttentionRow";
import { owedPayments, PaymentsRow } from "./PaymentsRow";
import { ReadFailure } from "./ReadFailure";
import { showroomLinks } from "./links";
import type { AgingStockData, Delivery, PaymentsData, Payout, QuietLeadsData, Read, WaitingDealsData } from "./types";
import { carName, counted, dayAndMonth, type Wording } from "./wording";

const DAY_MS = 24 * 60 * 60 * 1000;
/** The age the backend's `agedCount` uses (convex/dashboardShowroom.ts). */
const AGED_DAYS = 60;
/** Deals whose price is read; the rest become a number. */
const PRICED_DEALS = 3;
/** One small picture stands for one real thing. Past these counts a bar shows the share instead. */
const DRAWN_PEOPLE = 36;
const DRAWN_STOCK = 20;

const oldestFirst = <T extends { since: number | null }>(items: readonly T[]): T[] =>
  [...items].sort((a, b) => (a.since ?? Infinity) - (b.since ?? Infinity) || 0);

const waitedDays = (since: number, now: number) => Math.max(0, Math.floor((now - since) / DAY_MS));

/** The price reads itself and may be withheld, so it brings the separator that goes before it. */
type RenderPrice = (applicationId: Payout["applicationId"], separator: string) => ReactNode;

function PayoutRow({ data, orgId, now, canConfirm, renderPrice, wording }: {
  data: WaitingDealsData["payouts"];
  orgId: string;
  now: number;
  canConfirm: boolean;
  renderPrice: RenderPrice;
  wording: Wording;
}) {
  const { t } = wording;
  const deals = oldestFirst(data.items);
  const [oldest] = deals;
  if (!oldest) return data.complete ? null : <PartialRow kind={t("ShowPayoutsKind")} href={showroomLinks.deals(orgId)} />;
  return (
    <TodoRow
      title={counted(wording, "ShowPayouts", deals.length)}
      detail={
        <FactLines
          wording={wording}
          facts={[
            deals.length === 1 && <StoredName>{carName(oldest.vehicle, t, "sentence")}</StoredName>,
            ...deals.slice(0, PRICED_DEALS).map((deal) => (
              <Fragment key={deal.applicationId}>
                <StoredName>{deal.companyLabelKey ? t(deal.companyLabelKey) : deal.companyName}</StoredName>
                {renderPrice(deal.applicationId, " ")}
              </Fragment>
            )),
            deals.length > PRICED_DEALS && counted(wording, "ShowOthers", deals.length - PRICED_DEALS),
          ]}
        />
      }
      unchecked={data.complete ? undefined : t("ShowPartial")}
      picture={
        <DealCars
          deals={deals}
          tone="late"
          href={(deal) => showroomLinks.payout(orgId, deal)}
          caption={(deal) => (deal.since === null ? null : counted(wording, "ShowDays", waitedDays(deal.since, now)))}
          wording={wording}
          moreHref={showroomLinks.deals(orgId)}
        />
      }
      action={{ href: showroomLinks.payout(orgId, oldest), label: t(canConfirm ? "ShowConfirmPayout" : "ShowOpenDeal") }}
    />
  );
}

function QuietLeadsRow({ data, orgId, canAssign, wording }: {
  data: QuietLeadsData;
  orgId: string;
  canAssign: boolean;
  wording: Wording;
}) {
  const { t } = wording;
  const { quietCount: quiet, activeCount: total, longestQuietDays, complete } = data;
  const href = showroomLinks.quietLeads(orgId);
  if (quiet === 0) return complete ? null : <PartialRow kind={t("ShowLeadsKind")} href={href} />;
  return (
    <TodoRow
      title={counted(wording, complete ? "ShowQuiet" : "ShowQuietAtLeast", quiet, { total })}
      detail={
        complete &&
        longestQuietDays !== null &&
        counted(wording, "ShowQuietSince", quiet, { days: counted(wording, "ShowDays", longestQuietDays) })
      }
      unchecked={complete ? undefined : t("ShowPartial")}
      picture={
        complete &&
        (total <= DRAWN_PEOPLE ? (
          // Nine to a line; fewer on a phone too narrow for nine beside the button.
          <div aria-hidden className="grid max-w-[174px] grid-cols-[repeat(auto-fill,14px)] gap-x-1.5 gap-y-[5px]">
            {Array.from({ length: total }, (_, index) => (
              <PersonShape key={index} tone={index < quiet ? "accent" : "idle"} />
            ))}
          </div>
        ) : (
          <ShareBar part={quiet} total={total} />
        ))
      }
      action={{ href, label: t(canAssign ? "ShowAssign" : "ShowOpenList") }}
    />
  );
}

/** "With Baker since 1 December", from whichever of the two is recorded. After another fact, "With" becomes "with". */
function waitingWith(deal: Delivery, continues: boolean, timeZone: string, { t, locale }: Wording): ReactNode {
  const name = deal.salespersonName?.trim();
  const date = deal.since === null ? null : dayAndMonth(locale, deal.since, timeZone);
  const cased = (text: string) => (continues ? text.charAt(0).toLowerCase() + text.slice(1) : text);
  if (name)
    return sentenceWithName(name, (slot) =>
      cased(interpolate(t(date ? "ShowWithSince" : "ShowWith"), { name: slot, date: date ?? "" })),
    );
  return date && cased(interpolate(t("ShowSince"), { date }));
}

type DeliveryProps = {
  orgId: string;
  timeZone: string;
  canDeliver: boolean;
  renderPrice: RenderPrice;
  wording: Wording;
};

/** Cars still to hand over, and cars already handed over whose deal is still open: two different jobs. */
function DeliveryRows({ data, ...shared }: DeliveryProps & { data: WaitingDealsData["deliveries"] }) {
  const { t } = shared.wording;
  const deals = oldestFirst(data.items);
  const ready = deals.filter((deal) => !deal.handedOver);
  const closing = deals.filter((deal) => deal.handedOver);
  if (deals.length === 0)
    return data.complete ? null : <PartialRow kind={t("ShowDeliveriesKind")} href={showroomLinks.deals(shared.orgId)} />;
  return (
    <>
      <DeliveryRow deals={ready} handedOver={false} partial={!data.complete} {...shared} />
      <DeliveryRow deals={closing} handedOver partial={!data.complete && ready.length === 0} {...shared} />
    </>
  );
}

function DeliveryRow({ deals, handedOver, partial, orgId, timeZone, canDeliver, renderPrice, wording }: DeliveryProps & {
  deals: Delivery[];
  handedOver: boolean;
  partial: boolean;
}) {
  const { t } = wording;
  const [oldest] = deals;
  if (!oldest) return null;
  const href = (deal: Delivery) => (handedOver ? showroomLinks.closing(orgId, deal) : showroomLinks.delivery(orgId, deal));
  const car = carName(oldest.vehicle, t, "sentence");
  const several = deals.length > 1;
  const family = handedOver ? "ShowClosing" : "ShowReady";
  const facts = [
    several && sentenceWithName(car, (slot) => interpolate(t("ShowOldest"), { car: slot })),
    // `since` is the approval date, which says how long a delivery has waited but not when it happened.
    waitingWith(handedOver ? { ...oldest, since: null } : oldest, several, timeZone, wording),
  ];
  return (
    <TodoRow
      title={
        several
          ? counted(wording, family, deals.length)
          : sentenceWithName(car, (slot) => counted(wording, family, 1, { car: slot }))
      }
      person={<Facts facts={facts} wording={wording} />}
      detail={renderPrice(oldest.applicationId, facts.some(Boolean) ? comma(wording) : "")}
      unchecked={partial ? t("ShowPartial") : undefined}
      picture={
        <DealCars
          deals={deals}
          tone="waiting"
          href={href}
          wording={wording}
          moreHref={showroomLinks.deals(orgId)}
        />
      }
      action={{ href: href(oldest), label: t(canDeliver && !handedOver ? "ShowDeliver" : "ShowOpenDeal") }}
    />
  );
}

/** When the listed cars reach the mark, or how old the oldest is once they all have. */
function agingWhen(data: AgingStockData, now: number, timeZone: string, wording: Wording): string {
  const { t, locale } = wording;
  const ages = data.cars.map((car) => car.ageDays);
  const upcoming = ages.filter((age) => age < AGED_DAYS);
  if (upcoming.length === 0)
    return interpolate(t("ShowOldestAge"), { days: counted(wording, "ShowDays", Math.max(...ages)) });
  // Ages are whole elapsed days, so by this date every listed car has reached the mark.
  const date = dayAndMonth(locale, now + (AGED_DAYS - Math.min(...upcoming)) * DAY_MS, timeZone);
  return data.agedCount > 0
    ? counted(wording, "ShowSomePassed", data.agedCount, { date })
    : interpolate(t("ShowByDate"), { date });
}

function AgingRow({ data, orgId, now, timeZone, formatMoney, wording }: {
  data: AgingStockData;
  orgId: string;
  now: number;
  timeZone: string;
  formatMoney: (amount: number, currency: string) => string;
  wording: Wording;
}) {
  const { t } = wording;
  const { cars, availableCount: total, complete, askingTotal, pricedCount } = data;
  const count = cars.length;
  if (count === 0) return complete ? null : <PartialRow kind={t("ShowStockKind")} href={showroomLinks.stock(orgId)} />;
  const completeFamily = data.agedCount === count ? "ShowPassed60" : "ShowReach60";
  return (
    <TodoRow
      title={counted(wording, complete ? completeFamily : "ShowReach60AtLeast", count, { total })}
      detail={
        complete && (
          <Facts
            wording={wording}
            facts={[
              agingWhen(data, now, timeZone, wording),
              askingTotal !== null && interpolate(t("ShowAsking"), { amount: formatMoney(askingTotal, data.currency) }),
              pricedCount < count && counted(wording, "ShowUnpriced", count - pricedCount),
            ]}
          />
        )
      }
      unchecked={complete ? undefined : t("ShowPartial")}
      picture={
        complete &&
        (total <= DRAWN_STOCK ? (
          <div aria-hidden className="grid max-w-[190px] grid-cols-[repeat(auto-fill,31px)] gap-x-[7px] gap-y-1.5 [&_circle]:stroke-none">
            {Array.from({ length: total }, (_, index) => (
              <CarShape key={index} shape="hatch" tone={index < count ? "sold" : "past"} />
            ))}
          </div>
        ) : (
          <ShareBar part={count} total={total} />
        ))
      }
      action={{
        href: showroomLinks.stock(orgId, Math.min(...cars.map((car) => car.ageDays))),
        label: t("ShowReviewPrices"),
      }}
    />
  );
}

export type AttentionProps = Readonly<{
  orgId: string;
  timeZone: string;
  now: number;
  payments: Read<PaymentsData>;
  waiting: Read<WaitingDealsData>;
  leads: Read<QuietLeadsData>;
  stock: Read<AgingStockData>;
  canConfirmPayout: boolean;
  canDeliver: boolean;
  canAssignLeads: boolean;
  renderPrice: RenderPrice;
  formatMoney: (amount: number, currency: string) => string;
}>;

/** Clear only when every read this person may see came back whole and empty. */
function isClear({ payments, waiting, leads, stock }: Pick<AttentionProps, "payments" | "waiting" | "leads" | "stock">) {
  const empty = <T,>(read: Read<T>, isEmpty: (data: T) => boolean) =>
    read.state === "off" || (read.state === "ready" && isEmpty(read.data));
  return (
    empty(payments, (data) => owedPayments(data).length === 0) &&
    empty(waiting, ({ payouts, deliveries }) =>
      [payouts, deliveries].every((list) => list.complete && list.items.length === 0),
    ) &&
    empty(leads, (data) => data.complete && data.quietCount === 0) &&
    empty(stock, (data) => data.complete && data.cars.length === 0)
  );
}

/** Its row when ready, its place while loading, and what is missing when it failed. */
function Part<T>({ read, widget, label, children }: {
  read: Read<T>;
  widget: string;
  label: string;
  children: (data: T) => ReactNode;
}) {
  if (read.state === "off") return null;
  if (read.state === "loading") return <TodoRowSkeleton />;
  if (read.state === "failed") return <ReadFailure widget={widget} label={label} read={read} as="li" />;
  return children(read.data);
}

/** One row per thing to do. A row with nothing to do is gone; a read that failed says so. */
export function Attention(props: AttentionProps) {
  const wording = useLanguage();
  const { t } = wording;
  const { payments, waiting, leads, stock, ...shared } = props;
  const clear = isClear(props);
  const loading = [payments, waiting, leads, stock].some((read) => read.state === "loading");
  return (
    <section aria-labelledby="showroom-attention">
      <h2 id="showroom-attention" className="mb-2.5 text-[1.1875rem] font-extrabold leading-[1.4]">
        {t("ShowAttention")}
      </h2>
      {/* Always here, holding only what is worth saying aloud: a live region speaks when its own text
          changes (WCAG 4.1.3), so the rows, which change on every refresh, stay outside it. */}
      <div role="status" aria-atomic="true">
        {clear && <CalmLine>{t("ShowAllClear")}</CalmLine>}
        {loading && <p className="sr-only">{t("Loading")}</p>}
      </div>
      {!clear && (
        <ul>
          <Part read={payments} widget="dashboard-customer-payments" label={t("ShowPaymentsKind")}>
            {(data) => <PaymentsRow data={data} wording={wording} {...shared} />}
          </Part>
          <Part
            read={waiting}
            widget="dashboard-waiting-deals"
            label={`${t("ShowPayoutsKind")}${comma(wording)}${t("ShowDeliveriesKind")}`}
          >
            {(data) => <PayoutRow data={data.payouts} canConfirm={props.canConfirmPayout} wording={wording} {...shared} />}
          </Part>
          <Part read={leads} widget="dashboard-quiet-leads" label={t("ShowLeadsKind")}>
            {(data) => <QuietLeadsRow data={data} canAssign={props.canAssignLeads} wording={wording} {...shared} />}
          </Part>
          {waiting.state === "ready" && <DeliveryRows data={waiting.data.deliveries} wording={wording} {...shared} />}
          <Part read={stock} widget="dashboard-aging-stock" label={t("ShowStockKind")}>
            {(data) => <AgingRow data={data} wording={wording} {...shared} />}
          </Part>
        </ul>
      )}
    </section>
  );
}
