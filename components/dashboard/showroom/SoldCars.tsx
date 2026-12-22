import Link from "next/link";
import type { ReactNode } from "react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { CarShape, carShapeFor, type CarShapeName } from "./CarShape";
import { showroomLinks } from "./links";
import type { Delivery, SoldCar, SoldCarsData, SoldMonth } from "./types";
import { carName, counted, dayAndMonth, headlineParts, heroSentences, monthName, type Wording } from "./wording";

/** Up to a week of cars fits with captions; a busier month drops them for smaller cars. */
const CAPTIONED_CARS = 7;
/** Cars drawn per row before the rest become a number. */
const DRAWN_CARS = 36;
const STARTER_SHAPES: CarShapeName[] = ["box", "mini", "hatch", "box", "mini", "hatch", "mini"];

type Cell =
  | { kind: "sold"; key: string; car: SoldCar }
  | { kind: "waiting"; key: string; deal: Delivery }
  | { kind: "outline"; key: string; shape: CarShapeName };

/** This month's cells: sold, then approved deals not closed yet, then outlines up to last month's count. */
export function currentCells(data: SoldCarsData, deliveries: readonly Delivery[]): Cell[] {
  const listed = new Set([...data.current.cars, ...data.previous.cars].map((car) => car.saleId));
  const cells: Cell[] = data.current.cars.map((car) => ({ kind: "sold", key: car.saleId, car }));
  for (const deal of deliveries) {
    // A deal whose sale is already drawn as sold is one car, not two.
    if (deal.saleId === null || !listed.has(deal.saleId))
      cells.push({ kind: "waiting", key: deal.applicationId, deal });
  }
  if (!data.current.complete || !data.previous.complete) return cells;
  if (cells.length === 0 && data.previous.cars.length === 0)
    return STARTER_SHAPES.map((shape, index) => ({ kind: "outline", key: `outline-${index}`, shape }));
  const missing = data.previous.cars.slice(cells.length);
  return [
    ...cells,
    ...missing.map((car): Cell => ({ kind: "outline", key: `outline-${car.saleId}`, shape: carShapeFor(car.vehicle) })),
  ];
}

function FinancePending({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cn("block font-medium text-(--show-amber-text)", className)}>
      <span aria-hidden className="me-1.5 inline-block size-2 rounded-full bg-(--show-amber) align-[0.08em]" />
      {children}
    </span>
  );
}

function CarCell({ cell, past, captioned, orgId, timeZone, wording }: {
  cell: Exclude<Cell, { kind: "outline" }>;
  past: boolean;
  captioned: boolean;
  orgId: string;
  timeZone: string;
  wording: Wording;
}) {
  const { t, locale } = wording;
  const vehicle = cell.kind === "sold" ? cell.car.vehicle : cell.deal.vehicle;
  const pending = cell.kind === "sold" && cell.car.payoutPending;
  const date = cell.kind === "sold" ? dayAndMonth(locale, cell.car.saleDate, timeZone, "short") : null;
  const waitingFor = cell.kind === "waiting" ? t(cell.deal.handedOver ? "ShowToClose" : "ShowWaiting") : null;
  const status = waitingFor ?? (pending ? t("ShowFinancePending") : date);
  const tone = cell.kind === "waiting" ? "waiting" : past ? (captioned ? "past" : "pastStrong") : "sold";
  const name = carName(vehicle, t, "full");
  const sentence = (car: string) =>
    [car, date, cell.kind === "waiting" || pending ? status : null].filter(Boolean).join(" · ");
  return (
    <Link
      prefetch={false}
      href={
        cell.kind === "sold"
          ? showroomLinks.sale(orgId, cell.car.saleId)
          : cell.deal.handedOver
            ? showroomLinks.closing(orgId, cell.deal)
            : showroomLinks.delivery(orgId, cell.deal)
      }
      // A tooltip takes no markup, so the name is isolated with the characters that stand for <bdi>.
      title={sentence(`\u2068${name}\u2069`)}
      aria-label={captioned ? undefined : sentence(name)}
      className={cn(
        "group/car block rounded-xl text-center text-sm leading-[1.45] outline-offset-4 focus-visible:outline-2 focus-visible:outline-(--show-accent-text)",
        !captioned && "relative flex min-h-11 items-center",
      )}
    >
      <CarShape
        shape={carShapeFor(vehicle)}
        tone={tone}
        className="transition-transform duration-200 group-hover/car:-translate-y-0.5 motion-reduce:transition-none"
      />
      {captioned ? (
        <>
          <span className="mt-0.5 block font-medium [overflow-wrap:anywhere] group-hover/car:underline">
            <bdi>{carName(vehicle, t, "short")}</bdi>
          </span>
          {pending ? (
            // One line where the gap beside the car has room for it.
            <FinancePending className="@min-[960px]:-mx-2 @min-[960px]:whitespace-nowrap">{status}</FinancePending>
          ) : (
            <span className="block text-muted-foreground">{status}</span>
          )}
        </>
      ) : (
        pending && (
          <span
            aria-hidden
            className="absolute end-1 top-0 size-2.5 rounded-full border-2 border-(--show-panel) bg-(--show-amber)"
          />
        )
      )}
    </Link>
  );
}

