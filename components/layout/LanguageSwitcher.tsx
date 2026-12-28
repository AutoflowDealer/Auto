"use client";

import { useEffect, useRef } from "react";
import { Loader2, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { barButton } from "@/components/layout/shellStyles";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

// Each choice is written in its own words, so its reader finds it whatever
// language is on. The code is what fits on the bar.
const JORDANIAN = { id: "jordanian", code: "AR", name: "العربية (الأردن)", locale: "ar", wording: "jordanian" } as const;
const STANDARD = { id: "standard", code: "فصحى", name: "العربية الفصحى", locale: "ar", wording: "standard" } as const;
const ENGLISH = { id: "en", code: "EN", name: "English", locale: "en", wording: null } as const;
const CHOICES = [JORDANIAN, STANDARD, ENGLISH];
export function LanguageSwitcher() {
  const { locale, setLocale, arabicWording, standardArabic, setArabicWording, failureNoticeRef, t } = useLanguage();
  const arabic = arabicWording === "standard" ? STANDARD : JORDANIAN;
  const current = locale === "en" ? ENGLISH : arabic;
  const loading = standardArabic === "loading";
  const failed = standardArabic === "failed";
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const standardNote = (loading && t("LanguageLoading")) || (failed && t("LanguageFailed"));

  useEffect(() => {
    if (!failed) {
      if (failureNoticeRef.current !== null) toast.dismiss(failureNoticeRef.current);
      failureNoticeRef.current = null;
      return;
    }
    // After this commit, because the Toaster of the same commit does not listen
    // before. Each failure has a notice of its own: dismissing takes a moment,
    // and with a shared id it would take away the notice of the next failure.
    const timer = setTimeout(() => {
      failureNoticeRef.current ??= toast.error(t("LanguageFailed"), {
        action: { label: t("LanguageRetry"), onClick: () => setArabicWording("standard") },
      });
    });
    return () => clearTimeout(timer);
  }, [failed, failureNoticeRef, setArabicWording, t]);

  const choose = (id: string) => {
    const choice = CHOICES.find((c) => c.id === id);
    if (!choice) return;
    if (choice.wording) setArabicWording(choice.wording);
    setLocale(choice.locale);
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        ref={button}
        className={cn(barButton, "data-[state=open]:bg-(--shell-panel)")}
        title={t("SwitchLanguage")}
        aria-label={`${t("SwitchLanguage")}: ${current.name}, ${current.code}`}
        aria-busy={loading}
        data-testid="language-switcher"
      >
        <span className={cn("font-semibold", current === STANDARD ? "text-xs" : "text-sm")}>{current.code}</span>
        {loading && <Loader2 aria-hidden className="absolute end-0.5 top-0.5 size-3.5 animate-spin motion-reduce:animate-none" />}
        {failed && <TriangleAlert aria-hidden className="absolute end-0.5 top-0.5 size-3.5 text-primary" />}
      </DropdownMenuTrigger>
      <span role="status" className="sr-only">{loading && t("LanguageLoading")}</span>
      <DropdownMenuContent
        ref={menu}
        className="warm-shell w-52 rounded-xl"
        align="end"
        side="bottom"
        sideOffset={8}
        collisionPadding={8}
        // While the menu fades out, a press on the button opens it again. To the
        // fading menu that press is also one outside it, which would close it.
        // The menu takes the focus itself only when it is mounted, so not then.
        onPointerDownOutside={(event) => {
          if (!(event.target instanceof Node && button.current?.contains(event.target))) return;
          event.preventDefault();
          menu.current?.focus({ preventScroll: true });
        }}
      >
        <DropdownMenuRadioGroup value={current.id} onValueChange={choose} aria-label={t("SwitchLanguage")}>
          {CHOICES.map((choice) => (
            <DropdownMenuRadioItem
              key={choice.id}
              value={choice.id}
              className="min-h-11 cursor-pointer text-[15px] data-[state=checked]:font-bold"
            >
              <span className="grid min-w-0">
                <bdi lang={choice.locale}>{choice.name}</bdi>
                {choice === STANDARD && standardNote && (
                  <span className={cn("text-xs font-normal", failed ? "text-primary" : "text-muted-foreground")}>
                    {standardNote}
                    {failed && ` ${t("LanguageRetry")}`}
                  </span>
                )}
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
