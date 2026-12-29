/** Another try for one cost: counting its months, or sending what was counted to the books. */
import { useRef, useState } from "react";
import { useMutation } from "convex/react";
import { counted } from "@/components/dashboard/showroom/wording";
import { mainButton, outlineButton } from "@/components/page-kit/styles";
import { toast } from "@/components/ui/sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getErrorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { Refusal } from "../page/DateField";
import type { Said } from "../page/said";
import { apart, nameOf, whyFailed } from "./prepaidView";
import type { Schedule } from "./usePrepaidReads";

export type Try = "months" | "books";

export function TryAgain({ orgId, row, what, said, main }: Readonly<{
  orgId: Id<"organizations">;
  row: Schedule;
  what: Try;
  said: Said;
  /** The page's one filled button. */
  main?: boolean;
}>) {
  const { t } = said;
  const countAgain = useMutation(api.prepaidExpenses.retryAmortizationFailure);
  const sendAgain = useMutation(api.prepaidExpenses.redriveScheduleEvents);
  const [trying, setTrying] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  // `trying` reaches a second press only once the page is drawn again; this reaches it at once.
  const busy = useRef(false);

  async function send(): Promise<string> {
    if (what === "months") {
      const { monthsPosted } = await countAgain({ orgId, scheduleId: row._id });
      return monthsPosted > 0 ? counted(said, "AheadSaidCounted", monthsPosted) : t("AheadSaidNothing");
    }
    const { scheduled, alreadyInFlight } = await sendAgain({ orgId, scheduleId: row._id });
    // Sent is not entered: the books take it a moment later, or refuse it again.
    if (scheduled > 0) return counted(said, "AheadSent", scheduled);
    return t(alreadyInFlight > 0 ? "AheadInFlight" : "AheadNothingToSend");
  }
  async function press() {
    if (busy.current) return;
    busy.current = true;
    setTrying(true);
    setRefusal(null);
    try {
      toast.success(await send());
    } catch (error) {
      setRefusal(whyFailed(said, getErrorMessage(error)));
    } finally {
      busy.current = false;
      setTrying(false);
    }
  }
  const words = t(what === "months" ? "AheadTry" : "AheadSendAgain");
  return (
    <div className="space-y-2">
      <button
        type="button"
        aria-disabled={trying || undefined}
        aria-label={trying ? undefined : `${words}: ${apart(nameOf(said, row))}`}
        onClick={press}
        className={cn(main ? mainButton : outlineButton, "aria-disabled:opacity-70")}
      >
        {trying ? t("AheadTrying") : words}
      </button>
      <Refusal>{refusal}</Refusal>
    </div>
  );
}
