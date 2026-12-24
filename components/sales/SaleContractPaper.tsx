"use client";

import type { ReactNode } from "react";
import type { FunctionReturnType } from "convex/server";
import { leadDate } from "@/components/leads/leadDates";
import type { OrgBranding } from "@/components/print/DocumentLetterhead";
import {
  Ltr, PaperHalves, PaperHead, PaperHeading, PaperPairs, PaperSheet, PaperSigns,
} from "@/components/print/Paper";
import { useLanguage } from "@/components/providers/LanguageProvider";
import type { api } from "@/convex/_generated/api";
import { useCurrencyFormatterInCurrency } from "@/hooks/useCurrencyFormatter";

export type SaleRecord = NonNullable<FunctionReturnType<typeof api.sales.get>>;
/** A sale whose vehicle and customer are on record: the only thing a contract can be printed for. */
export type ContractSale = SaleRecord & {
  vehicle: NonNullable<SaleRecord["vehicle"]>;
  customer: NonNullable<SaleRecord["customer"]>;
};
export type StatedEconomics = Exclude<FunctionReturnType<typeof api.sales.getBillOfSaleEconomics>, { kind: "UNAVAILABLE" }>;

/**
 * Printing puts the paper alone on A4 pages. The app keeps a page inside a screen-high scroller
 * with its bars around it, so everything that is not the paper goes, and what holds the paper is
 * let out of its scroller; else the bars are printed and the paper is cut at the screen's height.
 */
const PRINT_CSS = `
@page { size: A4; margin: 12mm; }
@media print {
  body *:not(:has(#printable-area), #printable-area, #printable-area *) { display: none !important; }
  html, body, body *:has(#printable-area) {
    display: block !important; position: static !important; float: none !important; transform: none !important;
    width: auto !important; max-width: none !important; min-width: 0 !important;
    height: auto !important; min-height: 0 !important; max-height: none !important;
    margin: 0 !important; padding: 0 !important; border: 0 !important;
    overflow: visible !important; container-type: normal !important; background: #fff !important;
  }
  #printable-area {
    container-type: normal !important; max-width: none !important; padding: 0 !important;
    border: 0 !important; border-radius: 0 !important; font-size: 13px !important; line-height: 1.5 !important; print-color-adjust: exact;
  }
  #printable-area :is(dl > div, tr:not(:last-child) > *) { padding-block: 3px !important; }
}`;

