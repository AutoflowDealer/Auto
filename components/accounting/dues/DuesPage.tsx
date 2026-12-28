"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import { flushSync } from "react-dom";
import { ClosedRow, ClosedRows } from "@/components/page-kit/ClosedRow";
import { LoadBoundary } from "@/components/page-kit/LoadBoundary";
import { PageFrame, PageHead } from "@/components/page-kit/PageFrame";
import { outlineButton } from "@/components/page-kit/styles";
import { useReturnFocus } from "@/components/page-kit/useReturnFocus";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import type { Id } from "@/convex/_generated/dataModel";
import { usePermissions } from "@/hooks/use-permissions";
import { useOrgSettings } from "@/hooks/useOrgSettings";
import { interpolate } from "@/lib/i18n/interpolate";
import { resolveOrgTimeZone } from "@/lib/orgBusinessDay";
import { PERMISSIONS } from "@/lib/permissions";
import { accountingHref, DUES_PARTS, mayOpenRequests } from "../accountingParts";
import { ChequeDialog } from "../collections/ChequeDialog";
import { InstallmentCalendar } from "../collections/InstallmentCalendar";
import { KeyedApprovalRequestDialog } from "../collections/ApprovalRequestDialog";
import { PaymentDialog } from "../collections/PaymentDialog";
import { ReceivableDialog } from "../collections/ReceivableDialog";
import { useAsOf } from "../useAsOf";
import { quietAction } from "./DebtLine";
import { DuesNow } from "./DuesNow";
import { duesView, money, type Debt, type DebtAct, type Left, type OnAct, type Person, type Said } from "./duesView";
import { openRow, People, type Choice } from "./People";
import type { PersonShared } from "./PersonRow";
import { RecordedDebts, type Watched } from "./RecordedDebts";
import { useDuesTotals, type Today } from "./useDuesReads";
import { WatchDebt } from "./WatchDebt";

type OrgId = Id<"organizations">;
/** The two lists. They may state one debt differently, so a window is only compared with the list it was opened from. */
type List = "person" | "recorded";
/** The open window, and the debt as it was when the window opened. */
type Opened = Readonly<{ act: DebtAct; debt: Debt; from: List } | { act: "new" }>;

/** The page's windows. They stand apart from the lists, so an answer that changes a list does not take one away. */
function DuesWindows({ opened, movedSince, onClose }: Readonly<{
  opened: Opened | null;
  /** What to say instead of sending, when the debt is not what it was when its window opened. */
  movedSince: () => string | null;
  onClose: (window: Opened | null) => void;
}>) {
  const debtFor = (act: DebtAct) => (opened?.act === act ? opened.debt : null);
  const change = (open: boolean) => {
    // The window this was drawn for: a save that ends late does not close the one opened since.
    if (!open) onClose(opened);
  };
  const cheque = debtFor("cheque");
  const refund = debtFor("refund");
  const asked = refund ?? debtFor("date");
  return (
    <>
      <ReceivableDialog open={opened?.act === "new"} onOpenChange={change} />
      <PaymentDialog receivable={debtFor("payment")} movedSince={movedSince} onOpenChange={change} />
      <ChequeDialog key={cheque?._id ?? "closed"} receivable={cheque} movedSince={movedSince} onOpenChange={change} />
      <KeyedApprovalRequestDialog
        target={asked && { receivable: asked, type: refund ? "REFUND" : "RESCHEDULE" }}
        movedSince={movedSince}
        onOpenChange={change}
      />
    </>
  );
}

/** Everyone who owes, with the total over them. Both are one answer. */
function Owed({ onOpenAll, ...shared }: PersonShared & Readonly<{ onOpenAll: () => void }>) {
  const { orgId, said } = shared;
  const read = useDuesTotals(orgId, said.today);
  const withCurrency = read.state === "ready" ? { ...said, currency: read.data.currency } : said;
  const view = duesView(read, withCurrency);
  const [choice, setChoice] = useState<Choice>({ show: "all", typed: "" });

  function start(person: Person) {
    // The row must be on the page before it can be opened: a filter or a search may be hiding it.
    flushSync(() => setChoice({ show: "all", typed: "" }));
    openRow(document.getElementById(`owes-${person.customerId}`));
  }
  return (
    <>
      <DuesNow view={view} said={withCurrency} onStart={start} />
      {view.state === "owed" && (
        <People {...shared} said={withCurrency} owing={view.owing} asking={view.asking} choice={choice} onChoice={setChoice} onOpenAll={onOpenAll} />
      )}
    </>
  );
}

