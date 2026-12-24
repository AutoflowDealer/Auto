"use client";
import Link from "next/link";
import { BillShape } from "@/components/page-kit/CarShape";
import { PageFrame, PageHead } from "@/components/page-kit/PageFrame";
import { StatusPanel } from "@/components/page-kit/StatusPanel";
import { mainButton, outlineButton } from "@/components/page-kit/styles";
import { TodoRow, TodoRowSkeleton } from "@/components/page-kit/TodoRow";
import type { Wording } from "@/components/dashboard/showroom/wording";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import type { Id } from "@/convex/_generated/dataModel";
import { usePermissions } from "@/hooks/use-permissions";
import { mayOpen } from "@/lib/navigation";
import { PERMISSIONS } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { ACCOUNTING_GROUPS, accountingHref, type AccountingGroup } from "../accountingParts";
import { accountingView, type AccountingView } from "./accountingView";
import { FigureBars } from "./FigureBars";
import { useAccountingReads } from "./useAccountingReads";

/** Papers drawn beside a row. The words beside them say how many there are. */
const DRAWN = 6;

function Doors({ orgId, view, t }: Readonly<{ orgId: string; view: AccountingView; t: Wording["t"] }>) {
  return (Object.keys(ACCOUNTING_GROUPS) as AccountingGroup[]).map((group) => (
    <section key={group} aria-labelledby={`books-${group}`}>
      <h2 id={`books-${group}`} className="mb-2.5 text-[1.1875rem] font-extrabold leading-snug">
        {t(`BooksGroup_${group}`)}
      </h2>
      <ul className="grid gap-x-9 @min-[560px]:grid-cols-2 @min-[860px]:grid-cols-3">
        {ACCOUNTING_GROUPS[group].map((part) => {
          const line = view.isNew ? undefined : view.doors[part];
          return (
            <li key={part}>
              <Link
                prefetch={false}
                data-door
                href={accountingHref(orgId, part)}
                className="group block h-full min-h-[76px] border-t py-3.5 focus-visible:rounded-lg focus-visible:outline-2 focus-visible:outline-(--show-accent-text)"
              >
                <span className="block font-bold underline-offset-4 group-hover:underline">{t(`Books_${part}`)}</span>{" "}
                <span className={cn("block text-[0.90625rem] leading-normal", line?.late ? "font-semibold text-(--show-amber-text)" : "text-muted-foreground")}>
                  {line?.text ?? t(`Books_${part}_hint`)}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  ));
}

function StartHere({ orgId, managesFinance, t }: Readonly<{ orgId: string; managesFinance: boolean; t: Wording["t"] }>) {
  return (
    <StatusPanel id="accounting-status" turn={t("BooksStart")} sentence={t("BooksStartWhat")}>
      <p className="-mt-2 max-w-[62ch]">{t("BooksStartWhy")}</p>
      {managesFinance ? (
        <div className="mt-5 flex flex-wrap gap-2.5">
          <Link prefetch={false} href={accountingHref(orgId, "setup")} className={mainButton}>
            {t("BooksStartDo")}
          </Link>
          <Link prefetch={false} href={accountingHref(orgId, "cash")} className={outlineButton}>
            {t("BooksStartBank")}
          </Link>
        </div>
      ) : (
        <p className="mt-4 font-bold">{t("BooksStartOther")}</p>
      )}
    </StatusPanel>
  );
}

function Front({ orgId }: Readonly<{ orgId: Id<"organizations"> }>) {
  const { t, locale } = useLanguage();
  const { hasPermission, permissions, isOwner } = usePermissions();
  const managesFinance = hasPermission(PERMISSIONS.MANAGE_FINANCE);
  const { reads, askAgain } = useAccountingReads(orgId, { seesCustomers: hasPermission(PERMISSIONS.VIEW_CUSTOMERS), managesFinance });
  const wording: Wording = { t, locale: locale === "ar" ? "ar" : "en" };
  const view = accountingView(reads, wording, managesFinance);
  const approvals = `/${orgId}/approvals`;
  const review = view.requests !== null && mayOpen(approvals, orgId, permissions, isOwner);

  return (
    <PageFrame className="space-y-7 pb-10">
      <PageHead title={t("Accounting")} note={t("BooksIntro")} />
      {view.isNew ? (
        <StartHere orgId={orgId} managesFinance={managesFinance} t={t} />
      ) : (
        <StatusPanel
          id="accounting-status"
          turn={view.requests ?? (view.calm ? t("BooksCalm") : undefined)}
          calm={view.calm}
          sentence={view.sentence}
          values={view.values}
        >
          <FigureBars view={view} wording={wording} />
          {view.notChecked.length > 0 && (
            <p role="alert" className="mt-5 font-bold text-(--show-amber-text)">
              {view.notCheckedText}
            </p>
          )}
          <div className="mt-5 flex flex-wrap gap-2.5 empty:hidden">
            {review && (
              <Link prefetch={false} href={approvals} className={mainButton}>
                {t("BooksReview")}
              </Link>
            )}
            {view.notChecked.length > 0 && (
              <button type="button" onClick={() => askAgain(view.notChecked)} className={outlineButton}>
                {t("WorkRetry")}
              </button>
            )}
          </div>
        </StatusPanel>
      )}
      {!view.isNew && (view.rows.length > 0 || view.rowsLoading) && (
        <section aria-labelledby="books-also">
          <h2 id="books-also" className="mb-2.5 text-[1.1875rem] font-extrabold leading-snug">
            {t("BooksAlso")}
          </h2>
          <ul>
            {view.rows.map(({ id, title, detail, part, action, papers }) => (
              <TodoRow
                key={id}
                title={title}
                detail={detail}
                picture={
                  papers && (
                    <div className="flex gap-1.5">
                      {Array.from({ length: Math.min(papers.count, DRAWN) }, (_, index) => (
                        <BillShape key={index} tone={papers.tone} />
                      ))}
                    </div>
                  )
                }
                action={{ href: accountingHref(orgId, part), label: action }}
              />
            ))}
            {view.rowsLoading && <TodoRowSkeleton />}
          </ul>
          {!managesFinance && view.rows.length > 0 && <p className="mt-3 text-sm text-muted-foreground">{t("BooksLookOnly")}</p>}
        </section>
      )}
      <Doors orgId={orgId} view={view} t={t} />
    </PageFrame>
  );
}

/** How much is owed to us, what is in the banks, what has to be done now, and the way to every accounting page. */
export function AccountingFront() {
  const { activeOrgId } = useOrg();
  return activeOrgId ? <Front key={activeOrgId} orgId={activeOrgId} /> : null;
}
