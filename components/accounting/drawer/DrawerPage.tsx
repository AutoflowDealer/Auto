"use client";
import { PageFrame, PageHead } from "@/components/page-kit/PageFrame";
import { mainButton, outlineButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import { weekday } from "@/components/dashboard/showroom/wording";
import type { Id } from "@/convex/_generated/dataModel";
import { usePermissions } from "@/hooks/use-permissions";
import { resolveOrgTimeZone } from "@/lib/orgBusinessDay";
import { PERMISSIONS } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { BackToAccounting } from "../page/parts";
import { dayText, todayKey, type Said } from "../page/said";
import { useDealership } from "../page/useDealership";
import { useOpenWindow } from "../page/useOpenWindow";
import { useAsOf } from "../useAsOf";
import { EarlierCounts, Moves, OtherBoxes } from "./DrawerDays";
import { DrawerNow, Figures, StepBar, type Top } from "./DrawerNow";
import { canOpen, finishedToday, followed, isWholeList, stepOf } from "./drawerView";
import { DrawerWindows, type DrawerWindow } from "./DrawerWindows";
import { useDepositBanks, useSessions, type Session } from "./useDrawerReads";

function Drawer({ orgId }: Readonly<{ orgId: Id<"organizations"> }>) {
  const { t, locale } = useLanguage();
  const { hasPermission, membership } = usePermissions();
  const dealership = useDealership();
  const manages = hasPermission(PERMISSIONS.MANAGE_FINANCE);
  const me = membership?.userId;
  const said: Said = {
    t,
    locale: locale === "ar" ? "ar" : "en",
    currency: "",
    today: { asOf: useAsOf(), timeZone: dealership.timeZone ?? resolveOrgTimeZone(undefined) },
  };
  /** Null when the time zone is not this person's to read: then nothing is said to be today's. */
  const today = dealership.timeZone ? said.today : null;
  const { opened, open, close } = useOpenWindow<DrawerWindow>();
  const { sessions, askAgain } = useSessions(orgId);
  // Which day it is comes with the settings: until they answer, no box can be said to be today's.
  const ready = sessions.state === "ready" && !dealership.reading;
  const all = ready ? sessions.data : [];
  const whole = isWholeList(all);
  /** No box in the list means that none is open, and which day it is is known. */
  const sure = whole && today !== null;
  const finished = finishedToday(all, today);
  const session = followed(all) ?? finished;
  /** Whoever counted a box does not approve it. The server refuses it as well. */
  const approves = ({ status, closedBy }: Session) =>
    status === "CLOSED" && hasPermission(PERMISSIONS.APPROVE_REQUESTS) && me !== undefined && closedBy !== me;
  /** A permission taken back while a window is open closes it. */
  const allowed = opened && (opened.kind === "approve" ? approves(opened.session) : manages) ? opened : null;
  const banksFor = allowed?.kind === "approve" && (allowed.session.closingCountMinor ?? 0) > 0 ? allowed.session._id : null;
  const { banks, askAgain: askBanksAgain } = useDepositBanks(orgId, banksFor);

  const top: Top = sessions.state === "failed"
    ? { state: "failed" }
    : !ready
      ? { state: "loading" }
      : {
          state: "ready",
          session,
          finished: finished !== null,
          whole,
          dated: today !== null,
          manages,
          approves: session !== null && approves(session),
          countedIt: me !== undefined && session?.closedBy === me,
        };

  const button = (words: string, look: string, window: DrawerWindow) => (
    <button key={words} type="button" aria-haspopup="dialog" onClick={() => open(window)} className={cn(look, look === mainButton && "max-sm:w-full")}>
      {t(words)}
    </button>
  );
  /** What this person can do next to one box. */
  const nextSteps = (one: Session, look: string) => {
    if (approves(one)) return button(one.varianceMinor ? "BoxDoApprove" : "BoxDoApproveCount", look, { kind: "approve", session: one });
    if (!manages) return null;
    if (one.status === "OPEN")
      return [button("BoxDoStart", look, { kind: "start", session: one }), button("BoxDoMove", outlineButton, { kind: "move", session: one })];
    return one.status === "COUNTING" ? button("BoxDoWrite", look, { kind: "write", session: one }) : null;
  };
  const opens = ready && manages && canOpen(all);
  const others = all.filter((one) => one.status !== "APPROVED" && one._id !== session?._id);

  return (
    <PageFrame className="max-w-[1040px] space-y-7 pb-10">
      <div className="space-y-2">
        <BackToAccounting orgId={orgId} said={said} />
        <PageHead
          title={t("BoxTitle")}
          note={today && `${weekday(said.locale, todayKey(today), "UTC")} ${dayText(said, todayKey(today))}`}
        />
      </div>
      {/* Around what was read, without the title: the role audit must not accept the title as the page. */}
      <div data-accounting-page="drawer" className="space-y-7">
        {ready && (session || sure) && <StepBar now={stepOf(session, finished !== null)} said={said} />}
        <DrawerNow top={top} said={said} onRetry={askAgain}>
          {session && nextSteps(session, mainButton)}
          {/* An older box that was left out may still be open: then opening one is not the page's main step. */}
          {opens && !session && button("BoxDoOpen", whole ? mainButton : outlineButton, { kind: "open" })}
          {opens && session && button(finished ? "BoxDoOpenAgain" : sure ? "BoxDoOpenToday" : "BoxDoOpen", outlineButton, { kind: "open" })}
        </DrawerNow>
        {session && <Figures session={session} said={said} />}
        {session && <Moves key={session._id} orgId={orgId} session={session} said={said} />}
        <OtherBoxes orgId={orgId} sessions={others} said={said} actions={(one) => nextSteps(one, outlineButton)} />
        {ready && (
          <EarlierCounts
            orgId={orgId}
            whole={whole}
            sessions={all.filter((one) => one.status === "APPROVED" && one._id !== session?._id)}
            said={said}
          />
        )}
        {!manages && !hasPermission(PERMISSIONS.APPROVE_REQUESTS) && <p className="text-[0.9375rem] text-muted-foreground">{t("BooksLookOnly")}</p>}
      </div>
      <DrawerWindows
        orgId={orgId}
        said={said}
        sessions={sessions}
        opened={allowed}
        onClose={close}
        // The server keeps every box in the dealership's currency, so the newest one says it when the settings cannot be read.
        currency={dealership.currency ?? all[0]?.currency ?? null}
        banks={banks}
        onRetryBanks={askBanksAgain}
      />
    </PageFrame>
  );
}

/** Counting the cash box: opened, counted, and approved by someone else (SCRUM-1207). */
export function DrawerPage() {
  const { activeOrgId } = useOrg();
  return activeOrgId ? <Drawer key={activeOrgId} orgId={activeOrgId} /> : null;
}
