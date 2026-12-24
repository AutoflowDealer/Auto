"use client";

import type { ReactNode } from "react";
import { outlineButton, panel } from "@/components/page-kit/styles";
import { cn } from "@/lib/utils";

/** The search box of either list. */
export function SearchBox({ label, hint, value, onChange }: Readonly<{
  /** What it searches, for a screen reader; the hint inside the box is shorter. */
  label: string;
  hint: string;
  value: string;
  onChange: (value: string) => void;
}>) {
  return (
    <input
      type="text"
      enterKeyHint="search"
      autoComplete="off"
      aria-label={label}
      placeholder={hint}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="min-h-11 min-w-0 flex-[1_1_230px] rounded-full border border-input bg-(--show-page) px-[18px] py-1.5 placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-(--show-accent-text) @min-[640px]:max-w-[340px]"
    />
  );
}

/** One answer out of a few, all in view. */
export function ChoicePills<T extends string>({ label, value, options, onChange }: Readonly<{
  label: string;
  value: T;
  options: readonly (readonly [value: T, label: string])[];
  onChange: (value: T) => void;
}>) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map(([id, text]) => (
        <button
          key={id}
          type="button"
          aria-pressed={id === value}
          onClick={() => onChange(id)}
          className={cn(
            outlineButton,
            "px-4 aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-(--show-page)"
          )}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

/** A list with nothing to show: what is so, and what to do about it. */
export function EmptyNote({ title, children }: Readonly<{ title: string; children?: ReactNode }>) {
  return (
    <div className={cn(panel, "px-[18px] py-[22px] @min-[640px]:p-8")}>
      <p className="text-[1.3125rem] font-extrabold leading-[1.35]">{title}</p>
      {children && <p className="mt-1 text-muted-foreground">{children}</p>}
    </div>
  );
}
