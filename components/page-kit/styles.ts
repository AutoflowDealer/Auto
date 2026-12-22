/** Looks that several parts share. The colours exist only inside <PageFrame>. */

/** The warm panel. What it holds sets its own padding. */
export const panel = "rounded-[18px] bg-(--show-panel) @min-[640px]:rounded-[22px]";

/** Every button that is not the page's one main button. */
export const outlineButton =
  "flex min-h-11 items-center justify-center rounded-full border border-(--show-pill) bg-(--show-page) px-5 py-1.5 text-center font-bold leading-snug transition-colors hover:border-(--show-pill-hover) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--show-accent-text)";

/** A line of text that is still loading. */
export const skeletonBar = "animate-pulse rounded-full bg-(--show-idle)/70 motion-reduce:animate-none";
