"use client";

import { useLanguage } from "@/components/providers/LanguageProvider";

/**
 * Shared org-branding shape for every printed/PDF document in the app
 * (quotes, sale contracts, receipt vouchers, ...). `legalName` is the
 * officially registered company name; `name` is the dealership/trade name.
 */
export interface OrgBranding {
  name?: string | null;
  legalName?: string | null;
  logoUrl?: string | null;
  primaryColor?: string | null;
  address?: string | null;
  phone?: string | null;
  currencySymbol?: string | null;
}

interface DocumentLetterheadProps {
  orgBranding?: OrgBranding;
  /** Document title shown under the identity block. */
  titleLabel?: string;
}

/**
 * html2canvas 1.4.1 draws letter-spaced Arabic as disconnected isolated letters (the browser joins
 * them), so letter-spacing is applied to Latin text only. Decided per string, not per page
 * direction, because an organisation name can be Arabic inside an English document.
 */
const ARABIC_SCRIPT = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
const tracking = (text: string, spacing: string): string => (ARABIC_SCRIPT.test(text) ? "" : spacing);

/** The head of the payslip. The papers of a sale have their own: components/print/Paper.tsx. */
export function DocumentLetterhead({ orgBranding, titleLabel }: DocumentLetterheadProps) {
  const { t } = useLanguage();
  const primary = orgBranding?.primaryColor ?? "#0f172a";
  const logoSrc = orgBranding?.logoUrl;
  const tradeName = orgBranding?.name ?? "";
  const legalName = orgBranding?.legalName ?? "";
  const address = orgBranding?.address ?? "";
  const phone = orgBranding?.phone ?? "";
  const showTradeNameSeparately = Boolean(tradeName && tradeName !== legalName);

  return (
    <div className="text-center mb-8 pb-4" style={{ borderBottom: `3px double ${primary}` }}>
      {logoSrc && <img src={logoSrc} alt="" className="h-14 object-contain mx-auto mb-2" />}
      {legalName && (
        <p className={`text-xl font-bold ${tracking(legalName, "tracking-wide")}`.trim()} style={{ color: primary }}>
          {legalName}
        </p>
      )}
      {showTradeNameSeparately && (
        <p className="text-sm text-[#4a5565]">
          {legalName ? `${t("TradingAs")} ` : ""}
          {tradeName}
        </p>
      )}
      {!legalName && !showTradeNameSeparately && tradeName && (
        <p className={`text-xl font-bold ${tracking(tradeName, "tracking-wide")}`.trim()} style={{ color: primary }}>
          {tradeName}
        </p>
      )}
      {titleLabel && (
        <p className={`text-xs uppercase ${tracking(titleLabel, "tracking-widest")} text-[#6a7282] mt-2`}>{titleLabel}</p>
      )}
      {(address || phone) && (
        <p className="text-xs text-[#6a7282] mt-1">{[address, phone].filter(Boolean).join(" · ")}</p>
      )}
    </div>
  );
}
