/** Parts that the accounting pages share. */
import { useRef } from "react";
import Link from "next/link";
import type { Wording } from "@/components/dashboard/showroom/wording";
import { outlineButton } from "@/components/page-kit/styles";
import { cn } from "@/lib/utils";
import { accountingHref } from "../accountingParts";

/** A quiet button or link beside the outlined one. */
export const quietAction =
  "inline-flex min-h-11 items-center rounded-lg px-1 font-semibold underline decoration-(--show-pill-hover)/40 underline-offset-4 hover:decoration-current focus-visible:outline-2 focus-visible:outline-(--show-accent-text)";

const pressed = "aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-(--show-page)";

export function BackToAccounting({ orgId, said: { t, locale } }: Readonly<{ orgId: string; said: Wording }>) {
  return (
    <Link
      prefetch={false}
      href={accountingHref(orgId)}
      className="-my-2 inline-flex min-h-11 items-center gap-2 rounded-lg font-bold text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-(--show-accent-text)"
    >
      <span aria-hidden>{locale === "ar" ? "→" : "←"}</span>
      {t("BooksBack")}
    </Link>
  );
}

/** Opens a closed row from elsewhere on the page and gives it the keyboard. */
export function openRow(place: Element | null) {
  const row = place?.querySelector("details");
  if (!row) return;
  row.open = true;
  row.querySelector("summary")?.focus();
}

/** A search over what was read, and buttons that keep one group of it. */
export function ListTools<Show extends string>({ search, typed, onType, filter, shows, show, onShow, said: { t } }: Readonly<{
  /** What can be typed. */
  search: string;
  typed: string;
  onType: (typed: string) => void;
  /** What the buttons choose between, for a screen reader. */
  filter: string;
  /** Each button and its words. With none, there are no buttons. */
  shows: readonly { show: Show; words: string }[];
  show: Show;
  onShow: (show: Show) => void;
  said: Wording;
}>) {
  const field = useRef<HTMLInputElement>(null);
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <input
        ref={field}
        type="search"
        aria-label={search}
        placeholder={search}
        // "auto" reads an empty field as left to right and puts the Arabic hint on the wrong side.
        dir={typed ? "auto" : undefined}
        autoComplete="off"
        value={typed}
        onChange={(event) => onType(event.target.value)}
        className="min-h-11 min-w-0 flex-[1_1_200px] rounded-full border border-input bg-(--show-page) px-[18px] py-1.5 placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden focus-visible:outline-2 focus-visible:outline-(--show-accent-text) @min-[640px]:max-w-[330px]"
      />
      {typed && (
        <button
          type="button"
          onClick={() => {
            onType("");
            field.current?.focus();
          }}
          className={cn(outlineButton, "px-4")}
        >
          {t("FolkClear")}
        </button>
      )}
      {shows.length > 0 && (
        <div role="group" aria-label={filter} className="flex flex-wrap gap-2">
          {shows.map((one) => (
            <button key={one.show} type="button" aria-pressed={show === one.show} onClick={() => onShow(one.show)} className={cn(outlineButton, pressed, "px-4")}>
              {one.words}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
