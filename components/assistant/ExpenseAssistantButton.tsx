"use client";

import { MessageCircleMore, Sparkles, X } from "lucide-react";
import { useEffect } from "react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import { pageColours, mainButton } from "@/components/page-kit/styles";
import { drawerRow } from "@/components/layout/shellStyles";
import { cn } from "@/lib/utils";
import { closeExpenseAssistant, openExpenseAssistant, useExpenseAssistantState } from "./expenseAssistantStore";
import { useExpenseAssistantAvailable } from "./useExpenseAssistantAvailable";
import { prepareSpeech } from "./speechPreparation";

interface ExpenseAssistantButtonProps {
  /** "bar": floating launcher owned by the desktop top bar. "drawer": text row in the phone menu drawer. */
  variant: "bar" | "drawer";
  /** The member's permissions, as the top bar already reads them. */
  permissions: readonly string[];
  /** Runs before the panel opens; the drawer uses it to close itself. */
  onOpen?: () => void;
  /** Where focus goes when the panel closes, for a trigger that will be gone by then. */
  returnFocusTo?: () => HTMLElement | null;
}

/** The dashboard and phone menu share one conversation entry. */
export function ExpenseAssistantButton({ variant, onOpen, returnFocusTo }: ExpenseAssistantButtonProps) {
  const { t } = useLanguage();
  const { activeOrgId } = useOrg();
  const available = useExpenseAssistantAvailable(activeOrgId);
  const { open: expanded } = useExpenseAssistantState();
  useEffect(() => {
    if (variant === "bar" && activeOrgId && available) return prepareSpeech();
  }, [activeOrgId, available, variant]);
  if (!available) return null;

  const label = t("ExpenseAssistantOpen");
  const open = (trigger: HTMLElement) => {
    onOpen?.();
    openExpenseAssistant(returnFocusTo ? returnFocusTo() : trigger);
  };

  if (variant === "drawer") {
    return (
      <button
        type="button"
        onClick={(event) => open(event.currentTarget)}
        aria-haspopup="dialog"
        className={drawerRow}
      >
        <Sparkles className="size-[18px] shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="flex-1 text-start">{label}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={(event) => expanded ? closeExpenseAssistant() : open(event.currentTarget)}
      aria-haspopup="dialog"
      data-autoflow-chat=""
      aria-expanded={expanded}
      aria-label={expanded ? `${t("WorkClose")} · ${label}` : label}
      title={expanded ? t("WorkClose") : label}
      className={cn(pageColours, mainButton, "fixed bottom-5 end-5 hidden size-14 p-0 shadow-lg md:inline-flex print:hidden")}
    >
      {expanded ? <X className="size-7 text-white" aria-hidden /> : <MessageCircleMore className="size-7 text-white" aria-hidden />}
    </button>
  );
}