/** The sale contract. Shown only once everything it states is known: see the page that opens it. */
export function SaleContractPaper({ sale, economics, scale, branding }: Readonly<{
  sale: ContractSale;
  economics: StatedEconomics;
  /** Decimals of the contract's currency. */
  scale: number;
  branding: OrgBranding;
}>) {
  const { t, isRtl, locale } = useLanguage();
  const { vehicle, customer } = sale;
  const buyer = `${customer.firstName ?? ""} ${customer.lastName ?? ""}`.trim();

  return (
    <>
      <style>{PRINT_CSS}</style>
      <PaperSheet
        id="printable-area"
        rtl={isRtl}
        className="mx-auto max-w-[800px] rounded-lg border border-[#d6d3d1] px-4 py-6 @min-[560px]:px-12 @min-[560px]:py-11"
      >
        <PaperHead
          branding={branding}
          title={t("PaperContractTitle")}
          facts={[[t("PaperDate"), <bdi key="date">{leadDate(sale.saleDate, locale)}</bdi>]]}
        />

        <PaperHalves>
          <section>
            <PaperHeading>{t("PaperSeller")}</PaperHeading>
            <PaperPairs
              pairs={[
                [t("PaperName"), <bdi key="name">{branding.legalName?.trim() || branding.name || "—"}</bdi>],
                [t("PaperSalesperson"), sale.salesperson?.name],
              ]}
            />
          </section>
          <section>
            <PaperHeading>{t("PaperBuyer")}</PaperHeading>
            <PaperPairs
              pairs={[
                [t("PaperName"), <bdi key="name">{buyer || "—"}</bdi>],
                [t("PaperNationalId"), customer.nationalId && <Ltr>{customer.nationalId}</Ltr>],
                [t("PaperPhone"), customer.phone && <Ltr>{customer.phone}</Ltr>],
                [t("PaperAddress"), customer.address],
                [t("PaperEmail"), customer.email && <Ltr>{customer.email}</Ltr>],
              ]}
            />
          </section>
        </PaperHalves>

        <PaperHeading>{t("PaperSoldVehicle")}</PaperHeading>
        <PaperHalves>
          <PaperPairs
            pairs={[
              [
                t("PaperMakeModel"),
                <bdi key="car">{[vehicle.make, vehicle.model, vehicle.trim].filter(Boolean).join(" ") || "—"}</bdi>,
              ],
              [t("PaperYear"), vehicle.year],
              [t("PaperColour"), vehicle.color],
            ]}
          />
          <PaperPairs
            pairs={[
              [t("PaperVin"), vehicle.vin && <Ltr>{vehicle.vin}</Ltr>],
              [
                t("PaperOdometer"),
                Number.isFinite(vehicle.mileage) && (
                  <><Ltr>{vehicle.mileage.toLocaleString("en-US")}</Ltr> {t("PaperKm")}</>
                ),
              ],
              [t("PaperFuel"), vehicle.fuelType],
            ]}
          />
        </PaperHalves>

        <PaperHeading>{t("PaperPayment")}</PaperHeading>
        <Amounts sale={sale} economics={economics} scale={scale} />

        {/* Together, so nobody signs a page that says nothing. */}
        <section className="break-inside-avoid">
          <PaperHeading>{t("PaperTerms")}</PaperHeading>
          <ol className="list-decimal space-y-0.5 ps-5">
            {["PaperTermBuyer", "PaperTermCondition", "PaperTermOdometer"].map((term) => (
              <li key={term}>{t(term)}</li>
            ))}
          </ol>
          <PaperSigns
            places={[
              { key: "seller", label: t("PaperSellerSign") },
              { key: "buyer", label: <>{t("PaperBuyerSign")} <bdi>{buyer}</bdi></> },
            ]}
          />
        </section>
      </PaperSheet>
    </>
  );
}

/** U+2212, a true minus sign: unlike the hyphen it is not bidi-weak punctuation glued to the label. */
const MINUS_SIGN = "\u2212";
const LEFT_TO_RIGHT_ISOLATE = "\u2066";
const POP_ISOLATE = "\u2069";

/**
 * An amount with its sign. Arabic puts the currency to the left of the figure, so a sign in front
 * of the whole text lands beside the currency: there it goes right before the digits. The two are
 * isolated together, so that the currency stays on the same side as in the rows without a sign.
 * The digits may be Latin or Arabic: which ones "ar" gives depends on the browser.
 */
export function withSign(amount: string, sign: "+" | "-" | undefined, isRtl: boolean): string {
  if (!sign) return amount;
  const mark = sign === "-" ? MINUS_SIGN : sign;
  if (!isRtl) return `${mark}${amount}`;
  return amount.replace(/\p{Nd}[\p{Nd}.,٫٬]*\p{Nd}|\p{Nd}/u, (figure) => `${LEFT_TO_RIGHT_ISOLATE}${mark}${figure}${POP_ISOLATE}`);
}

/** The sale type in the reader's language. An unknown value is "—", never a raw enum. */
function financingTypeLabel(financingType: string | undefined, t: (key: string) => string): string {
  if (financingType === "CASH") return t("Cash");
  if (financingType === "FINANCED") return t("Financed");
  return "—";
}

