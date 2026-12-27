import type { Control } from "react-hook-form";
import { FormField, FormControl, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useMoneyDisplay } from "@/hooks/useMoneyDisplay";
import { estimateSalePayment } from "./estimateSalePayment";
import type { SaleFormValues } from "./sale.schema";

export function SaleExtras({ control, values }: Readonly<{ control: Control<SaleFormValues>; values: SaleFormValues }>) {
  const { t } = useLanguage();
  const money = useMoneyDisplay();
  const estimatedPayment = estimateSalePayment(values);
  return (
    <>
      {values.financingType === "FINANCED" && (
        <div className="bg-muted p-4 rounded-lg space-y-4">
          <h4 className="font-semibold">{t("DealStructuring")}</h4>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <FormField
              control={control}
              name="apr"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("APR")}</FormLabel>
                  <FormControl>
                    <Input type="number" step="0.1" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={control}
              name="termMonths"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("TermMonths")}</FormLabel>
                  <FormControl>
                    <Input type="number" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>
          <div className="mt-4 flex items-center justify-between border-t pt-4 border-primary/20">
            <span className="font-semibold text-lg">{t("EstMonthlyPayment")}</span>
            <span className="font-bold text-2xl text-primary">{money.amount(estimatedPayment)} {money.label} / mo</span>
          </div>
        </div>
      )}

      {/* SCRUM-504: warranty and GAP are billed on any sale, not only a financed one, so their
          inputs do not live inside the FINANCED block (FINANCED is no longer freely selectable). */}
      <div className="bg-muted p-4 rounded-lg space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <FormField
            control={control}
            name="warrantySold"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t("Warranty")}</FormLabel>
                <FormControl>
                  <Input type="number" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          {!!Number(values.warrantySold) && (
            <>
              <FormField
                control={control}
                name="warrantyCost"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("WarrantyCost")}</FormLabel>
                    <FormControl>
                      <Input type="number" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={control}
                name="warrantyTermMonths"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("WarrantyTermMonths")}</FormLabel>
                    <FormControl>
                      <Input type="number" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </>
          )}
          <FormField
            control={control}
            name="gapSold"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t("GAPInsurance")}</FormLabel>
                <FormControl>
                  <Input type="number" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          {!!Number(values.gapSold) && (
            <>
              <FormField
                control={control}
                name="gapCost"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("GAPCost")}</FormLabel>
                    <FormControl>
                      <Input type="number" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={control}
                name="gapTermMonths"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("GAPTermMonths")}</FormLabel>
                    <FormControl>
                      <Input type="number" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </>
          )}
        </div>
      </div>
    </>
  );
}
