import { ClosedRow } from "@/components/page-kit/ClosedRow";
import { outlineButton, skeletonBar } from "@/components/page-kit/styles";
import type { Id } from "@/convex/_generated/dataModel";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { atLeast, money, type Said } from "../page/said";
import { customerHref, DebtActions, DebtLine, DebtList, PaidFromDeal } from "./DebtLine";
import { whenDue, type OnAct, type Person } from "./duesView";
import { useDebtsOf, type PersonDebts } from "./useDuesReads";
import { NOTHING_LEFT, useReportMoved, type OnMoved } from "./useReportMoved";

export type PersonShared = Readonly<{
  orgId: Id<"organizations">;
  said: Said;
  /** Absent for someone who may look but not record. */
  onAct?: OnAct;
  /** Hears of every debt that moved, for the window that may be open for it. */
  onMoved: OnMoved;
}>;

/** A stored name, or the word for one that is missing, apart from the direction of the text around it. */
export const personName = ({ t }: Said, { name }: Person) => `\u2068${name.trim() || t("UnknownCustomer")}\u2069`;

type Item = PersonDebts["items"][number];

function Item({ item, person, orgId, said, onAct }: Omit<PersonShared, "onMoved"> & Readonly<{ item: Item; person: Person }>) {
  const { t } = said;
  const { installmentNumber: n, totalInstallments: total, receivableId } = item;
  const shown = {
    about: [n !== undefined && total !== undefined ? interpolate(t("OneFolkInstalment"), { n, total }) : null, item.vehicle],
    when: whenDue(said, item),
    amount: item.outstandingAmount,
    said,
  };
  if (item.source === "INVOICE" || !receivableId)
    return (
      <DebtLine {...shown} title={<bdi>{interpolate(t("DuesInvoice"), { number: `\u2068${item.title}\u2069` })}</bdi>}>
        <PaidFromDeal customerHref={customerHref(orgId, person.customerId)} said={said} />
      </DebtLine>
    );
  const debt = {
    _id: receivableId,
    customerId: person.customerId,
    customerName: personName(said, person),
    title: item.title,
    outstandingAmount: item.outstandingAmount,
  };
  return (
    <DebtLine {...shown} title={<bdi>{item.title}</bdi>}>
      {onAct && item.outstandingAmount > 0 && <DebtActions debt={debt} acts={["payment", "cheque", "date"]} onAct={onAct} said={said} />}
    </DebtLine>
  );
}

/** What this one person owes, from their own read. It never corrects the row above it, nor is it corrected by it. */
function Debts({ person, onMoved, ...shared }: PersonShared & Readonly<{ person: Person }>) {
  const { orgId, said } = shared;
  const { t } = said;
  const read = useDebtsOf(orgId, person.customerId, said.today);
  const owed = read.state === "ready" ? read.data.owed : undefined;
  // The figures of this read are in this read's own currency.
  const own = { ...said, currency: read.state === "ready" ? read.data.currency : said.currency };
  const left = owed?.items.flatMap(({ receivableId, outstandingAmount: amount }) => (receivableId ? [[receivableId, { amount, words: money(own, amount) }] as const] : []));
  useReportMoved(onMoved, left ? new Map(left) : null, owed?.complete ? NOTHING_LEFT : undefined);
  if (read.state === "loading")
    return (
      <div role="status" className="space-y-3 py-3">
        <span className="sr-only">{t("DuesPersonReading")}</span>
        <div aria-hidden className={cn(skeletonBar, "h-5 w-2/5")} />
        <div aria-hidden className={cn(skeletonBar, "h-5 w-3/5")} />
      </div>
    );
  if (read.state === "gone") return <p className="py-3">{t("DuesPersonGone")}</p>;
  if (!owed || (!owed.complete && owed.items.length === 0))
    return (
      <div role="alert" className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
        <p className="font-bold text-(--show-amber-text)">{t("DuesPersonFailed")}</p>
        {read.state === "failed" && (
          <button type="button" onClick={read.retry} className={outlineButton}>
            {t("WorkRetry")}
          </button>
        )}
      </div>
    );
  if (owed.items.length === 0) return <p className="py-3">{t("DuesPersonNone")}</p>;
  return (
    <>
      {!owed.complete && (
        <p className="pt-3 font-bold text-(--show-amber-text)">{interpolate(t("DuesPersonLeast"), { amount: money(own, owed.amount) })}</p>
      )}
      <DebtList>
        {owed.items.map((item) => (
          <Item key={item.receivableId ?? item.receivableDocumentId ?? `${item.title}/${item.dueDate}`} item={item} person={person} {...shared} said={own} />
        ))}
      </DebtList>
    </>
  );
}

/** How much against the person who owes the most on this list, and how much of it is late when all of it was read. */
function Bar({ person: { amount, late: known }, most, whole }: Readonly<{ person: Person; most: number; whole: boolean }>) {
  const late = whole ? known : 0;
  return (
    <span aria-hidden className="order-last block w-full @min-[760px]:order-none">
      <span data-bar className="flex h-2 min-w-1 gap-px overflow-hidden rounded-full @min-[760px]:h-2.5" style={{ width: `${(amount / most) * 100}%` }}>
        {late > 0 && <span data-late className="block bg-(--show-accent)" style={{ width: `${Math.min(late / amount, 1) * 100}%` }} />}
        {late < amount && <span className="block flex-1 bg-(--show-idle)" />}
      </span>
    </span>
  );
}

function lateWords(said: Said, { amount, late }: Person, whole: boolean): string | null {
  if (late <= 0) return null;
  if (!whole) return interpolate(said.t("DuesRowLateLeast"), { amount: money(said, late) });
  return late >= amount ? said.t("DuesRowAllLate") : interpolate(said.t("DuesRowLate"), { amount: money(said, late) });
}

/** One person who owes us: what is late and the whole of it. Opened, each debt. */
export function PersonRow({ person, most, whole, ...shared }: PersonShared & Readonly<{
  person: Person;
  most: number;
  /** False when the read behind the row stopped early. */
  whole: boolean;
}>) {
  const { said } = shared;
  const late = lateWords(said, person, whole);
  return (
    <div id={`owes-${person.customerId}`}>
      <ClosedRow
        title={personName(said, person)}
        summary={
          <span className="flex flex-wrap items-center gap-x-4 gap-y-1.5 @min-[760px]:grid @min-[760px]:grid-cols-[12.5rem_minmax(0,1fr)_9.5rem]">
            <span className="font-semibold text-(--show-accent-text) empty:hidden @min-[760px]:empty:block">{late}</span>
            <Bar person={person} most={most} whole={whole} />
            <span className="ms-auto text-end font-extrabold text-foreground">{whole ? money(said, person.amount) : atLeast(said, person.amount)}</span>
          </span>
        }
      >
        <div className="border-s-2 border-(--show-pill) ps-4">
          <Debts person={person} {...shared} />
        </div>
      </ClosedRow>
    </div>
  );
}
