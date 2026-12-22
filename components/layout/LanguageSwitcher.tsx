"use client";

import { useLanguage } from "@/components/providers/LanguageProvider";
import { barButton } from "@/components/layout/shellStyles";

export function LanguageSwitcher() {
  const { locale, setLocale, t } = useLanguage();

  const toggleLanguage = () => {
    setLocale(locale === "en" ? "ar" : "en");
  };

  return (
    <button type="button" onClick={toggleLanguage} className={barButton} title={t("SwitchLanguage")}>
      <span className="text-sm font-semibold uppercase">{locale}</span>
    </button>
  );
}
