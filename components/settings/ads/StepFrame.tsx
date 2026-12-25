import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { mainButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { SettingsFrame } from "@/components/settings/SettingsFrame";
import { cn } from "@/lib/utils";

/** A step of the ads page: a settings frame whose way back leads to the ads page and not to Settings. */
export function StepFrame({ title, onBack, children }: Readonly<{ title: string; onBack: () => void; children: ReactNode }>) {
  const { t } = useLanguage();
  return (
    <SettingsFrame
      title={title}
      failed={t("SetAdsFailed")}
      back={
        <button
          type="button"
          onClick={onBack}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg text-start text-[0.9375rem] font-semibold text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft className="size-4 shrink-0 rtl:rotate-180" aria-hidden />
          {t("SetAdsTitle")}
        </button>
      }
    >
      {children}
    </SettingsFrame>
  );
}

/** The end of a step: what saving does, and the button. While it works the button keeps the keyboard. */
export function SaveBar({ note, ok, busy }: Readonly<{ note: string; ok: string; busy: boolean }>) {
  return (
    <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3 border-t pt-4">
      <p className="min-w-0 flex-[1_1_9rem] text-muted-foreground">{note}</p>
      <button type="submit" aria-disabled={busy} className={cn(mainButton, "aria-disabled:opacity-70")}>
        {ok}
      </button>
    </div>
  );
}

/** Why it was not done. The keyboard can be put on it. */
export const problemText = "font-bold text-(--show-accent-text) outline-none";