function MonthRow({ month, cells, past, captioned, orgId, timeZone, wording, revenue }: {
  month: SoldMonth;
  cells: Cell[];
  past: boolean;
  captioned: boolean;
  orgId: string;
  timeZone: string;
  wording: Wording;
  revenue: ReactNode;
}) {
  const { t, locale } = wording;
  const name = monthName(locale, month.year, month.month);
  const count = month.cars.length;
  const cars = month.complete ? counted(wording, "ShowCarCount", count) : interpolate(t("ShowMoreThanCars"), { n: count });
  const drawn = cells.slice(0, DRAWN_CARS);
  const real = cells.filter((cell) => cell.kind !== "outline").length;
  const hidden = real - DRAWN_CARS;
  return (
    <div className="grid items-start gap-3 @min-[640px]:grid-cols-[108px_minmax(0,1fr)] @min-[640px]:gap-4 @min-[960px]:grid-cols-[126px_minmax(0,1fr)]">
      <div className="flex flex-wrap items-baseline gap-x-3 @min-[640px]:block">
        <h3 className="font-medium text-muted-foreground">{name}</h3>
        {revenue}
      </div>
      <div>
        {past && count === 0 ? (
          <p className="text-muted-foreground">{interpolate(t("ShowPreviousNone"), { month: name })}</p>
        ) : (
          <ul
            aria-label={interpolate(t("ShowMonthCars"), { month: name, cars })}
            className={cn(
              "grid",
              captioned
                ? "grid-cols-3 gap-x-2 gap-y-4 @min-[640px]:grid-cols-7 @min-[960px]:gap-x-3.5"
                : "grid-cols-6 gap-x-2 gap-y-1 @min-[640px]:grid-cols-8 @min-[640px]:gap-y-2.5 @min-[960px]:grid-cols-12",
            )}
          >
            {drawn.map((cell) =>
              cell.kind === "outline" ? (
                <li key={cell.key} aria-hidden className={captioned ? undefined : "flex min-h-11 items-center"}>
                  <CarShape shape={cell.shape} tone="outline" />
                </li>
              ) : (
                <li key={cell.key} className="min-w-0">
                  <CarCell cell={cell} past={past} captioned={captioned} orgId={orgId} timeZone={timeZone} wording={wording} />
                </li>
              ),
            )}
          </ul>
        )}
        {hidden > 0 && (
          <Link
            prefetch={false}
            href={showroomLinks.deals(orgId)}
            className="mt-1 inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4"
          >
            {month.complete ? counted(wording, "ShowMoreCars", hidden) : t("ShowOpenList")}
          </Link>
        )}
      </div>
    </div>
  );
}

