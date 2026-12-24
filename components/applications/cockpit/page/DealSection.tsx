import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import type { SectionSummary } from "./dealSectionSummaries";
import { sectionButtonId, sectionId, type DealSectionKey } from "./useDealSections";

/** One closed section. Closing it hides what is inside and never unmounts it, so a started form is not lost. */
export function DealSection({ section, title, summary, open, onToggle, children }: Readonly<{
  section: DealSectionKey;
  title: string;
  summary: SectionSummary;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}>) {
  return (
    <section className="border-b" data-testid={`deal-section-${section}`}>
      <h3>
        <button
          type="button"
          id={sectionButtonId(section)}
          aria-expanded={open}
          aria-controls={sectionId(section)}
          onClick={onToggle}
          className="relative flex min-h-[60px] w-full flex-col items-stretch rounded-md px-1 py-4 pe-9 text-start focus-visible:outline-3 focus-visible:outline-(--show-accent-text) @min-[640px]:flex-row @min-[640px]:items-center @min-[640px]:gap-4"
        >
          <span className="font-bold @min-[640px]:min-w-[180px] @min-[640px]:text-lg">{title}</span>
          <span
            className={cn(
              "min-w-0 flex-1 break-words",
              summary.missing ? "font-bold text-(--show-amber-text)" : "font-medium text-muted-foreground",
            )}
          >
            {summary.text}
          </span>
          <ChevronDown
            aria-hidden
            strokeWidth={2.4}
            className={cn(
              "absolute end-1.5 top-6 size-[18px] transition-transform motion-reduce:transition-none @min-[640px]:top-1/2 @min-[640px]:-mt-[9px]",
              open && "rotate-180",
            )}
          />
        </button>
      </h3>
      <div id={sectionId(section)} hidden={!open} className="space-y-6 px-1 pb-6">
        {children}
      </div>
    </section>
  );
}
