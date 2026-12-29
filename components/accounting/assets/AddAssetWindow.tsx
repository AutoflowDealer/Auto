"use client";
/**
 * Adding an item. It waits for FIXED_ASSET_LIFECYCLE_PILOT_DISABLED, which AssetsPage reads before it shows the button.
 * The window is the old screen's (SCRUM-1207). What it sends is the same; one press now sends it once.
 */
import { useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type * as z from "zod";
import { useMutation, useQuery } from "convex/react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { mainButton } from "@/components/page-kit/styles";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/sonner";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { economicTodayDateInput } from "@/lib/dateInput";
import { isConvexError } from "@/lib/errors";
import { PaymentMethodSelect, dateInputToMs, scaleForCurrency, useAccountingSubmit } from "../AccountingTabShared";
import { capitalizeAssetSchema, type CapitalizeAssetFormValues } from "../fixedAsset.schema";
import { useOwnCurrency } from "../page/useOwnCurrency";
import { AssetBankChoice } from "./AssetBankChoice";
import { WindowActions } from "./WindowActions";

/** The button and its window. The server gives a new item the dealership's own currency, so nothing is typed before that is known. */
export function AddAsset({ orgId }: Readonly<{ orgId: Id<"organizations"> }>) {
  const { t } = useLanguage();
  const currency = useOwnCurrency(orgId);
  const [open, setOpen] = useState(false);
  if (currency.state === "loading") return null;
  if (currency.state !== "ready") return <p role="status" className="max-w-sm">{t("OwnAddUnread")}</p>;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={mainButton}>{t("CapitalizeNewAsset")}</button>
      <CapitalizeAssetDialog open={open} onOpenChange={setOpen} orgId={orgId} factor={10 ** scaleForCurrency(currency.data)} />
    </>
  );
}

