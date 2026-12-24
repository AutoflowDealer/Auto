"use client";

import { counted } from "@/components/dashboard/showroom/wording";
import { CarShape, type CarTone } from "@/components/page-kit/CarShape";
import { StatusPanel } from "@/components/page-kit/StatusPanel";
import { interpolate } from "@/lib/i18n/interpolate";
import type { MoneyLocale } from "@/lib/moneyDisplay";
import { cn } from "@/lib/utils";
import { carShapeOf, carWithoutYear } from "./carNames";
import { dealsHeadline, type DealsByTurn } from "./dealTurns";
import type { DealRow, Translate } from "./dealTypes";

/** Cars drawn in a lane before "and 9 more": one line on a wide page. */
const DRAWN = 6;

function Lane({ label, rows, tone, leading, t }: Readonly<{
  label: string;
  rows: readonly DealRow[];
  tone: CarTone;
  /** The lane the page is about keeps its cars on a phone; the others say their number there. */
  leading: boolean;
  t: Translate;
}>) {
  if (rows.length === 0) return null;
  // "and 1 more" would take the room of the car it hides.
  const drawn = rows.length === DRAWN + 1 ? rows.length : DRAWN;
  const rest = rows.length - drawn;
  return (
    <li className="grid items-center gap-x-6 gap-y-3 border-t py-4 @min-[760px]:grid-cols-[10rem_minmax(0,1fr)]">
      <p className="flex items-baseline justify-between gap-3 @min-[760px]:block">
        <b className="text-[1.1875rem] font-extrabold">{label}</b>
        <span className="text-muted-foreground @min-[760px]:block">{rows.length}</span>
      </p>
      {/* A picture of the rows below, which carry the links. */}
      <ul aria-hidden className={cn("flex flex-wrap items-end gap-x-2 gap-y-3", !leading && "@max-[759px]:hidden")}>
        {rows.slice(0, drawn).map((row) => (
          <li key={row.key} className="w-[5.75rem] min-w-0 px-1 text-center text-sm leading-[1.4] [overflow-wrap:anywhere]">
            <span className="mb-1 block [--car-surface:var(--show-panel)]">
              <CarShape shape={carShapeOf(row.vehicleDesc)} tone={tone} />
            </span>
            <bdi className="line-clamp-2 font-bold">{carWithoutYear(row.vehicleDesc)}</bdi>
          </li>
        ))}
        {rest > 0 && (
          <li className="self-center px-2 text-[0.9375rem] font-bold text-muted-foreground">
            {interpolate(t("DealsLaneMore"), { n: rest })}
          </li>
        )}
      </ul>
    </li>
  );
}

/** What needs us now, over a picture of the open deals by whose turn it is. */
export function DealsStatus({ groups, complete, t, locale }: Readonly<{
  groups: DealsByTurn;
  /** Every source was read whole: only then is a number the number of deals. */
  complete: boolean;
  t: Translate;
  locale: MoneyLocale;
}>) {
  const { family, count, calm } = dealsHeadline(groups, complete);
  const open = groups.OURS.length + groups.OTHERS.length + groups.UNKNOWN.length;
  const wording = { t, locale };
  const turn = complete ? open > 0 && counted(wording, "DealsOpenCount", open) : t("DealsMayHaveMore");
  return (
    <StatusPanel
      id="deals-status"
      turn={turn || undefined}
      calm={calm}
      sentence={count > 0 ? counted(wording, family, count) : t(family)}
    >
      {open > 0 && (
        <ul className="-mb-4">
          <Lane label={t("DealsLaneOurs")} rows={groups.OURS} tone="sold" leading t={t} />
          <Lane label={t("DealsLaneOthers")} rows={groups.OTHERS} tone="waiting" leading={false} t={t} />
          <Lane label={t("DealsLaneUnknown")} rows={groups.UNKNOWN} tone="outline" leading={false} t={t} />
        </ul>
      )}
    </StatusPanel>
  );
}
