import type { ReactNode } from "react";
import { counted } from "@/components/dashboard/showroom/wording";
import { skeletonBar } from "@/components/page-kit/styles";
import { money } from "@/components/vehicles/list/lotWords";
import { dateText, ready } from "@/components/vehicles/page/carPage";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { depositMoney, heldOf, type CustomerPageProps } from "./customerPageView";

function Figure({ name, value, note, unsure }: Readonly<{ name: string; value: ReactNode; note?: string | false; unsure?: boolean }>) {
  return (
    <div className="min-w-0 border-t pt-3">
      <dt className="text-muted-foreground">{name}</dt>
      <dd className={cn("text-xl font-extrabold [overflow-wrap:anywhere]", unsure && "text-(--show-amber-text)")}>{value}</dd>
      {note && <dd className="text-sm text-muted-foreground">{note}</dd>}
    </div>
  );
}
const Waiting = () => <span aria-hidden className={cn(skeletonBar, "mt-1.5 block h-6 w-24")} />;

/** What they owe. A part of it is not shown as a figure: an amount that was not reached can replace a larger one. */
function Owes({ said, parts: { facts } }: CustomerPageProps) {
  const { t } = said;
  const name = t("OneFolkOwes");
  if (facts.state === "loading") return <Figure name={name} value={<Waiting />} />;
  const { owed, currency } = ready(facts) ?? {};
  if (!owed?.complete) return <Figure name={name} value={t("OneFolkUnknown")} unsure />;
  const inCurrency = { ...said, currency: currency ?? "" };
  const { amount, late } = owed;
  if (amount <= 0) return <Figure name={name} value={t("OneFolkNone")} />;
  const note = late <= 0 ? t("FolkNoneLate") : late >= amount ? t("FolkAllLate") : interpolate(t("FolkPartLate"), { amount: money(inCurrency, late) });
  return <Figure name={name} value={money(inCurrency, amount)} note={note} />;
}

function OpenDeals({ said, parts: { facts } }: CustomerPageProps) {
  const { t } = said;
  const name = t("OneFolkOpenDeals");
  if (facts.state === "loading") return <Figure name={name} value={<Waiting />} />;
  const deals = ready(facts)?.deals;
  const open = deals?.rows.filter((deal) => deal.open).length ?? 0;
  if (!deals || (!deals.complete && open === 0)) return <Figure name={name} value={t("OneFolkUnknown")} unsure />;
  return <Figure name={name} value={open || t("OneFolkNone")} note={!deals.complete && t("OneFolkMaybeMore")} />;
}

/** One deposit shows its own amount. Several are counted: the server gives no total, and none is worked out here. */
function Holds({ said, parts: { relations } }: CustomerPageProps) {
  const { t } = said;
  const name = t("OneFolkHolds");
  if (relations.state === "loading") return <Figure name={name} value={<Waiting />} />;
  const read = ready(relations);
  const held = read ? heldOf(read) : [];
  if (!read || (read.depositsTruncated && held.length === 0)) return <Figure name={name} value={t("OneFolkUnknown")} unsure />;
  if (held.length === 0) return <Figure name={name} value={t("OneFolkHoldsNone")} />;
  const count = counted(said, "OneFolkDeposits", held.length);
  if (read.depositsTruncated) return <Figure name={name} value={count} note={t("OneFolkMaybeMore")} />;
  return held.length === 1 ? <Figure name={name} value={depositMoney(said, held[0])} note={count} /> : <Figure name={name} value={count} />;
}

/** The few figures that decide something. Each is the server's own, and each is only for who may see it. */
export function CustomerFigures(props: CustomerPageProps) {
  const { access, said, customer } = props;
  return (
    <section aria-label={said.t("OneFolkFigures")}>
      <dl className="grid grid-cols-1 gap-x-7 gap-y-5 @min-[340px]:grid-cols-2 @min-[760px]:auto-cols-fr @min-[760px]:grid-flow-col @min-[760px]:grid-cols-none">
        {access.money && <Owes {...props} />}
        {access.deals && <OpenDeals {...props} />}
        {access.deals && <Holds {...props} />}
        <Figure name={said.t("OneFolkSince")} value={dateText(said, customer.createdAt ?? customer._creationTime)} />
      </dl>
    </section>
  );
}
