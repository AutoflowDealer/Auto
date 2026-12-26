"use client";
import { useEffect, useRef, useState, type Dispatch } from "react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { CarShape, carShapeFor } from "@/components/page-kit/CarShape";
import { outlineButton, panel } from "@/components/page-kit/styles";
import { quietLink } from "@/components/tasks/TaskBoard";
import { useMoneyDisplay } from "@/hooks/useMoneyDisplay";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { AvailabilityBadge, CarPicker, SourcedBadge } from "../components/CarPicker";
import { FieldError, NumberField } from "../components/NumberField";
import { PriceApproval } from "../components/PriceApproval";
import { SourceCarForm, type SourceSeed } from "../components/SourceCarForm";
import { VehicleCostBar } from "../components/VehicleCostBar";
import { StepFooter } from "../components/WizardFrame";
import { availabilityOf } from "../hooks/usePickerAvailability";
import { carName, usePickerCars, type PickerCar, type PickerCars } from "../hooks/usePickerCars";
import { blockerWords } from "../reasonWords";
import { isSeveralCars, verdictFor, type Blocker, type CarVerdict } from "../readiness";
import { saleTotal, type SaleDraft, type SaleDraftAction } from "../saleDraft";
import type { PaymentType, VehicleLineItem } from "../types";
import { useOrg } from "@/components/providers/OrgProvider";
import type { Id } from "@/convex/_generated/dataModel";

const held = "disabled:cursor-not-allowed disabled:opacity-50";

/** Which row is choosing its car. An empty row always is. */
type Choosing = { from: string; form?: boolean } | { add: true; form?: boolean } | null;

/** The list of cars, or the form for one we do not have. */
function CarChooser({ picker, taken, startWithForm, seed, noPick, onChoose, onSourcing, onCancel }: Readonly<{
  picker: PickerCars;
  taken: readonly string[];
  startWithForm?: boolean;
  seed?: SourceSeed;
  /** A pick from the list would add a row while a car is being sourced. */
  noPick?: boolean;
  onChoose: (line: VehicleLineItem) => void;
  onSourcing: (change: 1 | -1) => void;
  onCancel?: () => void;
}>) {
  const [form, setForm] = useState<{ seed?: SourceSeed } | null>(() => (startWithForm || seed ? { seed } : null));
  if (form)
    return <SourceCarForm seed={form.seed} onCreated={onChoose} onPending={onSourcing} onCancel={() => setForm(null)} />;
  return (
    <CarPicker
      picker={picker}
      taken={taken}
      onPick={(car) => {
        if (!noPick) onChoose({ vehicleId: car._id, unitPrice: car.sellingPrice });
      }}
      onSource={() => setForm({})}
      onSourceLike={({ make, model, year, trim, color, fuelType, transmission }) =>
        setForm({ seed: { make, model, year, trim, color, fuelType, transmission } })
      }
      onCancel={onCancel}
    />
  );
}

/** The chosen car in one line, and what the server says about using it. */
function ChosenCar({ car, loading, availability, onChange, onRemove, removeDisabled }: Readonly<{
  car: PickerCar | undefined;
  loading: boolean;
  availability: ReturnType<typeof availabilityOf> | null;
  onChange: () => void;
  onRemove?: () => void;
  removeDisabled: boolean;
}>) {
  const { t } = useLanguage();
  const money = useMoneyDisplay();
  const unnamed = t(loading ? "Loading" : "WizCarUnnamed");
  const name = car ? carName(car) : unnamed;
  return (
    <div className={cn(panel, "p-4 [--car-surface:var(--show-panel)] @min-[640px]:p-5")}>
      <div className="grid grid-cols-[72px_minmax(0,1fr)] items-center gap-3.5 @min-[640px]:grid-cols-[104px_minmax(0,1fr)_auto] @min-[640px]:gap-5">
        <CarShape shape={carShapeFor(car)} tone="sold" />
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-lg font-extrabold leading-snug @min-[640px]:text-xl">
            <span className="min-w-0"><bdi>{name}</bdi></span>
            {availability && <AvailabilityBadge availability={availability} />}
            {car?.sourceType === "SOURCED" && <SourcedBadge />}
          </p>
          {car && (
            <p className="break-words text-[0.9375rem] text-muted-foreground">
              {car.color && `${car.color} · `}
              {interpolate(t("WizAsking"), { price: money.format(car.sellingPrice) })}
              <span className="block"><bdi>{car.vin ?? t("VINPendingLabel")}</bdi></span>
            </p>
          )}
        </div>
        <div className="col-span-full flex gap-2.5 @min-[640px]:col-span-1">
          <button type="button" onClick={onChange} aria-label={`${t("WizChangeCar")}: ${name}`} className={cn(outlineButton, "grow")}>
            {t("WizChangeCar")}
          </button>
          {onRemove && (
            <button
              type="button"
              onClick={onRemove}
              disabled={removeDisabled}
              aria-label={`${t("WizRemoveCar")}: ${name}`}
              className={cn(outlineButton, held, "grow")}
            >
              {t("WizRemoveCar")}
            </button>
          )}
        </div>
      </div>
      {availability && availability !== "FREE" && (
        <div
          role="status"
          data-testid="vehicle-picker-availability-note"
          data-availability={availability}
          className="mt-4 border-t border-(--show-pill) pt-3"
        >
          {availability === "HELD" ? (
            <>
              <p className="text-lg font-extrabold text-(--show-amber-text)">{t("WizHeld")}</p>
              <p>{t("WizHeldNote")}</p>
            </>
          ) : (
            <p className="text-[0.9375rem] text-muted-foreground">{t("PickerAvailabilityNote")}</p>
          )}
        </div>
      )}
    </div>
  );
}

