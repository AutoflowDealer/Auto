"use client";

import type { UseFormReturn } from "react-hook-form";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { field, quietAction } from "./journal/bits";
import type { ManualJournalFormValues } from "./manualJournal.schema";
import { ManualJournalAmountField } from "./ManualJournalAmountField";

export const BANK_CONTROL_KEY = "BANK_ACCOUNT";

export interface PickerOption {
  value: string;
  label: string;
  subLabel?: string;
}

/** What the two pickers offer, and what is known about them. */
export interface LineChoices {
  accountOptions: PickerOption[];
  bankOptions: PickerOption[];
  accountsById: ReadonlyMap<string, { systemKey?: string; allowManualPosting?: boolean }>;
  accountsLoading: boolean;
  banksLoading: boolean;
  canViewBanks: boolean;
}

const picker = "[&>button]:min-h-11 [&>button]:rounded-xl [&>button]:bg-(--show-page) [&>button]:text-base [&>button]:font-medium";
const label = "text-base font-bold";
const problem = "text-[0.9375rem] font-bold text-(--show-accent-text)";
const help = "text-[0.9375rem] text-muted-foreground";

/** One line of the manual entry form: the account, which side, how much, and the bank where the account is the banks' own. */
export function ManualJournalLine({ form, index, choices, amountMessage, locked, onRemove }: Readonly<{
  form: UseFormReturn<ManualJournalFormValues, unknown, ManualJournalFormValues>;
  index: number;
  choices: LineChoices;
  /** What is wrong with the typed amount, or null. */
  amountMessage: string | null;
  /** The currency drift guard is closed: the amounts and the number of lines may not change. */
  locked: boolean;
  /** Undefined while there are only the two lines that every entry needs. */
  onRemove: (() => void) | undefined;
}>) {
  const { t } = useLanguage();
  const chosen = choices.accountsById.get(form.watch(`lines.${index}.accountId`) ?? "");
  return (
    <div data-testid={`journal-line-${index}`} className="space-y-3 rounded-[18px] bg-(--show-panel) p-4 @min-[640px]:p-5">
      <div className="grid grid-cols-2 items-start gap-3 @min-[640px]:grid-cols-[minmax(0,1fr)_9rem_10rem]">
        <FormField
          control={form.control}
          name={`lines.${index}.accountId`}
          render={({ field: account }) => (
            <FormItem className="col-span-2 min-w-0 space-y-1.5 @min-[640px]:col-span-1">
              <p aria-hidden className={cn(label, "leading-normal")}>{t("Account")}</p>
              <FormControl>
                <SearchableSelect
                  className={picker}
                  dataTestId={`journal-line-account-${index}`}
                  ariaLabel={`${t("Account")} ${index + 1}`}
                  value={account.value}
                  onValueChange={(value) => {
                    account.onChange(value);
                    // A bank belongs only to a bank-control line.
                    if (choices.accountsById.get(value)?.systemKey !== BANK_CONTROL_KEY) {
                      form.setValue(`lines.${index}.bankAccountId`, undefined);
                      form.clearErrors(`lines.${index}.bankAccountId`);
                    }
                  }}
                  options={choices.accountOptions}
                  placeholder={t("SelectAccount")}
                  searchPlaceholder={t("ManualJournalSearchAccounts")}
                  loading={choices.accountsLoading}
                  loadingLabel={t("Loading")}
                />
              </FormControl>
              <FormMessage className={problem} />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name={`lines.${index}.side`}
          render={({ field: side }) => (
            <FormItem className="min-w-0 space-y-1.5">
              <FormLabel className={cn(label, "block leading-normal")}>{t("ManWriteSide")}</FormLabel>
              <Select value={side.value} onValueChange={side.onChange}>
                <FormControl>
                  <SelectTrigger data-testid={`journal-line-side-${index}`} className={cn(field, "h-auto text-base")}>
                    <SelectValue />
                  </SelectTrigger>
                </FormControl>
                <SelectContent className="max-h-72">
                  <SelectItem value="DEBIT">{t("Debit")}</SelectItem>
                  <SelectItem value="CREDIT">{t("Credit")}</SelectItem>
                </SelectContent>
              </Select>
            </FormItem>
          )}
        />
        <ManualJournalAmountField
          control={form.control}
          index={index}
          label={t("ManualJournalAmount")}
          message={amountMessage}
          locked={locked}
        />
      </div>

      {chosen && !chosen.allowManualPosting && (
        <p role="status" data-testid={`manual-journal-account-warning-${index}`} className="text-[0.9375rem]">
          {t("ManualJournalAccountWarning")}
        </p>
      )}

      {chosen?.systemKey === BANK_CONTROL_KEY && <LineBank form={form} index={index} choices={choices} />}

      {onRemove && (
        <button
          type="button"
          aria-label={`${t("ManualJournalRemoveLine")} ${index + 1}`}
          disabled={locked}
          onClick={onRemove}
          className={cn(quietAction, "-my-2 disabled:opacity-50")}
        >
          {t("ManualJournalRemoveLine")}
        </button>
      )}
    </div>
  );
}

function LineBank({ form, index, choices }: Readonly<{
  form: UseFormReturn<ManualJournalFormValues, unknown, ManualJournalFormValues>;
  index: number;
  choices: LineChoices;
}>) {
  const { t } = useLanguage();
  let missing: string | null = null;
  if (!choices.canViewBanks) missing = t("ManualJournalBanksNoAccess");
  else if (!choices.banksLoading && choices.bankOptions.length === 0) missing = t("ManualJournalNoBanks");
  return (
    <FormField
      control={form.control}
      name={`lines.${index}.bankAccountId`}
      render={({ field: bank }) => (
        <FormItem className="space-y-1.5">
          <p aria-hidden className={cn(label, "leading-normal")}>{t("ManualJournalBank")}</p>
          {missing ? <p className={help}>{missing}</p> : (
            <FormControl>
              <SearchableSelect
                className={picker}
                dataTestId={`journal-line-bank-${index}`}
                ariaLabel={`${t("ManualJournalBank")} ${index + 1}`}
                value={bank.value}
                onValueChange={bank.onChange}
                options={choices.bankOptions}
                placeholder={t("ManualJournalSelectBank")}
                searchPlaceholder={t("ManualJournalSearchBanks")}
                loading={choices.banksLoading}
                loadingLabel={t("Loading")}
                invalid={!!form.formState.errors.lines?.[index]?.bankAccountId}
              />
            </FormControl>
          )}
          <p className={help}>{t("ManualJournalBankHint")}</p>
          <FormMessage className={problem} />
        </FormItem>
      )}
    />
  );
}
