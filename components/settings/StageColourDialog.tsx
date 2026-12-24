"use client";
import { useId, useState } from "react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { SettingsDialog } from "./SettingsDialog";
import { inText } from "./settingsChange";

const COLOURS = [
  ["#b4412c", "SetColourBrick"],
  ["#e08a1e", "SetColourAmber"],
  ["#2c664c", "SetColourGreen"],
  ["#c9bdb4", "SetColourGrey"],
] as const;

/** The stage's colour. The name beside it says what it is, so the dot is only a picture. */
export function StageDot({ colour, className }: Readonly<{ colour?: string; className?: string }>) {
  return (
    <span
      aria-hidden
      className={cn("block size-[18px] shrink-0 rounded-full border border-foreground/20 bg-(--show-idle)", className)}
      style={colour ? { backgroundColor: colour } : undefined}
    />
  );
}

/** Chooses one of a few colours. One saved earlier outside these stays the choice until another is taken. */
export function StageColourDialog({ name, colour, onSave, onClose }: Readonly<{
  name: string;
  colour?: string;
  onSave: (colour: string) => Promise<unknown>;
  onClose: () => void;
}>) {
  const { t } = useLanguage();
  const group = useId();
  // The colour the dialog opened with: a colleague's change meanwhile does not move the choices.
  const [now] = useState(colour?.toLowerCase());
  const [chosen, setChosen] = useState(now);
  const isOffered = COLOURS.some(([value]) => value === now);
  const choices: (readonly [string, string])[] = COLOURS.map(([value, word]) => [value, t(word)]);
  if (now && !isOffered) choices.unshift([now, t("SetColourNow")]);

  async function save() {
    if (!chosen || chosen === now) return null;
    await onSave(chosen);
    return interpolate(t("SetStageColourSaved"), { name: inText(name) });
  }
  return (
    <SettingsDialog title={t("SetStageColourTitle")} name={name} note={t("SetStageColourNote")} ok={t("SetStageColourOk")} onSave={save} onClose={onClose}>
      <fieldset className="min-w-0 sm:col-span-full">
        <legend className="mb-1.5 font-bold">{t("SetStageColourLabel")}</legend>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8.5rem),1fr))] gap-2">
          {choices.map(([value, word]) => (
            <label
              key={value}
              className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border border-input px-3.5 py-2 font-semibold transition-colors hover:border-foreground has-checked:border-(--show-accent-text) has-checked:bg-(--show-panel) has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-(--show-accent-text)"
            >
              <input type="radio" name={group} value={value} checked={chosen === value} onChange={() => setChosen(value)} className="sr-only" />
              <StageDot colour={value} />
              {word}
            </label>
          ))}
        </div>
      </fieldset>
    </SettingsDialog>
  );
}
