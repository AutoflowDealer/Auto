"use client";

import { Sparkles } from "lucide-react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import { barButton, drawerRow } from "@/components/layout/shellStyles";
import { cn } from "@/lib/utils";
import { openExpenseAssistant } from "./expenseAssistantStore";
import { useExpenseAssistantAvailable } from "./useExpenseAssistantAvailable";

interface ExpenseAssistantButtonProps {
  /** "bar": icon button in the desktop top bar. "drawer": text row in the phone menu drawer. */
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
      onClick={(event) => open(event.currentTarget)}
      aria-haspopup="dialog"
      aria-label={label}
      title={label}
      className={cn(barButton, "hidden md:inline-grid")}
    >
      <Sparkles className="size-[21px]" aria-hidden="true" />
    </button>
  );
}