/** Step 1: which car, and for how much. Every car holds its own price. */
export function CarStep({ draft, dispatch, unpricedVehicleId, onAskingPrice, payment, verdicts, blocker, seed, onSeedUsed, onNext, onLater, onSourcePending }: Readonly<{
  draft: SaleDraft;
  dispatch: Dispatch<SaleDraftAction>;
  /** A new link asked for this car without providing a price. Saved drafts never pass this. */
  unpricedVehicleId?: string;
  /** Applies the asking price of the linked car. Must be stable. */
  onAskingPrice: Dispatch<SaleDraftAction>;
  payment: PaymentType | null;
  verdicts: readonly CarVerdict[];
  blocker: Blocker | null;
  /** "Source another like this": opens the form filled in, once. */
  seed?: SourceSeed;
  onSeedUsed: () => void;
  onNext: () => void;
  onLater: () => void;
  onSourcePending?: (change: 1 | -1) => void;
}>) {
  const { t } = useLanguage();
  const { activeOrgId } = useOrg();
  const money = useMoneyDisplay();
  const picker = usePickerCars(activeOrgId as Id<"organizations"> | null);
  const [choosing, setChoosing] = useState<Choosing>(null);
  const [attempted, setAttempted] = useState(false);
  // While a car is being sourced no row is added or removed: its reply names a row.
  const [pendingSources, setPendingSources] = useState(0);
  const isSourcing = pendingSources > 0;
  const countSources = (change: 1 | -1) => {
    setPendingSources((count) => count + change);
    onSourcePending?.(change);
  };
  const page = useRef<HTMLDivElement>(null);
  // After choosing, the keyboard goes on to the car's price: the list it was in is gone.
  const [chosenId, setChosenId] = useState<string | null>(null);
  useEffect(() => {
    if (!chosenId) return;
    page.current?.querySelector<HTMLElement>(`[data-car-id="${CSS.escape(chosenId)}"] input[type=number]`)?.focus();
  }, [chosenId]);

  // A link names a car without a price: it takes the asking price once, when the cars are here.
  const { cars } = picker;
  useEffect(() => {
    if (!unpricedVehicleId || !cars) return;
    const car = cars.find((candidate) => candidate._id === unpricedVehicleId);
    if (car) onAskingPrice({ type: "setAskingPrice", vehicleId: car._id, price: car.sellingPrice });
  }, [cars, onAskingPrice, unpricedVehicleId]);

  const several = isSeveralCars(draft);
  const taken = draft.lines.map((line) => line.vehicleId).filter(Boolean);
  const hasEmptyRow = taken.length < draft.lines.length;
  const adding = choosing && "add" in choosing ? choosing : null;
  const total = saleTotal(draft);
  const priced = draft.lines.every((line) => line.unitPrice > 0);

  function choose(action: SaleDraftAction & { type: "setLine" | "addCar" }) {
    dispatch(action);
    setChoosing(null);
    setChosenId(action.line.vehicleId);
    onSeedUsed();
  }
  function next() {
    if (isSourcing) return;
    if (blocker) setAttempted(true);
    else onNext();
  }

  const errorOf = (index: number) => {
    if (!blocker || blocker.kind === "pending" || blocker.line !== index) return null;
    return blocker.kind === "blocked" || attempted ? { reason: blocker.reason, words: blockerWords(blocker, t) } : null;
  };

  return (
    <div ref={page}>
      <div className="space-y-7">
        {draft.lines.map((line, index) => {
          const open = !line.vehicleId || (choosing && "from" in choosing && choosing.from === line.vehicleId);
          const error = errorOf(index);
          // Counted among the empty rows, so removing a car above keeps the form that is being filled in.
          const emptyKey = `empty-${draft.lines.slice(0, index).filter((row) => !row.vehicleId).length}`;
          const remove = several ? () => dispatch({ type: "removeCar", index }) : undefined;
          if (open)
            return (
              <section key={line.vehicleId || emptyKey} aria-label={t("WizChooseCar")}>
                <h2 className="mb-3 text-lg font-extrabold">{t(line.vehicleId ? "WizChooseAnotherCar" : "WizChooseCar")}</h2>
                <CarChooser
                  picker={picker}
                  taken={taken}
                  startWithForm={choosing?.form}
                  seed={line.vehicleId ? undefined : seed}
                  onChoose={(chosen) => choose({ type: "setLine", index, line: chosen })}
                  onSourcing={countSources}
                  onCancel={line.vehicleId ? () => setChoosing(null) : isSourcing ? undefined : remove}
                />
                {error && <FieldError>{error.words}</FieldError>}
              </section>
            );
          const car = picker.cars?.find((candidate) => candidate._id === line.vehicleId);
          const priceError = error && error.reason !== "CAR_DELETED" && error.reason !== "CHECK_FAILED";
          return (
            <section
              key={line.vehicleId}
              data-car-id={line.vehicleId}
              aria-label={car ? carName(car) : t("WizCarUnnamed")}
              className="space-y-4"
            >
              <ChosenCar
                car={car}
                loading={!picker.cars}
                availability={picker.cars ? availabilityOf(picker.availability, line.vehicleId) : null}
                onChange={() => setChoosing({ from: line.vehicleId })}
                onRemove={remove}
                removeDisabled={isSourcing}
              />
              {error && !priceError && <FieldError>{error.words}</FieldError>}
              <div className="@min-[640px]:max-w-[50%]">
                <NumberField
                  label={`${t("SalePrice")} (${money.label})`}
                  name={index === 0 ? "vehiclePrice" : `vehiclePrice-${index}`}
                  value={line.unitPrice}
                  onChange={(price) => dispatch({ type: "setPrice", vehicleId: line.vehicleId, price })}
                  hint={t("WizPriceHint")}
                  error={priceError ? error.words : null}
                />
              </div>
              <VehicleCostBar vehicleId={line.vehicleId} purchasePrice={car?.purchasePrice} />
              {!several && (
                <PriceApproval
                  verdict={verdictFor(verdicts, line)}
                  draft={draft}
                  note={payment ? undefined : t("WizLowPriceFinance")}
                />
              )}
            </section>
          );
        })}

        {adding && (
          <section aria-label={t("WizAddCar")}>
            <h2 className="mb-3 text-lg font-extrabold">{t("WizAddCar")}</h2>
            <CarChooser
              picker={picker}
              taken={taken}
              startWithForm={adding.form}
              onChoose={(line) => choose({ type: "addCar", line })}
              onSourcing={countSources}
              noPick={isSourcing}
              onCancel={() => setChoosing(null)}
            />
          </section>
        )}

        {several && priced && !hasEmptyRow && (
          <p data-testid="cars-total" className="flex flex-wrap justify-between gap-x-4 border-t pt-4 text-lg font-extrabold">
            <span>{t("WizCarsTotal")}</span>
            <span>{money.format(total)}</span>
          </p>
        )}
        {/* Says why cars cannot be added or removed, also after the form was closed. */}
        {isSourcing && (
          <p role="status" className="text-[0.9375rem] text-muted-foreground">
            {t("CreatingSourcingVehicle")}
          </p>
        )}
      </div>

      {!hasEmptyRow && !choosing && (
        <div className="mt-4 flex flex-wrap gap-x-6">
          <button type="button" onClick={() => setChoosing({ add: true })} disabled={isSourcing} className={cn(quietLink, held)}>
            {t("WizAddCar")}
          </button>
          <button
            type="button"
            onClick={() => setChoosing(several ? { add: true, form: true } : { from: taken[0] ?? "", form: true })}
            disabled={several && isSourcing}
            className={cn(quietLink, held, "text-start")}
          >
            {t("WizSourceCar")}
          </button>
        </div>
      )}

      <StepFooter
        onBack={onLater}
        back={t("WizLater")}
        backDisabled={isSourcing}
        onNext={next}
        next={t("WizContinue")}
        disabled={isSourcing || blocker?.kind === "pending" || blocker?.kind === "blocked"}
        note={blocker?.kind === "pending" ? t("WizChecking") : null}
      />
    </div>
  );
}
