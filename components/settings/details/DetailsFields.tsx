"use client";
import type { ReactNode } from "react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { SectionHead } from "@/components/settings/SectionHead";
import { ChoiceField, NoteField, SelectField, TextField } from "@/components/tasks/TaskFields";
import { resolveOrgTimeZone } from "@/lib/orgBusinessDay";
import { interpolate } from "@/lib/i18n/interpolate";
import { ColourField } from "./ColourField";
import type { Field, Form } from "./detailsForm";
import { clockName, countryName, currencyName } from "./detailWords";
import { COUNTRIES, CURRENCIES } from "./places";

type Choice = readonly [value: string, label: string];
type Groups = Readonly<{
  /** What is stored now, and what the form shows over it. */
  stored: Form;
  form: Form;
  set: (field: Field, text: string) => void;
  problemWith: (field: Field) => string | undefined;
}>;

const GROUP = "grid gap-x-5 gap-y-4 sm:grid-cols-2";

/** The offered choices; first the stored value when it is not one of them, or "choose" when there is none. */
function withStored(stored: string, offered: readonly Choice[], unset: string): Choice[] {
  if (offered.some(([value]) => value === stored)) return [...offered];
  return [stored ? [stored, stored] : ["", unset], ...offered];
}

export function NameFields({ stored, form, set, problemWith, logo }: Groups & Readonly<{ logo: ReactNode }>) {
  const { t } = useLanguage();
  return (
    <div className={GROUP}>
      <TextField label={t("SetDetName")} value={form.name} onChange={(text) => set("name", text)} error={problemWith("name")} />
      <TextField
        optional
        label={t("SetDetLegal")}
        hint={t("SetDetLegalHint")}
        value={form.legal}
        onChange={(text) => set("legal", text)}
        error={problemWith("legal")}
      />
      <TextField optional wide label={t("SetDetPhone")} value={form.phone} onChange={(text) => set("phone", text)} error={problemWith("phone")} />
      <NoteField
        optional
        label={t("SetDetPhones")}
        hint={t("SetDetPhonesHint")}
        value={form.phones}
        onChange={(text) => set("phones", text)}
        error={problemWith("phones")}
      />
      <TextField
        optional
        wide
        label={t("SetDetAddress")}
        hint={t("SetDetAddressHint")}
        value={form.address}
        onChange={(text) => set("address", text)}
        error={problemWith("address")}
      />
      {logo}
      <ColourField stored={stored.colour} value={form.colour} onChange={(text) => set("colour", text)} error={problemWith("colour")} />
    </div>
  );
}

export function PlaceFields({ stored, form, set, problemWith }: Groups) {
  const { t } = useLanguage();
  const fallback = COUNTRIES.find(({ timeZone }) => timeZone === resolveOrgTimeZone(undefined));
  /** A country brings its clock; the stored one brings back the stored clock, even when that is empty. */
  function chooseCountry(country: string) {
    set("country", country);
    const offered = COUNTRIES.find((one) => one.stored === country)?.timeZone;
    const timeZone = country === stored.country ? stored.timeZone : offered;
    if (timeZone !== undefined) set("timeZone", timeZone);
  }
  return (
    <section aria-labelledby="details-place">
      <SectionHead id="details-place" title={t("SetDetPlace")} />
      <div className={GROUP}>
        <SelectField
          label={t("SetDetCountry")}
          value={form.country}
          onChange={chooseCountry}
          options={withStored(stored.country, COUNTRIES.map((one) => [one.stored, countryName(t, one.id)] as const), t("SetDetChoose"))}
          error={problemWith("country")}
        />
        <SelectField
          label={t("SetDetClock")}
          hint={t("SetDetClockHint")}
          value={form.timeZone}
          onChange={(text) => set("timeZone", text)}
          options={withStored(
            stored.timeZone,
            COUNTRIES.map((one) => [one.timeZone, clockName(t, one.id)] as const),
            fallback ? interpolate(t("SetDetClockUnset"), { country: countryName(t, fallback.id) }) : t("SetDetChoose"),
          )}
          error={problemWith("timeZone")}
        />
        <SelectField
          label={t("SetDetCurrency")}
          hint={t("SetDetCurrencyHint")}
          value={form.currency}
          onChange={(text) => set("currency", text)}
          options={withStored(stored.currency, CURRENCIES.map((code) => [code, currencyName(t, code)] as const), t("SetDetChoose"))}
          error={problemWith("currency")}
        />
        <TextField
          optional={!stored.tax}
          label={t("SetDetTax")}
          inputMode="decimal"
          value={form.tax}
          onChange={(text) => set("tax", text)}
          error={problemWith("tax")}
        />
      </div>
    </section>
  );
}

export function SellingFields({ stored, form, set, problemWith }: Groups) {
  const { t } = useLanguage();
  return (
    <section aria-labelledby="details-selling">
      <SectionHead id="details-selling" title={t("SetDetSelling")} />
      <div className={GROUP}>
        <ChoiceField
          wide
          label={t("SetDetHow")}
          value={form.sells || null}
          onChange={(text) => set("sells", text)}
          options={[
            ["both", t("SetDetHow_both")],
            ["cash", t("SetDetHow_cash")],
            ["finance", t("SetDetHow_finance")],
          ]}
          error={problemWith("sells")}
        />
        <TextField
          optional
          label={t("SetDetLowest")}
          hint={t("SetDetLowestHint")}
          inputMode="decimal"
          value={form.lowest}
          onChange={(text) => set("lowest", text)}
          error={problemWith("lowest")}
        />
        <TextField
          optional={!stored.holdDays}
          label={t("SetDetHold")}
          hint={t(stored.holdDays ? "SetDetHoldHint" : "SetDetHoldUnset")}
          inputMode="numeric"
          value={form.holdDays}
          onChange={(text) => set("holdDays", text)}
          error={problemWith("holdDays")}
        />
      </div>
    </section>
  );
}