/** One line of the amounts. `total` is the closing line. What is taken off leads with a minus sign. */
function Row({ label, amount, sign, total }: Readonly<{
  label: string;
  amount: string;
  sign?: "+" | "-";
  total?: boolean;
}>) {
  const { isRtl } = useLanguage();
  const look = total ? "py-2 text-[17px] font-extrabold" : "py-[5px]";
  return (
    <tr
      data-paper-keep
      className={`break-inside-avoid ${total ? "border-y-2 border-[#1c1917] bg-[#f7f5f3]" : "border-b border-[#d6d3d1]"}`}
    >
      <th scope="row" className={`${look} pe-4 text-start ${total ? "ps-2" : "font-medium text-[#57534e]"}`}>{label}</th>
      <td className={`${look} text-end whitespace-nowrap ${total ? "pe-2" : "font-semibold"}`}>
        {/* One isolated left-to-right unit: the sign never detaches from its figure in RTL. */}
        <bdi dir="ltr">{withSign(amount, sign, isRtl)}</bdi>
      </td>
    </tr>
  );
}

/**
 * The itemisation and the total. One branch per kind of economics: each states its own arithmetic.
 * SCRUM-258: every figure is one of `economics`, never the sale row's own `loanAmount`,
 * `downPayment`, `apr` or `termMonths`, and never a finance-approval amount.
 */
function Amounts({ sale, economics, scale }: Readonly<{ sale: ContractSale; economics: StatedEconomics; scale: number }>) {
  const { t } = useLanguage();
  const formatInCurrency = useCurrencyFormatterInCurrency();
  const fmt = (amount: number) => formatInCurrency(amount, economics.currency, scale);

  return (
    <>
      <table className="w-full border-collapse text-start">
        <tbody>
          {economics.kind === "CASH" ? (
            <>
              <Row
                label={t(economics.vehicleSettledWithSupplier ? "VehiclePaidToSupplier" : "SalePrice")}
                amount={fmt(economics.vehicle)}
              />
              {economics.dealerFees > 0 && <Row label={t("DealerFees")} amount={fmt(economics.dealerFees)} />}
              {economics.taxes > 0 && <Row label={t("PaperTaxes")} amount={fmt(economics.taxes)} />}
              {economics.warranty > 0 && <Row label={t("ExtendedWarranty")} amount={fmt(economics.warranty)} />}
              {economics.gap > 0 && <Row label={t("GAPInsurance")} amount={fmt(economics.gap)} />}
              <Row label={t("TotalBilled")} amount={fmt(economics.totalBilled)} />
              {economics.tradeInCredit > 0 && (
                <Row label={t("TradeInCredit")} amount={fmt(economics.tradeInCredit)} sign="-" />
              )}
              {economics.depositsApplied > 0 && (
                <Row label={t("DepositsApplied")} amount={fmt(economics.depositsApplied)} sign="-" />
              )}
              <Row label={t("BalanceDue")} amount={fmt(economics.balanceDue)} total />
            </>
          ) : (
            <>
              <Row label={t("VehiclePrice")} amount={fmt(economics.vehiclePrice)} />
              <Row label={t("DownPayment")} amount={fmt(economics.downPayment)} sign="-" />
              <Row label={t("ExecutionFees")} amount={fmt(economics.executionFees)} sign="+" />
              {economics.capitalisedCommission > 0 && (
                <Row label={t("CapitalisedCommission")} amount={fmt(economics.capitalisedCommission)} sign="+" />
              )}
              <Row label={t("AmountFinanced")} amount={fmt(economics.amountFinanced)} total />
            </>
          )}
        </tbody>
      </table>
      <PaymentNote method={financingTypeLabel(sale.financingType, t)}>
        {economics.kind === "FINANCED" && (
          <>
            {" • "}
            {t("FinancingTermMonths")}: <Ltr>{economics.termMonths}</Ltr>
            {" • "}
            {economics.flatAnnualProfitRatePercent === null ? (
              t("RateNotStated")
            ) : (
              <>{t("FlatAnnualProfitRate")} <Ltr>{economics.flatAnnualProfitRatePercent}%</Ltr></>
            )}
          </>
        )}
      </PaymentNote>
    </>
  );
}

function PaymentNote({ method, children }: Readonly<{ method: string; children: ReactNode }>) {
  const { t } = useLanguage();
  return (
    <p data-paper-keep data-payment-note className="mt-1.5 break-inside-avoid text-[13px] text-[#57534e]">
      {t("PaymentMethodLabel")}: {method}
      {children}
    </p>
  );
}
