import { CarShape, type CarShapeName } from "@/components/page-kit/CarShape";
import { PageFrame } from "@/components/page-kit/PageFrame";
import { panel, skeletonBar } from "@/components/page-kit/styles";
import { cn } from "@/lib/utils";

/**
 * The cash card turns light in the dark theme, but its own text, hover and focus
 * colours are white, so they are set here from outside it.
 */
const cashCard =
  "[&>[data-showroom-cash]]:rounded-[22px] [&>[data-showroom-cash]]:text-(--show-ink-text) dark:[&>[data-showroom-cash]]:[--show-cash-bank:#8f7d72] [&>[data-showroom-cash]_a]:hover:border-(--show-ink-text) [&>[data-showroom-cash]_a]:focus-visible:outline-(--show-ink-text)";

/** Beside the attention list where there is room, below it where there is not. */
export const lowerGrid = cn(
  cashCard,
  "grid gap-7 @min-[900px]:has-[>[data-showroom-cash]]:grid-cols-[minmax(0,1fr)_280px] @min-[1080px]:gap-9 @min-[1080px]:has-[>[data-showroom-cash]]:grid-cols-[minmax(0,1fr)_316px]",
);

/** A month's label beside its cars. */
export const monthGrid =
  "grid items-start gap-2.5 @min-[640px]:grid-cols-[126px_minmax(0,1fr)] @min-[640px]:gap-4 @min-[960px]:grid-cols-[150px_minmax(0,1fr)]";
/** Cars with a caption under each, packed from the start of the line. */
export const captionedCars = "flex flex-wrap items-start gap-x-3 gap-y-2.5 @min-[640px]:gap-x-4";
export const captionedCar = "w-[68px] @min-[640px]:w-[84px]";

const SHAPES: CarShapeName[] = ["box", "mini", "hatch", "mini", "box", "hatch", "mini"];

function CarRowSkeleton() {
  return (
    <div className={monthGrid}>
      <div className="space-y-2">
        <div className={cn(skeletonBar, "h-6 w-24")} />
        <div className={cn(skeletonBar, "h-4 w-16")} />
      </div>
      <div className={cn(captionedCars, "animate-pulse motion-reduce:animate-none")}>
        {SHAPES.map((shape, index) => (
          <div key={index} className={captionedCar}>
            <CarShape shape={shape} tone="idle" />
            <div className="mx-auto mt-2 h-3 w-12 rounded-full bg-(--show-idle)/70" />
            <div className="mx-auto mb-1 mt-2 h-3 w-10 rounded-full bg-(--show-idle)/50" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function SoldCarsSkeleton() {
  return (
    <div className={cn(panel, "px-[18px] py-[22px] [--car-surface:var(--show-panel)] @min-[640px]:p-8")}>
      <div className={cn(skeletonBar, "mb-6 h-9 w-4/5 max-w-2xl")} />
      <CarRowSkeleton />
      <div className="mt-[18px] border-t pt-[18px]">
        <CarRowSkeleton />
      </div>
    </div>
  );
}

export function CashSkeleton() {
  return (
    <div data-showroom-cash className="min-h-72 rounded-[22px] bg-(--show-cash) p-6">
      <div className="h-4 w-28 animate-pulse rounded-full bg-(--show-cash-line) motion-reduce:animate-none" />
      <div className="mt-4 h-9 w-44 animate-pulse rounded-full bg-(--show-cash-line) motion-reduce:animate-none" />
      <div className="mt-5 h-3 rounded-full bg-(--show-cash-rule)" />
      {[0, 1, 2].map((row) => (
        <div key={row} className="mt-6 h-4 rounded-full bg-(--show-cash-rule)" />
      ))}
    </div>
  );
}

/** The page's shape while who is looking, or the page itself, is still loading. */
export function ShowroomSkeleton({ label }: Readonly<{ label: string }>) {
  return (
    <PageFrame className="space-y-7">
      <p role="status" className="sr-only">
        {label}
      </p>
      <div aria-hidden className="space-y-7">
        <div className="flex min-h-11 items-center justify-between gap-4">
          <div className={cn(skeletonBar, "h-8 w-52")} />
          <div className={cn(skeletonBar, "h-11 w-28")} />
        </div>
        <SoldCarsSkeleton />
        <div className={lowerGrid}>
          <div className="space-y-4">
            <div className={cn(skeletonBar, "h-5 w-40")} />
            {[0, 1, 2, 3].map((row) => (
              <div key={row} className="flex items-center justify-between gap-6 border-t pt-4">
                <div className={cn(skeletonBar, "h-5 w-1/2")} />
                <div className={cn(skeletonBar, "h-11 w-28")} />
              </div>
            ))}
          </div>
          <CashSkeleton />
        </div>
      </div>
    </PageFrame>
  );
}
