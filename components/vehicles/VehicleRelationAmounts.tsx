"use client";

import { useLanguage } from "@/components/providers/LanguageProvider";

/**
 * Money on the vehicle details rows. `vehicles.getRelations` carries an amount only for a role that
 * may read it (SCRUM-1242), so an absent value renders nothing, never zero.
 */
export function ExpenseAmount({ amount }: { amount: number | undefined }) {
  if (amount === undefined) return null;
  return <span className="font-semibold text-destructive">{amount.toLocaleString()} JOD</span>;
}

export function ExpenseTotalRow({ expenses }: { expenses: ReadonlyArray<{ amount?: number }> }) {
  const { t } = useLanguage();
  const amounts = expenses.flatMap((expense) => (expense.amount === undefined ? [] : [expense.amount]));
  if (amounts.length !== expenses.length) return null;
  return (
    <div className="pt-2 border-t flex justify-between items-center">
      <span className="text-sm font-semibold">{t("TotalExpenses" as Parameters<typeof t>[0]) || "Total Expenses"}</span>
      <span className="font-bold text-destructive">{amounts.reduce((sum, amount) => sum + amount, 0).toLocaleString()} JOD</span>
    </div>
  );
}

export function WorkOrderTotal({ totalCost }: { totalCost: number | undefined }) {
  const { t } = useLanguage();
  if (totalCost === undefined) return null;
  return (
    <span className="font-semibold text-primary">
      {t("Total" as Parameters<typeof t>[0])}: {totalCost.toLocaleString(undefined, { minimumFractionDigits: 2 })} JOD
    </span>
  );
}
