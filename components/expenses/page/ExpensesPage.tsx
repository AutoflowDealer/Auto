"use client";
import { useEffect, useRef, useState, type RefObject } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ExpenseDialog } from "@/components/expenses/ExpenseDialog";
import { amountScale } from "@/components/expenses/expenseForm";
import { LoadBoundary } from "@/components/page-kit/LoadBoundary";
import { PageFrame, PageHead } from "@/components/page-kit/PageFrame";
import { mainButton, panel, skeletonBar } from "@/components/page-kit/styles";
import { useNow } from "@/components/page-kit/When";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import type { Id } from "@/convex/_generated/dataModel";
import { useHighlightRow } from "@/hooks/useHighlightRow";
import { useMoneyDisplay } from "@/hooks/useMoneyDisplay";
import { usePermissions } from "@/hooks/use-permissions";
import { PERMISSIONS } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { ExpenseDelete } from "./ExpenseDelete";
import { ExpenseList, showUnpaid } from "./ExpenseList";
import { quietLink, type Act, type RowShared } from "./ExpenseRow";
import { ExpenseWaiting } from "./ExpenseWaiting";
import { EVERYTHING, movedFrom, type Expense, type Held, type Said } from "./expenseView";
import { useExpenseReads } from "./useExpenseReads";

type OrgId = Id<"organizations">;
/** The window that is open. It keeps the expense as it was when it opened. */
type Opened = Readonly<{ act: "record" } | { act: Act; expense: Expense }>;

function Loading({ label }: Readonly<{ label: string }>) {
  return (
    <div role="status" className="space-y-7">
      <span className="sr-only">{label}</span>
      <div aria-hidden className={cn(panel, "space-y-4 px-[18px] py-[22px] @min-[640px]:p-8")}>
        <div className={cn(skeletonBar, "h-8 w-3/5")} />
        <div className={cn(skeletonBar, "h-5 w-4/5")} />
      </div>
      <div aria-hidden className="border-t">
        {[0, 1, 2, 3].map((index) => (
          <div key={index} className="flex items-center justify-between gap-6 border-b py-5">
            <div className={cn(skeletonBar, "h-5 w-2/5")} />
            <div className={cn(skeletonBar, "h-5 w-24")} />
          </div>
        ))}
      </div>
    </div>
  );
}

function Empty({ seesCars, records, t }: Readonly<{ seesCars: boolean; records: boolean; t: Said["t"] }>) {
  return (
    <div className={cn(panel, "px-[18px] py-[22px] @min-[640px]:p-8")}>
      <h2 className="text-[1.3125rem] font-extrabold leading-snug">{t(seesCars ? "SpendEmptyTitle" : "SpendEmptySome")}</h2>
      <p className="mt-1.5 max-w-[60ch] text-muted-foreground">{t(records ? "SpendEmptyHint" : "SpendEmptyHintReads")}</p>
    </div>
  );
}

/** The list was read in part. The server answers oldest first, so what is missing is the newest. */
function Partly({ reading, onReadMore, t }: Readonly<{ reading: boolean; onReadMore: () => void; t: Said["t"] }>) {
  return (
    <div role="status" className={cn(panel, "flex flex-wrap items-center justify-between gap-x-5 gap-y-2.5 px-5 py-3.5")}>
      <p className="font-bold text-(--show-amber-text)">{t("SpendPartly")}</p>
      <button type="button" aria-disabled={reading} onClick={() => !reading && onReadMore()} className={quietLink}>
        {t(reading ? "SpendReadingRest" : "SpendReadRest")}
      </button>
    </div>
  );
}

