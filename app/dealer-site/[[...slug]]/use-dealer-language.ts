"use client";

import { useState, useSyncExternalStore } from "react";
import type { Lang } from "./themes/theme-props";

const noSubscription = () => () => {};
const noSelection = () => null;

function readChoice(key: string): Lang | null {
  try {
    const saved = window.sessionStorage.getItem(key);
    return saved === "ar" || saved === "en" ? saved : null;
  } catch {
    return null;
  }
}

/** A full page navigation reloads the per-tab preference. React state covers storage-disabled browsers. */
export function useDealerLanguage(scope: string, supported: readonly string[], fallback: Lang) {
  const key = "dealer-language:" + scope;
  const saved = useSyncExternalStore(noSubscription, () => readChoice(key), noSelection);
  const [choice, setChoice] = useState<{ key: string; lang: Lang } | null>(null);
  const preferred = choice?.key === key ? choice.lang : saved;
  const lang = preferred && supported.includes(preferred) ? preferred : fallback;
  function toggle() {
    const next = lang === "en" ? "ar" : "en";
    if (!supported.includes(next)) return;
    setChoice({ key, lang: next });
    try {
      window.sessionStorage.setItem(key, next);
    } catch {
      // Keep the current selection when browser storage is disabled.
    }
  }
  return { lang, toggle };
}
