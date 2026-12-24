import type { ReactNode } from "react";

/** The head of one part of a settings page: its name, a quiet line, and its button. */
export function SectionHead({ id, title, note, action }: Readonly<{
  /** Names the section. */
  id: string;
  title: string;
  note?: ReactNode;
  action?: ReactNode;
}>) {
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-x-5 gap-y-3">
      <div className="min-w-0">
        <h2 id={id} className="text-[1.1875rem] font-extrabold leading-[1.35]">
          {title}
        </h2>
        {note && <p className="text-[0.9375rem] text-muted-foreground">{note}</p>}
      </div>
      {action}
    </div>
  );
}
