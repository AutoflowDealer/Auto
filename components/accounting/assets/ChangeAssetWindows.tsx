"use client";
/**
 * Lowering the value of an item, and taking it off the books. Both wait for FIXED_ASSET_LIFECYCLE_PILOT_DISABLED, which
 * AssetsPage reads before a row shows their buttons. The windows are the old screen's (SCRUM-1207). What they send is the
 * same; one press now sends it once.
 */
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type * as z from "zod";
import { useMutation, useQuery } from "convex/react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { outlineButton } from "@/components/page-kit/styles";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useCurrencyFormatterInCurrency } from "@/hooks/useCurrencyFormatter";
import { economicTodayDateInput } from "@/lib/dateInput";
import { AmountSummary, dateInputToMs, scaleForCurrency, useAccountingSubmit, type CurrencyFormatter } from "../AccountingTabShared";
import { disposeAssetSchema, impairAssetSchema, type DisposeAssetFormValues, type ImpairAssetFormValues } from "../fixedAsset.schema";
import { AssetBankChoice } from "./AssetBankChoice";
import { bookOf, changesOf, type Asset } from "./assetView";
import { WindowActions } from "./WindowActions";

type WindowProps = Readonly<{
  asset: Asset;
  onOpenChange: (open: boolean) => void;
  orgId: Id<"organizations">;
  factor: number;
  scale: number;
  formatCurrency: CurrencyFormatter;
}>;

/** What can be done to an item now, and the window of what was pressed. Amounts are in the item's own currency. */
export function ChangeAsset({ orgId, asset }: Readonly<{ orgId: Id<"organizations">; asset: Asset }>) {
  const { t } = useLanguage();
  const formatIn = useCurrencyFormatterInCurrency();
  const [asked, setAsked] = useState<"lower" | "takeOff" | null>(null);
  const currency = bookOf(asset)?.cost.currency;
  const { lower, takeOff } = changesOf(asset);
  if (!currency || !takeOff) return null;
  const scale = scaleForCurrency(currency);
  const windowProps: WindowProps = {
    asset,
    orgId,
    scale,
    factor: 10 ** scale,
    formatCurrency: (amount, digits) => formatIn(amount, currency, digits),
    onOpenChange: (open) => !open && setAsked(null),
  };
  return (
    <div className="flex flex-wrap gap-2.5">
      {lower && <button type="button" onClick={() => setAsked("lower")} className={outlineButton}>{t("ImpairAsset")}</button>}
      <button type="button" onClick={() => setAsked("takeOff")} className={outlineButton}>{t("DisposeAsset")}</button>
      {lower && asked === "lower" && <ImpairAssetDialog {...windowProps} />}
      {asked === "takeOff" && <DisposeAssetDialog {...windowProps} />}
    </div>
  );
}

function ImpairAssetDialog({ asset, onOpenChange, orgId, factor, scale, formatCurrency }: WindowProps) {
  const { t } = useLanguage();
  const impair = useMutation(api.fixedAssets.impair);
  const { submitting, submitWithFeedback } = useAccountingSubmit();

  const netBookMinor = (asset.costMinor ?? 0) - (asset.accumulatedDepreciationMinor ?? 0);

  const form = useForm<z.input<typeof impairAssetSchema>, unknown, ImpairAssetFormValues>({
    resolver: zodResolver(impairAssetSchema),
    defaultValues: { amount: 0 },
  });

  async function onSubmit(values: ImpairAssetFormValues) {
    const amountMinor = Math.round(values.amount * factor);
    if (amountMinor > netBookMinor) {
      form.setError("amount", { message: t("ImpairmentAmountLabel") });
      return;
    }
    await submitWithFeedback(async () => {
      await impair({ orgId, assetId: asset._id, amountMinor });
      toast.success(t("AssetImpaired"));
      onOpenChange(false);
    });
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("ImpairAsset")}</DialogTitle>
          <DialogDescription>{asset.name} — {t("ImpairAssetDesc")}</DialogDescription>
        </DialogHeader>

        <Form {...form}>
          <form noValidate onSubmit={form.handleSubmit(onSubmit)} className="space-y-3">
            <AmountSummary
              label={t("CurrentNetBookValue")}
              value={formatCurrency(netBookMinor / factor, scale)}
            />
            <FormField
              control={form.control}
              name="amount"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("ImpairmentAmountLabel")}</FormLabel>
                  <FormControl>
                    <Input type="number" min={0} step={1 / factor} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <WindowActions
              confirm={t("ConfirmImpair")}
              onCancel={() => onOpenChange(false)}
              submitting={submitting}
              className="bg-amber-600 hover:bg-amber-700 text-white"
            />
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

