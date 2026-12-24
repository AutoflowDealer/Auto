"use client";
import { useEffect, useRef, type FormEvent, type KeyboardEvent, type MouseEvent, type RefObject } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Search, X } from "lucide-react";
import { pageColours } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import type { Id } from "@/convex/_generated/dataModel";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { CouldNotSearch, NothingFound, Results, RowsLoading, WhatCanBeFound } from "./SearchParts";
import { opensSearch } from "./searchKeys";
import { groupsOf, howMany, isolated, lookedThrough, searchLabel, tooLittle, typeHere, type SearchAccess } from "./searchView";
import { useFound } from "./useFound";

type Props = Readonly<{
  orgId: Id<"organizations">;
  /** What this person may find; null until their permissions are here. */
  access: SearchAccess | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The search buttons, of which the bar shows one at a time. */
  buttons: readonly RefObject<HTMLElement | null>[];
}>;

/**
 * The search, over whatever page is open. It is a WAI-ARIA modal dialog that holds a box
 * and lists of links, not a combobox: a combobox's popup offers values for its box, and
 * these results are records to go to. So a result is an ordinary link, which can also be
 * opened in another tab.
 *
 * Long results scroll the whole window, as Radix documents for long dialogs; no part of
 * it has a scroller of its own.
 */
