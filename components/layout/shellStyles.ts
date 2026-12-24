/** Icon buttons of the top bar: 44 px high, and as wide as a row of seven allows on the narrowest phones. */
export const barButton =
  "relative inline-grid h-11 w-9 shrink-0 place-items-center rounded-xl p-0 text-foreground outline-none transition-colors hover:bg-(--shell-panel) hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring min-[350px]:w-10 min-[390px]:w-11 md:max-lg:w-10";

/** The count on a top bar button. */
export const barBadge =
  "absolute end-0.5 top-0.5 grid h-[17px] min-w-[17px] place-items-center rounded-full bg-(--shell-badge) px-1 text-[11px] font-bold leading-none text-white";

/** An action row at the foot of the phone drawer. */
export const drawerRow =
  "flex min-h-11 w-full items-center gap-3 rounded-[10px] px-3 text-start text-[15px] font-semibold outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";
