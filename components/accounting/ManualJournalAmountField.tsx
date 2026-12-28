"use client";

import type { Control } from "react-hook-form";
import { FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { cn } from "@/lib/utils";
import { field as fieldLook } from "./journal/bits";
import type { ManualJournalFormValues } from "./manualJournal.schema";

/**
 * One line's amount input of the manual journal form. `locked` is the closed state of the currency drift guard
 * (manualJournalCurrencyDrift.tsx): while the displayed currency differs from the one the amounts were entered in, nothing
 * can be typed, so no amount can be re-read in another currency's scale.
 */
export function ManualJournalAmountField(props: {
  control: Control<ManualJournalFormValues, unknown, ManualJournalFormValues>;
  index: number;
  label: string;
  message: string | null;
  locked: boolean;
}) {
  const { control, index, label, message, locked } = props;
  return (
    <FormField
      control={control}
      name={`lines.${index}.amount`}
      render={({ field }) => (
        <FormItem className="min-w-0 space-y-1.5">
          <FormLabel className="block text-base font-bold leading-normal">{label}</FormLabel>
          <FormControl>
            <input
              data-testid={`journal-line-amount-${index}`}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              dir="ltr"
              disabled={locked}
              className={cn(fieldLook, "disabled:opacity-60")}
              {...field}
              aria-invalid={!!message}
            />
          </FormControl>
          {message && (
            <p
              role="alert"
              data-testid={`journal-line-amount-error-${index}`}
              className="text-[0.9375rem] font-bold text-(--show-accent-text)"
            >
              {message}
            </p>
          )}
          <FormMessage />
        </FormItem>
      )}
    />
  );
}
