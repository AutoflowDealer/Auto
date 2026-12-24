import type { ReactNode } from "react";
import { outlineButton } from "@/components/page-kit/styles";
import { cn } from "@/lib/utils";

/** The inside of an opened section of the deal page: plain rows in the page's own type sizes, never a box in a box. */

/** What a group of rows sits in, so a figure never drifts far from its label. */
export const rowList = "max-w-[640px]";
export const rowLine = "border-b border-dashed py-2 last:border-b-0";
/** A sentence under or above the rows. */
export const sectionNote = "max-w-[62ch] text-muted-foreground";
/** The quiet second line of a row. */
export const rowNote = "text-sm font-normal text-muted-foreground";
export const rowWarning = "font-semibold text-(--show-amber-text)";
/** A group inside a section that holds more than one. Never repeats the section's own title. */
export const groupHeading = "font-bold";
/** Laid over the app's own <Button variant="outline">. */
export const rowButton = cn(outlineButton, "h-auto w-fit whitespace-normal text-base shadow-none");

/**
 * "9,000 د.أ": the number, then its currency, in the direction the currency is written in. Beside an Arabic currency a
 * minus would jump to the far side of its digits, so a signed number is isolated on its own.
 */
export function Amount({ children, testId }: Readonly<{ children: string; testId?: string }>) {
  const gap = /^\d/.test(children) ? -1 : children.lastIndexOf(" ");
  return (
    <bdi className="whitespace-nowrap tabular-nums" data-testid={testId}>
      {gap === -1 ? children : <><bdi dir="ltr">{children.slice(0, gap)}</bdi>{children.slice(gap)}</>}
    </bdi>
  );
}

/** One row: its label and quiet second line at the start, its value at the end. Goes inside a `<dl>`. */
export function Row({ label, note, strong = false, testId, children }: Readonly<{
  label: ReactNode;
  note?: ReactNode;
  /** The row the others add up to. */
  strong?: boolean;
  testId?: string;
  children: ReactNode;
}>) {
  return (
    <div className={cn("flex items-baseline justify-between gap-5", rowLine, strong && "text-lg")} data-testid={testId}>
      <dt className={cn("min-w-0 break-words", strong && "font-extrabold")}>
        {label}
        {note && <span className={cn("block", rowNote)}>{note}</span>}
      </dt>
      <dd className={cn("max-w-[60%] shrink-0 break-words text-end", strong ? "font-extrabold" : "font-bold")}>{children}</dd>
    </div>
  );
}
