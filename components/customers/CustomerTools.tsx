import { useRef } from "react";
import type { Wording } from "@/components/dashboard/showroom/wording";
import { outlineButton } from "@/components/page-kit/styles";
import { cn } from "@/lib/utils";
import { SEARCH_LETTERS, type SearchRead } from "./customerReads";
import type { Access } from "./customerView";

export type Show = "all" | "owe" | "deal" | "nophone";

const pressed = "aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-(--show-page)";

/** The filters this person may use, given what could be read. */
export function showsFor(access: Access, moneyRead: boolean): Show[] {
  return ["all", ...(access.money && moneyRead ? ["owe" as const] : []), ...(access.deals ? ["deal" as const] : []), "nophone"];
}

/** The search asks the server; the buttons narrow what is shown. */
export function CustomerTools({ search, shows, show, onShow, said: { t } }: Readonly<{
  search: SearchRead;
  shows: readonly Show[];
  show: Show;
  onShow: (show: Show) => void;
  said: Wording;
}>) {
  const field = useRef<HTMLInputElement>(null);
  const typed = search.typed.trim();
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2.5">
        <input
          ref={field}
          type="search"
          aria-label={t("FolkSearch")}
          placeholder={t("FolkSearch")}
          // "auto" reads an empty field as left to right and puts the Arabic hint on the wrong side.
          dir={search.typed ? "auto" : undefined}
          autoComplete="off"
          value={search.typed}
          onChange={(event) => search.setTyped(event.target.value)}
          className="min-h-11 min-w-0 flex-[1_1_230px] rounded-full border border-input bg-(--show-page) px-[18px] py-1.5 placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden focus-visible:outline-2 focus-visible:outline-(--show-accent-text) @min-[640px]:max-w-[370px]"
        />
        {search.typed && (
          <button
            type="button"
            onClick={() => {
              search.setTyped("");
              field.current?.focus();
            }}
            className={cn(outlineButton, "px-3 @min-[640px]:px-4")}
          >
            {t("FolkClear")}
          </button>
        )}
        <div role="group" aria-label={t("FolkFilter")} className="flex flex-wrap gap-2">
          {shows.map((one) => (
            <button
              key={one}
              type="button"
              aria-pressed={show === one}
              onClick={() => onShow(one)}
              className={cn(outlineButton, pressed, "px-3 @min-[640px]:px-4")}
            >
              {t(`FolkShow_${one}`)}
            </button>
          ))}
        </div>
      </div>
      {typed.length > 0 && typed.length < SEARCH_LETTERS && (
        <p className="mt-2 text-[0.9375rem] text-muted-foreground">{t("FolkTwoLetters")}</p>
      )}
    </div>
  );
}
