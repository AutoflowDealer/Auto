import type { ReactNode } from "react";
import { CarShape, carShapeFor } from "@/components/page-kit/CarShape";
import { StatusPanel } from "@/components/page-kit/StatusPanel";
import { mainButton, outlineButton, panel, skeletonBar } from "@/components/page-kit/styles";
import { carName, counted } from "@/components/dashboard/showroom/wording";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { allKnown, askingTotal, daysHere, isHere, toneOf, type LotCar } from "./lotView";
import { carText, lotHeadline, money } from "./lotWords";
import type { LotQueue } from "./useLotQueue";

export const LIST_ID = "vehicle-list";

/** Cars drawn on one lane. The rest are in the list under it. */
const DRAWN = 6;

/** The page has one warm panel. Waiting requests have it first, and the status then stands on the page itself. */
const bare = "bg-transparent p-0 pt-1 [--show-panel:var(--show-page)] @min-[640px]:p-0 @min-[640px]:pt-1";

function LaneCar({ car, q }: Readonly<{ car: LotCar; q: LotQueue }>) {
  const { said } = q.page;
  const { t } = said;
  const fact = q.factOf(car);
  const days = daysHere(fact);
  return (
    <li className="w-[5.75rem] min-w-0 text-center text-sm leading-[1.4]">
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => q.setDialog({ kind: "details", car })}
        className="block w-full rounded-lg px-1 py-1 [overflow-wrap:anywhere] hover:underline focus-visible:outline-2 focus-visible:outline-(--show-accent-text)"
      >
        <span className="mb-1 block [--car-surface:var(--show-panel)]">
          <CarShape shape={carShapeFor(car)} tone={toneOf(car, fact, q.longDays)} />
        </span>
        <bdi className="line-clamp-2 font-bold">{carName(car, t, "short")}</bdi>
        {days !== null && <span className="block text-muted-foreground">{counted(said, "LotDays", days)}</span>}
        {car.status === "RESERVED" && <span className="block text-muted-foreground">{t("LotHeldShort")}</span>}
      </button>
    </li>
  );
}

/** One line of cars and what is asked for all of them. A phone draws only the first line. */
function Lane({ family, count, cars, whole, q, leading }: Readonly<{
  family: "LotLaneOld" | "LotLaneYoung";
  /** The server's count. The drawing never changes it. */
  count: number;
  /** Null while the cars or their days are still on their way. */
  cars: readonly LotCar[] | null;
  /** Every car of the lane is among `cars`, so their prices can be added up. */
  whole: boolean;
  q: LotQueue;
  leading: boolean;
}>) {
  const { said } = q.page;
  const values = { days: q.longDays };
  const total = whole && cars && cars.length === count ? askingTotal(cars) : null;
  const named = counted(said, "LotCars", count);
  // "and 1 more" would take the room of the car it hides.
  const drawn = count === DRAWN + 1 ? count : DRAWN;
  const plain = interpolate(said.t(family === "LotLaneOld" ? "LotPlainOld" : "LotPlainYoung"), values);
  return (
    <li className="grid items-center gap-x-6 gap-y-3 border-t py-4 @min-[760px]:grid-cols-[11.5rem_minmax(0,1fr)]">
      <p className="flex flex-wrap items-baseline gap-x-2 @min-[760px]:block">
        <b className="text-[1.1875rem] font-extrabold">{total === null ? plain : money(said, total)}</b>
        <span className="text-muted-foreground @min-[760px]:block">
          {total === null ? named : counted(said, family, count, { ...values, cars: named })}
        </span>
      </p>
      {cars ? (
        <ul className={cn("flex flex-wrap gap-x-2 gap-y-3", !leading && "@max-[640px]:hidden")}>
          {cars.slice(0, drawn).map((car) => (
            <LaneCar key={car._id} car={car} q={q} />
          ))}
          {count > drawn && cars.length >= drawn && (
            <li className="self-center px-2 text-sm text-muted-foreground">{counted(said, "LotAndMore", count - drawn)}</li>
          )}
        </ul>
      ) : (
        <div aria-hidden className={cn("flex flex-wrap gap-4", !leading && "@max-[640px]:hidden")}>
          {[0, 1, 2].map((one) => (
            <div key={one} className={cn(skeletonBar, "h-14 w-20 rounded-2xl")} />
          ))}
        </div>
      )}
    </li>
  );
}

/** The panel's shape while the count is on its way. */
export function StatusBones({ label }: Readonly<{ label: string }>) {
  return (
    <div className={cn(panel, "px-[18px] py-[22px] @min-[640px]:p-8")}>
      <p role="status" className="sr-only">
        {label}
      </p>
      <div aria-hidden className="space-y-4">
        <div className={cn(skeletonBar, "h-5 w-1/3")} />
        <div className={cn(skeletonBar, "h-9 w-4/5")} />
        <div className={cn(skeletonBar, "h-11 w-40")} />
      </div>
    </div>
  );
}

