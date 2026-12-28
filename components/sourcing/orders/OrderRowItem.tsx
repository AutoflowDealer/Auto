"use client";
import { useState, type ReactNode } from "react";
import Link from "next/link";
import { ChevronDown, FileText } from "lucide-react";
import { CarShape, carShapeFor, type CarTone } from "@/components/page-kit/CarShape";
import { outlineButton } from "@/components/page-kit/styles";
import type { Id } from "@/convex/_generated/dataModel";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { canPayHere, isFromBefore, openedAtOf, priceOf, type Account, type AccountRow, type OrderRow, type Row } from "./orderRows";
import { aboutLine, customerOf, dayText, majorText, minorText, statusNote, statusOf, supplierOf, type Said, type Tone } from "./orderWords";

/** What was pressed, and on which line. */
export type Ask = Readonly<{ kind: "pay" | "arrive" | "collect"; key: string }>;
export type OrdersPage = Readonly<{
  said: Said;
  /** Records payments to suppliers and money they give back. */
  canPay: boolean;
  /** Records that a car arrived. */
  canArrive: boolean;
  /** Where each one opens, for someone who may see it. */
  carHref: (id: Id<"vehicles"> | undefined) => string | null;
  saleHref: (id: Id<"sales"> | undefined) => string | null;
  supplierHref: (id: Id<"suppliers"> | undefined) => string | null;
  onAsk: (ask: Ask) => void;
  /** Money back for this cost was sent and not answered, so the same receipt is still to be sent again. */
  isUnheard: (cost: Id<"supplierCostRecoveries">) => boolean;
}>;

export const TEXT_TONES: Record<Tone, string> = {
  urgent: "text-(--show-accent-text)",
  warning: "text-(--show-amber-text)",
  good: "text-[#2c664c] dark:text-[#93d3b2]",
  quiet: "text-muted-foreground",
};
const CAR_TONES: Record<Tone, CarTone> = { urgent: "sold", warning: "waiting", good: "pastStrong", quiet: "past" };
export const linkLook =
  "inline-flex min-h-11 items-center font-bold underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-(--show-accent-text)";

/** The figure beside a line, and a smaller one under it where the figure is a part. */
function amountOf(row: Row, said: Said): { text: string; of?: string; quiet?: boolean } {
  const { t } = said;
  if (row.kind === "order") {
    const price = priceOf(row.order, said.currency);
    return price.minor === null ? { text: t("OrdNoPrice"), quiet: true } : { text: minorText(said, price.minor, price.currency) };
  }
  const { account } = row;
  const whole = majorText(said, account.amountDue, account.currency);
  if (row.place === "done") return { text: whole };
  const left = { text: minorText(said, account.settlementAmountMinor, account.currency), quiet: account.settlementAmountMinor === null };
  return account.amountPaid ? { ...left, of: interpolate(t("OrdOf"), { amount: whole }) } : left;
}

/** The drawing beside a name: its car, or a paper for a balance from before the system, which is no car. */
export function RowMark({ row, tone }: Readonly<{ row: Row; tone: CarTone }>) {
  if (row.kind === "account" && isFromBefore(row.account)) return <FileText className="mx-auto size-6 text-muted-foreground" />;
  const { vehicleDesc } = row.kind === "order" ? row.order : row.account;
  return <CarShape shape={carShapeFor({ make: "", model: vehicleDesc })} tone={tone} />;
}

/** One car: who it is for, from whom, and where it stands. Opening it shows its facts and what can be done. */
export function OrderRowItem({ row, page }: Readonly<{ row: Row; page: OrdersPage }>) {
  const { said } = page;
  const [open, setOpen] = useState(false);
  const car = row.kind === "order" ? row.order : row.account;
  const status = statusOf(row, said);
  const note = statusNote(row, said);
  const amount = amountOf(row, said);
  return (
    <li className="border-b">
      <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)} className="group/row">
        <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 rounded-lg px-1 py-3 focus-visible:outline-2 focus-visible:outline-(--show-accent-text) @min-[560px]:gap-5 [&::-webkit-details-marker]:hidden">
          <span aria-hidden className="w-10 shrink-0 @min-[560px]:w-13">
            <RowMark row={row} tone={CAR_TONES[status.tone]} />
          </span>
          <span className="grid min-w-0 flex-1 items-center gap-x-4 gap-y-0.5 [overflow-wrap:anywhere] @min-[680px]:grid-cols-[minmax(0,1.4fr)_minmax(0,1.1fr)_minmax(7.5rem,auto)]">
            <span className="min-w-0">
              <span className="block text-[1.0625rem] font-bold leading-normal"><bdi>{car.vehicleDesc}</bdi></span>
              <span className="block text-[0.9375rem] text-muted-foreground">{aboutLine(row, said)}</span>
            </span>
            <span className="min-w-0 text-[0.9375rem]">
              <span className={cn("flex items-center gap-2 font-semibold", TEXT_TONES[status.tone])}>
                <span aria-hidden className="size-2 shrink-0 rounded-full bg-current" />
                {status.text}
              </span>
              {note && <span className="block text-muted-foreground">{note}</span>}
            </span>
            <span className="min-w-0 @min-[680px]:text-end">
              <span className={amount.quiet ? "text-[0.9375rem] text-muted-foreground" : "font-extrabold"}>{amount.text}</span>
              {amount.of && <span className="text-[0.9375rem] text-muted-foreground @min-[680px]:block"> {amount.of}</span>}
            </span>
          </span>
          <ChevronDown
            aria-hidden
            className="size-5 shrink-0 text-muted-foreground transition-transform group-open/row:rotate-180 motion-reduce:transition-none"
          />
        </summary>
        {open && (
          <div className="space-y-4 px-1 pb-5 pt-1 @min-[560px]:ps-19">
            {row.kind === "order" ? <OrderOpened row={row} page={page} /> : <AccountOpened row={row} page={page} />}
          </div>
        )}
      </details>
    </li>
  );
}

