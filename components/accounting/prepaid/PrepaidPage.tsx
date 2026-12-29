"use client";
import { useState } from "react";
import Link from "next/link";
import { PageFrame, PageHead } from "@/components/page-kit/PageFrame";
import { outlineButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import type { Id } from "@/convex/_generated/dataModel";
import { usePermissions } from "@/hooks/use-permissions";
import { PERMISSIONS } from "@/lib/permissions";
import { BackToAccounting } from "../page/parts";
import type { Said } from "../page/said";
import { useDealership, zoneShown } from "../page/useDealership";
import { useOpenWindow } from "../page/useOpenWindow";
import { useAsOf } from "../useAsOf";
import type { Drafts } from "./correction";
import { ClosedParts, Costs, CostsReading } from "./Costs";
import { PrepaidNow } from "./PrepaidNow";
import { PrepaidWindows, type PrepaidWindow } from "./PrepaidWindows";
import { prepaidView } from "./prepaidView";
import { Requests } from "./Requests";
import { OneTryEach } from "./TryAgain";
import { usePrepaidReads, type Schedule } from "./usePrepaidReads";

function Prepaid({ orgId }: Readonly<{ orgId: Id<"organizations"> }>) {
  const { t, locale } = useLanguage();
  const { hasPermission, isOwner, membership } = usePermissions();
  const dealership = useDealership();
  const manages = hasPermission(PERMISSIONS.MANAGE_FINANCE);
  const opensExpenses = hasPermission(PERMISSIONS.VIEW_EXPENSES);
  const me = membership?.userId;
  const said: Said = {
    t,
    locale: locale === "ar" ? "ar" : "en",
    currency: dealership.currency ?? "",
    today: { asOf: useAsOf(), timeZone: zoneShown(dealership) },
  };
  const { reads, askAgain } = usePrepaidReads(orgId, manages);
  const { opened, current, open, replace, close } = useOpenWindow<PrepaidWindow>();
  // Here and not in the window, so that the page can say which correction had no answer.
  const [drafts, setDrafts] = useState<Drafts>({});
  const unanswered = new Set(Object.keys(drafts).filter((id) => drafts[id]?.sent));
  const view = prepaidView(reads, said, { me, manages, unanswered });
  const read = view.headline !== "reading" && view.headline !== "unread";
  const forCosts = { orgId, said, manages, unanswered, onCorrect: (row: Schedule) => open({ kind: "correct", row }) };

  return (
    <PageFrame className="space-y-7 pb-10">
      <div className="space-y-2">
        <BackToAccounting orgId={orgId} said={said} />
        <PageHead
          title={t("AheadTitle")}
          note={t("AheadNote")}
          action={opensExpenses && read && view.headline !== "none" && (
            <Link prefetch={false} href={`/${orgId}/expenses`} className={outlineButton}>{t("AheadRecord")}</Link>
          )}
        />
      </div>
      {/* Around what was read, without the title: the role audit must not accept the title as the page. */}
      <div data-accounting-page="prepaid" className="space-y-7">
        <OneTryEach>
          <PrepaidNow
            view={view}
            orgId={orgId}
            said={said}
            manages={manages}
            opensExpenses={opensExpenses}
            onCount={() => open({ kind: "count" })}
            onAskAgain={askAgain}
          />
          {manages && (
            <Requests
              requests={view.requests}
              me={me}
              leads={view.headline === "waits"}
              said={said}
              onApprove={(request) => open({ kind: "approve", request })}
              onRefuse={(request) => open({ kind: "refuse", request })}
            />
          )}
          {view.headline === "reading" && <CostsReading />}
          {read && (
            <>
              <Costs rows={view.rows} {...forCosts} />
              <ClosedParts finished={view.finished} reads={reads} onRetry={() => askAgain(["books"])} {...forCosts} />
            </>
          )}
          {!manages && <p className="text-[0.9375rem] text-muted-foreground">{t("BooksLookOnly")}</p>}
        </OneTryEach>
      </div>
      {manages && (
        <PrepaidWindows
          orgId={orgId}
          said={said}
          reads={reads}
          opened={opened}
          due={view.due}
          me={me}
          isOwner={isOwner}
          drafts={drafts}
          onDraft={(id, draft) => setDrafts((all) => ({ ...all, [id]: draft }))}
          onResult={(from, result) => {
            // Only while the window that counted is still the open one.
            if (current() === from) replace({ kind: "results", result });
          }}
          onClose={close}
        />
      )}
    </PageFrame>
  );
}

/** Costs paid once and counted month by month: what is missing or waits, what is left, and correcting one (SCRUM-1207). */
export function PrepaidPage() {
  const { activeOrgId } = useOrg();
  return activeOrgId ? <Prepaid key={activeOrgId} orgId={activeOrgId} /> : null;
}
