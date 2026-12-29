/** A correction that went out and has no clear answer: what it said, and what can be done about it. Nothing in it can be changed. */
import { outlineButton } from "@/components/page-kit/styles";
import type { Said } from "../page/said";
import type { Sent } from "./correction";
import { CorrectionFacts } from "./Requests";

/** Its answer may still come, no clear one came, or none came and it can no longer be sent again as it was. */
export type SentState = "underWay" | "unanswered" | "roleChanged";

export function SentCorrection({ sent, state, said, onNew }: Readonly<{ sent: Sent; state: SentState; said: Said; onNew: () => void }>) {
  const { t } = said;
  const waits = state === "underWay";
  return (
    <div className="space-y-4 sm:col-span-full">
      {/* One paragraph for each, so that the change from one to the other is read out. */}
      <p key={waits ? "waits" : "unanswered"} role={waits ? "status" : "alert"} className="font-bold text-(--show-amber-text)">
        {t(waits ? "AheadSentWaiting" : "AheadSentNoAnswer")}
      </p>
      <CorrectionFacts of={{ ...sent.args, currency: sent.currency, bank: sent.bank }} said={said} />
      {!waits && (
        <>
          <p className="text-muted-foreground">{t(state === "roleChanged" ? "AheadSentRole" : "AheadSentOnce")}</p>
          <div className="space-y-2.5 border-t pt-4">
            <p>{t("AheadSentCheck")}</p>
            <button type="button" onClick={onNew} className={outlineButton}>{t("AheadSentNew")}</button>
          </div>
        </>
      )}
    </div>
  );
}
