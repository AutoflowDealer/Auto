"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { DirectionProvider } from "@radix-ui/react-direction";
import { Locale, dictionaries } from "@/lib/i18n/dictionaries";
import { loadStandardArabic } from "@/lib/i18n/loadStandardArabic";

/** Which wording Arabic screens use. Both are the locale "ar". */
export type ArabicWording = "jordanian" | "standard";

type LanguageContextType = {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  // Accept any string key; keyof typeof dictionaries.en gets autocomplete, unknowns return the key itself
  t: (key: keyof typeof dictionaries.en | (string & {})) => string;
  isRtl: boolean;
  dir: "rtl" | "ltr";
  arabicWording: ArabicWording;
  setArabicWording: (wording: ArabicWording) => void;
};

const LanguageContext = createContext<LanguageContextType | undefined>(undefined);

// localStorage throws where the browser blocks it. The page then opens as on a
// first visit, and a choice lasts until it is closed.
function readSaved(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function save(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch (error) {
    console.error("Could not save the language choice", error);
  }
}

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  // Default to Arabic everywhere for a first-time visitor (no saved
  // preference yet) — our primary audience. Start with "ar" on both SSR and
  // the initial client render so they agree; the saved-preference check
  // below (English or Arabic) only overrides it after mount, once we can
  // actually read localStorage.
  const [locale, setLocaleState] = useState<Locale>("ar");
  const [arabicWording, setArabicWordingState] = useState<ArabicWording>("jordanian");
  const [standardTexts, setStandardTexts] = useState<Readonly<Record<string, string>> | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const saved = readSaved("autoflow-locale");
    if (saved === "en" || saved === "ar") setLocaleState(saved);
    if (readSaved("autoflow-arabic") === "standard") setArabicWordingState("standard");
    setMounted(true);
  }, []);

  const setLocale = useCallback((newLocale: Locale) => {
    setLocaleState(newLocale);
    save("autoflow-locale", newLocale);
  }, []);

  const setArabicWording = useCallback((wording: ArabicWording) => {
    setArabicWordingState(wording);
    save("autoflow-arabic", wording);
  }, []);

  const isRtl = locale === "ar";
  const dir = isRtl ? "rtl" : "ltr";
  const wantsStandard = isRtl && arabicWording === "standard";

  useEffect(() => {
    if (!wantsStandard || standardTexts) return;
    let wanted = true;
    loadStandardArabic().then(
      (texts) => {
        if (wanted) setStandardTexts(texts);
      },
      (error: unknown) => {
        console.error("Could not load the Standard Arabic texts", error);
        // Say what is really on screen, so that choosing it again tries again.
        // The saved choice stays for the next visit.
        if (wanted) setArabicWordingState("jordanian");
      },
    );
    return () => {
      wanted = false;
    };
  }, [wantsStandard, standardTexts]);

  useEffect(() => {
    if (mounted) {
      document.documentElement.dir = dir;
      document.documentElement.lang = locale;
      // Font class lives on <body> (set there in app/layout.tsx), so toggle
      // it there too — switching it on <html> alone has no visual effect
      // since body's own font-* class always wins over an inherited one.
      if (isRtl) {
        document.body.classList.add("font-cairo");
        document.body.classList.remove("font-inter");
      } else {
        document.body.classList.add("font-inter");
        document.body.classList.remove("font-cairo");
      }
    }
  }, [locale, mounted, isRtl, dir]);

  const t = useCallback((key: keyof typeof dictionaries.en | (string & {})) => {
    const k = key as keyof typeof dictionaries.en;
    return (wantsStandard && standardTexts?.[k]) || dictionaries[locale][k] || dictionaries["en"][k] || key;
  }, [locale, wantsStandard, standardTexts]);

  const value = useMemo<LanguageContextType>(
    () => ({ locale, setLocale, t, isRtl, dir, arabicWording, setArabicWording }),
    [locale, setLocale, t, isRtl, dir, arabicWording, setArabicWording],
  );

  return (
    <LanguageContext.Provider value={value}>
      <DirectionProvider dir={dir}>
        <div dir={dir} className="h-full w-full">
          {children}
        </div>
      </DirectionProvider>
    </LanguageContext.Provider>
  );
}

export const useLanguage = () => {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error("useLanguage must be used within a LanguageProvider");
  }
  return context;
};