function DisposeAssetDialog({ asset, onOpenChange, orgId, factor, scale, formatCurrency }: WindowProps) {
  const { t } = useLanguage();
  const dispose = useMutation(api.fixedAssets.dispose);
  const bankOptions = useQuery(api.fixedAssets.listBankOptions, { orgId, assetId: asset._id });
  const { submitting, submitWithFeedback } = useAccountingSubmit();

  const netBookMinor = (asset.costMinor ?? 0) - (asset.accumulatedDepreciationMinor ?? 0);

  const form = useForm<z.input<typeof disposeAssetSchema>, unknown, DisposeAssetFormValues>({
    resolver: zodResolver(disposeAssetSchema),
    // The ledger's calendar is UTC: the server refuses a UTC day that has not begun, so the
    // default is the UTC day (a user ahead of UTC would otherwise default to a refused date).
    defaultValues: { proceeds: 0, bankAccountId: undefined, occurredAt: economicTodayDateInput() },
  });
  const proceeds = Number(form.watch("proceeds"));
  const bankSelection = form.watch("bankAccountId");

  async function onSubmit(values: DisposeAssetFormValues) {
    const proceedsMinor = Math.round(values.proceeds * factor);
    if (values.proceeds > 0 && proceedsMinor === 0) {
      form.setError("proceeds", { message: t("DisposalProceedsLabel") });
      return;
    }
    const bank = proceedsMinor > 0 ? bankOptions?.banks.find((candidate) => candidate._id === values.bankAccountId) : undefined;
    if (proceedsMinor > 0 && !bank) {
      form.setError("bankAccountId", { message: t("ReceiptSelectBank") });
      return;
    }
    await submitWithFeedback(async () => {
      await dispose({
        orgId,
        assetId: asset._id,
        proceedsMinor,
        bankAccountId: bank?._id,
        occurredAt: dateInputToMs(values.occurredAt),
      });
      toast.success(t("AssetDisposed"));
      onOpenChange(false);
    });
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("DisposeAsset")}</DialogTitle>
          <DialogDescription>{asset.name} — {t("DisposeAssetDesc")}</DialogDescription>
        </DialogHeader>

        <Form {...form}>
          <form noValidate onSubmit={form.handleSubmit(onSubmit)} className="space-y-3">
            <AmountSummary
              label={t("CurrentNetBookValue")}
              value={formatCurrency(netBookMinor / factor, scale)}
            />
            <div className="grid grid-cols-2 gap-3">
              <FormField
                control={form.control}
                name="proceeds"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("DisposalProceedsLabel")}</FormLabel>
                    <FormControl>
                      <Input type="number" min={0} step={1 / factor} {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="occurredAt"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("DisposalAccountingDateLabel")}</FormLabel>
                    <FormControl>
                      <Input type="date" max={economicTodayDateInput()} {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            {proceeds > 0 && (
              <>
                <AssetBankChoice
                  inputId="asset-disposal-bank"
                  value={bankSelection}
                  onChange={(value) => {
                    form.setValue("bankAccountId", value);
                    form.clearErrors("bankAccountId");
                  }}
                  options={bankOptions}
                  incoming
                  t={t}
                />
                {form.formState.errors.bankAccountId?.message && (
                  <p role="alert" className="text-sm text-destructive">{form.formState.errors.bankAccountId.message}</p>
                )}
              </>
            )}

            <WindowActions
              confirm={t("ConfirmDispose")}
              onCancel={() => onOpenChange(false)}
              submitting={submitting}
              className="bg-rose-600 hover:bg-rose-700 text-white"
            />
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
