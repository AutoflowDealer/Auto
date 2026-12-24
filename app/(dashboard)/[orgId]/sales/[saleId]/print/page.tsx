"use client";

import { Component, useState, type ReactNode } from "react";
import { useParams, useRouter } from "next/navigation";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { Printer } from "lucide-react";
import { supportedCurrencyScale } from "@/components/accounting/AccountingTabShared";
import { PageFrame, PageHead } from "@/components/page-kit/PageFrame";
import { StatusPanel } from "@/components/page-kit/StatusPanel";
import { mainButton, outlineButton, panel, skeletonBar } from "@/components/page-kit/styles";
import type { OrgBranding } from "@/components/print/DocumentLetterhead";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import {
  SaleContractPaper, type ContractSale, type SaleRecord, type StatedEconomics,
} from "@/components/sales/SaleContractPaper";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useOrgSettings } from "@/hooks/useOrgSettings";
import { usePermissions } from "@/hooks/use-permissions";
import { isConvexError } from "@/lib/errors";
import { cn } from "@/lib/utils";

/** Why there is no contract on the page: its words are `Contract<name>` and `Contract<name>Note`. */
type Problem = "Pending" | "Cancelled" | "Figures" | "Parties" | "Failed" | "Gone" | "NoAccess";
/** Said over the sentence, where the sale is there and only its paper is not. */
const TURN: Partial<Record<Problem, string>> = {
  Pending: "ContractNotYet",
  Cancelled: "ContractCannot",
  Figures: "ContractCannot",
  Parties: "ContractCannot",
};

type View =
  | { status: "loading" }
  | { status: "none"; problem: Problem }
  | { status: "ready"; sale: ContractSale; economics: StatedEconomics; scale: number };

const none = (problem: Problem): View => ({ status: "none", problem });

const hasParties = (sale: SaleRecord): sale is ContractSale => !!sale.vehicle && !!sale.customer;

/** What the server said about the sale and its figures, as the one thing the page shows. */
function toView(
  sale: SaleRecord | null | undefined,
  economics: FunctionReturnType<typeof api.sales.getBillOfSaleEconomics> | undefined,
): View {
  if (sale === undefined) return { status: "loading" };
  if (sale === null) return none("Gone");
  if (sale.status === "CANCELLED") return none("Cancelled");
  if (sale.status === "PENDING") return none("Pending");
  if (!hasParties(sale)) return none("Parties");
  if (economics === undefined) return { status: "loading" };
  if (economics.kind === "UNAVAILABLE") return none(economics.reason === "NOT_COMPLETED" ? "Pending" : "Figures");
  // A currency whose decimal scale is unknown cannot be printed correctly: say so rather than guess.
  const scale = supportedCurrencyScale(economics.currency);
  return scale === null ? none("Figures") : { status: "ready", sale, economics, scale };
}

function problemOf(error: unknown): Problem {
  const code: unknown = isConvexError(error) ? (error.data as { code?: unknown } | undefined)?.code : undefined;
  if (code === "SALE_NOT_FOUND") return "Gone";
  if (code === "FORBIDDEN" || code === "UNAUTHORIZED") return "NoAccess";
  return "Failed";
}

/**
 * A read that fails throws while rendering. A contract never falls back to a number it did not
 * get, so the paper goes and the page says why.
 */
class ContractBoundary extends Component<
  { fallback: (problem: Problem) => ReactNode; children: ReactNode },
  { problem: Problem | null }
> {
  state: { problem: Problem | null } = { problem: null };
  static getDerivedStateFromError(error: unknown) {
    return { problem: problemOf(error) };
  }
  componentDidCatch(error: unknown) {
    console.error("The sale contract could not be loaded", error);
  }
  render() {
    return this.state.problem ? this.props.fallback(this.state.problem) : this.props.children;
  }
}

export default function SaleContractPage() {
  const { saleId } = useParams<{ saleId: Id<"sales"> }>();
  const [attempt, setAttempt] = useState(0);
  return (
    <ContractBoundary
      key={`${saleId}:${attempt}`}
      fallback={(problem) => (
        <Around>
          <NoContract problem={problem} onRetry={() => setAttempt(attempt + 1)} />
        </Around>
      )}
    >
      <SaleContract saleId={saleId} />
    </ContractBoundary>
  );
}

