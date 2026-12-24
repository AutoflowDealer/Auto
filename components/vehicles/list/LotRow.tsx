import { MoreHorizontal } from "lucide-react";
import { CarShape, carShapeFor } from "@/components/page-kit/CarShape";
import { pageColours } from "@/components/page-kit/styles";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { toneOf, type LotCar } from "./lotView";
import { ageLine, carText, missingLine, money, priceLine, stateWord, waitingLines, type Line } from "./lotWords";
import type { LotQueue } from "./useLotQueue";

/** Green is for sale, amber is held, grey is everything a buyer cannot have now. The word is always beside it. */
const DOTS: Partial<Record<string, string>> = {
  AVAILABLE: "bg-[#2c664c] dark:bg-[#93d3b2]",
  RESERVED: "bg-(--show-amber)",
};
const unsureText = "font-bold text-(--show-amber-text)";
const highlight = "outline-2 outline-offset-2 outline-(--show-amber)";

type CarProps = Readonly<{ car: LotCar; q: LotQueue }>;

function Picture({ car, q, className }: CarProps & Readonly<{ className?: string }>) {
  const photo = car.imageUrls?.find(Boolean);
  if (photo)
    return (
      // eslint-disable-next-line @next/next/no-img-element -- The storage makes these addresses as it answers, so Next cannot list them.
      <img src={photo} alt="" loading="lazy" className={cn("aspect-[4/3] w-full rounded-lg object-cover", className)} />
    );
  return (
    <span className={cn("block", className)}>
      <CarShape shape={carShapeFor(car)} tone={toneOf(car, q.factOf(car), q.longDays)} />
    </span>
  );
}

function Mark({ car, q }: CarProps) {
  if (!q.picking) return null;
  return (
    <label className="relative z-10 grid size-11 shrink-0 cursor-pointer place-items-center">
      <input
        type="checkbox"
        checked={q.picked.some(({ _id }) => _id === car._id)}
        onChange={() => q.toggle(car._id)}
        aria-label={interpolate(q.page.said.t("LotPick"), { car: carText(q.page.said, car) })}
        className="size-5 accent-(--show-accent) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--show-accent-text)"
      />
    </label>
  );
}

/** The name opens the car, and the whole row is its target. */
function Name({ car, q }: CarProps) {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      onClick={() => q.setDialog({ kind: "details", car })}
      className="text-start font-bold after:absolute after:inset-0 after:rounded-lg hover:underline focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-(--show-accent-text)"
    >
      <bdi>{[car.make, car.model].filter(Boolean).join(" ") || q.page.said.t("UnknownVehicle")}</bdi>{" "}
      <bdi>{[car.year, car.trim].filter(Boolean).join(" ")}</bdi>
    </button>
  );
}

function About({ car, q }: CarProps) {
  const { t, locale } = q.page.said;
  const parts = [
    car.color,
    car.mileage ? `${car.mileage.toLocaleString("en-US")} ${t("KilometersShort")}` : null,
  ].filter((part): part is string => Boolean(part));
  return (
    <p className="text-sm text-muted-foreground">
      {parts.map((part, index) => (
        <span key={part}>
          {index > 0 && (locale === "ar" ? "، " : ", ")}
          <bdi>{part}</bdi>
        </span>
      ))}
      {car.vin && (
        <span className="@max-[900px]:hidden">
          {parts.length > 0 && " · "}
          <bdi>{car.vin}</bdi>
        </span>
      )}
    </p>
  );
}

function Small({ line, className }: Readonly<{ line: Line | null; className?: string }>) {
  if (!line) return null;
  return <p className={cn("text-sm", line.unsure ? unsureText : "text-muted-foreground", className)}>{line.text}</p>;
}

function Status({ car, q }: CarProps) {
  const { said } = q.page;
  const fact = q.factOf(car);
  const age = ageLine(said, car, fact);
  return (
    <div className="min-w-0 [overflow-wrap:normal]">
      <p className="flex items-center gap-2 font-bold @max-[640px]:text-[0.9375rem]">
        <span aria-hidden className={cn("size-2.5 shrink-0 rounded-full", DOTS[car.status] ?? "bg-(--show-idle)")} />
        {stateWord(said, car.status)}
      </p>
      <Small line={age} />
    </div>
  );
}

function Price({ car, q }: CarProps) {
  const { said } = q.page;
  return (
    <div className="min-w-0 text-end @max-[340px]:text-start">
      <p className="font-extrabold">
        {car.sellingPrice > 0 ? money(said, car.sellingPrice) : <span className="font-bold text-(--show-amber-text)">{said.t("LotNoPrice")}</span>}
      </p>
      <Small line={priceLine(said, q.factOf(car))} className="@min-[340px]:@max-[640px]:max-w-[6.5rem]" />
    </div>
  );
}

