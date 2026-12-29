"use client";
import { useEffect, useRef, useState } from "react";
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
import { heldIn, NEW_DRAFT, type Drafts } from "./correction";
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
  const { opened, open, replace, close } = useOpenWindow<PrepaidWindow>();
  // A window that was open when the right to manage was withdrawn stays closed, also once the right is given back.
  const [withdrawn, setWithdrawn] = useState<PrepaidWindow | null>(null);
  if (!manages && opened !== withdrawn) setWithdrawn(opened);
  const allowed = manages && opened !== withdrawn ? opened : null;
  // For an answer that comes later than what is drawn now.
  const shown = useRef(allowed);
  useEffect(() => { shown.current = allowed; }, [allowed]);
  // Here and not in the window, so that the page can say which correction has no answer.
  const [drafts, setDrafts] = useState<Drafts>({});
  const held = heldIn(drafts);
  const view = prepaidView(reads, said, { me, manages, held });
  const read = view.headline !== "reading" && view.headline !== "unread";
  const forCosts = { orgId, said, manages, held, onCorrect: (row: Schedule) => open({ kind: "correct", row }) };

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
          {reads.schedules.state === "loading" && <CostsReading />}
          {/* As soon as the costs are read, also while the requests are not: a correction that is held is opened from its row. */}
          {reads.schedules.state === "ready" && (
            <>
              <Costs rows={view.rows} {...forCosts} />
              <ClosedParts finished={view.finished} reads={reads} onRetry={() => askAgain(["books"])} {...forCosts} />
            </>
          )}
          {!manages && <p className="text-[0.9375rem] text-muted-foreground">{t("BooksLookOnly")}</p>}
        </OneTryEach>
      </div>
      {/* Always here: it keeps the keys of corrections whose answer was lost, also while the right to manage is withdrawn. */}
      <PrepaidWindows
        orgId={orgId}
        said={said}
        reads={reads}
        opened={allowed}
        due={view.due}
        me={me}
        isOwner={isOwner}
        drafts={drafts}
        onDraft={(id, change) => setDrafts((all) => ({ ...all, [id]: change(all[id] ?? NEW_DRAFT) }))}
        onResult={(from, result) => {
          // Only while the window that counted is still the open one.
          if (shown.current === from) replace({ kind: "results", result });
        }}
        onClose={close}
      />
    </PageFrame>
  );
}

/** Costs paid once and counted month by month: what is missing or waits, what is left, and correcting one (SCRUM-1207). */
export function PrepaidPage() {
  const { activeOrgId } = useOrg();
  return activeOrgId ? <Prepaid key={activeOrgId} orgId={activeOrgId} /> : null;
}
