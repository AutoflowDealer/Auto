import { useId, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { outlineButton } from "@/components/page-kit/styles";
import { PaymentMethodSelect, type PaymentMethod } from "@/components/payments/PaymentMethodSelect";
import { toast } from "@/components/ui/sonner";
import { isolated, money } from "@/components/vehicles/list/lotWords";
import { getLocalizedErrorMessage } from "@/lib/errors";
import { isRt11DoorDisabled } from "@/lib/rt11Doors";
import { cn } from "@/lib/utils";
import type { CarPageProps } from "./carPage";
import { Records } from "./Records";

type Saved = NonNullable<FunctionReturnType<typeof api.vehicles.getLandedCosts>>["items"];
type Cost = Readonly<{
  id: string;
  label: string;
  amount: number;
  paymentMethod: PaymentMethod;
  bankAccountId?: Id<"bankAccounts">;
  /** Already paid and in the books: it cannot be changed here for now. */
  pilotPaid?: boolean;
}>;

/** Costs someone changed and has not saved, and what the server had when they began. */
export type CostsDraft = Readonly<{ base: string; costs: readonly Cost[] }> | null;

const NEEDS_BANK = new Set<string | undefined>(["BANK_TRANSFER", "CARD", "CHEQUE"]);
const field =
  "min-h-11 w-full min-w-0 rounded-xl border border-input bg-(--show-page) px-3.5 py-2 font-medium focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-(--show-accent-text) disabled:opacity-60 dark:[color-scheme:dark]";

function costsOf(saved: Saved, locks: boolean): Cost[] {
  // A row from before each cost had its own way of paying has none. It was saved as cash, and is shown so.
  return saved.map((item, index) => ({ ...item, id: `saved-${index}`, paymentMethod: item.paymentMethod ?? "CASH", pilotPaid: locks && item.amount !== 0 }));
}

/** What was paid on the car besides its price. It is mounted only for whoever may see costs. */
export function LandedCosts({ orgId, access, said, car, draft, setDraft }: CarPageProps & Readonly<{
  draft: CostsDraft;
  setDraft: (draft: CostsDraft) => void;
}>) {
  const { t } = said;
  const id = useId();
  const ours = car.sourceType !== "SOURCED";
  const saved = useQuery(api.vehicles.getLandedCosts, { orgId, vehicleId: car._id });
  const banks = useQuery(api.vehicles.listAcquisitionBankOptions, access.edit && ours ? { orgId, purpose: "EDIT" } : "skip");
  const upsertLandedCosts = useMutation(api.vehicles.upsertLandedCosts);
  const [saving, setSaving] = useState(false);

  if (saved === undefined) return <Records title={t("LandedCost")} empty={t("CarChecking")} />;

  const items = saved?.items ?? [];
  const base = JSON.stringify(items);
  const locks = ours && isRt11DoorDisabled("PAID_LANDED_COST_CHANGE_PILOT_DISABLED");
  const costs = draft?.costs ?? costsOf(items, locks);
  const moved = draft !== null && draft.base !== base && !saving;
  const legacy = ours && items.some((item) => item.amount !== 0 && NEEDS_BANK.has(item.paymentMethod) && !item.bankAccountId);
  const bankMissing = ours && costs.some((cost) => cost.amount !== 0 && NEEDS_BANK.has(cost.paymentMethod) && !banks?.banks?.some(({ _id }) => _id === cost.bankAccountId));
  const mayChange = access.edit && !legacy;
  const refused = saving || draft === null || moved || legacy || bankMissing || Boolean(banks?.truncated);

  const change = (next: readonly Cost[]) => setDraft({ base: draft?.base ?? base, costs: next });
  const patch = (cost: Cost, values: Partial<Cost>) => change(costs.map((one) => (one.id === cost.id ? { ...one, ...values } : one)));

  async function save() {
    if (refused) return;
    setSaving(true);
    try {
      await upsertLandedCosts({ orgId, vehicleId: car._id, items: costs.map(({ id: _id, pilotPaid: _pilotPaid, ...item }) => item) });
      setDraft(null);
      toast.success(t("LandedCostSaved"));
    } catch (error) {
      toast.error(getLocalizedErrorMessage(error, t));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Records
      title={t("LandedCost")}
      action={
        mayChange && (
          <button
            type="button"
            disabled={saving}
            onClick={() => change([...costs, { id: crypto.randomUUID(), label: "", amount: 0, paymentMethod: "CASH" }])}
            className={cn(outlineButton, "px-4 disabled:opacity-60")}
          >
            {t("AddCostItem")}
          </button>
        )
      }
    >
      {legacy && (
        <p role="status" className="font-bold text-(--show-amber-text)">
          {t("LandedCostLegacyBankReview")}
        </p>
      )}
      {costs.some(({ pilotPaid }) => pilotPaid) && <p className="text-muted-foreground">{t("ServerError_PAID_LANDED_COST_CHANGE_PILOT_DISABLED")}</p>}
      {costs.length === 0 ? (
        <p className="text-muted-foreground">{t("NoLandedCosts")}</p>
      ) : (
        <ul className="divide-y">
          {costs.map((cost) => {
            const fixed = !mayChange || saving || cost.pilotPaid;
            return (
              <li key={cost.id} className="grid items-end gap-3 py-4 @min-[560px]:grid-cols-2 @min-[960px]:grid-cols-[minmax(0,1fr)_9rem_11rem_minmax(0,13rem)_auto]">
                <label className="min-w-0">
                  <span className="mb-1.5 block font-bold">{t("CostItemLabel")}</span>
                  <input value={cost.label} disabled={fixed} onChange={(event) => patch(cost, { label: event.target.value })} className={field} />
                </label>
                <label className="min-w-0">
                  <span className="mb-1.5 block font-bold">{t("CostItemAmount")}</span>
                  <input
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="any"
                    // A zero in front of what is typed reads as another number.
                    value={cost.amount === 0 ? "" : cost.amount}
                    placeholder="0"
                    disabled={fixed}
                    onChange={(event) => {
                      const amount = Number(event.target.value);
                      if (amount < 0 && locks) return;
                      patch(cost, { amount });
                    }}
                    className={field}
                  />
                </label>
                <div className="min-w-0 [&_button]:min-h-11">
                  <p className="mb-1.5 font-bold">{t("PaymentMethodLabel")}</p>
                  <PaymentMethodSelect
                    t={t}
                    value={cost.paymentMethod}
                    disabled={fixed}
                    ariaLabel={t("PaymentMethodLabel")}
                    onValueChange={(paymentMethod) => patch(cost, { paymentMethod, bankAccountId: undefined })}
                  />
                </div>
                {ours && NEEDS_BANK.has(cost.paymentMethod) && access.edit ? (
                  <label className="min-w-0" htmlFor={`${id}-bank-${cost.id}`}>
                    <span className="mb-1.5 block font-bold">{t("DirectPaymentBankLabel")} *</span>
                    <select
                      id={`${id}-bank-${cost.id}`}
                      required
                      value={banks?.banks?.some(({ _id }) => _id === cost.bankAccountId) ? cost.bankAccountId : ""}
                      disabled={fixed || !banks || banks.truncated || !banks.banks?.length}
                      onChange={(event) => patch(cost, { bankAccountId: event.target.value ? (event.target.value as Id<"bankAccounts">) : undefined })}
                      className={field}
                    >
                      <option value="">{t(banks ? "DirectPaymentBankChoose" : "CashDrawerLoadingBanks")}</option>
                      {(banks?.banks ?? []).map((bank) => (
                        <option key={bank._id} value={bank._id}>
                          {bank.name} · {bank.currency}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <span className="hidden @min-[960px]:block" />
                )}
                {!fixed && (
                  <button
                    type="button"
                    aria-label={cost.label ? `${t("Remove")}: ${isolated(cost.label)}` : t("Remove")}
                    onClick={() => change(costs.filter(({ id: other }) => other !== cost.id))}
                    className={cn(outlineButton, "px-4")}
                  >
                    {t("Remove")}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {costs.length > 0 && (
        <p className="flex flex-wrap justify-between gap-x-4 border-t py-3 text-lg font-extrabold">
          <span>{t("Total")}</span>
          <span>{money(said, costs.reduce((sum, { amount }) => sum + amount, 0))}</span>
        </p>
      )}
      {banks?.truncated && (
        <p role="status" className="text-muted-foreground">
          {t("DirectPaymentTooManyBanks")}
        </p>
      )}
      {banks && !banks.truncated && !banks.banks?.length && bankMissing && (
        <p role="status" className="font-bold text-(--show-amber-text)">
          {t("DirectPaymentNoBank")}
        </p>
      )}
      {moved && (
        <div role="alert" className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2">
          <p className="font-bold text-(--show-amber-text)">{t("CarCostsMoved")}</p>
          <button type="button" onClick={() => setDraft(null)} className={cn(outlineButton, "px-4")}>
            {t("CarCostsShowSaved")}
          </button>
        </div>
      )}
      {mayChange && (costs.length > 0 || draft !== null) && (
        <button type="button" disabled={refused} onClick={() => void save()} className={cn(outlineButton, "disabled:opacity-60")}>
          {t("SaveLandedCost")}
        </button>
      )}
    </Records>
  );
}
