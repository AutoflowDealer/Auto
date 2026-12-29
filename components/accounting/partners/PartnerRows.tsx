/** One row for each partner: the share, and once opened its movements and what can be recorded. */
import { useState, type ReactNode } from "react";
import { useQuery } from "convex/react";
import { ClosedRow, ClosedRows } from "@/components/page-kit/ClosedRow";
import { LoadBoundary } from "@/components/page-kit/LoadBoundary";
import { outlineButton, skeletonBar } from "@/components/page-kit/styles";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { orgDayCalendarKeyRange } from "@/lib/orgBusinessDay";
import { cn } from "@/lib/utils";
import { MinorAmount, MoneyLine } from "../page/MoneyLine";
import type { Minor } from "../page/minorMoney";
import { dayText, type Said } from "../page/said";
import { before, isKnownCurrency, isOld, METHOD_WORDS, shareOf, signed, type Movement, type Partner, type PartnerPages } from "./partnersView";

export type MoneyKind = "CONTRIBUTION" | "DRAW";
/** Movements that show before someone asks for the older ones. */
const NEWEST = 8;
const KIND_WORDS = { CONTRIBUTION: "PartnersPutIn", DRAW: "PartnersTookOut", PROFIT_DISTRIBUTION: "PartnersProfit" } as const;

function Line({ name, small, amount, said }: Readonly<{ name: ReactNode; small?: ReactNode; amount: Minor; said: Said }>) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 border-t py-2.5 first:border-t-0">
      <span className="min-w-0">
        <span className="font-bold">{name}</span>
        {small && <span className="block text-[0.9375rem] text-muted-foreground">{small}</span>}
      </span>
      <span className="ms-auto text-end font-bold"><MinorAmount amount={amount} said={said} /></span>
    </div>
  );
}

function MovementLine({ movement, said }: Readonly<{ movement: Movement; said: Said }>) {
  const { t, today } = said;
  const { type, paymentMethod, occurredAt, currency, notes } = movement;
  return (
    <Line
      name={t(KIND_WORDS[type])}
      small={
        <>
          {dayText(said, orgDayCalendarKeyRange(today.timeZone, occurredAt).start)}
          {paymentMethod && <>{" · "}{t(METHOD_WORDS[paymentMethod])}</>}
          {notes && <>{" · "}<bdi>{notes}</bdi></>}
        </>
      }
      amount={{ minor: signed(movement), currency }}
      said={said}
    />
  );
}

/** Mounted only while its row is open, so the movements are read when someone asks for them. */
function Movements({ orgId, partner, said }: Readonly<{ orgId: Id<"organizations">; partner: Partner; said: Said }>) {
  const { t } = said;
  const movements = useQuery(api.partnerEquity.listTransactions, { orgId, partnerId: partner._id });
  const [all, setAll] = useState(false);
  if (movements === undefined) {
    return (
      <div role="status">
        <span className="sr-only">{t("PartnersMovesReading")}</span>
        <div aria-hidden className={cn(skeletonBar, "h-4 w-3/5")} />
      </div>
    );
  }
  const share = shareOf(partner);
  const first = before(partner, movements);
  const shown = all ? movements : movements.slice(0, NEWEST);
  const cut = shown.length < movements.length;
  return (
    <div className="max-w-3xl">
      {movements.length === 0 && <p className="text-muted-foreground">{t("PartnersNoMoves")}</p>}
      {share && <Line name={t("PartnersNow")} amount={share} said={said} />}
      {shown.map((movement) => <MovementLine key={movement._id} movement={movement} said={said} />)}
      {cut && (
        <button type="button" onClick={() => setAll(true)} className={cn(outlineButton, "my-2")}>
          {t("PartnersOlder")}
        </button>
      )}
      {!cut && first && <Line name={t("PartnersBefore")} amount={first} said={said} />}
    </div>
  );
}

function Row({ orgId, partner, said, onMove }: Readonly<{
  orgId: Id<"organizations">;
  partner: Partner;
  said: Said;
  onMove?: (partner: Partner, kind: MoneyKind) => void;
}>) {
  const { t } = said;
  const share = shareOf(partner);
  const name = partner.partnerName || t("PartnersUnknown");
  const button = (kind: MoneyKind, words: string) => (
    <button type="button" aria-haspopup="dialog" aria-label={`${words}: ${name}`} onClick={() => onMove?.(partner, kind)} className={cn(outlineButton, "px-4")}>
      {words}
    </button>
  );
  return (
    // One at a time: an open row reads the whole history of its partner.
    <ClosedRow
      group="partners"
      line={
        <MoneyLine name={name} state={share ? null : { tone: "waiting", words: t("PartnersNotCertain") }}>
          {share ? <MinorAmount amount={share} said={said} /> : <span className="font-semibold text-muted-foreground">{t("PartnersUnknown")}</span>}
        </MoneyLine>
      }
    >
      {partner.notes && <p dir="auto">{partner.notes}</p>}
      {!share && <p className="max-w-3xl font-bold text-(--show-amber-text)">{t("PartnersWhyUnsure")}</p>}
      {isOld(partner) && <p className="text-muted-foreground">{t("PartnersOld")}</p>}
      <LoadBoundary failed={t("PartnersMovesUnread")}>
        <Movements orgId={orgId} partner={partner} said={said} />
      </LoadBoundary>
      {share && onMove && isKnownCurrency(said, share.currency) && (
        <div className="flex flex-wrap gap-2.5">
          {button("CONTRIBUTION", t("PartnersDoPut"))}
          {button("DRAW", t("PartnersDoTake"))}
        </div>
      )}
    </ClosedRow>
  );
}

export function PartnerRows({ orgId, pages, said, onMove }: Readonly<{
  orgId: Id<"organizations">;
  pages: PartnerPages;
  said: Said;
  /** Missing for someone who may not record. */
  onMove?: (partner: Partner, kind: MoneyKind) => void;
}>) {
  if (pages.state !== "ready" || pages.rows.length === 0) return null;
  const { rows, more, reading, loadMore } = pages;
  return (
    <div className="space-y-4">
      <ClosedRows>
        {rows.map((partner) => <Row key={partner._id} orgId={orgId} partner={partner} said={said} onMove={onMove} />)}
      </ClosedRows>
      {more && (
        <button type="button" disabled={reading} onClick={loadMore} className={cn(outlineButton, "disabled:opacity-70")}>
          {said.t(reading ? "PartnersMoreReading" : "PartnersMore")}
        </button>
      )}
    </div>
  );
}
