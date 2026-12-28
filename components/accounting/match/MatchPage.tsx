"use client";
import Link from "next/link";
import { PageFrame, PageHead } from "@/components/page-kit/PageFrame";
import { mainButton, outlineButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import type { Id } from "@/convex/_generated/dataModel";
import { usePermissions } from "@/hooks/use-permissions";
import { useOrgSettings } from "@/hooks/useOrgSettings";
import { resolveOrgTimeZone } from "@/lib/orgBusinessDay";
import { PERMISSIONS } from "@/lib/permissions";
import { accountingHref } from "../accountingParts";
import type { Said } from "../page/said";
import { useOpenWindow } from "../page/useOpenWindow";
import { useAsOf } from "../useAsOf";
import { MatchLines, type LineActions } from "./MatchLines";
import { MatchNow } from "./MatchNow";
import { bankOf, matchView, nextOf, type Bank, type LeftLine } from "./matchView";
import { MatchWindows, type MatchWindow } from "./MatchWindows";
import { useChosenBank, useStatement } from "./useMatchReads";

/** Whether this person may still do what the window does. */
function allowed(opened: MatchWindow | null, works: boolean, returns: boolean): MatchWindow | null {
  if (!opened) return null;
  const { kind } = opened;
  return (kind === "returned" || kind === "refund" ? returns : works) ? opened : null;
}

function Match({ orgId }: Readonly<{ orgId: Id<"organizations"> }>) {
  const { t, locale } = useLanguage();
  const { hasPermission, isOwner } = usePermissions();
  const settings = useOrgSettings();
  const works = hasPermission(PERMISSIONS.MANAGE_FINANCE);
  const returns = works && (isOwner || hasPermission(PERMISSIONS.APPROVE_REQUESTS));
  const { chosen, askChosen } = useChosenBank(orgId);
  const bank = bankOf(chosen);
  const { opened, open, close } = useOpenWindow<MatchWindow>();
  const window = allowed(opened, works, returns);
  const { lines, found, refund, askAgain } = useStatement(orgId, bank?.id ?? null, window?.kind === "refund" ? window.line._id : null);
  const said: Said = {
    t,
    locale: locale === "ar" ? "ar" : "en",
    currency: bank?.currency ?? "",
    today: { asOf: useAsOf(), timeZone: resolveOrgTimeZone(settings?.timezone) },
  };
  const view = matchView({ chosen, lines, found });
  const next = view.state === "ready" && works ? nextOf(view.left) : undefined;

  function match(of: Bank, { line, found: ours }: LeftLine) {
    if (typeof ours !== "string") open({ kind: "match", bank: of, line, found: ours });
  }
  function actionsOn(of: Bank): LineActions {
    return {
      onMatch: works ? (left) => match(of, left) : undefined,
      onSkip: works ? (line) => open({ kind: "skip", bank: of, line }) : undefined,
      onUndo: works ? (line) => open({ kind: "undo", bank: of, line }) : undefined,
      onReturned: returns ? (line) => open({ kind: "returned", bank: of, line }) : undefined,
      onRefund: returns ? (line) => open({ kind: "refund", bank: of, line }) : undefined,
    };
  }
  const upload = (of: Bank, look: string) => (
    <button type="button" aria-haspopup="dialog" onClick={() => open({ kind: "upload", bank: of })} className={look}>
      {t("MatchUpload")}
    </button>
  );

  return (
    <PageFrame className="space-y-7 pb-10">
      <div className="space-y-2">
        <Link
          prefetch={false}
          href={accountingHref(orgId, "cash")}
          className="-my-2 inline-flex min-h-11 items-center gap-2 rounded-lg font-bold text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-(--show-accent-text)"
        >
          <span aria-hidden>{locale === "ar" ? "→" : "←"}</span>
          {t("BooksBackCash")}
        </Link>
        <PageHead title={t("MatchTitle")} note={t("MatchNote")} action={works && view.state === "ready" && upload(view.bank, outlineButton)} />
      </div>
      {/* Around what was read, without the title: the role audit must not accept the title as the page. */}
      <div data-accounting-page="match" className="space-y-7">
        <MatchNow view={view} said={said} works={works} onRetry={() => (chosen.state === "failed" ? askChosen() : askAgain(["lines", "found"]))}>
          {works && view.state === "noBank" && (
            <Link prefetch={false} href={accountingHref(orgId, "cash")} className={mainButton}>{t("CashPageChooseTarget")}</Link>
          )}
          {works && view.state === "empty" && upload(view.bank, mainButton)}
          {next && bank && (
            <button type="button" aria-haspopup="dialog" onClick={() => match(bank, next)} className={mainButton}>{t("MatchNext")}</button>
          )}
        </MatchNow>
        {view.state === "ready" && <MatchLines view={view} said={said} onRetry={() => askAgain(["found"])} {...actionsOn(view.bank)} />}
        {!works && <p className="text-[0.9375rem] text-muted-foreground">{t("BooksLookOnly")}</p>}
      </div>
      <MatchWindows
        orgId={orgId}
        said={said}
        reads={{ chosen, lines, found, refund }}
        opened={window}
        onClose={close}
        onRetryRefund={() => askAgain(["refund"])}
      />
    </PageFrame>
  );
}

/** Each line of the bank's statement beside our own movement (SCRUM-1207). */
export function MatchPage() {
  const { activeOrgId } = useOrg();
  return activeOrgId ? <Match key={activeOrgId} orgId={activeOrgId} /> : null;
}
