"use client";
import { useId } from "react";

/** A calendar day, in the browser's own picker. */
export function DateField({ label, hint, error, value, min, max, onChange }: Readonly<{
  label: string;
  hint?: string;
  error?: string;
  value: string;
  min?: string;
  max?: string;
  onChange: (value: string) => void;
}>) {
  const id = useId();
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1.5 block font-bold">{label}</label>
      <input
        id={id}
        type="date"
        required
        min={min}
        max={max}
        value={value}
        aria-invalid={error ? true : undefined}
        aria-describedby={[hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || undefined}
        onChange={(event) => onChange(event.target.value)}
        className="min-h-11 w-full min-w-0 rounded-xl border border-input bg-(--show-page) px-3.5 py-2 font-medium focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-(--show-accent-text) aria-invalid:border-(--show-accent-text) dark:[color-scheme:dark]"
      />
      {hint && <p id={`${id}-hint`} className="mt-1 text-[0.9375rem] text-muted-foreground">{hint}</p>}
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-1 text-[0.9375rem] font-bold text-(--show-accent-text)">{error}</p>
      )}
    </div>
  );
}

/** What stopped a window from sending, or what the server said. It stays until the next try. */
export function Refusal({ children }: Readonly<{ children: string | null }>) {
  if (!children) return null;
  return <p role="alert" className="font-bold text-(--show-accent-text) sm:col-span-full">{children}</p>;
}