type Fact = readonly [term: string, value: ReactNode];

export function Facts({ facts }: Readonly<{ facts: readonly Fact[] }>) {
  return (
    <dl className="grid gap-x-8 gap-y-2 @min-[640px]:grid-cols-2">
      {facts.map(
        ([term, value]) =>
          value && (
            <div key={term} className="flex min-w-0 flex-wrap justify-between gap-x-4 border-b border-dashed pb-2 [overflow-wrap:anywhere]">
              <dt className="text-muted-foreground">{term}</dt>
              <dd className="font-bold">{value}</dd>
            </div>
          ),
      )}
    </dl>
  );
}

const named = (text: string | null | undefined) => text?.trim() && <bdi>{text.trim()}</bdi>;
const chassis = (vin: string | undefined) => vin?.trim() && <bdi dir="ltr">{vin.trim()}</bdi>;

/** The line's one button, or who presses it, and the pages it belongs to. */
function Doors({ button, who, links }: Readonly<{
  button?: { text: string; onPress: () => void } | null;
  who?: string | null;
  links: readonly (readonly [href: string | null, text: string])[];
}>) {
  const open = links.filter((link): link is readonly [string, string] => link[0] !== null);
  return (
    <>
      {who && <p className="text-muted-foreground">{who}</p>}
      {(button || open.length > 0) && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5">
          {button && (
            <button type="button" aria-haspopup="dialog" onClick={button.onPress} className={outlineButton}>{button.text}</button>
          )}
          {open.map(([href, text]) => (
            <Link key={text} href={href} className={linkLook}>{text}</Link>
          ))}
        </div>
      )}
    </>
  );
}

function OrderOpened({ row, page }: Readonly<{ row: OrderRow; page: OrdersPage }>) {
  const { said, canArrive, onAsk } = page;
  const { t } = said;
  const { order, place } = row;
  const price = priceOf(order, said.currency);
  const isComing = place === "coming";
  const arrived = order.arrivedAt ? dayText(said, order.arrivedAt) : t("OrdFactArrivedNoDay");
  return (
    <>
      <Facts
        facts={[
          [t("OrdFactCustomer"), named(customerOf(order))],
          [t("OrdFactDeposit"), order.depositTotal > 0 && majorText(said, order.depositTotal, said.currency)],
          [t("OrdFactSupplier"), named(supplierOf(order))],
          [t("OrdFactPrice"), price.minor === null ? t("OrdNoPrice") : minorText(said, price.minor, price.currency)],
          [t("OrdFactArrived"), !isComing && arrived],
          [t("OrdFactVin"), chassis(order.vin)],
        ]}
      />
      <Doors
        button={isComing && canArrive ? { text: t("OrdArrive"), onPress: () => onAsk({ kind: "arrive", key: row.key }) } : null}
        who={isComing && !canArrive ? t("OrdArriveOther") : null}
        links={[[page.carHref(order._id), t("OrdOpenCar")]]}
      />
    </>
  );
}

function paidHow(account: Account, { t }: Said): string | null {
  const method = account.status === "PAID" ? account.paymentMethod : undefined;
  return method ? t(`PaymentMethod_${method}`) : null;
}

function AccountOpened({ row, page }: Readonly<{ row: AccountRow; page: OrdersPage }>) {
  const { said, canPay, onAsk } = page;
  const { t } = said;
  const { account } = row;
  const isOpen = row.place === "open";
  const isPayable = canPayHere(account);
  const openedAt = openedAtOf(account);
  // A balance from before the system names no car and no sale.
  const saleId = account.origin === "OPENING" ? undefined : account.saleId;
  const vehicleId = account.origin === "OPENING" ? undefined : account.vehicleId;
  return (
    <>
      <Facts
        facts={[
          [t("OrdFactCustomer"), named(customerOf(account))],
          [t("OrdFactSupplier"), named(supplierOf(account))],
          [t("OrdFactTotal"), majorText(said, account.amountDue, account.currency)],
          [t("OrdFactPaid"), isOpen && account.amountPaid ? majorText(said, account.amountPaid, account.currency) : null],
          [t("OrdFactLeft"), isOpen && minorText(said, account.settlementAmountMinor, account.currency)],
          [t("OrdFactDue"), isOpen && account.paymentDueDate ? dayText(said, account.paymentDueDate) : null],
          [t("OrdFactOpened"), openedAt !== null && dayText(said, openedAt)],
          [t("OrdFactPaidOn"), account.status === "PAID" && account.paidAt ? dayText(said, account.paidAt) : null],
          [t("OrdFactHow"), paidHow(account, said)],
          [t("OrdFactBy"), account.status === "PAID" && named(account.paidByName)],
          [t("OrdFactDispute"), account.status === "DISPUTED" && named(account.disputeReason)],
          [t("OrdFactVin"), chassis(account.vehicleVin)],
        ]}
      />
      <Doors
        button={isPayable && canPay ? { text: t("OrdPay"), onPress: () => onAsk({ kind: "pay", key: row.key }) } : null}
        who={isPayable && !canPay ? t("OrdPayOther") : null}
        links={[
          [page.supplierHref(account.supplierId), t("OrdSupplierAccount")],
          [page.saleHref(saleId), t("OrdOpenSale")],
          [page.carHref(vehicleId), t("OrdOpenCar")],
        ]}
      />
    </>
  );
}
