"use client";
import { useId } from "react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { interpolate } from "@/lib/i18n/interpolate";
import { COLOURS } from "./places";

/** Four colours, and the dealership's own one when it is another. */
export function ColourField({ stored, value, onChange, error }: Readonly<{
  stored: string;
  value: string;
  onChange: (colour: string) => void;
  error?: string;
}>) {
  const { t } = useLanguage();
  const name = useId();
  const isOffered = COLOURS.some(({ hex }) => hex === stored.toLowerCase());
  const choices = [
    ...(stored && !isOffered ? [{ hex: stored, label: interpolate(t("SetDetColourOwn"), { colour: stored }) }] : []),
    ...COLOURS.map(({ id, hex }) => ({ hex: isOffered && hex === stored.toLowerCase() ? stored : hex, label: t(`SetDetColour_${id}`) })),
  ];
  return (
    <fieldset
      className="min-w-0 outline-none sm:col-span-full"
      // A plain group cannot be called invalid; a group of radio buttons can.
      {...(error ? { role: "radiogroup", "aria-invalid": true, "aria-describedby": `${name}-error`, tabIndex: -1 } : {})}
    >
      <legend className="mb-1.5 font-bold">{t("SetDetColour")}</legend>
      <div className="flex flex-wrap gap-2">
        {choices.map(({ hex, label }) => (
          <label
            key={hex}
            className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border border-input px-3.5 py-2 font-semibold transition-colors hover:border-foreground has-checked:border-foreground has-checked:bg-foreground has-checked:text-(--show-page) has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-(--show-accent-text)"
          >
            <input type="radio" name={name} value={hex} checked={value === hex} onChange={() => onChange(hex)} className="sr-only" />
            <span aria-hidden className="size-5 shrink-0 rounded-full ring-1 ring-white/70" style={{ backgroundColor: hex }} />
            {label}
          </label>
        ))}
      </div>
      {error && (
        <p id={`${name}-error`} role="alert" className="mt-1.5 text-[0.9375rem] font-bold text-(--show-accent-text)">
          {error}
        </p>
      )}
    </fieldset>
  );
}
