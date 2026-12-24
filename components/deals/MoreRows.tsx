"use client";

import { outlineButton } from "@/components/page-kit/styles";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import type { Translate } from "./dealTypes";

/** How far a list has been read. `complete` is proven by its sources, never inferred from the other two. */
export type Paging = Readonly<{
  complete: boolean;
  canLoadMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
}>;

/**
 * Under a list: how many rows are here, and the way to the rest. "In all" is said only when every
 * source was read whole; until then the button stays, and is off while there is nothing to press for.
 */
export function MoreRows({ loaded, paging, t }: Readonly<{ loaded: number; paging: Paging; t: Translate }>) {
  if (paging.complete) {
    if (loaded === 0) return null;
    return <p className="py-4 text-center text-[0.9375rem] text-muted-foreground">{interpolate(t("DealsShownAll"), { n: loaded })}</p>;
  }
  return (
    <div className="flex flex-col items-center gap-2 py-5 text-center">
      {loaded > 0 && (
        <p className="text-[0.9375rem] text-muted-foreground">{interpolate(t("DealsShownSoFar"), { n: loaded })}</p>
      )}
      <button
        type="button"
        onClick={paging.onLoadMore}
        disabled={!paging.canLoadMore}
        aria-busy={paging.loadingMore || undefined}
        className={cn(outlineButton, "disabled:cursor-default disabled:opacity-60")}
      >
        {t("LoadMore")}
      </button>
    </div>
  );
}
