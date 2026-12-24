"use client";
import { useState } from "react";
import Link from "next/link";
import { useQuery } from "convex/react";
import { MoneySurfaceErrorBoundary } from "@/components/accounting/MoneySurfaceErrorBoundary";
import { showroomLinks } from "@/components/dashboard/showroom/links";
import { counted, type Wording } from "@/components/dashboard/showroom/wording";
import { outlineButton, panel } from "@/components/page-kit/styles";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { CustomerRow, OwingRow, type RowActions } from "./CustomerRow";
import { SEARCH_LIMIT, useFacts, type AsOf, type FactsRead } from "./customerReads";
import type { Show } from "./CustomerTools";
import { dealState, factReads, owedState, type Access, type Customer, type CustomerId, type Fact, type Owing } from "./customerView";

export type ListShared = Readonly<{
  orgId: Id<"organizations">;
  asOf: AsOf | null;
  access: Access;
  said: Wording;
  actions: RowActions;
}>;

const rows = "border-t";
const line = "text-[0.9375rem] text-muted-foreground";

/** Nobody is asked about when the reader may see neither figure. */
const asks = (access: Access, ids: readonly CustomerId[]) => (access.money || access.deals ? factReads(ids) : []);

function FactsFailed({ read, access, said: { t } }: Readonly<{ read: FactsRead; access: Access; said: Wording }>) {
  if (!read.failed) return null;
  return (
    <div role="alert" className={cn(panel, "flex flex-wrap items-center justify-between gap-3 px-[18px] py-3.5")}>
      <p className="font-bold">{t(access.money ? "FolkReadsFailed" : "FolkReadsFailedDeals")}</p>
      <button type="button" onClick={read.retry} className={outlineButton}>
        {t("WorkRetry")}
      </button>
    </div>
  );
}

function MoreButton({ label, busy, onMore, said: { t } }: Readonly<{ label: string; busy: boolean; onMore: () => void; said: Wording }>) {
  return (
    <button type="button" aria-disabled={busy} onClick={() => !busy && onMore()} className={outlineButton}>
      {busy ? t("WorkFinding") : label}
    </button>
  );
}

type Kept = "yes" | "no" | "unknown" | "loading";

/** Whether a filter keeps a customer. Somebody who could not be checked is counted apart, not left out in silence. */
function keeps(show: Show, customer: Customer, fact: Fact | undefined): Kept {
  if (show === "all") return "yes";
  if (show === "nophone") return customer.phone ? "no" : "yes";
  const { state } = show === "owe" ? owedState(fact) : dealState(fact);
  if (state === "loading" || state === "unknown") return state;
  return state === "none" ? "no" : "yes";
}

