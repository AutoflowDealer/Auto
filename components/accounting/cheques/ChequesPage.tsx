"use client";
import Link from "next/link";
import { ClosedRow, ClosedRows } from "@/components/page-kit/ClosedRow";
import { LoadBoundary } from "@/components/page-kit/LoadBoundary";
import { PageFrame, PageHead } from "@/components/page-kit/PageFrame";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import { toast } from "@/components/ui/sonner";
import type { Id } from "@/convex/_generated/dataModel";
import { usePermissions } from "@/hooks/use-permissions";
import { useOrgSettings } from "@/hooks/useOrgSettings";
import { resolveOrgTimeZone } from "@/lib/orgBusinessDay";
import { PERMISSIONS } from "@/lib/permissions";
import { reviewedChequeRow } from "@/lib/reviewedCheque";
import { accountingHref } from "../accountingParts";
import { ClearChequeBankDialog } from "../ClearChequeBankDialog";
import { DepositChequeDialog } from "../collections/DepositChequeDialog";
import { ReplaceChequeDialog } from "../collections/ReplaceChequeDialog";
import { ReturnChequeDialog } from "../collections/ReturnChequeDialog";
import { BackToAccounting, quietAction } from "../page/parts";
import { currencyFor, type Said } from "../page/said";
import { useOpenWindow } from "../page/useOpenWindow";
import { useAsOf } from "../useAsOf";
import { ChequeGroups } from "./ChequeGroups";
import type { ChequeShared } from "./ChequeRow";
import { ChequesNow } from "./ChequesNow";
import { chequeAmount, chequesView, whoseCheque, type ChequeAct, type ChequeRow, type Lists } from "./chequesView";
import { OtherCheques } from "./OtherCheques";
import { useChequeLists } from "./useChequeLists";
import { useUnanswered, type Track } from "./useUnanswered";

type OrgId = Id<"organizations">;
/** The open window, and the cheque as it was when the window opened: that is the state its command is sent with. */
type Opened = Readonly<{ act: ChequeAct; cheque: ChequeRow }>;

/** The page's windows. They stand apart from the lists, so an answer that changes a list does not take one away. */
function ChequeWindows({ orgId, opened, said, onClose, trackFor }: Readonly<{
  orgId: OrgId;
  opened: Opened | null;
  said: Said;
  onClose: (window: Opened | null) => void;
  trackFor: (chequeId: string) => Track;
}>) {
  const chequeFor = (act: ChequeAct) => (opened?.act === act ? opened.cheque : null);
  const track = trackFor(opened?.cheque._id ?? "");
  // The window this was drawn for: a save that ends late does not close the one opened since.
  const close = () => onClose(opened);
  const change = (open: boolean) => {
    if (!open) close();
  };
  const deposit = chequeFor("deposit");
  const back = chequeFor("return");
  const clear = chequeFor("clear");
  return (
    <>
      <DepositChequeDialog
        key={`deposit-${deposit?._id ?? "closed"}`}
        cheque={deposit}
        who={deposit ? whoseCheque(said, deposit) : ""}
        amount={deposit ? chequeAmount(said, deposit) : ""}
        track={track}
        onOpenChange={change}
      />
      <ReturnChequeDialog key={`return-${back?._id ?? "closed"}`} cheque={back} track={track} onOpenChange={change} />
      <ReplaceChequeDialog cheque={chequeFor("replace")} track={track} onOpenChange={change} />
      {/* Never keyed: it keeps the identity and the bank of a clearing whose answer was lost, cheque by cheque. */}
      <ClearChequeBankDialog
        track={track}
        orgId={orgId}
        chequeId={clear?._id ?? null}
        chequeLabel={clear ? `${clear.bank} #${clear.chequeNumber}` : ""}
        reviewed={clear ? reviewedChequeRow(clear) : undefined}
        onClose={close}
        onCleared={() => toast.success(said.t("CollectionToastChequeCleared"))}
      />
    </>
  );
}

const READING: Lists = { HELD: { state: "loading" }, RETURNED: { state: "loading" }, DEPOSITED: { state: "loading" } };

function Cheques({ orgId }: Readonly<{ orgId: OrgId }>) {
  const { t, locale } = useLanguage();
  const { hasPermission } = usePermissions();
  const settings = useOrgSettings();
  const records = hasPermission(PERMISSIONS.MANAGE_FINANCE);
  const said: Said = {
    t,
    locale: locale === "ar" ? "ar" : "en",
    currency: currencyFor(settings, hasPermission(PERMISSIONS.VIEW_SETTINGS)),
    today: { asOf: useAsOf(), timeZone: resolveOrgTimeZone(settings?.timezone) },
  };
  const { lists, readers } = useChequeLists(orgId);
  // Which day it is comes with the settings: until they answer, no cheque can be said to be today's.
  const known = settings === undefined ? READING : lists;
  const { opened, open, close } = useOpenWindow<Opened>();
  const { isUnanswered, trackFor } = useUnanswered();
  // A cheque whose last step has no answer yet opens no window, so nothing is sent for it twice.
  const start = (act: ChequeAct, cheque: ChequeRow) => {
    if (!isUnanswered(cheque._id)) open({ act, cheque });
  };
  // While its window is open, the window says that it is saving.
  const isWaiting = ({ _id }: ChequeRow) => isUnanswered(_id) && opened?.cheque._id !== _id;
  const shared: ChequeShared = {
    orgId,
    said,
    onAct: records ? start : undefined,
    isWaiting,
    // What the page of a deal asks for: app/(dashboard)/[orgId]/applications/[applicationId]/deal/page.tsx.
    seesDeals: hasPermission(PERMISSIONS.VIEW_SALES),
  };
  return (
    <PageFrame className="space-y-7 pb-10">
      <div className="space-y-2">
        <BackToAccounting orgId={orgId} said={said} />
        <PageHead
          title={t("ChequesTitle")}
          note={t("ChequesNote")}
          action={
            // A cheque is written for a debt, so it is recorded on the debt it is for.
            records && (
              <Link prefetch={false} href={accountingHref(orgId, "dues")} className={quietAction}>
                {t("ChequesNew")}
              </Link>
            )
          }
        />
      </div>
      {readers}
      {/* Around what was read, without the title: the role audit must not accept the title as the page. */}
      <div data-accounting-page="cheques" className="space-y-7">
        <ChequesNow view={chequesView(known, said, isWaiting)} said={said} onDeposit={records ? (cheque) => start("deposit", cheque) : undefined} />
        <ChequeGroups lists={known} {...shared} />
        <ClosedRows>
          <ClosedRow title={t("ChequesOther")} summary={t("ChequesOtherHint")}>
            <LoadBoundary failed={t("ChequesOtherFailed")}>
              <OtherCheques {...shared} />
            </LoadBoundary>
          </ClosedRow>
        </ClosedRows>
        {!records && <p className="text-[0.9375rem] text-muted-foreground">{t("BooksLookOnly")}</p>}
      </div>
      {records && <ChequeWindows orgId={orgId} opened={opened} said={said} onClose={close} trackFor={trackFor} />}
    </PageFrame>
  );
}

/** Which cheque goes to the bank today, whether any came back, and what can be done about each (SCRUM-1207). */
export function ChequesPage() {
  const { activeOrgId } = useOrg();
  return activeOrgId ? <Cheques key={activeOrgId} orgId={activeOrgId} /> : null;
}
