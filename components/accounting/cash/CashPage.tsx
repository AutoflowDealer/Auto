"use client";
import { useMemo, useState } from "react";
import { RecordTransferDialog, type TransferBalances } from "@/components/accounting/bankAccounts/RecordTransferDialog";
import { ClosedRows } from "@/components/page-kit/ClosedRow";
import { PageFrame, PageHead } from "@/components/page-kit/PageFrame";
import { mainButton, outlineButton, pageColours } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import type { Id } from "@/convex/_generated/dataModel";
import { usePermissions } from "@/hooks/use-permissions";
import { resolveOrgTimeZone } from "@/lib/orgBusinessDay";
import { PERMISSIONS } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { BackToAccounting } from "../page/parts";
import type { Said } from "../page/said";
import { useDealership } from "../page/useDealership";
import { useOpenWindow } from "../page/useOpenWindow";
import { useAsOf } from "../useAsOf";
import { CashNow } from "./CashNow";
import { CashWindows, type CashWindow } from "./CashWindows";
import { boxState, cashView } from "./cashView";
import { FirstDay, LateOpenings } from "./Openings";
import { Places, PlacesReading } from "./Places";
import { Transfers } from "./Transfers";
import { useCashReads, type CashReads } from "./useCashReads";

/**
 * The transfer window opens outside <PageFrame>, so it carries the page's colours with it. Its main button alone is the
 * page's red in both themes, with the text on red. That red is too dark to read as text on the dark page, so a warning
 * there takes the page's light accent; the `!` lets it win over the unlayered `.warm-shell`.
 */
const transferLook =
  `${pageColours} rounded-[22px] sm:rounded-[22px] dark:[--destructive:var(--show-accent-text)]! [&_[type=submit]]:[--primary-foreground:var(--destructive-foreground)] [&_[type=submit]]:[--primary:var(--show-button)]`;

/** The balances the page already shows, for the window that moves money between them. */
function balancesOf({ books, money }: CashReads): TransferBalances {
  return {
    cash: money.state === "ready" ? (money.data?.cash ?? []) : [],
    banks: new Map(
      books.state === "ready"
        ? books.data.flatMap(({ bankAccountId, balanceMinor }) => (bankAccountId && balanceMinor !== null ? [[bankAccountId, balanceMinor] as const] : []))
        : [],
    ),
  };
}

function Cash({ orgId }: Readonly<{ orgId: Id<"organizations"> }>) {
  const { t, locale } = useLanguage();
  const { hasPermission } = usePermissions();
  const dealership = useDealership();
  const manages = hasPermission(PERMISSIONS.MANAGE_FINANCE);
  const said: Said = {
    t,
    locale: locale === "ar" ? "ar" : "en",
    currency: dealership.currency ?? "",
    today: { asOf: useAsOf(), timeZone: dealership.timeZone ?? resolveOrgTimeZone(undefined) },
  };
  const [pages, setPages] = useState<readonly string[]>([]);
  const { reads, askAgain } = useCashReads(orgId, { managesFinance: manages, cursor: pages.at(-1) });
  const { opened, open, close } = useOpenWindow<CashWindow>();
  const view = cashView(reads, said);
  const { accounts, offers } = reads;
  const active = useMemo(() => (accounts.state === "ready" ? accounts.data.filter(({ isActive }) => isActive) : []), [accounts]);
  const noBank = accounts.state === "ready" && active.length === 0;
  const starts = view.state === "empty" && manages;
  // A balance that waits to be recorded comes first, and only one button on the page is filled.
  const waits = offers.state === "ready" && offers.data.some(({ canPostLateOpening }) => canPostLateOpening);
  const main = waits ? outlineButton : mainButton;

  return (
    <PageFrame className="space-y-7 pb-10">
      <div className="space-y-2">
        <BackToAccounting orgId={orgId} said={said} />
        <PageHead
          title={t("CashPageTitle")}
          note={t("CashPageNote")}
          action={manages && !starts && (
            <button type="button" aria-haspopup="dialog" onClick={() => open({ kind: "add" })} className={outlineButton}>
              {t("CashPageAdd")}
            </button>
          )}
        />
      </div>
      {/* Around what was read, without the title: the role audit must not accept the title as the page. */}
      <div data-accounting-page="cash" className="space-y-7">
        <LateOpenings offers={offers} said={said} onRecord={(offer) => open({ kind: "late", offer })} onRetry={() => askAgain(["offers"])} />
        <CashNow view={view} said={said} adds={manages} onRetry={() => askAgain(["books", "money", "accounts"])}>
          {starts && (
            <button type="button" aria-haspopup="dialog" onClick={() => open({ kind: "add" })} className={main}>
              {t("CashPageAdd")}
            </button>
          )}
          {/* It keeps what was typed and the identity of its command, so it stays through a refetch and a failure. */}
          {manages && !noBank && (
            <RecordTransferDialog
              orgId={orgId}
              accounts={accounts.state === "loading" ? undefined : accounts.state === "ready" ? active : null}
              balances={balancesOf(reads)}
              className={transferLook}
              trigger={<button type="button" className={cn(main, "max-sm:w-full")}>{t("CashPageMove")}</button>}
            />
          )}
        </CashNow>
        {view.state === "loading" && <PlacesReading />}
        {view.state !== "loading" && (
          <Places
            places={view.places}
            totals={view.state === "ready" ? view.totals : []}
            // Which day it is comes with the time zone: without it, no count can be said to be today's.
            box={dealership.reading ? null : boxState(reads, dealership.timeZone ? said.today : null)}
            orgId={orgId}
            said={said}
            accounts={accounts}
            onTarget={manages ? (bank) => open({ kind: "target", bank }) : undefined}
            onStop={manages ? (bank) => open({ kind: "stop", bank }) : undefined}
          />
        )}
        <Transfers
          transfers={reads.transfers}
          said={said}
          pages={pages}
          onPages={setPages}
          onUndo={manages ? (transfer) => open({ kind: "undo", transfer }) : undefined}
          onRetry={() => askAgain(["transfers"])}
        />
        <ClosedRows className="empty:hidden">
          <FirstDay opening={reads.opening} said={said} onRetry={() => askAgain(["opening"])} />
        </ClosedRows>
        {!manages && <p className="text-[0.9375rem] text-muted-foreground">{t("BooksLookOnly")}</p>}
      </div>
      {manages && <CashWindows orgId={orgId} said={said} reads={reads} opened={opened} onClose={close} />}
    </PageFrame>
  );
}

/** Where the money is now, moving it between the box and the banks, and the banks themselves (SCRUM-1207). */
export function CashPage() {
  const { activeOrgId } = useOrg();
  return activeOrgId ? <Cash key={activeOrgId} orgId={activeOrgId} /> : null;
}
