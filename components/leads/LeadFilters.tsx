import { useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import { outlineButton } from "@/components/page-kit/styles";
import { NativeSelect } from "@/components/tasks/TaskFields";
import { counted } from "@/components/dashboard/showroom/wording";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { Locale } from "@/lib/i18n/dictionaries";
import { cn } from "@/lib/utils";
import { SHOWS, SORTS, type LeadQueue, type Show, type Sort } from "./useLeadQueue";

/** The social inbox's list of choices. */
export function Choice({
  label,
  value,
  options,
  onChange,
  q,
  short,
  disabled,
}: {
  label: string;
  value?: string;
  options: [string, string][];
  onChange: (v: string) => void;
  q: { locale: Locale };
  short?: string;
  disabled?: boolean;
}) {
  return (
    <Select
      dir={q.locale === "ar" ? "rtl" : "ltr"}
      value={value}
      onValueChange={onChange}
      disabled={disabled}
    >
      <SelectTrigger
        aria-label={label}
        className="h-10 min-w-0 rounded-xl max-sm:text-xs max-sm:px-2 [&>span]:truncate"
      >
        <SelectValue placeholder={label}>
          {short && value === "ALL" ? (
            <>
              <span className="sm:hidden">{short}</span>
              <span className="hidden sm:inline">{options[0]?.[1]}</span>
            </>
          ) : undefined}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        {options.map(([k, v]) => (
          <SelectItem key={k} value={k}>
            {v}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

const pressed = "aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-(--show-page)";
const selectLook =
  "min-h-11 w-full rounded-full border border-(--show-pill) bg-(--show-page) ps-4 py-1 font-bold focus-visible:outline-2 focus-visible:outline-(--show-accent-text) dark:[color-scheme:dark]";

const SHOW_NAMES: Record<Show, string> = {
  all: "WorkAll",
  waiting: "ProspectLane_waiting",
  new: "ProspectShowNew",
  quiet: "ProspectLane_quiet",
  nobody: "ProspectShowNobody",
  closing: "ProspectShowClosing",
  mine: "WorkMine",
};

/** Ways to narrow, order and look at the list, and to choose several at once. */
export function LeadTools({ q }: Readonly<{ q: LeadQueue }>) {
  const { said, access, openStages } = q.page;
  const { t, stageName } = said;
  const [more, setMore] = useState(false);
  // Without the messages nobody knows who waits, so that choice is not offered.
  const shows = SHOWS.filter((one) => one !== "waiting" || q.reads.waiting.state === "ready");
  const chosen = [q.stage, q.source, q.seller].filter(Boolean).length + (q.sort === "turn" ? 0 : 1);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2.5">
        <input
          type="search"
          aria-label={t("ProspectSearch")}
          placeholder={t("ProspectSearch")}
          value={q.search}
          onChange={(event) => q.setSearch(event.target.value)}
          className="min-h-11 min-w-0 flex-[1_1_230px] rounded-full border border-input bg-(--show-page) px-[18px] py-1.5 placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-(--show-accent-text) @min-[640px]:max-w-[340px]"
        />
        <div role="group" aria-label={t("WorkShow")} className="flex flex-wrap gap-2">
          {shows.map((one) => {
            const count = q.countOf(one);
            return (
              <button key={one} type="button" aria-pressed={q.show === one} onClick={() => q.setShow(one)} className={cn(outlineButton, pressed, "gap-2 px-4")}>
                {/* The space is for whoever hears the name: "All 4", not "All4". */}
                {t(SHOW_NAMES[one])}{" "}
                {count !== null && <span className="font-medium opacity-70">{count}</span>}
              </button>
            );
          })}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" aria-expanded={more} aria-controls="lead-more-filters" onClick={() => setMore(!more)} className={cn(outlineButton, "gap-2 px-4")}>
          <SlidersHorizontal aria-hidden className="size-4" />
          {t("ProspectMoreFilters")}
          {chosen > 0 && <span className="font-medium"> {chosen}</span>}
        </button>
        <div role="group" aria-label={t("ProspectLook")} className="flex flex-wrap gap-2">
          {(["table", "kanban"] as const).map((one) => (
            <button key={one} type="button" aria-pressed={q.view === one} onClick={() => q.setView(one)} className={cn(outlineButton, pressed, "px-4")}>
              {t(one === "table" ? "ProspectAsList" : "ProspectAsBoard")}
            </button>
          ))}
        </div>
        {access.edit && q.open.length > 1 && (
          <button type="button" aria-pressed={q.selecting} onClick={() => q.setSelecting(!q.selecting)} className={cn(outlineButton, pressed, "px-4")}>
            {t(q.selecting ? "ProspectPickDone" : "ProspectPickSome")}
          </button>
        )}
      </div>
      <div id="lead-more-filters" hidden={!more}>
        {more && (
          <div className="grid gap-2 @min-[480px]:grid-cols-2 @min-[900px]:grid-cols-4">
            <NativeSelect
              aria-label={t("ProspectStage")}
              value={q.stage}
              onChange={q.setStage}
              options={[["", t("ProspectAnyStage")], ...openStages.map((one) => [one, stageName(one)] as const)]}
              className={selectLook}
            />
            <NativeSelect
              aria-label={t("ProspectSource")}
              value={q.source}
              onChange={q.setSource}
              options={[["", t("ProspectAnySource")], ...q.sources]}
              className={selectLook}
            />
            {access.people && (
              <NativeSelect
                aria-label={t("ProspectSeller")}
                value={q.seller}
                onChange={q.setSeller}
                options={[["", t("ProspectAnySeller")], ...q.sellers]}
                className={selectLook}
              />
            )}
            <NativeSelect
              aria-label={t("ProspectOrder")}
              value={q.sort}
              onChange={(value) => q.setSort(value as Sort)}
              options={SORTS.map((one) => [one, t(`ProspectOrder_${one}`)] as const)}
              className={selectLook}
            />
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 empty:hidden">
        {(q.narrowed || q.finding) && (
          <p role="status" className="text-muted-foreground">
            {q.finding ? t("WorkFinding") : counted(said, "ProspectFound", q.shown.length)}
          </p>
        )}
        {q.narrowed && (
          <button type="button" onClick={q.clear} className={cn(outlineButton, "px-4")}>
            {t("WorkShowAll")}
          </button>
        )}
      </div>
    </div>
  );
}

/** What can be done with several leads at once. It stays in view while they are being chosen. */
export function SelectedLeads({ q }: Readonly<{ q: LeadQueue }>) {
  const { access, said } = q.page;
  const { t } = said;
  if (!q.selecting) return null;
  const { selected } = q;
  const all = q.shown.length > 0 && selected.length === q.shown.length;
  return (
    <div className="sticky bottom-3 z-20 mt-4 flex flex-wrap items-center gap-2 rounded-[18px] border bg-(--show-panel) p-3 shadow-lg">
      <p role="status" className="px-1 font-bold">
        {selected.length > 0 ? counted(said, "ProspectPeople", selected.length) : t("ProspectPickHint")}
      </p>
      <button type="button" onClick={() => q.selectAll(!all)} className={cn(outlineButton, "px-4")}>
        {t(all ? "ProspectPickNone" : "ProspectPickAll")}
      </button>
      {selected.length > 0 && (
        <>
          <button type="button" aria-haspopup="dialog" onClick={() => q.setDialog({ kind: "stage", leads: selected })} className={cn(outlineButton, "px-4")}>
            {t("ProspectMove")}
          </button>
          {access.people && (
            <button type="button" aria-haspopup="dialog" onClick={() => q.setDialog({ kind: "give", leads: selected })} className={cn(outlineButton, "px-4")}>
              {t("ProspectGiveSome")}
            </button>
          )}
          <button type="button" aria-haspopup="dialog" onClick={() => q.setDialog({ kind: "lost", leads: selected })} className={cn(outlineButton, "px-4")}>
            {t("ProspectWillNotBuy")}
          </button>
        </>
      )}
    </div>
  );
}
