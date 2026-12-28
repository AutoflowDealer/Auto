"use client";
import type { ReactNode } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import { cn } from "@/lib/utils";
import { LoadingAccountingState } from "./AccountingTabShared";
import { accountingHref, isDuesPart, type AccountingPart as Part } from "./accountingParts";

function Loading() {
  const { t } = useLanguage();
  return <LoadingAccountingState label={t("Loading")} />;
}

// Each screen's code is loaded only by the part that shows it. That needs the imports here, in a client component:
// Next.js does not split a client component imported by a server one (its lazy loading guide). The options are
// written out in each call: the build reads them there and refuses a variable.
const Dues = dynamic(() => import("./dues/DuesPage").then((file) => file.DuesPage), { loading: Loading });
const Cheques = dynamic(() => import("./cheques/ChequesPage").then((file) => file.ChequesPage), { loading: Loading });
const Collections = dynamic(() => import("./CollectionsTab").then((file) => file.CollectionsTab), { loading: Loading });
const Claims = dynamic(() => import("./ClaimsTab").then((file) => file.ClaimsTab), { loading: Loading });
const Banks = dynamic(() => import("./BankAccountsTab").then((file) => file.BankAccountsTab), { loading: Loading });
const Journal = dynamic(() => import("./journal/JournalPage").then((file) => file.JournalPage), { loading: Loading });
const Manual = dynamic(() => import("./manual/ManualPage").then((file) => file.ManualPage), { loading: Loading });
const Setup = dynamic(() => import("./AccountingSetupTab").then((file) => file.AccountingSetupTab), { loading: Loading });
const Reports = dynamic(() => import("./FinancialReportsTab").then((file) => file.FinancialReportsTab), { loading: Loading });
const FixedAssets = dynamic(() => import("./FixedAssetsTab").then((file) => file.FixedAssetsTab), { loading: Loading });
const Prepaid = dynamic(() => import("./PrepaidExpensesTab").then((file) => file.PrepaidExpensesTab), { loading: Loading });
const Partners = dynamic(() => import("./PartnerEquityTab").then((file) => file.PartnerEquityTab), { loading: Loading });

/** The dues, the cheques, the journal and the manual entries are not here: each has a frame, a way back and a title of its own. */
const SCREENS: Record<Exclude<Part, "dues" | "cheques" | "journal" | "manual">, () => ReactNode> = {
  drawer: () => <Collections tab="cashDrawer" />,
  payments: () => <Collections tab="payments" />,
  "payment-links": () => <Collections tab="paymentLinks" />,
  "collection-reports": () => <Collections tab="reports" />,
  "collection-requests": () => <Collections tab="approvals" />,
  "finance-dues": () => <Claims />,
  cash: () => <Banks />,
  close: () => <Setup view="close" />,
  setup: () => <Setup view="settings" />,
  statements: () => <Reports />,
  assets: () => <FixedAssets />,
  prepaid: () => <Prepaid />,
  partners: () => <Partners />,
};
/** As wide as they were: a few cards spread over a wide screen are hard to read across. */
const NARROW: ReadonlySet<Part> = new Set(["cash", "setup"]);

/** One accounting page at its own address: a way back, its name, and its screen. */
export function AccountingPart({ part }: Readonly<{ part: Part }>) {
  const { t } = useLanguage();
  const { activeOrgId } = useOrg();
  if (!activeOrgId) return null;
  if (part === "dues") return <Dues />;
  if (part === "cheques") return <Cheques />;
  if (part === "journal") return <Journal />;
  if (part === "manual") return <Manual />;
  const fromDues = isDuesPart(part);
  return (
    <div key={part} className={cn("mx-auto w-full max-w-[1600px]", NARROW.has(part) && "max-w-5xl")}>
      <div className="warm-shell">
        <Link
          prefetch={false}
          href={accountingHref(activeOrgId, fromDues ? "dues" : undefined)}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg text-[0.9375rem] font-semibold text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden="true" />
          {t(fromDues ? "BooksBackDues" : "BooksBack")}
        </Link>
        <h1 className="text-[1.375rem] font-extrabold leading-snug md:text-[1.625rem]">{t(`Books_${part}`)}</h1>
        <p className="mb-4 text-[0.9375rem] text-muted-foreground">{t(`Books_${part}_hint`)}</p>
      </div>
      {/* Marked here, around the screen alone: the role audit must not accept the title as the page. */}
      <div data-accounting-page={part} className="rounded-xl border border-border bg-card shadow-sm">
        {SCREENS[part]()}
      </div>
      {part === "cash" && (
        <p className="mt-3 px-1 text-sm text-muted-foreground">
          {t("BooksCountElsewhere")}{" "}
          <Link prefetch={false} href={accountingHref(activeOrgId, "drawer")} className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">
            {t("Books_drawer")}
          </Link>
        </p>
      )}
    </div>
  );
}
