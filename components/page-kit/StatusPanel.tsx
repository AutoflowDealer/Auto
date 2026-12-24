import { Fragment, type ReactNode } from "react";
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

type Values = Readonly<Record<string, string | number>>;

/** A number like D-001042, which a browser would otherwise cut at its hyphen. */
const ONE_PIECE = /^[A-Z]{1,4}-\d{1,12}$/;

/** Each value goes in after the text is read for its marks, and stands apart from the text's direction. */
export function withValues(text: string, values: Values): ReactNode {
  return text.split(/(\{\w+\})/).map((piece, index) => {
    const name = /^\{(\w+)\}$/.exec(piece)?.[1];
    if (name === undefined || !Object.hasOwn(values, name)) return piece;
    const value = values[name];
    return (
      <bdi key={index} className={ONE_PIECE.test(String(value)) ? "whitespace-nowrap" : undefined}>
        {value}
      </bdi>
    );
  });
}

/** What is true now, in one sentence, over a picture of the real things. */
export function StatusPanel({ id, turn, calm, sentence, values = {}, className, children }: Readonly<{
  /** The sentence's id, which names the section. */
  id: string;
  /** Whose turn it is, over the sentence. */
  turn?: ReactNode;
  /** Nothing is needed: `turn` is said in green. */
  calm?: boolean;
  /** Its [bracketed] words take the accent colour. */
  sentence: string;
  /** What fills the sentence's {places}. Stored names belong here: their own brackets are left alone. */
  values?: Values;
  className?: string;
  children: ReactNode;
}>) {
  return (
    <section
      aria-labelledby={id}
      className={cn(panel, "px-[18px] py-[22px] @min-[640px]:p-8", className)}
    >
      {turn && (
        <p className={cn("mb-1 font-bold", calm ? "text-[#2c664c] dark:text-[#93d3b2]" : "text-(--show-accent-text)")}>
          {turn}
        </p>
      )}
      <h2
        id={id}
        className="mb-4 text-balance text-[1.3125rem] font-extrabold leading-[1.35] @min-[320px]:text-[1.5625rem] @min-[640px]:mb-5 @min-[640px]:text-[2.125rem]"
      >
        {headlineParts(sentence).map((part, index) =>
          part.accent ? (
            <span key={index} className="text-(--show-accent-text)">
              {withValues(part.text, values)}
            </span>
          ) : (
            // Not in an element of its own: some readers drop the space at the end of one, and join two words.
            <Fragment key={index}>{withValues(part.text, values)}</Fragment>
          ),
        )}
      </h2>
      {children}
    </section>
  );
}

/** Nothing is needed, said in green. Only when everything this page checks was read whole. */
export function CalmLine({ children }: Readonly<{ children: ReactNode }>) {
  return (
    // The mark tells the screen check (playwright/role-audit/readiness.ts) that a page with no button or link is ready.
    <p data-testid="calm-line" className="flex items-center gap-3 rounded-[18px] bg-[#eaf3ee] px-5 py-3.5 font-bold text-[#2c664c] dark:bg-[#1a2b22] dark:text-[#93d3b2]">
      <Check aria-hidden strokeWidth={3} className="size-5 shrink-0" />
      {children}
    </p>
  );
}
