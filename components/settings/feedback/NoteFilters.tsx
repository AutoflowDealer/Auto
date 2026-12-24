"use client";
import { outlineButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { cn } from "@/lib/utils";
import type { Kind, State } from "./noteFacts";

const KINDS: readonly (readonly [Kind, string])[] = [["ALL", "TellAll"], ["BUG", "TellProblems"], ["FEATURE", "TellIdeas"]];
const STATES: readonly (readonly [State, string])[] = [["ALL", "TellAnyState"], ["OPEN", "TellOpenOnly"], ["CLOSED", "TellClosedOnly"]];

const pressed = "aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-(--show-page)";

/** What to show: the kind of note, and whether it is still open. The two work together. */
export function NoteFilters({ kind, state, onKind, onState }: Readonly<{
  kind: Kind;
  state: State;
  onKind: (kind: Kind) => void;
  onState: (state: State) => void;
}>) {
  const { t } = useLanguage();
  return (
    <div className="flex flex-wrap gap-x-8 gap-y-3">
      <Choices label={t("TellKind")} options={KINDS} chosen={kind} onChoose={onKind} />
      <Choices label={t("TellState")} options={STATES} chosen={state} onChoose={onState} />
    </div>
  );
}

function Choices<T extends string>({ label, options, chosen, onChoose }: Readonly<{
  label: string;
  options: readonly (readonly [T, string])[];
  chosen: T;
  onChoose: (value: T) => void;
}>) {
  const { t } = useLanguage();
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map(([value, key]) => (
        <button
          key={value}
          type="button"
          aria-pressed={chosen === value}
          onClick={() => onChoose(value)}
          className={cn(outlineButton, pressed, "px-4")}
        >
          {t(key)}
        </button>
      ))}
    </div>
  );
}