/** The customers read so far or found, as the filter keeps them. */
export function CustomerRows({ customers, pinned, show, searching, highlightedId, total, more, ...shared }: ListShared & Readonly<{
  customers: readonly Customer[];
  /** The one a link names, when the pages read so far do not hold them. */
  pinned: Customer | null;
  show: Show;
  /** "found": these were found for what is typed. "looking": for the words before, while the new ones are looked up. */
  searching?: "found" | "looking";
  highlightedId: string | null;
  /** Everyone in the book, when that was read. */
  total: number | undefined;
  /** Reads further into the book. Null: all of it is here. */
  more: { busy: boolean; load: () => void } | null;
}>) {
  const { orgId, asOf, access, said, actions } = shared;
  const { t } = said;
  const ids = customers.map(({ _id }) => _id);
  const read = useFacts(orgId, [...(pinned ? asks(access, [pinned._id]) : []), ...asks(access, ids)], asOf);
  const judged = customers.map((customer) => ({ customer, kept: keeps(show, customer, read.facts.get(customer._id)) }));
  const shown = judged.filter(({ kept }) => kept === "yes").map(({ customer }) => customer);
  const count = (kind: Kept) => judged.filter(({ kept }) => kept === kind).length;
  const looking = count("loading") > 0;
  const unknown = count("unknown");
  const filtered = show !== "all";
  const capped = customers.length >= SEARCH_LIMIT;
  const rowOf = (customer: Customer) => (
    <CustomerRow
      key={customer._id}
      customer={customer}
      fact={read.facts.get(customer._id)}
      highlighted={highlightedId === customer._id}
      said={said}
      orgId={orgId}
      access={access}
      actions={actions}
    />
  );
  return (
    <div className="space-y-4">
      {read.reader}
      <FactsFailed read={read} access={access} said={said} />
      <div role="status" className={cn(line, "empty:hidden")}>
        {searching === "looking" && <p>{t("WorkFinding")}</p>}
        {searching === "found" && capped && <p>{interpolate(t("FolkFirst50"), { n: customers.length })}</p>}
        {searching === "found" && !filtered && !capped && <p>{counted(said, "FolkFound", customers.length)}</p>}
        {searching !== "looking" && filtered && looking && <p>{t("WorkFinding")}</p>}
        {searching !== "looking" && filtered && !looking && (
          <p>
            {shown.length === 0 && unknown === 0 && `${t("FolkNoneHere")} `}
            {counted(said, "FolkLooked", customers.length)}
            {unknown > 0 && ` ${counted(said, "FolkUnchecked", unknown)}`}
          </p>
        )}
      </div>
      {(pinned || shown.length > 0) && (
        <ul className={rows}>
          {pinned && rowOf(pinned)}
          {shown.map(rowOf)}
        </ul>
      )}
      {more && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          {!filtered && (
            <p className={line}>
              {total !== undefined && total > customers.length
                ? interpolate(t("FolkShowing"), { n: customers.length, total })
                : interpolate(t("FolkShowingSome"), { n: customers.length })}
            </p>
          )}
          <MoreButton label={t(filtered ? "FolkLookFurther" : "WorkMore")} busy={more.busy} onMore={more.load} said={said} />
        </div>
      )}
    </div>
  );
}

type Owes = Owing["top"][number];

function ReadOwing({ who, currency, fact, ...shared }: ListShared & Readonly<{ who: Owes; currency: string; fact: Fact | undefined }>) {
  const { orgId, said, access, actions } = shared;
  const customer = useQuery(api.customers.get, { orgId, customerId: who.customerId });
  if (!customer) return <OwingRow id={who.customerId} name={who.name} amount={who.amount} currency={currency} said={said} access={access} />;
  return <CustomerRow customer={customer} fact={fact} said={said} orgId={orgId} access={access} actions={actions} />;
}

const OWING_STEP = 15;

/** Everyone the totals name as owing, the most late first. For totals that were wholly read. */
export function OwingRows({ owing, currency, ...shared }: ListShared & Readonly<{ owing: Owing; currency: string }>) {
  const { orgId, asOf, access, said } = shared;
  const { t } = said;
  const [upTo, setUpTo] = useState(OWING_STEP);
  const shown = owing.top.slice(0, upTo);
  const read = useFacts(orgId, asks(access, shown.map(({ customerId }) => customerId)), asOf);
  if (owing.top.length === 0)
    return (
      <p role="status" className={line}>
        {t("FolkNoneOwe")}
      </p>
    );
  return (
    <div className="space-y-4">
      {read.reader}
      <FactsFailed read={read} access={access} said={said} />
      {owing.customers > owing.top.length && (
        <p className={line}>
          {interpolate(t("FolkOwingTop"), { n: owing.top.length, total: owing.customers })}{" "}
          <Link prefetch={false} href={showroomLinks.receivables(orgId)} className="font-bold text-foreground underline underline-offset-4">
            {t("FolkOwingRest")}
          </Link>
        </p>
      )}
      <ul className={rows}>
        {shown.map((who) => (
          <MoneySurfaceErrorBoundary
            key={who.customerId}
            fallback={<OwingRow failed id={who.customerId} name={who.name} amount={who.amount} currency={currency} said={said} access={access} />}
          >
            <ReadOwing {...shared} who={who} currency={currency} fact={read.facts.get(who.customerId)} />
          </MoneySurfaceErrorBoundary>
        ))}
      </ul>
      {upTo < owing.top.length && <MoreButton label={t("WorkMore")} busy={false} onMore={() => setUpTo(upTo + OWING_STEP)} said={said} />}
    </div>
  );
}