export function SearchWindow({ orgId, access, open, onOpenChange, buttons }: Props) {
  const { t, isRtl } = useLanguage();
  const box = useRef<HTMLInputElement>(null);
  const opener = useRef<Element | null>(null);

  useEffect(() => {
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (!opensSearch(event)) return;
      event.preventDefault();
      if (!event.repeat) onOpenChange(!open);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  function openResult(event: MouseEvent) {
    // With one of these keys the browser opens another tab, and this search goes on.
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    // The page behind is on its way out, and what opened the search may go with it.
    opener.current = null;
    onOpenChange(false);
  }

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 overflow-y-auto bg-black/60 sm:px-6 sm:pb-6 sm:pt-[8vh]">
          <DialogPrimitive.Content
            dir={isRtl ? "rtl" : "ltr"}
            aria-describedby={undefined}
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              opener.current = document.activeElement;
              box.current?.focus();
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              focusFirstOf([opener.current, ...buttons.map((button) => button.current)]);
            }}
            onPointerDownOutside={(event) => {
              if (isOnScrollBar(event.detail.originalEvent)) event.preventDefault();
            }}
            className={cn(
              pageColours,
              "relative mx-auto min-h-dvh w-full max-w-2xl bg-(--show-page) p-5 text-base font-medium leading-[1.6] outline-none [overflow-wrap:anywhere] sm:min-h-0 sm:rounded-[22px] sm:p-7",
            )}
          >
            <div className="flex items-start justify-between gap-3">
              <DialogPrimitive.Title className="pt-1.5 text-balance text-[1.375rem] font-extrabold leading-[1.35] sm:text-2xl">
                {t("FindTitle")}
              </DialogPrimitive.Title>
              <DialogPrimitive.Close
                aria-label={t("Close")}
                className="-me-2 -mt-1 grid size-11 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-(--show-accent-text)"
              >
                <X aria-hidden className="size-5" />
              </DialogPrimitive.Close>
            </div>
            {/* Another dealership is another search. */}
            <SearchBody key={orgId} orgId={orgId} access={access} box={box} onOpenResult={openResult} />
          </DialogPrimitive.Content>
        </DialogPrimitive.Overlay>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function SearchBody({ orgId, access, box, onOpenResult }: Pick<Props, "orgId" | "access"> & Readonly<{
  box: RefObject<HTMLInputElement | null>;
  onOpenResult: (event: MouseEvent) => void;
}>) {
  const { t, locale, isRtl } = useLanguage();
  const wording = { t, locale };
  const results = useRef<HTMLDivElement>(null);
  const { typed, type, retry, searchNow, reading, searching } = useFound(orgId, access);

  const shown = searching.state === "answered" ? searching : searching.state === "searching" ? searching.before : null;
  const groups = shown && access ? groupsOf(wording, orgId, shown.found, access) : [];
  const waiting = searching.state === "searching";

  /** What a screen reader hears once there is something to say; while searching, nothing. */
  function settled(): string {
    if (searching.state === "tooLittle" && access) return tooLittle(wording, access);
    if (searching.state === "failed") return t("FindFailed");
    if (searching.state !== "answered" || !access) return "";
    return howMany(wording, searching.words, groups, lookedThrough(searching.words, access));
  }

  function moveThroughResults(event: KeyboardEvent) {
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (!step || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.nativeEvent.isComposing) return;
    const stops = [box.current, ...(results.current?.querySelectorAll<HTMLElement>("a[href]") ?? [])];
    const here = stops.findIndex((stop) => stop === document.activeElement);
    const next = here < 0 ? undefined : stops[here + step];
    if (!next) return;
    event.preventDefault();
    next.focus();
  }

  return (
    <div onKeyDown={moveThroughResults}>
      <form
        role="search"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          searchNow();
        }}
        className="relative mt-4"
      >
        <Search aria-hidden className="pointer-events-none absolute start-4 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" />
        <input
          ref={box}
          type="text"
          enterKeyHint="search"
          autoComplete="off"
          spellCheck={false}
          aria-label={searchLabel(wording, access)}
          placeholder={typeHere(wording, access)}
          value={typed}
          onChange={(event) => type(event.target.value)}
          // A name or number is written its own way; the box stays on the page's side.
          dir={typed ? "auto" : undefined}
          className={cn(
            "h-15 w-full rounded-2xl border border-(--show-pill) bg-(--show-panel) px-12 text-lg font-bold outline-none placeholder:font-medium placeholder:text-muted-foreground placeholder:opacity-100 focus-visible:outline-2 focus-visible:outline-(--show-accent-text)",
            isRtl ? "text-right" : "text-left",
          )}
        />
      </form>
      {reading}
      <p role="status" className="mt-4 text-lg font-extrabold leading-snug empty:mt-0">{settled()}</p>
      {waiting && (
        <p className="mt-4 text-muted-foreground">
          {interpolate(t("FindSearching"), { words: isolated(searching.words) })}
          {searching.before && groups.length > 0 && ` ${interpolate(t("FindBelowIs"), { words: isolated(searching.before.words) })}`}
        </p>
      )}
      <div ref={results} aria-busy={waiting || undefined} className={cn(waiting && "opacity-60")}>
        {searching.state === "nothingTyped" && (access ? <WhatCanBeFound t={t} access={access} /> : <RowsLoading />)}
        {waiting && groups.length === 0 && <RowsLoading />}
        {groups.length > 0 && <Results t={t} groups={groups} onOpen={onOpenResult} />}
        {searching.state === "answered" && groups.length === 0 && access && (
          <NothingFound wording={wording} orgId={orgId} words={searching.words} access={access} onOpen={onOpenResult} />
        )}
      </div>
      {searching.state === "failed" && (
        <CouldNotSearch
          t={t}
          onRetry={() => {
            retry();
            // The button is about to go.
            box.current?.focus();
          }}
        />
      )}
    </div>
  );
}

/** The first that takes the keyboard: one that has left the page, or is hidden, does not. */
function focusFirstOf(places: readonly (Element | null)[]) {
  for (const place of places) {
    if (!(place instanceof HTMLElement) || place === document.body) continue;
    place.focus();
    if (document.activeElement === place) return;
  }
}

/** The window's scroll bar belongs to the cover behind it; using it is not a click outside. */
function isOnScrollBar(event: PointerEvent): boolean {
  const cover = event.target;
  return cover instanceof HTMLElement && (event.offsetX < 0 || event.offsetX > cover.clientWidth);
}
