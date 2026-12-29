"use client";

import { useCallback } from "react";
import { flushSync } from "react-dom";
import { useNavigationGuard } from "nextjs-nav-guard";
import { mainButton, outlineButton } from "@/components/page-kit/styles";
import { SupplierDialogFrame } from "./SupplierDialogFrame";
import { useTranslate } from "./shared";

export function useSupplierNavigationGuard({ dirty, busy }: Readonly<{ dirty: boolean; busy: boolean }>) {
  const translate = useTranslate();
  // Busy writes refuse guarded same-document navigation; full-page unload uses the browser's prompt.
  const confirm = useCallback(() => !busy && window.confirm(translate("SuppliersDiscardTitle")), [busy, translate]);
  useNavigationGuard({ enabled: dirty || busy, confirm });
}

/** Unregister the editor's dirty guard before an already-authorized route change. */
export function closeSupplierEditorBeforeNavigation(close: () => void, navigate: () => void) {
  flushSync(close);
  navigate();
}

export function SupplierDiscardDialog({ open, onKeep, onDiscard }: Readonly<{ open: boolean; onKeep: () => void; onDiscard: () => void }>) {
  const translate = useTranslate();
  if (!open) return null;
  return (
    <SupplierDialogFrame role="alertdialog" title={translate("SuppliersDiscardTitle")} note={translate("SuppliersDiscardBody")} busy={false} onClose={onKeep}>
      <div className="flex flex-wrap gap-2.5">
        <button type="button" onClick={onKeep} className={mainButton}>{translate("SuppliersKeepEditing")}</button>
        <button type="button" onClick={onDiscard} className={outlineButton}>{translate("SuppliersDiscard")}</button>
      </div>
    </SupplierDialogFrame>
  );
}
