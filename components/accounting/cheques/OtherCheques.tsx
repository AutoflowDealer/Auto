import { useState } from "react";
import { ClosedRows } from "@/components/page-kit/ClosedRow";
import { outlineButton, skeletonBar } from "@/components/page-kit/styles";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { isClearedChequeReturnDisabled } from "@/lib/clearedChequeReturn";
import { cn } from "@/lib/utils";
import { collectionLabel } from "../collections/collectionLabels";
import { ChequeRow, type ChequeShared } from "./ChequeRow";
import type { Status } from "./chequesView";
import { useChequePages } from "./useChequeLists";

/** Those that nobody has to do anything about come first. */
const STATUSES = ["CLEARED", "REPLACED", "CANCELLED", "HELD", "DEPOSITED", "RETURNED"] as const satisfies readonly Status[];
const AT_ONCE = 25;

/** Every cheque, one stored status at a time. Its read throws when it fails, so it stands inside a LoadBoundary. */
export function OtherCheques(shared: ChequeShared) {
  const { orgId, said, onAct } = shared;
  const { t } = said;
  const [status, setStatus] = useState<Status>("CLEARED");
  const list = useChequePages(orgId, status, AT_ONCE);
  const rows = list.state === "ready" ? list.rows : [];
  return (
    <div className="space-y-3">
      <Select value={status} onValueChange={(value) => setStatus(STATUSES.find((one) => one === value) ?? "CLEARED")}>
        <SelectTrigger aria-label={t("ChequesStatus")} className="min-h-11 w-full max-w-[240px] rounded-full bg-(--show-page) px-[18px] text-base">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {STATUSES.map((one) => (
            <SelectItem key={one} value={one}>
              {collectionLabel(t, one)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {/* SCRUM-760: the server refuses this return during the pilot, so it is not offered, and the reason is said once. */}
      {onAct && status === "CLEARED" && isClearedChequeReturnDisabled() && (
        <p className="text-[0.9375rem] text-muted-foreground">{t("ChequesClearedBackOff")}</p>
      )}
      {rows.length > 0 && (
        <ClosedRows>
          {rows.map((cheque) => (
            <ChequeRow key={cheque._id} cheque={cheque} {...shared} />
          ))}
        </ClosedRows>
      )}
      <div role="status">
        {list.state === "loading" || list.reading ? (
          <>
            <span className="sr-only">{t("ChequesOtherReading")}</span>
            <div aria-hidden className={cn(skeletonBar, "h-5 w-3/5")} />
          </>
        ) : (
          rows.length === 0 && !list.more && <p>{t("ChequesOtherNone")}</p>
        )}
      </div>
      {list.state === "ready" && list.more && !list.reading && (
        <button type="button" onClick={list.loadMore} className={outlineButton}>
          {t("LoadMore")}
        </button>
      )}
    </div>
  );
}