/** How many cars are here, which have been here too long, and the one to start with. */
export function LotStatus({ q, requestsWait, addCars }: Readonly<{
  q: LotQueue;
  /** Requests wait for this person, or could not be checked: they have the main button. */
  requestsWait: boolean;
  /** The ways to add a car, shown here while there is none. */
  addCars: ReactNode;
}>) {
  const { access, said } = q.page;
  const { t } = said;
  const look = requestsWait ? bare : undefined;
  if (q.counts.state === "loading") return <StatusBones label={t("LotLoading")} />;
  if (q.counts.state === "failed") {
    return (
      <StatusPanel id="lot-status" turn={t("WorkTurnUnknown")} sentence={t("LotUnknownCount")} className={look}>
        <button type="button" onClick={q.counts.retry} className={requestsWait ? outlineButton : mainButton}>
          {t("WorkRetry")}
        </button>
      </StatusPanel>
    );
  }
  const counts = q.counts.data;
  const { inStock, longInStock, waitingCars } = counts;
  const mayChange = access.edit || access.askEdit;
  const { sentence, turn, calm, unsure } = lotHeadline(said, counts, { nothingAtAll: q.nothingAtAll, requestsWait, mayChange });
  if (inStock === 0 && counts.complete) {
    const how = access.create ? (access.cost ? "LotEmptyHow" : "LotEmptyOne") : "LotEmptyWait";
    return (
      <StatusPanel id="lot-status" sentence={sentence} className={look}>
        <p className={cn("text-muted-foreground", (access.create || access.askCreate) && "mb-5")}>{t(how)}</p>
        {addCars}
      </StatusPanel>
    );
  }

  const here = q.cars.filter(isHere);
  const agesLoading = here.some((car) => q.factOf(car).state === "loading");
  const agesKnown = q.allHere && allKnown(here, q.factOf);
  const known = here
    .flatMap((car) => {
      const days = daysHere(q.factOf(car));
      return days === null ? [] : [{ car, days }];
    })
    .sort((a, b) => b.days - a.days);
  const unread = here.filter((car) => q.factOf(car).state === "unknown").length;
  const old = known.filter(({ days }) => days >= q.longDays).map(({ car }) => car);
  const young = known.filter(({ days }) => days < q.longDays).map(({ car }) => car);
  const drawable = q.allHere && !agesLoading;
  // A held car is already on its way out, so its price is not the one to look at first.
  const first = agesKnown ? old.find((car) => car.status !== "RESERVED") : undefined;

  function showOld() {
    q.change({ search: "", status: "LONG", aging: "ALL", minAgeDays: null });
    document.getElementById(LIST_ID)?.focus();
  }

  return (
    <StatusPanel id="lot-status" turn={turn} calm={calm} sentence={sentence} className={look}>
      {unsure && <p className="-mt-1 mb-4 font-bold text-(--show-amber-text)">{unsure}</p>}
      {!requestsWait && longInStock > 0 && (
        <div className="mb-6 flex flex-wrap gap-2.5">
          {first && mayChange ? (
            <button type="button" aria-haspopup="dialog" onClick={() => q.setDialog({ kind: "edit", car: first })} className={mainButton}>
              {interpolate(t("LotStartOldest"), { car: carText(said, first, "short") })}
            </button>
          ) : (
            <button type="button" onClick={showOld} className={mainButton}>
              {t("LotShowOld")}
            </button>
          )}
        </div>
      )}
      {!access.edit && waitingCars > 0 && (
        <p className="mb-5 text-muted-foreground">
          {counted(said, counts.waitingComplete ? "LotOthersWait" : "LotOthersWaitSome", waitingCars, {
            cars: counted(said, "LotCars", waitingCars),
          })}
        </p>
      )}
      {counts.complete && (
        <ul className={requestsWait ? undefined : "-mb-4"}>
          {longInStock > 0 && (
            <Lane family="LotLaneOld" count={longInStock} cars={drawable ? old : null} whole={agesKnown} q={q} leading />
          )}
          {inStock > longInStock && (
            <Lane
              family="LotLaneYoung"
              count={inStock - longInStock}
              cars={drawable ? young : null}
              whole={agesKnown}
              q={q}
              leading={longInStock === 0}
            />
          )}
        </ul>
      )}
      {unread > 0 && (
        <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="font-bold text-(--show-amber-text)">
            {counted(said, "LotAgesUnknown", unread, { cars: counted(said, "LotCars", unread) })}
          </p>
          <button type="button" onClick={q.retryFacts} className={cn(outlineButton, "px-4")}>
            {t("WorkRetry")}
          </button>
        </div>
      )}
    </StatusPanel>
  );
}
