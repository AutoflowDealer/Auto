"use client";
import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

/** A list of <ClosedRow>s, with a line above the first. */
export function ClosedRows({ children, className }: Readonly<{ children: ReactNode; className?: string }>) {
  return <div className={cn("border-t", className)}>{children}</div>;
}

/**
 * Details that are not needed to know what to do: a name, one short answer, and the rest once
 * opened. What it holds is made only then, so a read inside it starts when someone asks for it.
 */
export function ClosedRow({ title, summary, line, startOpen = false, keepOnceOpened = false, group, children }: Readonly<
  {
    startOpen?: boolean;
    /** For a row someone types in: closing it hides what it holds, and does not throw it away. */
    keepOnceOpened?: boolean;
    /** Rows with the same group: opening one closes the others. */
    group?: string;
    children: ReactNode;
  } & (
    | {
        title: string;
        /** The short answer, which stays in view beside the title. */
        summary?: ReactNode;
        line?: never;
      }
    /** The whole line, for a row with columns of its own. */
    | { line: ReactNode; title?: never; summary?: never }
  )
>) {
  const [open, setOpen] = useState(startOpen);
  const [wasOpened, setWasOpened] = useState(startOpen);
  function toggle(now: boolean) {
    setOpen(now);
    if (now) setWasOpened(true);
  }
  return (
    <details name={group} open={open} onToggle={(event) => toggle(event.currentTarget.open)} className="border-b">
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-lg px-1 py-3 focus-visible:outline-2 focus-visible:outline-(--show-accent-text) [&::-webkit-details-marker]:hidden">
        {line ?? (
          <span className="grid min-w-0 flex-1 gap-x-4 [overflow-wrap:anywhere] @min-[640px]:grid-cols-[13.5rem_minmax(0,1fr)]">
            <span className="text-[1.0625rem] font-extrabold">{title}</span>
            {summary && <span className="text-muted-foreground">{summary}</span>}
          </span>
        )}
        <ChevronDown
          aria-hidden
          className={cn("size-5 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none", open && "rotate-180")}
        />
      </summary>
      {(open || (keepOnceOpened && wasOpened)) && <div className="space-y-4 px-1 pb-6 pt-1 [overflow-wrap:anywhere]">{children}</div>}
    </details>
  );
}
