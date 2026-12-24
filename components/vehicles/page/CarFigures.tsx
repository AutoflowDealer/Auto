import type { ReactNode } from "react";
import { counted } from "@/components/dashboard/showroom/wording";
import { skeletonBar } from "@/components/page-kit/styles";
import { ageLine, money, priceLine, type Line } from "@/components/vehicles/list/lotWords";
import { isOver } from "@/components/vehicles/list/lotView";
import { hasOpeningCost } from "@/components/vehicles/OpeningCostBadge";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import type { CarPageProps } from "./carPage";

/** The server sends at most this many leads of a car, so a full answer may be hiding more. */
export const LEADS_SENT = 50;

function Figure({ name, value, note }: Readonly<{ name: string; value: ReactNode; note?: Line | null }>) {
  return (
    <div className="min-w-0 border-t pt-3">
      <dt className="text-muted-foreground">{name}</dt>
      <dd className="text-xl font-extrabold [overflow-wrap:anywhere]">{value}</dd>
      {note && <dd className={cn("text-sm", note.unsure ? "font-bold text-(--show-amber-text)" : "text-muted-foreground")}>{note.text}</dd>}
    </div>
  );
}
const Waiting = () => <span aria-hidden className={cn(skeletonBar, "mt-1.5 block h-6 w-24")} />;

/** The few numbers that decide something. Each is the server's own; none is worked out here. */
export function CarFigures({ access, said, car, fact, parts }: CarPageProps) {
  const { t } = said;
  const sourced = car.sourceType === "SOURCED";
  const cost = sourced ? car.sourceCost : car.purchasePrice;
  const age = ageLine(said, car, fact);
  const { relations } = parts;
  const leads = relations.state === "ready" ? (relations.data.leads ?? []).length : 0;
  return (
    <section aria-label={t("CarFigures")}>
      <dl className="grid grid-cols-1 gap-x-7 gap-y-5 @min-[340px]:grid-cols-2 @min-[760px]:auto-cols-fr @min-[760px]:grid-flow-col @min-[760px]:grid-cols-none">
        <Figure name={t("CarPrice")} value={car.sellingPrice ? money(said, car.sellingPrice) : t("CarNoCost")} note={priceLine(said, fact)} />
        {access.cost && (
          <Figure
            name={t(sourced ? "CarOwnerTakes" : "CarCost")}
            value={cost == null ? t("CarNoCost") : money(said, cost)}
            note={hasOpeningCost(car) ? { text: t("CarOpeningCost") } : null}
          />
        )}
        {!isOver(car) && (
          <Figure name={t("CarDays")} value={fact.state === "loading" ? <Waiting /> : age && !age.unsure ? age.text : t("CarUnsure")} />
        )}
        {access.leads && (
          <Figure
            name={t("CarPeople")}
            value={
              relations.state === "loading" ? (
                <Waiting />
              ) : relations.state === "failed" ? (
                t("CarUnsure")
              ) : leads >= LEADS_SENT ? (
                interpolate(t("CarPeopleOver"), { n: leads })
              ) : (
                counted(said, "CarPeople", leads)
              )
            }
          />
        )}
      </dl>
    </section>
  );
}
