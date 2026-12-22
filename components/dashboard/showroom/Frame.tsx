import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { CarShape, type CarShapeName } from "./CarShape";

/**
 * The dashboard's own surface. It cancels the shell's padding on <main> (the
 * same steps, see app/(dashboard)/[orgId]/layout.tsx) so the page colour reaches
 * the edges, then sets its own.
 */
export function ShowroomFrame({ children, className }: Readonly<{ children: ReactNode; className?: string }>) {
  return (
    <div className="showroom -mx-3 -mb-3 -mt-3 min-h-[calc(100%+1.5rem)] bg-(--show-page) px-4 py-4 text-slate-950 dark:text-slate-50 sm:-mx-4 sm:-mt-4 sm:min-h-[calc(100%+1.75rem)] md:-mx-6 md:-mb-8 md:-mt-6 md:min-h-[calc(100%+3.5rem)] md:px-6 lg:-mx-8 lg:-mt-8 lg:min-h-[calc(100%+4rem)] lg:px-9 lg:py-6">
      <div className={cn("@container mx-auto max-w-[1180px] text-[0.9375rem] leading-normal tabular-nums", className)}>
        {children}
      </div>
    </div>
  );
}

/** Beside the attention list where there is room, below it where there is not. */
export const lowerGrid =
  "grid gap-7 @min-[900px]:has-[>[data-showroom-cash]]:grid-cols-[minmax(0,1fr)_280px] @min-[1080px]:gap-9 @min-[1080px]:has-[>[data-showroom-cash]]:grid-cols-[minmax(0,1fr)_316px]";

const SHAPES: CarShapeName[] = ["box", "mini", "hatch", "mini", "box", "hatch", "mini"];
const bar = "animate-pulse rounded-full bg-(--show-idle)/70 motion-reduce:animate-none";

function CarRowSkeleton() {
  return (
    <div className="grid gap-3 @min-[640px]:grid-cols-[108px_minmax(0,1fr)] @min-[640px]:gap-4 @min-[960px]:grid-cols-[126px_minmax(0,1fr)]">
      <div className="space-y-2">
        <div className={cn(bar, "h-4 w-16")} />
        <div className={cn(bar, "h-6 w-24")} />
      </div>
      <div className="grid animate-pulse grid-cols-3 gap-x-2 gap-y-4 motion-reduce:animate-none @min-[640px]:grid-cols-7 @min-[960px]:gap-x-3.5">
        {SHAPES.map((shape, index) => (
          <div key={index}>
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
    <div className="rounded-[26px] bg-(--show-panel) px-4 py-5 [--car-surface:var(--show-panel)] @min-[640px]:px-7 @min-[640px]:py-7 @min-[960px]:px-10">
      <div className={cn(bar, "mb-3 h-9 w-4/5 max-w-md")} />
      <div className={cn(bar, "mb-7 h-9 w-full max-w-lg")} />
      <CarRowSkeleton />
      <div className="mt-6 border-t border-(--show-rule) pt-6">
        <CarRowSkeleton />
      </div>
    </div>
  );
}

export function CashSkeleton() {
  return (
    <div data-showroom-cash className="min-h-72 rounded-[26px] bg-(--show-cash) p-6">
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
    <ShowroomFrame className="space-y-6">
      <p role="status" className="sr-only">
        {label}
      </p>
      <div aria-hidden className="space-y-6">
        <div className="flex min-h-11 items-center justify-between gap-4">
          <div className={cn(bar, "h-5 w-52")} />
          <div className={cn(bar, "h-11 w-28")} />
        </div>
        <SoldCarsSkeleton />
        <div className={lowerGrid}>
          <div className="space-y-4">
            <div className={cn(bar, "h-5 w-40")} />
            {[0, 1, 2, 3].map((row) => (
              <div key={row} className="flex items-center justify-between gap-6 border-t pt-4">
                <div className={cn(bar, "h-5 w-1/2")} />
                <div className={cn(bar, "h-11 w-28")} />
              </div>
            ))}
          </div>
          <CashSkeleton />
        </div>
      </div>
    </ShowroomFrame>
  );
}
