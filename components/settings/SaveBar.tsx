"use client";
import { useEffect, useRef, type ReactNode } from "react";

/** The end of a form on the page: one quiet line, the buttons, and why the last save was refused. */
export function SaveBar({ note, refused, children }: Readonly<{
  note: string;
  refused: string | null;
  children: ReactNode;
}>) {
  const reason = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (refused) reason.current?.focus();
  }, [refused]);
  return (
    <div className="mt-6 border-t pt-4">
      {refused && (
        <p ref={reason} role="alert" tabIndex={-1} className="mb-3 font-bold text-(--show-accent-text) outline-none">
          {refused}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3">
        <p className="min-w-0 flex-[1_1_14rem] text-[0.9375rem] text-muted-foreground">{note}</p>
        <div className="flex flex-wrap gap-2.5 max-[420px]:w-full max-[420px]:[&>*]:flex-1">{children}</div>
      </div>
    </div>
  );
}
