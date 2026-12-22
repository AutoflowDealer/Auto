import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * The page's own surface: warm colours, and Cairo in both languages. The app's
 * text, line and card tokens are re-pointed here, so shared classes such as
 * `text-muted-foreground` and `border-t` turn warm inside it and nowhere else.
 *
 * It cancels the shell's padding on <main> (the same steps, see
 * app/(dashboard)/[orgId]/layout.tsx) so the page colour reaches the edges, then
 * sets its own. Its parts measure this container, not the window.
 */
export function PageFrame({ children, className }: Readonly<{ children: ReactNode; className?: string }>) {
  return (
    <div className="showroom -mx-3 -mb-3 -mt-3 min-h-[calc(100%+1.5rem)] bg-(--show-page) px-4 py-4 font-cairo text-(--show-ink) [--border:var(--show-rule)] [--card:var(--show-page)] [--foreground:var(--show-ink)] [--muted-foreground:#6b605a] dark:[--muted-foreground:#bcaea5] sm:-mx-4 sm:-mt-4 sm:min-h-[calc(100%+1.75rem)] md:-mx-6 md:-mb-8 md:-mt-6 md:min-h-[calc(100%+3.5rem)] md:px-6 lg:-mx-8 lg:-mt-8 lg:min-h-[calc(100%+4rem)] lg:px-9 lg:py-6">
      <div
        className={cn("@container mx-auto max-w-[1180px] text-base font-medium leading-[1.6] tabular-nums", className)}
      >
        {children}
      </div>
    </div>
  );
}

/** What this page is, one quiet line about it, and its main button. */
export function PageHead({ name, title, note, action }: Readonly<{
  /** The page's name for screen readers, where the title shows something else. */
  name?: string;
  title: ReactNode;
  note?: ReactNode;
  action?: ReactNode;
}>) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3">
      <div className="min-w-0">
        <h1 className="text-balance text-xl font-extrabold leading-[1.35] @min-[640px]:text-[1.625rem]">
          {name && <span className="sr-only">{name}</span>}
          <span>{title}</span>
        </h1>
        {note && <p className="text-[0.9375rem] text-muted-foreground">{note}</p>}
      </div>
      {action}
    </header>
  );
}