function CapitalizeAssetDialog({
  open,
  onOpenChange,
  orgId,
  factor,
}: Readonly<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orgId: Id<"organizations">;
  factor: number;
}>) {
  const { t } = useLanguage();
  const capitalize = useMutation(api.fixedAssets.capitalize);
  const { submitting, submitWithFeedback } = useAccountingSubmit();
  // Identity is minted at the USER-INTENT boundary and held across attempts.
  // Minting it per attempt would defeat the guard entirely: a lost response
  // would retry under a new identity and capitalize the asset twice. Same
  // pattern as the collections dialogs.
  const idempotencyKeyRef = useRef<string | null>(null);
  // Whether a try under this identity may have been saved without us hearing of it.
  const maybeSavedRef = useRef(false);
  const bankOptions = useQuery(api.fixedAssets.listBankOptions, open ? { orgId } : "skip");

  const form = useForm<z.input<typeof capitalizeAssetSchema>, unknown, CapitalizeAssetFormValues>({
    resolver: zodResolver(capitalizeAssetSchema),
    defaultValues: {
      name: "",
      purchaseDate: economicTodayDateInput(),
      cost: 0,
      salvageValue: 0,
      usefulLifeMonths: 60,
      paymentMethod: "CASH",
      bankAccountId: undefined,
      notes: "",
    },
  });

  function handleOpenChange(nextOpen: boolean) {
    onOpenChange(nextOpen);
    if (nextOpen) return;
    form.reset();
    // The server refused every try, so nothing was saved and the next draft is another item.
    if (!maybeSavedRef.current) idempotencyKeyRef.current = null;
  }

  const paymentMethod = form.watch("paymentMethod");
  const bankSelection = form.watch("bankAccountId");
  const needsBank = paymentMethod !== "CASH";

  async function onSubmit(values: CapitalizeAssetFormValues) {
    const bank = needsBank ? bankOptions?.banks.find((candidate) => candidate._id === values.bankAccountId) : undefined;
    if (needsBank && !bank) {
      form.setError("bankAccountId", { message: t("DirectPaymentBankRequired") });
      return;
    }
    await submitWithFeedback(async () => {
      idempotencyKeyRef.current ??= `asset-capitalize:${crypto.randomUUID()}`;
      const maybeSavedBefore = maybeSavedRef.current;
      maybeSavedRef.current = true;
      try {
        await capitalize({
          idempotencyKey: idempotencyKeyRef.current,
          orgId,
          name: values.name.trim(),
          purchaseDate: dateInputToMs(values.purchaseDate),
          costMinor: Math.round(values.cost * factor),
          salvageValueMinor: Math.round(values.salvageValue * factor),
          usefulLifeMonths: values.usefulLifeMonths,
          paymentMethod: values.paymentMethod,
          bankAccountId: bank?._id,
          notes: values.notes?.trim() || undefined,
        });
      } catch (error) {
        // A ConvexError is the server's own refusal, and it rolls everything back. After any other failure we cannot tell.
        // A refusal says nothing about an earlier try that we could not tell about.
        if (isConvexError(error)) maybeSavedRef.current = maybeSavedBefore;
        throw error;
      }
      // A SUCCESS retires the identity. A failure keeps it while the window is open, so the
      // operator's retry is recognised as the same intent, not a second asset.
      idempotencyKeyRef.current = null;
      maybeSavedRef.current = false;
      toast.success(t("AssetCapitalized"));
      handleOpenChange(false);
    });
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("CapitalizeNewAsset")}</DialogTitle>
          <DialogDescription>{t("CapitalizeAssetDesc")}</DialogDescription>
        </DialogHeader>

        <Form {...form}>
          <form noValidate onSubmit={(e) => void form.handleSubmit(onSubmit)(e)} className="space-y-4">
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("AssetName")}</FormLabel>
                  <FormControl>
                    <Input {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <div className="grid grid-cols-2 gap-3">
              <FormField
                control={form.control}
                name="purchaseDate"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("PurchaseDateLabel")}</FormLabel>
                    <FormControl>
                      <Input type="date" max={economicTodayDateInput()} {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="cost"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("PurchaseValue")}</FormLabel>
                    <FormControl>
                      <Input type="number" min={0} step={1 / factor} {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <FormField
                  control={form.control}
                  name="salvageValue"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t("SalvageValueLabel")}</FormLabel>
                      <FormControl>
                        <Input type="number" min={0} step={1 / factor} {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <p className="text-xs text-muted-foreground">{t("SalvageValueHint")}</p>
              </div>
              <div className="space-y-1.5">
                <FormField
                  control={form.control}
                  name="usefulLifeMonths"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t("UsefulLifeMonthsLabel")}</FormLabel>
                      <FormControl>
                        <Input type="number" min={1} step={1} {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <p className="text-xs text-muted-foreground">{t("UsefulLifeMonthsHint")}</p>
              </div>
            </div>

            <FormField
              control={form.control}
              name="paymentMethod"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("PaymentMethodLabel")}</FormLabel>
                  <FormControl>
                    <PaymentMethodSelect t={t} value={field.value} onValueChange={(value) => {
                      field.onChange(value);
                      form.setValue("bankAccountId", undefined);
                      form.clearErrors("bankAccountId");
                    }} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            {needsBank && (
              <>
                <AssetBankChoice
                  inputId="asset-capitalization-bank"
                  value={bankSelection}
                  onChange={(value) => {
                    form.setValue("bankAccountId", value);
                    form.clearErrors("bankAccountId");
                  }}
                  options={bankOptions}
                  incoming={false}
                  t={t}
                />
                {form.formState.errors.bankAccountId?.message && (
                  <p role="alert" className="text-sm text-destructive">{form.formState.errors.bankAccountId.message}</p>
                )}
              </>
            )}

            <FormField
              control={form.control}
              name="notes"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("NotesLabel")}</FormLabel>
                  <FormControl>
                    <Textarea {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <WindowActions confirm={t("CapitalizeNewAsset")} onCancel={() => handleOpenChange(false)} submitting={submitting} />
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
