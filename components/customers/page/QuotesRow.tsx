import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import {
  customerQuotePaymentType,
  customerQuoteTotalAmount,
  isCashQuotePresentation,
  isFinancedQuotePresentation,
} from "@/components/customers/customerQuotePresentation";
import { nameOf } from "@/components/customers/customerView";
import { counted } from "@/components/dashboard/showroom/wording";
import { QuoteDepositManager } from "@/components/deposits/QuoteDepositManager";
import { ClosedRow } from "@/components/page-kit/ClosedRow";
import { LoadBoundary } from "@/components/page-kit/LoadBoundary";
import { outlineButton } from "@/components/page-kit/styles";
import { QuotePrintTemplate } from "@/components/sales/QuotePrintTemplate";
import type { WizardData } from "@/components/sales/wizard/types";
import { toast } from "@/components/ui/sonner";
import { isolated, money } from "@/components/vehicles/list/lotWords";
import { Part } from "@/components/vehicles/page/CarBones";
import { dateText, ready } from "@/components/vehicles/page/carPage";
import { Record, RecordList, Records } from "@/components/vehicles/page/Records";
import { useCarSettings } from "@/components/vehicles/page/useCarSettings";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { usePermissions } from "@/hooks/use-permissions";
import { getLocalizedErrorMessage } from "@/lib/errors";
import { downloadElementAsPdf } from "@/lib/htmlToPdf";
import { interpolate } from "@/lib/i18n/interpolate";
import { translateWorkflowStatus } from "@/lib/i18n/statusLabels";
import { PERMISSIONS } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { realName, type CustomerPageProps } from "./customerPageView";
import type { CustomerRelations } from "./useCustomerReads";

type Quote = CustomerRelations["quotes"][number];

/** The quote as it is printed. It is on the page only while its file is being made. */
function PrintedQuote({ orgId, said, customer, quote }: Pick<CustomerPageProps, "orgId" | "said" | "customer"> & Readonly<{ quote: Quote }>) {
  const settings = useCarSettings();
  const logoUrl = useQuery(api.orgSettings.getLogoUrl, { orgId });
  return (
    <QuotePrintTemplate
      paymentType={customerQuotePaymentType(quote)}
      wizardData={{} as WizardData}
      selectedVehicle={quote.vehicle ?? undefined}
      selectedCustomer={customer}
      selectedResult={{ totalFinancedAmount: customerQuoteTotalAmount(quote), recipientName: quote.recipientName || nameOf(customer) }}
      dateStr={new Intl.DateTimeFormat(said.locale === "ar" ? "ar-JO" : "en-US", { dateStyle: "medium", timeZone: said.timeZone }).format(quote.createdAt)}
      orgBranding={{
        name: settings?.dealershipName,
        legalName: settings?.legalCompanyName,
        logoUrl,
        primaryColor: settings?.primaryColor,
        address: settings?.dealershipAddress,
        phone: settings?.dealershipPhone,
        currencySymbol: settings?.currencySymbol,
      }}
    />
  );
}

