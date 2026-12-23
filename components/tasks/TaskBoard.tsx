import { useEffect, type ReactNode } from "react";
import type { Id } from "@/convex/_generated/dataModel";
import { outlineButton, panel, skeletonBar } from "@/components/page-kit/styles";
import { cn } from "@/lib/utils";
import type { RowContext } from "./TaskList";
import type { Said, Scope } from "./taskWords";

/** What the board of open tasks and the one of finished tasks share. */

export const quietLink =
  "inline-flex min-h-11 items-center text-muted-foreground underline decoration-(--show-pill) underline-offset-4 hover:text-foreground";
export const pressed = "aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-(--show-page)";

export type BoardProps = Readonly<{
  orgId: Id<"organizations">;
  me: Id<"users">;
  scope: Scope;
  onScope: (scope: Scope) => void;
  context: Omit<RowContext, "named" | "said">;
  /** The words and the dealership's clock: the one this board's read said, or else one known from elsewhere. */
  say: (timeZone: string | null, dayStart?: number) => Said;
  /** The dealership's settings, which may say the clock, are not here yet. */
  settingsComing: boolean;
  /** Keeps a clock a read said, for when the other board's read fails. */
  onTimeZone: (timeZone: string) => void;
  /** The open dialog, on the same clock as the page it was opened from. */
  dialogs: (said: Said) => ReactNode;
}>;

export function useKeptTimeZone(timeZone: string | null, onTimeZone: BoardProps["onTimeZone"]) {
  useEffect(() => {
    if (timeZone) onTimeZone(timeZone);
  }, [timeZone, onTimeZone]);
}

export function ScopeSwitch({ scope, onScope, t }: Pick<BoardProps, "scope" | "onScope"> & Pick<Said, "t">) {
  return (
    <div role="group" aria-label={t("WorkWhose")} className="flex flex-wrap gap-2">
      {(["mine", "team"] as const).map((one) => (
        <button
          key={one}
          type="button"
          aria-pressed={scope === one}
          onClick={() => onScope(one)}
          className={cn(outlineButton, pressed)}
        >
          {t(one === "mine" ? "WorkMine" : "WorkTeam")}
        </button>
      ))}
    </div>
  );
}

export function BoardSkeleton({ label }: Readonly<{ label: string }>) {
  return (
    <div className="space-y-7">
      <p role="status" className="sr-only">
        {label}
      </p>
      <div aria-hidden className={cn(panel, "space-y-4 px-[18px] py-[22px] @min-[640px]:p-8")}>
        <div className={cn(skeletonBar, "h-5 w-1/3")} />
        <div className={cn(skeletonBar, "h-9 w-4/5")} />
        <div className={cn(skeletonBar, "h-5 w-1/2")} />
        <div className={cn(skeletonBar, "h-11 w-40")} />
      </div>
      <div aria-hidden>
        {[0, 1, 2, 3].map((row) => (
          <div key={row} className="flex items-center justify-between gap-6 border-t py-4">
            <div className="flex-1 space-y-2">
              <div className={cn(skeletonBar, "h-5 w-1/2")} />
              <div className={cn(skeletonBar, "h-4 w-1/3")} />
            </div>
            <div className={cn(skeletonBar, "h-11 w-24")} />
          </div>
        ))}
      </div>
    </div>
  );
}

/** Nothing was read: said so, never shown as an empty list. */
export function LoadFailure({ said: { t }, onRetry }: Readonly<{ said: Pick<Said, "t">; onRetry: () => void }>) {
  return (
    <div role="alert" className={cn(panel, "px-[18px] py-[22px] @min-[640px]:p-8")}>
      <p className="text-lg font-bold">{t("WorkFailed")}</p>
      <button type="button" onClick={onRetry} className={cn(outlineButton, "mt-4")}>
        {t("WorkRetry")}
      </button>
    </div>
  );
}
