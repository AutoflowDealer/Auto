import Link from "next/link";
import { CarShape, carShapeFor } from "@/components/page-kit/CarShape";
import { StatusPanel } from "@/components/page-kit/StatusPanel";
import { mainButton, outlineButton } from "@/components/page-kit/styles";
import { toneOf } from "@/components/vehicles/list/lotView";
import { LONG_DAYS } from "@/components/vehicles/list/useLotQueue";
import { cn } from "@/lib/utils";
import { carNow, type NowStep } from "./carNowWords";
import type { CarPageProps } from "./carPage";

/** The bill of sale opens beside the page, ready for the printer. */
export const printContract = (orgId: string, saleId: string) => window.open(`/${orgId}/sales/${saleId}/print`, "_blank");

function Picture({ car, fact }: Pick<CarPageProps, "car" | "fact">) {
  const photo = car.imageUrls?.find(Boolean);
  if (photo)
    return (
      // eslint-disable-next-line @next/next/no-img-element -- The storage makes these addresses as it answers, so Next cannot list them.
      <img src={photo} alt="" className="aspect-[4/3] w-full rounded-lg object-cover" />
    );
  return (
    <span className="block [--car-surface:var(--show-panel)]">
      <CarShape shape={carShapeFor(car)} tone={toneOf(car, fact, LONG_DAYS)} />
    </span>
  );
}

/** What the car is now, whose turn it is, and the one thing to do. */
export function CarNow({ showHold, ...props }: CarPageProps & Readonly<{ showHold: () => void }>) {
  const { orgId, said, car, fact, open } = props;
  const { t } = said;
  const now = carNow(props);

  function step(one: NowStep, main: boolean) {
    const look = main ? mainButton : outlineButton;
    if (one.kind === "link")
      return (
        <Link key={one.words} href={one.href} className={look}>
          {t(one.words)}
        </Link>
      );
    if (one.kind === "print")
      return (
        <button key="print" type="button" onClick={() => printContract(orgId, one.saleId)} className={look}>
          {t("CarPrintContract")}
        </button>
      );
    if (one.kind === "hold")
      return (
        <button key={one.words} type="button" onClick={showHold} className={look}>
          {t(one.words)}
        </button>
      );
    return (
      <button key={one.words} type="button" aria-haspopup="dialog" onClick={() => open({ kind: one.kind })} className={look}>
        {t(one.words)}
      </button>
    );
  }

  return (
    <StatusPanel id="car-now" turn={now.turn} calm={now.calm} sentence={now.sentence} values={now.values}>
      <div className="flex flex-col gap-6 @min-[640px]:flex-row @min-[640px]:items-end @min-[640px]:justify-between">
        <div className="min-w-0 space-y-2 @min-[640px]:flex-1">
          {now.lines.map((line) => (
            <p key={line.text} className={cn("text-lg", line.unsure && "font-bold text-(--show-amber-text)")}>
              {line.text}
            </p>
          ))}
          {now.steps.length > 0 && <div className="flex flex-wrap gap-2.5 pt-3">{now.steps.map((one, index) => step(one, index === 0))}</div>}
        </div>
        <div className="mx-auto w-full max-w-[16rem] shrink-0 @min-[640px]:mx-0 @min-[640px]:w-64">
          <Picture car={car} fact={fact} />
        </div>
      </div>
    </StatusPanel>
  );
}
