"use client";
import { useState } from "react";
import { ClosedRow, ClosedRows } from "@/components/page-kit/ClosedRow";
import { PageFrame, PageHead } from "@/components/page-kit/PageFrame";
import { mainButton, outlineButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import type { Id } from "@/convex/_generated/dataModel";
import { usePermissions } from "@/hooks/use-permissions";
import { PERMISSIONS } from "@/lib/permissions";
import { isPilotSwitchOn, PILOT_CAPABILITIES } from "@/lib/pilotCapabilityManifest";
import { BackToAccounting } from "../page/parts";
import type { Said } from "../page/said";
import { useDealership, zoneShown } from "../page/useDealership";
import { useOpenWindow } from "../page/useOpenWindow";
import { useAsOf } from "../useAsOf";
import { PartnerRows } from "./PartnerRows";
import { PartnersNow } from "./PartnersNow";
import { PartnerWindows, type PartnersWindow } from "./PartnerWindows";
import { SettlementWaiting, ShareableProfit } from "./ShareableProfit";
import { usePartnerPages } from "./usePartnerPages";
import { activePlan, useSettlementReads } from "./useSettlementReads";

/** Sharing out profit is off, and the server's own sentence says so. */
function SharingOut({ said: { t, locale } }: Readonly<{ said: Said }>) {
  if (!isPilotSwitchOn("PARTNER_PROFIT_DISTRIBUTION_PILOT_DISABLED")) return null;
  const refusal = PILOT_CAPABILITIES.find(({ id }) => id === "PARTNER_PROFIT_DISTRIBUTION")?.refusalCopy;
  return (
    <ClosedRow title={t("PartnersShareOut")} summary={t("PartnersShareOff")}>
      <p>{refusal?.[locale]}</p>
      <p className="text-muted-foreground">{t("PartnersShareNote")}</p>
    </ClosedRow>
  );
}

function Partners({ orgId }: Readonly<{ orgId: Id<"organizations"> }>) {
  const { t, locale } = useLanguage();
  const { hasPermission } = usePermissions();
  const dealership = useDealership();
  const manages = hasPermission(PERMISSIONS.MANAGE_FINANCE);
  const said: Said = {
    t,
    locale: locale === "ar" ? "ar" : "en",
    currency: dealership.currency ?? "",
    today: { asOf: useAsOf(), timeZone: zoneShown(dealership) },
  };
  const { pages, reader } = usePartnerPages(orgId);
  const { reads: settlement, retry } = useSettlementReads(orgId);
  const { opened, open, close } = useOpenWindow<PartnersWindow>();
  // A window that was open when the right to record was withdrawn stays closed, also once the right is given back.
  const [withdrawn, setWithdrawn] = useState<PartnersWindow | null>(null);
  if (!manages && opened !== withdrawn) setWithdrawn(opened);
  const allowed = manages && opened !== withdrawn ? opened : null;
  const starts = manages && pages.state === "ready" && pages.rows.length === 0 && !pages.more;
  // A settlement that waits comes first, and only one button on the page is filled.
  const decides = settlement.plans.state === "ready" && activePlan(settlement.plans.data)?.status === "PENDING_APPROVAL";
  const add = (look: string) => (
    <button type="button" aria-haspopup="dialog" onClick={() => open({ kind: "add" })} className={look}>
      {t("PartnersAdd")}
    </button>
  );
  return (
    <PageFrame className="space-y-7 pb-10">
      {reader}
      <div className="space-y-2">
        <BackToAccounting orgId={orgId} said={said} />
        <PageHead title={t("PartnersTitle")} note={t("PartnersNote")} action={manages && !starts && add(outlineButton)} />
      </div>
      {/* Around what was read, without the title: the role audit must not accept the title as the page. */}
      <div data-accounting-page="partners" className="space-y-7">
        <SettlementWaiting reads={settlement} said={said} onRetry={retry} onDecide={manages ? (plan, kind) => open({ kind, plan }) : undefined} />
        <PartnersNow pages={pages} said={said}>{starts && add(decides ? outlineButton : mainButton)}</PartnersNow>
        <PartnerRows orgId={orgId} pages={pages} said={said} onMove={manages ? (partner, move) => open({ kind: "move", partner, move }) : undefined} />
        <ClosedRows>
          <SharingOut said={said} />
          <ShareableProfit
            orgId={orgId}
            reads={settlement}
            said={said}
            seesCosts={hasPermission(PERMISSIONS.VIEW_COST_PRICE)}
            onRetry={retry}
            onRecord={manages ? (opening) => open({ kind: "settle", opening }) : undefined}
          />
        </ClosedRows>
        {!manages && <p className="text-[0.9375rem] text-muted-foreground">{t("BooksLookOnly")}</p>}
      </div>
      {/* Always here: it keeps the keys of commands whose answer was lost, also while the right to record is withdrawn. */}
      <PartnerWindows orgId={orgId} said={said} pages={pages} settlement={settlement} opened={allowed} onClose={close} />
    </PageFrame>
  );
}

/** What each partner put in and took out, and what the partners have in the business now (SCRUM-1207). */
export function PartnersPage() {
  const { activeOrgId } = useOrg();
  return activeOrgId ? <Partners key={activeOrgId} orgId={activeOrgId} /> : null;
}
