import { useOwnCurrency } from "@/components/accounting/page/useOwnCurrency";
import { useLanguage } from "@/components/providers/LanguageProvider";
import type { Id } from "@/convex/_generated/dataModel";
import { usePermissions } from "@/hooks/use-permissions";
import { formatMoneyDisplay, moneyDisplayLabel } from "@/lib/moneyDisplay";
import { amountInFull, amountScale } from "./expenseForm";

/**
 * How the page and its windows write an expense's amount: in the dealership's own currency, and without any currency
 * while it is not known. `useMoneyDisplay` writes JOD then, which is wrong for a dealership that keeps another one.
 */
export function useExpenseMoney(orgId: Id<"organizations">) {
  const { locale } = useLanguage();
  const { isLoading } = usePermissions();
  const own = useOwnCurrency(orgId);
  const language = locale === "ar" ? "ar" : "en";
  const code = own.state === "ready" ? own.data : null;
  return {
    /** Null while it is read, when that failed, and for a role that may read neither the settings nor the accounts. */
    code,
    /** `off` is that role. It is not said before the permissions are read. */
    state: own.state === "off" && isLoading ? "loading" : own.state,
    /** The suffix alone, for the question about the amount. */
    label: code === null ? null : moneyDisplayLabel(code, language),
    write: (amount: number) =>
      code === null ? amountInFull(amount, null) : formatMoneyDisplay(amount, code, language, amountScale(amount, code)),
  };
}
