import { Doc } from "@/convex/_generated/dataModel";
import { WizardData } from "./wizard/types";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useMoneyDisplay } from "@/hooks/useMoneyDisplay";
import type { OrgBranding } from "@/components/print/DocumentLetterhead";
import {
  FILE_PAPER, Ltr, PaperFilled, PaperHead, PaperHeading, PaperPairs, PaperSheet, PaperSigns, PaperTotal,
} from "@/components/print/Paper";

export type { OrgBranding };

/** Only what is printed: a caller may hold more of the car, such as its cost, and none of it is read here. */
type PrintedVehicle = Pick<Doc<"vehicles">, "make" | "model" | "year" | "trim" | "vin" | "mileage" | "fuelType" | "notes">;

interface QuotePrintTemplateProps {
  paymentType: "CASH" | "INSTALLMENT";
  wizardData: WizardData;
  /**
   * The customer screen passes the server's permission-aware projection (no cost fields), the wizard passes the
   * full document.
   */
  selectedVehicle?: PrintedVehicle;
  /** 2+ vehicles on a CASH quote: when present, a row per vehicle instead of one vehicle's details. */
  selectedVehicles?: Array<{ vehicle: Doc<"vehicles">; unitPrice: number }>;
  selectedCompany?: Doc<"financeCompanies">;
  selectedCustomer: Doc<"customers">;
  selectedResult: { recipientName?: string; totalFinancedAmount?: number } | null | undefined;
  dateStr: string;
  orgBranding?: OrgBranding;
}

const carName = ({ make, model, trim }: PrintedVehicle) => [make, model, trim].filter(Boolean).join(" ");

/** The quote a customer is given, saved as a file by lib/htmlToPdf.ts. */
export function QuotePrintTemplate({
  paymentType,
  selectedVehicle,
  selectedVehicles,
  selectedCustomer,
  selectedResult,
  dateStr,
  orgBranding,
}: QuotePrintTemplateProps) {
  const { t, isRtl } = useLanguage();
  const money = useMoneyDisplay();
  const recipient = selectedResult?.recipientName || `${selectedCustomer.firstName} ${selectedCustomer.lastName}`;
  const total = selectedResult?.totalFinancedAmount;
  const several = selectedVehicles && selectedVehicles.length > 1 ? selectedVehicles : null;

  return (
    <PaperSheet id="pdf-quote-content" rtl={isRtl} className={FILE_PAPER}>
      <PaperHead
        branding={orgBranding}
        title={t("PaperQuoteTitle")}
        facts={[[t("PaperDate"), <bdi key="date">{dateStr}</bdi>]]}
      />
      <p className="text-[17px] font-bold">
        <PaperFilled text={t("PaperQuoteTo")} place="name">{recipient}</PaperFilled>
      </p>
      <p className="mt-1">{t("PaperGreeting")}</p>

      {several ? (
        <>
          <PaperHeading>{t("PaperVehicles")}</PaperHeading>
          <table className="w-full border-collapse text-start">
            <thead>
              <tr data-paper-keep className="border-b-2 border-[#1c1917] text-[#57534e]">
                <th className="py-[5px] pe-3 text-start font-semibold">{t("PaperVehicle")}</th>
                <th className="py-[5px] pe-3 text-start font-semibold">{t("PaperVin")}</th>
                <th className="py-[5px] text-end font-semibold">{t("PaperPrice")}</th>
              </tr>
            </thead>
            <tbody>
              {several.map(({ vehicle, unitPrice }) => (
                <tr key={vehicle._id} data-paper-keep className="border-b border-[#d6d3d1]">
                  <td className="py-[5px] pe-3 font-semibold"><bdi>{carName(vehicle)} {vehicle.year}</bdi></td>
                  <td className="py-[5px] pe-3 text-[13px]">{vehicle.vin ? <Ltr>{vehicle.vin}</Ltr> : t("PaperVinPending")}</td>
                  <td className="whitespace-nowrap py-[5px] text-end font-semibold"><bdi>{money.format(unitPrice)}</bdi></td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : (
        <>
          <PaperHeading>{t("PaperVehicle")}</PaperHeading>
          <PaperPairs
            pairs={[
              [t("PaperMakeModel"), selectedVehicle ? <bdi key="car">{carName(selectedVehicle)}</bdi> : t("PaperNotStated")],
              [t("PaperYear"), selectedVehicle?.year],
              [t("PaperFuel"), selectedVehicle?.fuelType],
              ...(selectedVehicle?.mileage == null
                ? []
                : [[t("PaperCondition"), t(selectedVehicle.mileage > 0 ? "PaperUsed" : "PaperNew")] as const]),
              [t("PaperVin"), selectedVehicle?.vin ? <Ltr>{selectedVehicle.vin}</Ltr> : t("PaperVinPending")],
            ]}
          />
          {selectedVehicle?.notes?.trim() && (
            <>
              <PaperHeading>{t("PaperAdditions")}</PaperHeading>
              <p className="whitespace-pre-line"><bdi>{selectedVehicle.notes.trim()}</bdi></p>
            </>
          )}
        </>
      )}

      {/* Together, so the stamp is never alone on a page without the amount it is for. */}
      <div data-paper-keep>
        <PaperTotal label={t(paymentType === "CASH" ? "PaperTotal" : "PaperFinanced")}>
          {typeof total === "number" ? <bdi>{money.format(total)}</bdi> : t("PaperNotStated")}
        </PaperTotal>
        <p className="mt-6">{t("PaperRegards")}</p>
        <PaperSigns places={[{ key: "dealer", label: t("PaperStamp") }]} />
      </div>
    </PaperSheet>
  );
}