/** Reads the sale, the one authority on its totals, and whose paper it is. Nothing is printed before all are here. */
function SaleContract({ saleId }: Readonly<{ saleId: Id<"sales"> }>) {
  const { activeOrgId } = useOrg();
  const { isLoading, hasPermission } = usePermissions();
  const mayRead = !isLoading && hasPermission("view:sales");
  const sale = useQuery(api.sales.get, activeOrgId && mayRead ? { orgId: activeOrgId, saleId } : "skip");
  const economics = useQuery(
    api.sales.getBillOfSaleEconomics,
    activeOrgId && mayRead ? { orgId: activeOrgId, saleId } : "skip",
  );
  const settings = useOrgSettings();
  const logoUrl = useQuery(api.orgSettings.getLogoUrl, activeOrgId ? { orgId: activeOrgId } : "skip");
  // Settings answer nothing to a role that may not see them; the seller's name is then the organisation's own.
  const settingsName = settings?.dealershipName || settings?.legalCompanyName;
  const orgs = useQuery(api.organizations.listMine, settings !== undefined && !settingsName ? {} : "skip");

  if (!isLoading && !mayRead) return <Around><NoContract problem="NoAccess" /></Around>;
  const view = toView(sale, economics);
  if (view.status === "none") return <Around><NoContract problem={view.problem} /></Around>;
  const brandingReady = settings !== undefined && logoUrl !== undefined && (settingsName || orgs !== undefined);
  if (view.status === "loading" || !brandingReady) return <Around><PaperBones /></Around>;

  const branding: OrgBranding = {
    name: settings?.dealershipName || (settingsName ? null : orgs?.find((org) => org?._id === activeOrgId)?.name),
    legalName: settings?.legalCompanyName,
    logoUrl,
    primaryColor: settings?.primaryColor,
    address: settings?.dealershipAddress,
    phone: settings?.dealershipPhone,
  };
  return (
    <Around printable>
      <SaleContractPaper sale={view.sale} economics={view.economics} scale={view.scale} branding={branding} />
    </Around>
  );
}

/** The bar over the paper: back, and print once there is a paper. It is never printed itself. */
function Around({ printable = false, children }: Readonly<{ printable?: boolean; children: ReactNode }>) {
  const { t } = useLanguage();
  const router = useRouter();
  const { orgId } = useParams<{ orgId: string }>();
  // The sales list opens this page in a tab of its own, which has nothing to go back to.
  const goBack = () => (window.history.length > 1 ? router.back() : router.push(`/${orgId}/sales/sales`));
  return (
    <PageFrame className="max-w-[800px]">
      <PageHead
        title={t("ContractTitle")}
        note={printable ? t("ContractNote") : undefined}
        action={
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={goBack} className={outlineButton}>{t("Back")}</button>
            <button
              type="button"
              disabled={!printable}
              onClick={() => window.print()}
              className={cn(mainButton, "disabled:cursor-not-allowed disabled:opacity-50")}
            >
              <Printer aria-hidden className="size-4" />
              {t("ContractPrint")}
            </button>
          </div>
        }
      />
      <div className="mt-5">{children}</div>
    </PageFrame>
  );
}

function NoContract({ problem, onRetry }: Readonly<{ problem: Problem; onRetry?: () => void }>) {
  const { t } = useLanguage();
  const turn = TURN[problem];
  return (
    <div role="alert">
      <StatusPanel id="contract-problem" turn={turn && t(turn)} sentence={t(`Contract${problem}`)}>
        <p className="max-w-[60ch]">{t(`Contract${problem}Note`)}</p>
        {problem === "Failed" && onRetry && (
          <button type="button" onClick={onRetry} className={cn(outlineButton, "mt-4")}>{t("WorkRetry")}</button>
        )}
      </StatusPanel>
    </div>
  );
}

function PaperBones() {
  const { t } = useLanguage();
  return (
    <div role="status" className={cn(panel, "space-y-4 px-4 py-6 @min-[640px]:px-12 @min-[640px]:py-11")}>
      <p className="font-bold">{t("ContractLoading")}</p>
      {["w-2/3", "w-full", "w-5/6", "w-full", "w-3/4", "w-full", "w-1/2"].map((width, index) => (
        <div key={index} className={cn(skeletonBar, "h-4", width)} />
      ))}
    </div>
  );
}
