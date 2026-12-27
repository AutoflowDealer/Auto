"use client";
import { useId, useState } from "react";
import { cn } from "@/lib/utils";

export const fieldControl =
  "min-h-11 w-full min-w-0 rounded-xl border border-input bg-(--show-page) px-3.5 py-2 text-base font-medium placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-(--show-accent-text) aria-invalid:border-(--show-accent-text) dark:[color-scheme:dark]";

const shownFor = (value: number) => (value > 0 ? String(value) : "");

/** What is missing, said next to the field it belongs to. */
export function FieldError({ id, children }: Readonly<{ id?: string; children: string }>) {
  return (
    <p id={id} role="alert" className="mt-1.5 text-[0.9375rem] font-bold text-(--show-accent-text)">
      {children}
    </p>
  );
}

/**
 * A figure the person types. It keeps what was typed ("12." is a figure being
 * written) and follows the sale when the figure changes somewhere else.
 */
export function NumberField({ label, name, value, onChange, hint, error, step = "0.001", hideLabel }: Readonly<{
  label: string;
  name: string;
  value: number;
  onChange: (value: number) => void;
  hint?: string;
  error?: string | null;
  step?: string;
  hideLabel?: boolean;
}>) {
  const id = useId();
  const [text, setText] = useState(shownFor(value));
  // Adjusted while rendering, as React documents for state that follows a prop.
  if ((Number(text) || 0) !== value) setText(shownFor(value));
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ");

  return (
    <div className="min-w-0">
      <label htmlFor={id} className={cn("mb-1.5 block font-bold", hideLabel && "sr-only")}>
        {label}
      </label>
      <input
        id={id}
        name={name}
        type="number"
        inputMode="decimal"
        min={0}
        step={step}
        value={text}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy || undefined}
        // A turn of the wheel over a figure must not change it.
        onWheel={(event) => event.currentTarget.blur()}
        onChange={(event) => {
          setText(event.target.value);
          onChange(Number(event.target.value) || 0);
        }}
        className={fieldControl}
      />
      {hint && (
        <p id={`${id}-hint`} className="mt-1.5 text-[0.9375rem] text-muted-foreground">
          {hint}
        </p>
      )}
      {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
    </div>
  );
}
