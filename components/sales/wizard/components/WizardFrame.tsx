"use client";
import { useEffect, useRef, type ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { PAGE_TITLE_ID, PageFrame, PageHead } from "@/components/page-kit/PageFrame";
import { mainButton, outlineButton } from "@/components/page-kit/styles";
import type { TranslationKey } from "@/lib/i18n/dictionaries";
import { cn } from "@/lib/utils";
import type { WizardStep } from "../readiness";

const STEPS: readonly (readonly [WizardStep, TranslationKey])[] = [
  [1, "WizStepCar"],
  [2, "WizStepPayment"],
  [3, "WizStepCustomer"],
  [4, "WizStepReview"],
];
export const STEP_NAMES = Object.fromEntries(STEPS) as Record<WizardStep, TranslationKey>;

const LOOKS = {
  DONE: "border-foreground font-semibold",
  NOW: "border-(--show-accent-text) font-extrabold text-(--show-accent-text)",
  LATER: "border-border font-semibold text-muted-foreground",
};
const WORDS = { DONE: "WizStepDone", NOW: "WizStepNow", LATER: "WizStepLater" } as const;

/** The look of <DealSteps>; here a finished step is also the way back to it. */
function StepBar({ step, onStep, disabled }: Readonly<{ step: WizardStep; onStep: (step: WizardStep) => void; disabled?: boolean }>) {
  const { t } = useLanguage();
  return (
    <ol
      aria-label={t("WizSteps")}
      data-testid="wizard-steps"
      className="mt-5 grid auto-cols-[minmax(min-content,1fr)] grid-flow-col gap-[5px] @min-[640px]:mt-7 @min-[640px]:gap-2"
    >
      {STEPS.map(([number, name]) => {
        let state: keyof typeof LOOKS = "LATER";
        if (number < step) state = "DONE";
        else if (number === step) state = "NOW";
        const words = (
          <>
            {t(name)}
            <span className="sr-only text-sm font-medium text-muted-foreground @min-[640px]:not-sr-only @min-[640px]:block">
              {" "}
              {t(WORDS[state])}
            </span>
          </>
        );
        return (
          <li
            key={number}
            data-step={number}
            data-state={state}
            aria-current={state === "NOW" ? "step" : undefined}
            className={cn(
              "min-w-0 border-t-[5px] text-sm leading-snug @min-[640px]:text-base @min-[640px]:leading-[1.6]",
              LOOKS[state]
            )}
          >
            {state === "DONE" ? (
              <button
                type="button"
                disabled={disabled}
                onClick={() => onStep(number)}
                className="flex min-h-11 w-full flex-col items-start pt-2 text-start enabled:hover:underline hover:underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--show-accent-text)"
              >
                {words}
              </button>
            ) : (
              <span className="block pt-2">{words}</span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** One page of the wizard: the way back, a question for a title, where we are, and what the step holds. */
export function WizardFrame({ title, step, onStep, onClose, closeDisabled, wide, children }: Readonly<{
  title: string;
  /** Without a step there is no bar: the unfinished quote and the ready page. */
  step?: WizardStep;
  onStep?: (step: WizardStep) => void;
  onClose: () => void;
  closeDisabled?: boolean;
  wide?: boolean;
  children: ReactNode;
}>) {
  const { t } = useLanguage();
  const page = useRef<HTMLDivElement>(null);
  const shown = useRef(title);
  // A new question starts at its top, for the eye and for a screen reader.
  useEffect(() => {
    if (shown.current === title) return;
    shown.current = title;
    document.getElementById(PAGE_TITLE_ID)?.focus({ preventScroll: true });
    page.current?.scrollIntoView?.({ block: "start" });
  }, [title]);

  return (
    <PageFrame className={wide ? "max-w-[960px]" : "max-w-[760px]"}>
      <div ref={page} className="[&_h1]:outline-none">
        <button
          type="button"
          onClick={onClose}
          disabled={closeDisabled}
          className="mb-2 inline-flex min-h-11 items-center gap-1.5 rounded-md text-[0.9375rem] font-semibold text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--show-accent-text) disabled:opacity-50"
        >
          <ArrowLeft aria-hidden className="size-4 rtl:rotate-180" />
          {t("QuoTitle")}
        </button>
        <PageHead title={title} />
        {step && onStep && <StepBar step={step} onStep={onStep} disabled={closeDisabled} />}
        <div className="mt-7">{children}</div>
      </div>
    </PageFrame>
  );
}

/** The step's way back and its one main button. On a phone the main button comes first, full width. */
export function StepFooter({ onBack, back, backDisabled, onNext, next, disabled, note }: Readonly<{
  onBack: () => void;
  back: string;
  backDisabled?: boolean;
  onNext?: () => void;
  next?: string;
  disabled?: boolean;
  /** Why the main button waits. */
  note?: string | null;
}>) {
  return (
    <div className="mt-7 border-t pt-5">
      {note && (
        <p role="status" className="mb-3 text-[0.9375rem] font-semibold text-muted-foreground">
          {note}
        </p>
      )}
      <div className="flex flex-col-reverse gap-3 @min-[640px]:flex-row @min-[640px]:justify-end">
        <button type="button" onClick={onBack} disabled={backDisabled} className={cn(outlineButton, "w-full disabled:opacity-50 @min-[640px]:w-auto")}>
          {back}
        </button>
        {onNext && (
          <button
            type="button"
            onClick={onNext}
            disabled={disabled}
            className={cn(mainButton, "w-full disabled:cursor-not-allowed disabled:opacity-50 @min-[640px]:w-auto")}
          >
            {next}
          </button>
        )}
      </div>
    </div>
  );
}
