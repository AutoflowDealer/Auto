/** Another try for one cost: counting its months, or sending what was counted to the books. */
import { createContext, useContext, useMemo, useRef, useState, type ReactNode } from "react";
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

type Tries = Readonly<{
  running: ReadonlySet<string>;
  /** Whether it may start: false while the same one has no answer yet. */
  start: (key: string) => boolean;
  end: (key: string) => void;
  /** Why the last try was refused. Kept here, because closing a row takes its button away. The next try clears it. */
  refusals: Readonly<Record<string, string | null>>;
  refuse: (key: string, why: string | null) => void;
}>;
const TriesContext = createContext<Tries | null>(null);

/** The same cost has a button at the top and one in its row. Around both, so that one try of a kind runs at a time. */
export function OneTryEach({ children }: Readonly<{ children: ReactNode }>) {
  const [running, setRunning] = useState<ReadonlySet<string>>(new Set());
  const [refusals, setRefusals] = useState<Tries["refusals"]>({});
  // `running` reaches a second press only once the page is drawn again; this reaches it at once.
  const busy = useRef(new Set<string>());
  const tries = useMemo((): Tries => ({
    running,
    start(key) {
      if (busy.current.has(key)) return false;
      busy.current.add(key);
      setRunning(new Set(busy.current));
      return true;
    },
    end(key) {
      busy.current.delete(key);
      setRunning(new Set(busy.current));
    },
    refusals,
    refuse: (key, why) => setRefusals((all) => ({ ...all, [key]: why })),
  }), [running, refusals]);
  return <TriesContext value={tries}>{children}</TriesContext>;
}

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
  const tries = useContext(TriesContext);
  if (!tries) throw new Error("TryAgain needs OneTryEach around it");
  const { running, start, end, refusals, refuse } = tries;
  const key = `${row._id}:${what}`;
  const trying = running.has(key);
  const why = refusals[key];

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
    if (!start(key)) return;
    refuse(key, null);
    try {
      toast.success(await send());
    } catch (error) {
      refuse(key, getErrorMessage(error));
    } finally {
      end(key);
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
      <Refusal>{why && whyFailed(said, why)}</Refusal>
    </div>
  );
}