/** What a pale car means among the ones drawn: still to deliver, still to close, or some of each. */
function paleCarMeaning(cells: Cell[], t: Wording["t"]): string | null {
  const handedOver = cells.flatMap((cell) => (cell.kind === "waiting" ? [cell.deal.handedOver] : []));
  if (handedOver.length === 0) return null;
  if (handedOver.every(Boolean)) return t("ShowToClose");
  return t(handedOver.some(Boolean) ? "ShowWaitingOrToClose" : "ShowWaiting");
}

/** What the marks mean, needed only when the cars are too small for captions. */
function Legend({ waiting, pending, t }: { waiting: string | null; pending: boolean; t: Wording["t"] }) {
  if (!waiting && !pending) return null;
  return (
    <div className="mt-4 flex flex-wrap gap-x-6 gap-y-1 text-sm">
      {waiting && (
        <span className="flex items-center gap-2 text-muted-foreground">
          <span className="w-9">
            <CarShape shape="mini" tone="waiting" />
          </span>
          {waiting}
        </span>
      )}
      {pending && <FinancePending>{t("ShowFinancePending")}</FinancePending>}
    </div>
  );
}

/** Two rows of cars: this month beside last month, every car linked to its deal. */
export function SoldCars({ orgId, data, deliveries, timeZone, renderRevenue }: Readonly<{
  orgId: string;
  data: SoldCarsData;
  deliveries: readonly Delivery[];
  timeZone: string;
  renderRevenue: (month: SoldMonth) => ReactNode;
}>) {
  const wording = useLanguage();
  const { t, locale } = wording;
  const { current, previous } = data;
  const thisMonth = currentCells(data, deliveries);
  const lastMonth = previous.cars.map((car): Cell => ({ kind: "sold", key: car.saleId, car }));
  const captioned = Math.max(thisMonth.length, lastMonth.length) <= CAPTIONED_CARS;
  const { sold, comparison } = heroSentences(wording, {
    current: { count: current.cars.length, complete: current.complete },
    previous: { count: previous.cars.length, complete: previous.complete },
    previousMonth: monthName(locale, previous.year, previous.month),
  });
  const drawn = [...thisMonth.slice(0, DRAWN_CARS), ...lastMonth.slice(0, DRAWN_CARS)];
  const noHistory = previous.complete && previous.cars.length === 0 && current.cars.length === 0;
  const row = { captioned, orgId, timeZone, wording };
  return (
    <section
      aria-labelledby="showroom-sold"
      className="rounded-[26px] bg-(--show-panel) px-4 py-5 [--car-surface:var(--show-panel)] @min-[640px]:px-7 @min-[640px]:pb-6 @min-[640px]:pt-7 @min-[960px]:px-10"
    >
      <h2
        id="showroom-sold"
        className="mb-5 text-balance text-[1.625rem] font-medium leading-[1.35] @min-[640px]:text-[2rem] @min-[960px]:text-[2.5rem]"
      >
        <span className="block">
          {headlineParts(sold).map((part) => (
            <span key={part.text} className={part.accent ? "whitespace-nowrap text-(--show-accent-text)" : undefined}>
              {part.text}
            </span>
          ))}
        </span>{" "}
        <span className="block">{comparison}</span>
      </h2>
      <MonthRow month={current} cells={thisMonth} past={false} revenue={renderRevenue(current)} {...row} />
      {!noHistory && (
        <div className="mt-5 border-t border-(--show-rule) pt-5">
          <MonthRow month={previous} cells={lastMonth} past revenue={renderRevenue(previous)} {...row} />
        </div>
      )}
      {!captioned && (
        <Legend
          waiting={paleCarMeaning(drawn, t)}
          pending={drawn.some((cell) => cell.kind === "sold" && cell.car.payoutPending)}
          t={t}
        />
      )}
    </section>
  );
}
