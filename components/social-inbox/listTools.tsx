"use client";
import { useId, useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import { outlineButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { NativeSelect } from "@/components/tasks/TaskFields";
import { cn } from "@/lib/utils";
import { usePlatformName } from "./AccountsCheck";
import type { Platform } from "./conversation";

export const SHOWS = ["all", "waiting", "done"] as const;
export type ListChoices = Readonly<{
  show: (typeof SHOWS)[number];
  platform: Platform | "";
  kind: "dm" | "comment" | "";
  car: "with" | "without" | "";
  search: string;
  newestFirst: boolean;
}>;
export const EVERYTHING: ListChoices = { show: "all", platform: "", kind: "", car: "", search: "", newestFirst: false };

/** Whether the server was asked for less than every conversation, or than every one that waits. */
export const isNarrowed = ({ platform, kind, car }: ListChoices) => Boolean(platform || kind || car);

const selectLook =
  "min-h-11 w-full rounded-full border border-(--show-pill) bg-(--show-page) ps-4 py-1 font-bold focus-visible:outline-2 focus-visible:outline-(--show-accent-text) dark:[color-scheme:dark]";

export function ListTools({ choices, onChange }: Readonly<{ choices: ListChoices; onChange: (choices: ListChoices) => void }>) {
  const { t } = useLanguage();
  const platformName = usePlatformName();
  const moreId = useId();
  const [open, setOpen] = useState(isNarrowed(choices) || choices.newestFirst);
  const set = (next: Partial<ListChoices>) => onChange({ ...choices, ...next });
  const lists = [
    {
      label: "SocPlatform", value: choices.platform, set: (platform: string) => set({ platform: platform as ListChoices["platform"] }),
      options: [["", t("SocAnyPlatform")], ["instagram", platformName("instagram")], ["facebook", platformName("facebook")]],
    },
    {
      label: "SocKind", value: choices.kind, set: (kind: string) => set({ kind: kind as ListChoices["kind"] }),
      options: [["", t("SocAnyKind")], ["dm", t("SocOnlyMessages")], ["comment", t("SocOnlyComments")]],
    },
    {
      label: "SocCar", value: choices.car, set: (car: string) => set({ car: car as ListChoices["car"] }),
      options: [["", t("SocAnyCar")], ["with", t("SocWithCar")], ["without", t("SocWithoutCar")]],
    },
    {
      label: "SocOrder", value: choices.newestFirst ? "newest" : "oldest", set: (order: string) => set({ newestFirst: order === "newest" }),
      options: [["oldest", t("SocOldestFirst")], ["newest", t("SocNewestFirst")]],
    },
  ] as const;
  return (
    <div className="space-y-3">
      <input
        type="search"
        aria-label={t("SocSearch")}
        placeholder={t("SocSearch")}
        value={choices.search}
        onChange={(event) => set({ search: event.target.value })}
        className="min-h-11 w-full min-w-0 rounded-full border border-input bg-(--show-page) px-[18px] py-1.5 placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-(--show-accent-text)"
      />
      <div role="group" aria-label={t("SocShow")} className="flex flex-wrap gap-2">
        {SHOWS.map((show) => (
          <button
            key={show}
            type="button"
            aria-pressed={choices.show === show}
            onClick={() => set({ show })}
            className={cn(
              outlineButton,
              "px-4 aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-(--show-page)",
            )}
          >
            {t(`SocShow_${show}`)}
          </button>
        ))}
        <button
          type="button"
          aria-expanded={open}
          aria-controls={moreId}
          onClick={() => setOpen(!open)}
          className={cn(outlineButton, "gap-2 px-4")}
        >
          <SlidersHorizontal aria-hidden className="size-4 shrink-0" />
          {t("SocNarrow")}
        </button>
        {(isNarrowed(choices) || choices.show !== "all" || choices.search) && (
          <button
            type="button"
            onClick={() => onChange({ ...EVERYTHING, newestFirst: choices.newestFirst })}
            className="min-h-11 rounded-lg px-1 font-bold underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-(--show-accent-text)"
          >
            {t("SocClearFilters")}
          </button>
        )}
      </div>
      <div id={moreId} hidden={!open} className="grid gap-2 @min-[520px]:grid-cols-2 @min-[860px]:grid-cols-1">
        {open &&
          lists.map(({ label, value, set: choose, options }) => (
            <NativeSelect key={label} aria-label={t(label)} value={value} onChange={choose} options={options} className={selectLook} />
          ))}
      </div>
    </div>
  );
}