function Recorded(shared: PersonShared & Readonly<{ seesCustomers: boolean; watched?: Watched }>) {
  const { t } = shared.said;
  return (
    <LoadBoundary failed={t("DuesListFailed")}>
      <RecordedDebts {...shared} />
    </LoadBoundary>
  );
}

/** The rest of collecting: each has an address of its own, and its own page. */
function MorePages({ orgId, seesRequests, said: { t } }: Readonly<{ orgId: OrgId; seesRequests: boolean; said: Said }>) {
  return (
    <section aria-labelledby="dues-more">
      <h2 id="dues-more" className="mb-2.5 text-[1.1875rem] font-extrabold leading-snug">
        {t("DuesMore")}
      </h2>
      <ul className="grid gap-x-9 @min-[560px]:grid-cols-2">
        {DUES_PARTS.filter((part) => part !== "collection-requests" || seesRequests).map((part) => (
          <li key={part}>
            <Link
              prefetch={false}
              href={accountingHref(orgId, part)}
              className="group block h-full min-h-[76px] border-t py-3.5 focus-visible:rounded-lg focus-visible:outline-2 focus-visible:outline-(--show-accent-text)"
            >
              <span className="block font-bold underline-offset-4 group-hover:underline">{t(`Books_${part}`)}</span>{" "}
              <span className="block text-[0.90625rem] leading-normal text-muted-foreground">{t(`Books_${part}_hint`)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Dues({ orgId }: Readonly<{ orgId: OrgId }>) {
  const { t, locale } = useLanguage();
  const { hasPermission, permissions } = usePermissions();
  const settings = useOrgSettings();
  const records = hasPermission(PERMISSIONS.MANAGE_FINANCE);
  const seesCustomers = hasPermission(PERMISSIONS.VIEW_CUSTOMERS);
  const today: Today = { asOf: useAsOf(), timeZone: resolveOrgTimeZone(settings?.timezone) };
  // The code the server counts in, never the symbol: the number of decimals follows from the code. A dealership without
  // stored settings counts in JOD (`getOrgCurrency`). Whoever may not read the settings gets the amount without one.
  const unset = settings === null && hasPermission(PERMISSIONS.VIEW_SETTINGS);
  const currency = settings || unset ? settings?.currency || "JOD" : "";
  const said: Said = { t, locale: locale === "ar" ? "ar" : "en", currency, today };
  const [opened, setOpened] = useState<Opened | null>(null);
  /** The window open now, for a save that began under an earlier one. */
  const openNow = useRef<Opened | null>(null);
  const focus = useReturnFocus();

  /** What is left now on the debt of the open window. `undefined`: not heard yet. `null`: it is not there any more. */
  const present = useRef<Left | null | undefined>(undefined);
  const onNow = (now: Left | null) => {
    present.current = now;
  };

  function open(next: Opened) {
    focus.onOpenAutoFocus();
    present.current = undefined;
    openNow.current = next;
    setOpened(next);
  }
  /**
   * Asked at the moment of pressing. A new amount is said once and the window takes it over, so the next press sends.
   * A refund is about money that was paid, not about what is left.
   */
  function movedSince(): string | null {
    const window = openNow.current;
    if (!window || window.act === "new" || window.act === "refund") return null;
    const { debt } = window;
    const now = present.current;
    if (now === undefined || now?.amount === debt.outstandingAmount) return null;
    if (now === null) return t("DuesMovedGone");
    if (now.amount <= 0) return t("DuesMovedSettled");
    const fresh = { ...window, debt: { ...debt, outstandingAmount: now.amount } };
    openNow.current = fresh;
    setOpened(fresh);
    return interpolate(t("DuesMovedAmount"), { amount: now.words });
  }
  function close(window: Opened | null) {
    if (window !== openNow.current) return;
    openNow.current = null;
    // The keyboard goes back once the window is gone: until then the window holds it.
    flushSync(() => setOpened(null));
    focus.onCloseAutoFocus(new Event("close"));
  }
  const actOnPersons: OnAct = (act, debt) => open({ act, debt, from: "person" });
  const actOnRecorded: OnAct = (act, debt) => open({ act, debt, from: "recorded" });
  const watching = opened && opened.act !== "new" ? opened : null;
  const recorded = {
    orgId,
    said,
    onAct: records ? actOnRecorded : undefined,
    watched: watching?.from === "recorded" ? { id: watching.debt._id, onNow } : undefined,
  };

  return (
    <PageFrame className="space-y-7 pb-10">
      <div className="space-y-2">
        <Link
          prefetch={false}
          href={accountingHref(orgId)}
          className="-my-2 inline-flex min-h-11 items-center gap-2 rounded-lg font-bold text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-(--show-accent-text)"
        >
          <span aria-hidden>{locale === "ar" ? "→" : "←"}</span>
          {t("BooksBack")}
        </Link>
        <PageHead
          title={t("DuesTitle")}
          note={t("DuesNote")}
          action={
            records && (
              <button type="button" aria-haspopup="dialog" onClick={() => open({ act: "new" })} className={outlineButton}>
                {t("DuesNew")}
              </button>
            )
          }
        />
        <p className="flex flex-wrap items-center gap-x-4 text-[0.9375rem]">
          <span className="text-muted-foreground">{t("DuesElsewhere")}</span>
          <Link prefetch={false} href={accountingHref(orgId, "finance-dues")} className={quietAction}>
            {t("DuesFinance")}
          </Link>
          <Link prefetch={false} href={accountingHref(orgId, "cheques")} className={quietAction}>
            {t("Cheques")}
          </Link>
        </p>
      </div>
      {/* Around what was read, without the title: the role audit must not accept the title as the page. */}
      <div data-accounting-page="dues" className="space-y-7">
        {seesCustomers ? (
          <Owed orgId={orgId} said={said} onAct={records ? actOnPersons : undefined} onOpenAll={() => openRow(document.getElementById("dues-recorded"))} />
        ) : (
          <section aria-labelledby="dues-recorded-title">
            <h2 id="dues-recorded-title" className="text-[1.1875rem] font-extrabold leading-snug">
              {t("DuesAll")}
            </h2>
            <p className="mb-4 max-w-[68ch] text-muted-foreground">{t("DuesNoCustomers")}</p>
            <Recorded {...recorded} seesCustomers={false} />
            {!records && <p className="mt-3 text-[0.9375rem] text-muted-foreground">{t("BooksLookOnly")}</p>}
          </section>
        )}
        <ClosedRows>
          {seesCustomers && (
            <div id="dues-recorded">
              <ClosedRow title={t("DuesAll")} summary={t("DuesAllHint")}>
                <p className="text-[0.9375rem] text-muted-foreground">{t("DuesAllNote")}</p>
                <Recorded {...recorded} seesCustomers />
              </ClosedRow>
            </div>
          )}
          <ClosedRow title={t("DuesMonth")} summary={t("DuesMonthHint")}>
            <LoadBoundary failed={t("DuesMonthFailed")}>
              <InstallmentCalendar money={(amount) => money(said, amount)} />
            </LoadBoundary>
          </ClosedRow>
        </ClosedRows>
        <MorePages orgId={orgId} seesRequests={mayOpenRequests(permissions)} said={said} />
      </div>
      {watching?.from === "person" && <WatchDebt key={watching.debt._id} orgId={orgId} debt={watching.debt} said={said} onNow={onNow} />}
      {records && <DuesWindows opened={opened} movedSince={movedSince} onClose={close} />}
    </PageFrame>
  );
}

/** Who has to pay us, whether anyone is late, and what can be done about it (SCRUM-1207). */
export function DuesPage() {
  const { activeOrgId } = useOrg();
  return activeOrgId ? <Dues key={activeOrgId} orgId={activeOrgId} /> : null;
}
