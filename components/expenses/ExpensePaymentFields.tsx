"use client";
import type { FunctionReturnType } from "convex/server";
import { ChoiceField, SelectField } from "@/components/tasks/TaskFields";
import { useLanguage } from "@/components/providers/LanguageProvider";
import type { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { moneyDisplayLabel } from "@/lib/moneyDisplay";
import { WAYS, type ExpenseDraft, type Source } from "./expenseForm";

export type Banks = FunctionReturnType<typeof api.expenses.listPaymentBankOptions>;
export type OfferedBank = Readonly<{ id: string; name: string; currency: string }>;
/** A bank by its name and its currency, as amounts name that currency. */
function useBankName() {
  const { locale } = useLanguage();
  return ({ name, currency }: Pick<OfferedBank, "name" | "currency">) =>
    `${name} · ${moneyDisplayLabel(currency, locale === "ar" ? "ar" : "en")}`;
}

/** From where, or not yet; and which bank, for everything that does not come out of the cash box. */
export function ExpensePaymentFields({ draft, change, sourceError, bankError, banks, retried, paying }: Readonly<{
  draft: ExpenseDraft;
  change: (part: Partial<ExpenseDraft>) => void;
  sourceError?: string;
  bankError?: string;
  /** Undefined while the list is read. */
  banks: Banks | undefined;
  /** The bank of a payment whose answer was lost. It is sent again even when it is no longer offered. */
  retried: OfferedBank | null;
  /** The window only records a payment, so "not yet" is not an answer. */
  paying: boolean;
}>) {
  const { t } = useLanguage();
  const nameOf = useBankName();
  const sources: readonly Source[] = paying ? WAYS : [...WAYS, "UNPAID"];
  const needsBank = draft.source !== null && draft.source !== "CASH" && draft.source !== "UNPAID";
  const offered = banks?.banks.find((bank) => bank._id === draft.bankAccountId);
  return (
    <>
      <ChoiceField<Source>
        wide
        label={t("SpendWhereFrom")}
        value={draft.source}
        onChange={(source) => change({ source })}
        options={sources.map((source) => [source, t(`SpendFrom_${source}`)] as const)}
        error={sourceError}
      />
      {needsBank && (
        <div className="min-w-0 sm:col-span-full">
          <SelectField
            label={t("SpendWhichBank")}
            value={offered?._id ?? ""}
            onChange={(bankAccountId) => change({ bankAccountId })}
            options={[
              ["", t(banks ? "SpendChooseBank" : "SpendReadingBanks")],
              ...(banks?.truncated ? [] : (banks?.banks ?? [])).map((bank) => [bank._id, nameOf(bank)] as const),
            ]}
            error={bankError}
          />
          {banks?.truncated && <Warning>{t("SpendBanksTooMany")}</Warning>}
          {banks && !banks.truncated && banks.banks.length === 0 && <Warning>{t("SpendBanksNone")}</Warning>}
          {retried && !offered && retried.id === draft.bankAccountId && (
            <p role="status" className="mt-1 text-[0.9375rem] text-muted-foreground">
              {t("SpendRetryBank")} <bdi>{nameOf(retried)}</bdi>
            </p>
          )}
        </div>
      )}
    </>
  );
}

const Warning = ({ children }: Readonly<{ children: string }>) => (
  <p role="alert" className="mt-1 text-[0.9375rem] text-(--show-amber-text)">
    {children}
  </p>
);

/** Where a paid expense was paid from is text. That it was paid at all can still be taken back while nothing is in the books. */
export function PaidFromText({ expense, draft, change, banks }: Readonly<{
  expense: Doc<"expenses">;
  draft: ExpenseDraft;
  change: (part: Partial<ExpenseDraft>) => void;
  banks: Banks | undefined;
}>) {
  const { t } = useLanguage();
  const nameOf = useBankName();
  const method = expense.paymentMethod ?? "CASH";
  const bank = banks?.banks.find(({ _id }) => _id === expense.bankAccountId);
  let from = "";
  if (bank) from = nameOf(bank);
  else if (!expense.bankAccountId) from = t("SpendBankNotWritten");
  else if (!banks) from = t("SpendReadingBanks");
  // A list that was cut short cannot say that a bank is gone.
  else from = t(banks.truncated ? "SpendBankUnknown" : "SpendBankNotListed");
  return (
    <>
      <div className="min-w-0">
        <p className="mb-1.5 font-bold">{t("SpendHow")}</p>
        <p className="py-2">
          {t(`SpendFrom_${method}`)}
          {method !== "CASH" && (
            <span role="status" className="block text-[0.9375rem] text-muted-foreground">
              <bdi>{from}</bdi>
            </span>
          )}
        </p>
      </div>
      <ChoiceField<"PAID" | "UNPAID">
        label={t("SpendStillPaid")}
        value={draft.source === "UNPAID" ? "UNPAID" : "PAID"}
        onChange={(answer) => change({ source: answer === "UNPAID" ? "UNPAID" : method })}
        options={[
          ["PAID", t("SpendPaid")],
          ["UNPAID", t("SpendUnpaid")],
        ]}
      />
    </>
  );
}