/** What was asked for on this car, and what it still lacks. Most cars have neither. */
function Notes({ car, q }: CarProps) {
  const { said, access } = q.page;
  const missing = missingLine(said, car, access.cost);
  return (
    <>
      {waitingLines(said, car, q.factOf(car)).map(({ text }) => (
        <p key={text} className="text-sm font-bold text-(--show-accent-text)">
          {text}
        </p>
      ))}
      {missing && <p className="text-sm text-muted-foreground">{missing}</p>}
    </>
  );
}

const item = "min-h-11 px-3 text-base font-medium";

/** Everything that can be done with one car, by what this person may do. */
function Menu({ car, q }: CarProps) {
  const { access, said } = q.page;
  const { t, locale } = said;
  const mayAsk = access.edit || access.askEdit;
  return (
    <DropdownMenu dir={locale === "ar" ? "rtl" : "ltr"}>
      <DropdownMenuTrigger
        aria-label={interpolate(t("LotMenu"), { car: carText(said, car) })}
        className="relative z-10 grid size-11 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-(--show-accent-text) data-[state=open]:text-foreground"
      >
        <MoreHorizontal aria-hidden className="size-5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className={cn(pageColours, "min-w-56 rounded-[14px] bg-(--show-page) p-1.5")}>
        {mayAsk && (
          <>
            <DropdownMenuItem className={item} onSelect={() => q.setDialog({ kind: "edit", car })}>
              {t(access.edit ? "LotEdit" : "LotAskEditAction")}
            </DropdownMenuItem>
            <DropdownMenuItem className={item} onSelect={() => q.setDialog({ kind: "status", cars: [car] })}>
              {t(access.edit ? "LotStatusAction" : "LotAskStatusAction")}
            </DropdownMenuItem>
          </>
        )}
        <DropdownMenuItem className={item} onSelect={() => q.setDialog({ kind: "gallery", car })}>
          {t("LotPhotos")}
        </DropdownMenuItem>
        <DropdownMenuItem className={item} onSelect={() => q.setDialog({ kind: "history", car })}>
          {t("LotHistory")}
        </DropdownMenuItem>
        {access.remove && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem className={cn(item, "text-(--show-accent-text) focus:text-(--show-accent-text)")} onSelect={() => q.setDialog({ kind: "archive", car })}>
              {t("LotArchive")}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function LotRow({ car, q }: CarProps) {
  return (
    <li
      id={`row-${car._id}`}
      className={cn("relative flex items-center gap-2 border-b py-3 [overflow-wrap:anywhere]", q.highlighted === car._id && highlight)}
    >
      <Mark car={car} q={q} />
      {/* While choosing on a phone, the box takes the picture's place so that the words keep their room. */}
      <Picture car={car} q={q} className={cn("w-16 shrink-0 @min-[640px]:me-2 @min-[640px]:w-[4.75rem]", q.picking && "@max-[640px]:hidden")} />
      {/* A phone puts the notes under everything, a wide page under the name. */}
      <div className="grid min-w-0 flex-1 items-end gap-x-3 gap-y-1 @min-[340px]:grid-cols-[minmax(0,1fr)_auto] @min-[640px]:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,0.8fr)] @min-[640px]:items-center @min-[640px]:gap-x-4 @min-[640px]:gap-y-0 @min-[640px]:[&>*:nth-child(2)]:row-span-2 @min-[640px]:[&>*:nth-child(3)]:row-span-2">
        <div className="col-span-full min-w-0 @min-[640px]:col-span-1">
          <Name car={car} q={q} />
          <About car={car} q={q} />
        </div>
        <Status car={car} q={q} />
        <Price car={car} q={q} />
        <div className="col-span-full empty:hidden @min-[640px]:col-span-1">
          <Notes car={car} q={q} />
        </div>
      </div>
      <Menu car={car} q={q} />
    </li>
  );
}

/** The same car with its photo first. */
export function LotCard({ car, q }: CarProps) {
  return (
    <li
      id={`row-${car._id}`}
      className={cn("relative flex min-w-0 flex-col rounded-[18px] border p-3.5 [overflow-wrap:anywhere]", q.highlighted === car._id && highlight)}
    >
      <div className="grid aspect-[16/10] place-items-center overflow-hidden rounded-[12px] bg-(--show-panel) [--car-surface:var(--show-panel)]">
        <Picture car={car} q={q} className={car.imageUrls?.some(Boolean) ? "aspect-auto h-full rounded-none" : "w-1/2"} />
      </div>
      <div className="mt-3 flex flex-1 items-start gap-1">
        <Mark car={car} q={q} />
        <div className="min-w-0 flex-1">
          <Name car={car} q={q} />
          <About car={car} q={q} />
        </div>
        <Menu car={car} q={q} />
      </div>
      <div className="mt-2 flex items-end justify-between gap-3">
        <Status car={car} q={q} />
        <Price car={car} q={q} />
      </div>
      <div className="mt-1 empty:hidden">
        <Notes car={car} q={q} />
      </div>
    </li>
  );
}
