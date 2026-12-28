"use client";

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
  const { locale, setLocale, arabicWording, setArabicWording, t } = useLanguage();
  const arabic = arabicWording === "standard" ? STANDARD : JORDANIAN;
  const current = locale === "en" ? ENGLISH : arabic;

  const choose = (id: string) => {
    const choice = CHOICES.find((c) => c.id === id);
    if (!choice) return;
    if (choice.wording) setArabicWording(choice.wording);
    setLocale(choice.locale);
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(barButton, "data-[state=open]:bg-(--shell-panel)")}
        title={t("SwitchLanguage")}
      >
        <span className={cn("font-semibold", current === STANDARD ? "text-xs" : "text-sm")}>{current.code}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="warm-shell w-52 rounded-xl" align="end" side="bottom" sideOffset={8} collisionPadding={8}>
        <DropdownMenuRadioGroup value={current.id} onValueChange={choose} aria-label={t("SwitchLanguage")}>
          {CHOICES.map((choice) => (
            <DropdownMenuRadioItem
              key={choice.id}
              value={choice.id}
              className="min-h-11 cursor-pointer text-[15px] data-[state=checked]:font-bold"
            >
              <bdi lang={choice.locale}>{choice.name}</bdi>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
