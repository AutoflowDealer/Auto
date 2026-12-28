"use client";
import { useEffect, useRef, useState } from "react";
import { useMutation } from "convex/react";
import { About } from "@/components/expenses/ExpenseDialog";
import type { Moved } from "@/components/expenses/expense.schema";
import { amountScale, carName } from "@/components/expenses/expenseForm";
import { expenseRefusal, IN_THE_BOOKS, NOT_IN_THE_BOOKS } from "@/components/expenses/expenseRefusals";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { NoteField } from "@/components/tasks/TaskFields";
import { WorkDialog } from "@/components/tasks/WorkDialog";
import { toast } from "@/components/ui/sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useMoneyDisplay } from "@/hooks/useMoneyDisplay";
import { getErrorMessage } from "@/lib/errors";
import { isUnpaid, type Expense } from "./expenseView";

/**
 * `delete` until the server says the expense went to the books. It answers the same for one that is written there and
 * for one that still waits to be, so the words are true of both. After that it can only be undone: `undo` for someone
 * who manages the accounts, `ask` for anyone else, and `supplier` for a cost that a supplier bears, which the server
 * does not undo yet.
 */
type Step = "delete" | "undo" | "ask" | "supplier";
const NOTES = { undo: "SpendUndoNote", ask: "SpendUndoAsk", supplier: "SpendUndoSupplier" } as const;

/** The first answer needed after the window turned into another question. It is locked until the last try has ended. */
function Why({ value, onChange, error, label }: Readonly<{ value: string; onChange: (value: string) => void; error?: string; label: string }>) {
  const place = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const frame = requestAnimationFrame(() => place.current?.querySelector("textarea")?.focus());
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <div ref={place} className="min-w-0 sm:col-span-full">
      <NoteField label={label} value={value} onChange={onChange} error={error} />
    </div>
  );
}

/** Deletes an expense, or undoes one that went to the books, with a reason. */
export function ExpenseDelete({ orgId, expense, mayUndo, movedSince, onClose }: Readonly<{
  orgId: Id<"organizations">;
  expense: Expense;
  /** The server lets only someone who manages the accounts undo an expense. */
  mayUndo: boolean;
  /** Asked at the moment of pressing. An answer means nothing is sent, and says why. */
  movedSince: () => Moved | null;
  onClose: () => void;
}>) {
  const { t } = useLanguage();
  const money = useMoneyDisplay();
  const removeExpense = useMutation(api.expenses.remove);
  const reverseExpense = useMutation(api.expenses.reverseExpense);
  const [step, setStep] = useState<Step>("delete");
  const [reason, setReason] = useState("");
  const [missing, setMissing] = useState(false);
  const busy = useRef(false);

  async function submit(): Promise<boolean> {
    if (busy.current) return false;
    const undoing = step === "undo";
    if (undoing && !reason.trim()) {
      setMissing(true);
      return false;
    }
    const moved = movedSince();
    if (moved) {
      toast.error(t(moved));
      return false;
    }
    busy.current = true;
    try {
      if (undoing) await reverseExpense({ orgId, expenseId: expense._id, reason: reason.trim() });
      else await removeExpense({ orgId, expenseId: expense._id });
      toast.success(t(undoing ? "SpendDone_undone" : "SpendDone_deleted"));
      return true;
    } catch (error) {
      const said = getErrorMessage(error);
      if (!undoing && said === IN_THE_BOOKS) {
        if (expense.costBearer === "SUPPLIER") setStep("supplier");
        else setStep(mayUndo ? "undo" : "ask");
        return false;
      }
      if (undoing && said === NOT_IN_THE_BOOKS) setStep("delete");
      toast.error(expenseRefusal(error, t));
      return false;
    } finally {
      busy.current = false;
    }
  }

  const acts = step === "delete" || step === "undo";
  const deleteNote = isUnpaid(expense) ? "SpendDeleteUnpaid" : "SpendDeletePaid";
  return (
    <WorkDialog
      title={t(step === "delete" ? "SpendDeleteTitle" : "SpendUndoTitle")}
      about={
        <About
          title={expense.title}
          amount={money.format(expense.amount, money.code, amountScale(expense.amount, money.code))}
          car={expense.vehicleSummary ? carName(expense.vehicleSummary) : undefined}
        />
      }
      note={<span role={step === "delete" ? undefined : "status"}>{t(step === "delete" ? deleteNote : NOTES[step])}</span>}
      ok={acts ? t(step === "undo" ? "SpendUndoOk" : "SpendDeleteOk") : undefined}
      onSubmit={acts ? submit : undefined}
      onClose={onClose}
    >
      {step === "undo" && (
        <Why
          label={t("SpendUndoWhy")}
          value={reason}
          onChange={(typed) => {
            setReason(typed);
            setMissing(false);
          }}
          error={missing ? t("SpendNeedReason") : undefined}
        />
      )}
    </WorkDialog>
  );
}
