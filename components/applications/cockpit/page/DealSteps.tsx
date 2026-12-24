import { cn } from "@/lib/utils";
import type { JourneyStep, JourneyStepState } from "./dealPageJourney";
import type { T } from "./dealPageText";

const LOOK: Record<JourneyStepState, { word: string; className: string }> = {
  DONE: { word: "DealPageStepDone", className: "border-foreground font-semibold" },
  NOW: { word: "DealPageStepNow", className: "border-(--show-accent-text) font-extrabold text-(--show-accent-text)" },
  LATER: { word: "DealPageStepLater", className: "border-border font-semibold text-muted-foreground" },
  STOPPED: { word: "DealPageStepStopped", className: "border-muted-foreground font-extrabold" },
  NEVER: { word: "DealPageStepNever", className: "border-border font-semibold text-muted-foreground" },
};

/** Where the deal is. The step it is on also carries `aria-current`, and every state is a word, not only a colour. */
export function DealSteps({ steps, t }: Readonly<{ steps: readonly JourneyStep[]; t: T }>) {
  return (
    <ol
      aria-label={t("DealPageSteps")}
      data-testid="deal-steps"
      className="mt-5 grid auto-cols-fr grid-flow-col gap-[5px] @min-[640px]:mt-7 @min-[640px]:gap-2"
    >
      {steps.map(({ key, state }) => (
        <li
          key={key}
          data-step={key}
          data-state={state}
          aria-current={state === "NOW" ? "step" : undefined}
          className={cn(
            "min-w-0 border-t-[5px] pt-2 text-sm leading-snug @min-[640px]:text-base @min-[640px]:leading-[1.6]",
            LOOK[state].className,
          )}
        >
          {t(`DealPageStep${key}`)}
          <span className="sr-only text-sm font-medium text-muted-foreground @min-[640px]:not-sr-only @min-[640px]:block">
            {t(LOOK[state].word)}
          </span>
        </li>
      ))}
    </ol>
  );
}
