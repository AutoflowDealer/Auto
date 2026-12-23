import type { ReactNode } from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { panel } from "./styles";

/** Texts mark the coloured words with [square brackets]. */
export function headlineParts(text: string): { text: string; accent: boolean }[] {
  return text
    .split(/(\[[^\]]*\])/)
    .filter(Boolean)
    .map((part) =>
      part.startsWith("[") ? { text: part.slice(1, -1), accent: true } : { text: part, accent: false },
    );
}

/** What is true now, in one sentence, over a picture of the real things. */
export function StatusPanel({ id, sentence, className, children }: Readonly<{
  /** The sentence's id, which names the section. */
  id: string;
  /** Its [bracketed] words take the accent colour. */
  sentence: string;
  className?: string;
  children: ReactNode;
}>) {
  return (
    <section
      aria-labelledby={id}
      className={cn(panel, "px-[18px] py-[22px] @min-[640px]:p-8", className)}
    >
      <h2
        id={id}
        className="mb-4 text-balance text-[1.3125rem] font-extrabold leading-[1.35] @min-[320px]:text-[1.5625rem] @min-[640px]:mb-5 @min-[640px]:text-[2.125rem]"
      >
        {headlineParts(sentence).map((part) => (
          <span key={part.text} className={part.accent ? "text-(--show-accent-text)" : undefined}>
            {part.text}
          </span>
        ))}
      </h2>
      {children}
    </section>
  );
}

/** Nothing is needed, said in green. Only when everything this page checks was read whole. */
export function CalmLine({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <p className="flex items-center gap-3 rounded-[18px] bg-[#eaf3ee] px-5 py-3.5 font-bold text-[#2c664c] dark:bg-[#1a2b22] dark:text-[#93d3b2]">
      <Check aria-hidden strokeWidth={3} className="size-5 shrink-0" />
      {children}
    </p>
  );
}
