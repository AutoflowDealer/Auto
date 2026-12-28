import { useRef, useState } from "react";
import { outlineButton } from "@/components/page-kit/styles";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { groupOf, isNamed, type Said, type Show } from "./duesView";
import { PersonRow, type PersonShared } from "./PersonRow";
import type { Owing } from "./useDuesReads";

const line = "text-[0.9375rem] text-muted-foreground";
const pressed = "aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-(--show-page)";
const GROUPS = ["late", "next"] as const;

/** Opens a closed row from elsewhere on the page and gives it the keyboard. */
export function openRow(place: Element | null) {
  const row = place?.querySelector("details");
  if (!row) return;
  row.open = true;
  row.querySelector("summary")?.focus();
}

/**
 * Of a total read in part, nobody who was not seen late can be called on time: a late debt may lie past the read. Nor
 * while a newer answer is on its way: they may have become late since.
 */
const wordOf = (one: Show, sure: boolean) => (one === "next" && !sure ? "unknown" : one);

function Tools({ show, onShow, bothGroups, sure, typed, onType, said: { t } }: Readonly<{
  show: Show;
  onShow: (show: Show) => void;
  bothGroups: boolean;
  sure: boolean;
  typed: string;
  onType: (typed: string) => void;
  said: Said;
}>) {
  const field = useRef<HTMLInputElement>(null);
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <input
        ref={field}
        type="search"
        aria-label={t("DuesSearch")}
        placeholder={t("DuesSearch")}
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
      {bothGroups && (
        <div role="group" aria-label={t("FolkFilter")} className="flex flex-wrap gap-2">
          {(["all", ...GROUPS] as const).map((one) => (
            <button key={one} type="button" aria-pressed={show === one} onClick={() => onShow(one)} className={cn(outlineButton, pressed, "px-4")}>
              {t(`DuesShow_${wordOf(one, sure)}`)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export type Choice = Readonly<{ show: Show; typed: string }>;

/** Everyone the total names, late first, as the filter and the search keep them. */
export function People({ owing, asking, choice: { show, typed }, onChoice, onOpenAll, ...shared }: PersonShared & Readonly<{
  owing: Owing;
  /** A newer answer is on its way. */
  asking: boolean;
  choice: Choice;
  onChoice: (choice: Choice) => void;
  onOpenAll: () => void;
}>) {
  const { said } = shared;
  const { t } = said;
  const { top, customers, complete } = owing;
  const sure = complete && !asking;
  // Once somebody searched, the field stays: a live update that leaves one person must not take it away with their words in it.
  const [searched, setSearched] = useState(typed !== "");

  const bothGroups = new Set(top.map(groupOf)).size > 1;
  // Without two groups there are no filter buttons, and so no way back from a filter that keeps nobody.
  const kept = bothGroups ? show : "all";
  const shown = top.filter((person) => (kept === "all" || groupOf(person) === kept) && isNamed(person.name, typed));
  const most = Math.max(...top.map(({ amount }) => amount));
  return (
    <div className="space-y-6">
      {customers > top.length && (
        <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2.5">
          <p className="max-w-[72ch]">{interpolate(t(complete ? "DuesTop" : "DuesTopPart"), { n: top.length, total: customers })}</p>
          <button type="button" onClick={onOpenAll} className={outlineButton}>
            {t("DuesOpenAll")}
          </button>
        </div>
      )}
      {(top.length > 1 || searched) && (
        <Tools
          show={kept}
          bothGroups={bothGroups}
          sure={sure}
          typed={typed}
          said={said}
          onShow={(next) => onChoice({ show: next, typed })}
          onType={(next) => {
            setSearched(true);
            onChoice({ show: kept, typed: next });
          }}
        />
      )}
      <p role="status" className="empty:hidden">
        {shown.length === 0 && top.length > 0 && t("DuesNoMatch")}
      </p>
      {GROUPS.map((group) => {
        const people = shown.filter((person) => groupOf(person) === group);
        if (people.length === 0) return null;
        return (
          <section key={group} aria-labelledby={`dues-${group}`}>
            <div className="mb-2.5 flex flex-wrap items-baseline gap-x-3">
              <h2 id={`dues-${group}`} className="text-[1.1875rem] font-extrabold leading-snug">
                {t(`DuesGroup_${wordOf(group, sure)}`)}
              </h2>
              {complete && people.length > 1 && <p className={line}>{t(`DuesGroup_${group}_order`)}</p>}
            </div>
            <div className="border-t">
              {people.map((person) => (
                <PersonRow key={person.customerId} person={person} most={most} whole={complete} {...shared} />
              ))}
            </div>
          </section>
        );
      })}
      {!shared.onAct && top.length > 0 && <p className={line}>{t("BooksLookOnly")}</p>}
    </div>
  );
}