function QuoteFigures({ said, quote }: Pick<CustomerPageProps, "said"> & Readonly<{ quote: Quote }>) {
  const { t } = said;
  const amount = (value: number | undefined) => (value === undefined ? "—" : money(said, value));
  const cash = isCashQuotePresentation(quote);
  const total = customerQuoteTotalAmount(quote);
  const figures: readonly (readonly [string, string])[] = [
    ["VehiclePrice", amount(quote.vehiclePrice)],
    ...(isFinancedQuotePresentation(quote)
      ? ([
          ["DownPayment", amount(quote.downPayment)],
          ["Term", quote.termMonths === undefined ? "—" : `${quote.termMonths} ${t("Months")}`],
          ["ProfitRate", `${quote.profitRateApplied || 0}%`],
          ["TotalProfit", amount(quote.totalProfit)],
          ["MonthlyInstallment", amount(quote.monthlyInstallment)],
        ] as const)
      : []),
    ...(cash ? [] : [["TotalAmountDueFinanced", amount(total)] as const]),
  ];
  return (
    <dl className="mt-2 grid gap-x-7 gap-y-2 @min-[480px]:grid-cols-2 @min-[900px]:grid-cols-3">
      {figures.map(([name, value]) => (
        <div key={name} className="min-w-0">
          <dt className="text-[0.9375rem] text-muted-foreground">{t(name)}</dt>
          <dd className="font-bold">
            <bdi>{value}</bdi>
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** The prices they were given. A quote's file, its deposit and turning it into a deal are done from here, as before. */
export function QuotesRow({ orgId, access, said, customer, parts }: CustomerPageProps) {
  const { t } = said;
  const { hasPermission } = usePermissions();
  const canViewSales = hasPermission(PERMISSIONS.VIEW_SALES);
  const createFromQuote = useMutation(api.applications.createFromQuote);
  const [printing, setPrinting] = useState<Id<"quotes"> | null>(null);
  const [sending, setSending] = useState<Id<"quotes"> | null>(null);
  if (!canViewSales) return null;
  const quotes = ready(parts.relations)?.quotes;
  const printed = quotes?.find((quote) => quote._id === printing);

  async function download(quoteId: Id<"quotes">) {
    try {
      setPrinting(quoteId);
      // The template has to be painted before it can be copied into a file.
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const saved = await downloadElementAsPdf("pdf-quote-content", `Quote_${customer.firstName ?? ""}.pdf`);
      if (saved) toast.success(t("QuotePDFGenerated"));
      else toast.error(t("FailedGeneratePDF"));
    } catch {
      toast.error(t("FailedGeneratePDF"));
    } finally {
      setPrinting(null);
    }
  }

  async function makeDeal(quoteId: Id<"quotes">) {
    setSending(quoteId);
    try {
      await createFromQuote({ orgId, quoteId });
      toast.success(t("ApplicationCreatedSuccess"));
    } catch (error) {
      toast.error(getLocalizedErrorMessage(error, t));
    } finally {
      setSending(null);
    }
  }

  const summary = quotes && (quotes.length === 0 ? t("OneFolkNoQuotes") : counted(said, "OneFolkQuotes", quotes.length));
  return (
    <>
      <ClosedRow title={t("OneFolkRowQuotes")} summary={summary} keepOnceOpened>
        <Part read={parts.relations}>
          {(relations) => (
            <Records title={t("OneFolkRowQuotes")} empty={relations.quotes.length === 0 ? t("OneFolkNoQuotes") : undefined}>
              <RecordList>
                {relations.quotes.map((quote) => {
                  const maker = realName(quote.createdByUserName);
                  return (
                    <Record
                      key={quote._id}
                      title={<bdi>{realName(quote.vehicleDesc) ?? t("OneFolkRowQuotes")}</bdi>}
                      side={translateWorkflowStatus(quote.status, t)}
                      about={[
                        isCashQuotePresentation(quote) ? t("OneFolkCash") : realName(quote.companyName),
                        maker && interpolate(t("OneFolkQuoteBy"), { who: isolated(maker) }),
                        dateText(said, quote.createdAt),
                      ]}
                    >
                      <QuoteFigures said={said} quote={quote} />
                      {canViewSales && (
                        <div className="mt-3">
                          <LoadBoundary failed={t("CarPartFailed")}>
                            <QuoteDepositManager orgId={orgId} quoteId={quote._id} />
                          </LoadBoundary>
                        </div>
                      )}
                      <div className="mt-3 flex flex-wrap gap-2.5">
                        <button type="button" disabled={printing !== null} onClick={() => void download(quote._id)} className={cn(outlineButton, "px-4 disabled:opacity-70")}>
                          {t("DownloadPDF")}
                        </button>
                        {access.addDeal && (
                          <button type="button" disabled={sending !== null} onClick={() => void makeDeal(quote._id)} className={cn(outlineButton, "px-4 disabled:opacity-70")}>
                            {sending === quote._id ? t("WorkSaving") : t("SubmitApplication")}
                          </button>
                        )}
                      </div>
                    </Record>
                  );
                })}
              </RecordList>
            </Records>
          )}
        </Part>
      </ClosedRow>
      {printed && <PrintedQuote orgId={orgId} said={said} customer={customer} quote={printed} />}
    </>
  );
}
