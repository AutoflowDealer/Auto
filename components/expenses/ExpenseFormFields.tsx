"use client";
import { useMemo, useState } from "react";
import type { FunctionReturnType } from "convex/server";
import { ClosedRow, ClosedRows } from "@/components/page-kit/ClosedRow";
import { SupplierSelect } from "@/components/suppliers/SupplierSelect";
import { ChoiceField, Field, FindField, SelectField, TextField, control, type Match } from "@/components/tasks/TaskFields";
import { useLanguage } from "@/components/providers/LanguageProvider";
import type { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { ExpenseDraft, ExpenseMistakes } from "./expenseForm";

export type Cars = FunctionReturnType<typeof api.vehicles.listAll>;
type Car = Cars[number];
type Change = (part: Partial<ExpenseDraft>) => void;

export function DayField({ value, onChange, min, ...field }: Readonly<{
  label: string;
  value: string;
  onChange: (value: string) => void;
  min?: string;
  optional?: boolean;
  error?: string;
  hint?: string;
}>) {
  return (
    <Field {...field}>
      {(wired) => (
        <input
          {...wired}
          type="date"
          required={!field.optional}
          min={min}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className={control}
        />
      )}
    </Field>
  );
}

const nameOf = (car: Car) => `${car.year} ${car.make} ${car.model}`;
const matchOf = (car: Car): Match => ({ id: car._id, name: nameOf(car), detail: (car.vin ?? "").slice(-6) || undefined });

/** The car it was for, looked for among the ones for sale. Without one it is for the showroom. */
export function CarField({ cars, chosen, onChoose }: Readonly<{
  /** Undefined while the list is read. */
  cars: Cars | undefined;
  chosen: Match | null;
  onChoose: (car: Match | null) => void;
}>) {
  const { t } = useLanguage();
  const [asked, setAsked] = useState("");
  const found = useMemo(() => {
    const words = asked.toLowerCase().split(/\s+/).filter(Boolean);
    return cars
      ?.filter((car) => {
        const text = `${nameOf(car)} ${car.vin ?? ""}`.toLowerCase();
        return words.every((word) => text.includes(word));
      })
      .map(matchOf);
  }, [cars, asked]);
  return (
    <FindField
      label={t("SpendWhichCar")}
      placeholder={t("SpendWhichCarHint")}
      chosen={chosen}
      onChoose={onChoose}
      asked={asked}
      onAsk={setAsked}
      found={found}
    />
  );
}

/** Who bears the cost of a supplier's car. The choice exists only for those, and is over once it is paid. */
export function BearerField({ bearer, onChange, paid, supplierKnown }: Readonly<{
  bearer: "SHOWROOM" | "SUPPLIER";
  onChange: (bearer: "SHOWROOM" | "SUPPLIER") => void;
  paid: boolean;
  /** Without a link from the car to its supplier, the server cannot tell who would owe it. */
  supplierKnown: boolean;
}>) {
  const { t } = useLanguage();
  if (paid)
    return (
      <div className="sm:col-span-full">
        <p className="mb-1.5 font-bold">{t("SpendBearer")}</p>
        <p>{t(`SpendBearer_${bearer}`)}</p>
        <p className="mt-1 text-[0.9375rem] text-muted-foreground">{t("SpendPayeeFixed")}</p>
      </div>
    );
  const bearers = supplierKnown || bearer === "SUPPLIER" ? (["SHOWROOM", "SUPPLIER"] as const) : (["SHOWROOM"] as const);
  let hint: string | undefined;
  if (!supplierKnown) hint = t("SpendBearerNeedsLink");
  else if (bearer === "SUPPLIER") hint = t("SpendBearerHint");
  return (
    <ChoiceField
      wide
      label={t("SpendBearer")}
      value={bearer}
      onChange={onChange}
      options={bearers.map((one) => [one, t(`SpendBearer_${one}`)] as const)}
      hint={hint}
    />
  );
}

/** Who was paid: a name for our own costs, and one of our suppliers when the car's supplier bears it. */
export function PayeeFields({ draft, change, orgId, supplierBears, paid, bearerName }: Readonly<{
  draft: ExpenseDraft;
  change: Change;
  orgId: Id<"organizations">;
  supplierBears: boolean;
  paid: boolean;
  bearerName: string | undefined;
}>) {
  const { t } = useLanguage();
  if (!supplierBears)
    return (
      <TextField
        wide
        optional
        label={t("SpendToWhom")}
        placeholder={t("SpendToWhomHint")}
        value={draft.vendor ?? ""}
        onChange={(vendor) => change({ vendor })}
      />
    );
  return (
    <>
      <div className="min-w-0">
        <p className="mb-1.5 font-bold">{t("SpendSupplierPayee")}</p>
        <SupplierSelect
          orgId={orgId}
          value={draft.vendorSupplierId}
          valueLabel={draft.vendor}
          onChange={(party) => change({ vendorSupplierId: party.id, vendor: party.displayName })}
          disabled={paid}
          ariaLabel={t("SpendSupplierPayee")}
          className="[&>button]:min-h-11"
        />
        <p className="mt-1 text-[0.9375rem] text-muted-foreground">{t(paid ? "SpendPayeeFixed" : "SpendSupplierPayeeHint")}</p>
      </div>
      <div className="min-w-0">
        <p className="mb-1.5 font-bold">{t("SpendSupplierName")}</p>
        <p className="py-2">
          <bdi>{bearerName || t("SpendSupplierUnknown")}</bdi>
        </p>
      </div>
    </>
  );
}

/** What most expenses do not need: the tax in it, who paid, and a cost that covers several months. */
export function MoreDetails({ draft, change, says, startOpen, people, supplierBears }: Readonly<{
  draft: ExpenseDraft;
  change: Change;
  says: (field: keyof ExpenseMistakes) => string | undefined;
  startOpen: boolean;
  people: readonly (readonly [id: string, name: string])[];
  supplierBears: boolean;
}>) {
  const { t } = useLanguage();
  // Only a payment is spread; one that was spread before stays in view, so it can be taken off.
  const canSpread = !supplierBears && (draft.source !== "UNPAID" || draft.several);
  return (
    <ClosedRows className="sm:col-span-full">
      <ClosedRow title={t("SpendMoreDetails")} summary={t("SpendMoreDetailsHint")} startOpen={startOpen} keepOnceOpened>
        <div className="grid gap-4 sm:grid-cols-2">
          {!supplierBears && (
            <TextField
              optional
              label={t("SpendTax")}
              inputMode="decimal"
              value={draft.tax}
              onChange={(tax) => change({ tax })}
              error={says("tax")}
            />
          )}
          <SelectField
            optional
            label={t("SpendWho")}
            value={draft.payerId ?? "none"}
            onChange={(payerId) => change({ payerId })}
            options={[["none", t("SpendNobody")], ...people]}
          />
          {canSpread && (
            <label className="flex min-h-11 cursor-pointer items-start gap-3 sm:col-span-full">
              <input
                type="checkbox"
                checked={draft.several}
                onChange={(event) => change(event.target.checked ? { several: true } : { several: false, months: "" })}
                className="mt-1 size-5 shrink-0 accent-(--show-button) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--show-accent-text)"
              />
              <span>
                <b className="block">{t("SpendSeveral")}</b>
                <span className="block text-[0.9375rem] text-muted-foreground">{t("SpendSeveralHint")}</span>
              </span>
            </label>
          )}
          {canSpread && draft.several && (
            <>
              <TextField
                label={t("SpendHowManyMonths")}
                inputMode="numeric"
                value={draft.months}
                onChange={(months) => change({ months })}
                error={says("months")}
              />
              <DayField
                optional
                label={t("SpendFromWhen")}
                hint={t("SpendFromWhenHint")}
                min={draft.date || undefined}
                value={draft.startDate}
                onChange={(startDate) => change({ startDate })}
                error={says("startDate")}
              />
            </>
          )}
        </div>
      </ClosedRow>
    </ClosedRows>
  );
}
