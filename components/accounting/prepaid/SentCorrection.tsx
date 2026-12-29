/** A correction that went out and had no clear answer: what it said, and what can be done about it. Nothing in it can be changed. */
import { outlineButton } from "@/components/page-kit/styles";
import type { Said } from "../page/said";
import type { Sent } from "./correction";
import { CorrectionFacts } from "./Requests";

export function SentCorrection({ sent, said, onNew }: Readonly<{ sent: Sent; said: Said; onNew: () => void }>) {
  const { t } = said;
  return (
    <div className="space-y-4 sm:col-span-full">
      <p role="alert" className="font-bold text-(--show-amber-text)">{t("AheadSentNoAnswer")}</p>
      <CorrectionFacts of={{ ...sent.args, currency: sent.currency, bank: sent.bank }} said={said} />
      <p className="text-muted-foreground">{t("AheadSentOnce")}</p>
      <div className="space-y-2.5 border-t pt-4">
        <p>{t("AheadSentCheck")}</p>
        <button type="button" onClick={onNew} className={outlineButton}>{t("AheadSentNew")}</button>
      </div>
    </div>
  );
}