/** Everything that was read. Its reads may fail; what is open over it stands above it. */
function Read({ orgId, seesCars, records, heldRef, ...shared }: RowShared & Readonly<{
  orgId: OrgId;
  seesCars: boolean;
  records: boolean;
  /** Told what the page holds, for a window that is about to send. */
  heldRef: RefObject<Held>;
}>) {
  const { t } = shared.said;
  const { rows, settled, whole, reading, readMore, paging } = useExpenseReads(orgId, seesCars);
  const wanted = useSearchParams().get("highlightId");
  const [choice, setChoice] = useState(EVERYTHING);
  const [cameFor, setCameFor] = useState(wanted);
  if (cameFor !== wanted) {
    // A filter must not hide what somebody just came for.
    setCameFor(wanted);
    setChoice(EVERYTHING);
  }
  const marked = useHighlightRow({
    rows: settled ? [...rows] : undefined,
    getId: ({ _id }) => _id,
    pagination: settled ? paging : undefined,
  });
  useEffect(() => {
    heldRef.current = { rows, whole };
    return () => {
      heldRef.current = null;
    };
  }, [heldRef, rows, whole]);

  if (!settled) return <Loading label={t("SpendReading")} />;
  const notFound = wanted && whole && !rows.some(({ _id }) => _id === wanted) && (
    <p role="status" className="font-bold text-(--show-amber-text)">{t("SpendNotFound")}</p>
  );
  if (whole && rows.length === 0)
    return (
      <>
        {notFound}
        <Empty seesCars={seesCars} records={records} t={t} />
      </>
    );
  return (
    <>
      {!whole && <Partly reading={reading} onReadMore={readMore} t={t} />}
      {notFound}
      <ExpenseWaiting rows={rows} whole={whole} seesCars={seesCars} onShowAll={() => showUnpaid(setChoice)} {...shared} />
      <ExpenseList
        rows={rows}
        whole={whole}
        seesCars={seesCars}
        choice={choice}
        onChoice={setChoice}
        wanted={wanted}
        marked={marked}
        orgId={orgId}
        {...shared}
      />
    </>
  );
}

function Expenses({ orgId }: Readonly<{ orgId: OrgId }>) {
  const { t, locale } = useLanguage();
  const { hasPermission, isLoading } = usePermissions();
  const { code, format } = useMoneyDisplay();
  const said: Said = {
    t,
    locale: locale === "ar" ? "ar" : "en",
    money: (amount) => format(amount, code, amountScale(amount, code)),
    year: new Date(useNow()).getUTCFullYear(),
  };
  const records = hasPermission(PERMISSIONS.CREATE_EXPENSES);
  const seesCars = hasPermission(PERMISSIONS.VIEW_COST_PRICE);
  const may = {
    edit: hasPermission(PERMISSIONS.EDIT_EXPENSES),
    remove: hasPermission(PERMISSIONS.DELETE_EXPENSES),
    seeSpread: hasPermission(PERMISSIONS.VIEW_FINANCE),
  };
  const [opened, setOpened] = useState<Opened | null>(null);
  const heldRef = useRef<Held>(null);

  const allowed = { record: records, edit: may.edit, pay: may.edit, delete: may.remove };
  // A window closes with the permission it needs, and with the one to see the car's cost it names.
  if (opened && !isLoading && (!allowed[opened.act] || ("expense" in opened && opened.expense.vehicleId && !seesCars))) setOpened(null);

  // A save that ends after its window was closed must not close the next one.
  const close = () => setOpened((now) => (now === opened ? null : now));
  const about = opened && "expense" in opened ? opened.expense : null;
  const movedSince = () => (about ? movedFrom(about, heldRef.current) : null);
  return (
    <PageFrame className="space-y-7 pb-10">
      <PageHead
        title={t("NavExpenses")}
        note={t("SpendIntro")}
        action={
          records && (
            <button type="button" aria-haspopup="dialog" onClick={() => setOpened({ act: "record" })} className={mainButton}>
              {t("SpendRecord")}
            </button>
          )
        }
      />
      <LoadBoundary failed={t("SpendFailed")}>
        <Read
          orgId={orgId}
          seesCars={seesCars}
          records={records}
          heldRef={heldRef}
          said={said}
          may={may}
          onAct={(act, expense) => setOpened({ act, expense })}
        />
      </LoadBoundary>
      <div className="space-y-1 text-[0.9375rem] text-muted-foreground">
        {!seesCars && !isLoading && <p>{t("SpendNoCars")}</p>}
        <p>{t("SpendGone")}</p>
        {hasPermission(PERMISSIONS.VIEW_PAYROLL) && (
          <p className="flex flex-wrap items-center gap-x-3">
            {t("SpendSalaries")}
            <Link prefetch={false} href={`/${orgId}/payroll`} className={cn(quietLink, "text-foreground")}>
              {t("SpendSalariesGo")}
            </Link>
          </p>
        )}
      </div>
      {opened?.act === "delete" ? (
        <ExpenseDelete
          orgId={orgId}
          expense={opened.expense}
          mayUndo={hasPermission(PERMISSIONS.MANAGE_FINANCE)}
          movedSince={movedSince}
          onClose={close}
        />
      ) : (
        <ExpenseDialog open={opened !== null} onOpenChange={close} expense={about} paying={opened?.act === "pay"} movedSince={movedSince} />
      )}
    </PageFrame>
  );
}

/** What the showroom spent, on what, and what is not paid yet (SCRUM-1207). */
export function ExpensesPage() {
  const { activeOrgId } = useOrg();
  return activeOrgId ? <Expenses key={activeOrgId} orgId={activeOrgId} /> : null;
}
