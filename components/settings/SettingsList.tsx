"use client";
import { useId, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { panel, skeletonBar } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { cn } from "@/lib/utils";

/** Rows with thin lines, under a small title when the page has more than one list. */
export function SettingsList({ title, children }: Readonly<{ title?: string; children: ReactNode }>) {
  const id = useId();
  if (!title) return <ul className="border-t">{children}</ul>;
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="border-b pb-2 text-[1.0625rem] font-extrabold">
        {title}
      </h2>
      <ul>{children}</ul>
    </section>
  );
}

const STATUS = {
  good: "text-[#2c664c] dark:text-[#93d3b2]",
  quiet: "text-muted-foreground",
  warning: "text-(--show-amber-text)",
} as const;

/** One name on the list. Opening it shows what can be done with it. */
export function SettingsRow({ name, note, mark, status, children }: Readonly<{
  name: string;
  note?: ReactNode;
  /** A small picture before the name. */
  mark?: ReactNode;
  status?: { tone: keyof typeof STATUS; text: string };
  /** What can be done: a line of words, and <RowActions>. */
  children: ReactNode;
}>) {
  return (
    <li className="border-b">
      <details className="group/row">
        <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 rounded-lg px-1 py-3 focus-visible:outline-2 focus-visible:outline-(--show-accent-text) @min-[560px]:gap-5 [&::-webkit-details-marker]:hidden">
          {mark && (
            <span aria-hidden className="grid w-7 shrink-0 place-items-center @min-[560px]:w-10">
              {mark}
            </span>
          )}
          <span className="grid min-w-0 flex-1 items-center gap-x-4 [overflow-wrap:anywhere] @min-[560px]:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
            <span className="min-w-0">
              <span className="block text-[1.0625rem] font-bold leading-normal">
                <bdi>{name}</bdi>
              </span>
              {note && <span className="block text-[0.9375rem] text-muted-foreground">{note}</span>}
            </span>
            {status && (
              <span className={cn("flex items-center gap-2 text-[0.9375rem] font-semibold", STATUS[status.tone])}>
                <span aria-hidden className="size-2 shrink-0 rounded-full bg-current" />
                {status.text}
              </span>
            )}
          </span>
          <ChevronDown
            aria-hidden
            className="size-5 shrink-0 text-muted-foreground transition-transform group-open/row:rotate-180 motion-reduce:transition-none"
          />
        </summary>
        <div className={cn("space-y-3 px-1 pb-5 pt-1", mark && "@min-[560px]:ps-16")}>{children}</div>
      </details>
    </li>
  );
}

/** The buttons of an open row. */
export function RowActions({ children }: Readonly<{ children: ReactNode }>) {
  return <div className="flex flex-wrap gap-2.5">{children}</div>;
}

/** Nothing on the list yet: what it is for, and how to start. */
export function EmptyList({ picture, title, note, children }: Readonly<{
  picture?: ReactNode;
  title: string;
  note: string;
  /** The buttons to start with. */
  children: ReactNode;
}>) {
  return (
    <section className={cn(panel, "flex flex-col items-center px-[18px] py-10 text-center @min-[640px]:px-8")}>
      {picture && (
        <div aria-hidden className="mb-3 flex items-end justify-center gap-2">
          {picture}
        </div>
      )}
      <h2 className="text-balance text-[1.375rem] font-extrabold leading-[1.35]">{title}</h2>
      <p className="mt-1 max-w-[30rem] text-pretty">{note}</p>
      <div className="mt-5 flex flex-wrap justify-center gap-2.5">{children}</div>
    </section>
  );
}

/** The list while it loads. */
export function ListBones() {
  const { t } = useLanguage();
  return (
    <div>
      <p role="status" className="sr-only">
        {t("SetListLoading")}
      </p>
      <div aria-hidden className="border-t">
        {[0, 1, 2, 3].map((row) => (
          <div key={row} className="flex min-h-16 items-center gap-6 border-b px-1 py-3">
            <div className={cn(skeletonBar, "h-5 w-2/5")} />
            <div className={cn(skeletonBar, "ms-auto h-4 w-24")} />
          </div>
        ))}
      </div>
    </div>
  );
}
