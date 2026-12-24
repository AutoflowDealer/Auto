import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { outlineButton, skeletonBar } from "./styles";

const rowGrid =
  "grid grid-cols-[minmax(0,1fr)_8.5rem] items-center gap-x-3.5 gap-y-2 border-t py-3.5 last:border-b @min-[340px]:grid-cols-[minmax(0,1fr)_158px] @min-[640px]:grid-cols-[minmax(0,1fr)_178px_140px] @min-[640px]:gap-x-4 @min-[1080px]:grid-cols-[minmax(0,1fr)_190px_158px] @min-[1080px]:gap-x-[22px]";

/** Where to do it: a page, or a dialog opened in place. */
export type RowAction = { label: string } & ({ href: string } | { onPress: () => void });

/** One thing to do: what it is, who has it, a picture of how much, and where to do it. */
export function TodoRow({ title, person, detail, unchecked, picture, action }: Readonly<{
  title: ReactNode;
  /** Who has it now, said first on the line under the title. */
  person?: ReactNode;
  detail?: ReactNode;
  /** What could not be checked, in words: neither a complete row nor a failed one. */
  unchecked?: string;
  picture?: ReactNode;
  /** Absent for someone who may see it but not act on it. */
  action?: RowAction;
}>) {
  const button = cn(outlineButton, "px-2");
  return (
    <li className={rowGrid}>
      <div className="col-span-full min-w-0 @min-[640px]:col-span-1">
        <p className="font-bold">{title}</p>
        {(person || detail) && (
          <p className="text-sm text-muted-foreground">
            {person}
            {detail}
          </p>
        )}
        {unchecked && <p className="text-sm text-(--show-amber-text)">{unchecked}</p>}
      </div>
      {(picture || action) && <div className="min-w-0">{picture}</div>}
      {action &&
        ("href" in action ? (
          <Link prefetch={false} href={action.href} className={button}>
            {action.label}
          </Link>
        ) : (
          <button type="button" aria-haspopup="dialog" onClick={action.onPress} className={button}>
            {action.label}
          </button>
        ))}
    </li>
  );
}

export function TodoRowSkeleton() {
  return (
    <li aria-hidden className={rowGrid}>
      <div className="col-span-full space-y-2 @min-[640px]:col-span-1">
        <div className={cn(skeletonBar, "h-5 w-3/5")} />
        <div className={cn(skeletonBar, "h-4 w-4/5")} />
      </div>
      <div />
      <div className={cn(skeletonBar, "h-11")} />
    </li>
  );
}
