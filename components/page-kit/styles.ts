/** Looks that several parts share. The colours exist only inside an element that carries `pageColours`. */

/**
 * The page's colours and font: those of the bars around it (`warm-shell`, which also
 * re-points the app's tokens, so `text-muted-foreground` and `border-t` turn warm) and
 * the page's own (`showroom`). Both are in globals.css. <PageFrame> carries it, and so
 * does a dialog, which opens outside the page.
 */
export const pageColours = "warm-shell showroom";

/** The warm panel. What it holds sets its own padding. */
export const panel = "rounded-[18px] bg-(--show-panel) @min-[640px]:rounded-[22px]";

/** The page's one main button. */
export const mainButton =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-(--show-button) px-5 py-1.5 text-center font-bold leading-snug text-white transition-colors hover:bg-(--show-button-hover) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--show-accent-text)";

/** Every button that is not the page's one main button. */
export const outlineButton =
  "flex min-h-11 items-center justify-center rounded-full border border-(--show-pill) bg-(--show-page) px-5 py-1.5 text-center font-bold leading-snug transition-colors hover:border-(--show-pill-hover) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--show-accent-text)";

/** A line of text that is still loading. */
export const skeletonBar = "animate-pulse rounded-full bg-(--show-idle)/70 motion-reduce:animate-none";
