"use client";
import { PAGE_TITLE_ID } from "@/components/page-kit/PageFrame";
import { mainButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useDirectChange } from "./settingsChange";

/** Fills an empty list with the ready one. The button leaves with the empty page, so the keyboard goes to the title. */
export function ReadyListButton({ children, onUse }: Readonly<{ children: string; onUse: () => Promise<unknown> }>) {
  const { t } = useLanguage();
  const { busy, run } = useDirectChange();
  async function press() {
    if (await run(onUse, t("SetListReadyAdded"))) document.getElementById(PAGE_TITLE_ID)?.focus();
  }
  return (
    <button type="button" aria-disabled={busy} onClick={press} className={mainButton}>
      {busy ? t("WorkSaving") : children}
    </button>
  );
}
