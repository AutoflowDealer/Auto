"use client";
import type { MouseEvent } from "react";
import { outlineButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { interpolate } from "@/lib/i18n/interpolate";
import { inText, useDirectChange } from "./settingsChange";

/**
 * Hiding asks first, in the page's dialog. Showing again takes nothing away, so it happens at once.
 * It is one button whose word changes, so the keyboard stays on it.
 */
export function ShowHideButton({ name, shown, onHide, onShow }: Readonly<{
  /** What the row is called, for the sentence that says it is shown again. */
  name: string;
  shown: boolean;
  /** Opens the question. Left out for a row that must stay: it can only be shown again. */
  onHide?: () => void;
  onShow: () => Promise<unknown>;
}>) {
  const { t } = useLanguage();
  const { busy, run } = useDirectChange();
  if (shown && !onHide) return null;

  async function press(event: MouseEvent<HTMLButtonElement>) {
    if (shown) return onHide?.();
    const row = event.currentTarget.closest("details")?.querySelector("summary");
    const saved = await run(onShow, interpolate(t("SetListShowed"), { name: inText(name) }));
    // This button leaves the row then; the row itself stays.
    if (saved && !onHide) row?.focus();
  }
  const word = t(shown ? "SetListHide" : "SetListShow");
  return (
    // Not `disabled` while it saves: that would drop the keyboard.
    <button type="button" aria-disabled={busy} onClick={press} className={outlineButton}>
      {busy ? t("WorkSaving") : word}
    </button>
  );
}
