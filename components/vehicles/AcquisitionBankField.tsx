"use client";

import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import type { ControllerRenderProps, FieldValues } from "react-hook-form";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { FormControl, FormItem, FormLabel, FormMessage } from "@/components/ui/form";

type AcquisitionBanks = FunctionReturnType<typeof api.vehicles.listAcquisitionBankOptions>;

/**
 * The banks that can pay for a purchase. The server lists them for `create:vehicles` (a new
 * car) or `edit:vehicles` (a buy-out) only, and a refused Convex query throws while React
 * renders, so the query is not started for a caller who holds neither (`allowed` false).
 */
export function useAcquisitionBanks(args: Readonly<{
  needed: boolean;
  allowed: boolean;
  orgId: Id<"organizations"> | null | undefined;
  purpose: "CREATE" | "EDIT";
}>): AcquisitionBanks | undefined {
  return useQuery(
    api.vehicles.listAcquisitionBankOptions,
    args.needed && args.allowed && args.orgId
      ? { orgId: args.orgId, purpose: args.purpose }
      : "skip",
  );
}

export function AcquisitionBankField<T extends FieldValues>({
  field,
  allowed,
  banks,
  selectedId,
}: Readonly<{
  field: Pick<ControllerRenderProps<T>, "onChange">;
  allowed: boolean;
  banks: AcquisitionBanks | undefined;
  selectedId: Id<"bankAccounts"> | undefined;
}>) {
  const { t } = useLanguage();
  if (!allowed) {
    return (
      <p role="status" className="text-xs text-muted-foreground">{t("ManualJournalBanksNoAccess")}</p>
    );
  }
  return (
    <FormItem>
      <FormLabel>{t("DirectPaymentBankLabel")} *</FormLabel>
      <FormControl>
        <select
          className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs"
          value={selectedId ?? ""}
          onChange={(event) => field.onChange(event.target.value || undefined)}
          disabled={banks === undefined || banks.truncated || !banks.banks?.length}
          required
        >
          <option value="">{t(banks === undefined ? "CashDrawerLoadingBanks" : "DirectPaymentBankChoose")}</option>
          {(banks?.banks ?? []).map((bank) => (
            <option key={bank._id} value={bank._id}>{bank.name} · {bank.currency}</option>
          ))}
        </select>
      </FormControl>
      {banks?.truncated && <p role="status" className="text-xs text-muted-foreground">{t("DirectPaymentTooManyBanks")}</p>}
      {banks && !banks.truncated && !banks.banks?.length && <p role="status" className="text-xs text-muted-foreground">{t("DirectPaymentNoBank")}</p>}
      <FormMessage />
    </FormItem>
  );
}
