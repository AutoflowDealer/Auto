import { useMemo, useRef, useState } from "react";
import { useMutation, useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import type { Wording } from "@/components/dashboard/showroom/wording";
import { ChoiceField, NoteField, SelectField, TextField } from "@/components/tasks/TaskFields";
import { WorkDialog } from "@/components/tasks/WorkDialog";
import { toast } from "@/components/ui/sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getLocalizedErrorMessage } from "@/lib/errors";
import { interpolate } from "@/lib/i18n/interpolate";
import { KIND_KEY, type StatementRow, type SupplierStatementData } from "./SupplierOpenAccounts";
import { minorText } from "./supplierMoney";

type Payable = FunctionReturnType<typeof api.sourcingPayables.get>;
type Banks = FunctionReturnType<typeof api.sourcingPayables.listPaymentBankOptions>;
/** The ways the server takes during the pilot (`SUPPLIER_SETTLEMENT_PILOT_METHODS`); a test holds the two together. */
const WAYS = ["CASH", "BANK_TRANSFER"] as const;
type Way = (typeof WAYS)[number];

type Open = Readonly<{ row: StatementRow; taxAllowed: boolean; partPaid: boolean }>;
/** What may be paid now, or the text that says why nothing may. */
type Standing = Open | "SupPayNoAccess" | "SupPayFailed" | "SupPayChecking" | "SupPayGone" | "SupPayDisputed";

/**
 * Only a current and whole answer can be paid on. The statuses refused are those `markPaid` refuses: it takes the rest
 * of a partly paid amount, and DUE_ON_SALE, which is what lifting a dispute leaves behind.
 */
function standingOf(id: string, statement: SupplierStatementData | Error | undefined, payable: Payable | Error | undefined): Standing {
  if (statement instanceof Error || payable instanceof Error) return "SupPayFailed";
  if (statement === undefined || payable === undefined) return "SupPayChecking";
  if (payable === null || payable.status === "PAID" || payable.status === "CANCELLED") return "SupPayGone";
  if (payable.status === "DISPUTED") return "SupPayDisputed";
  if (!statement.payable.complete) return "SupPayFailed";
  const row = statement.payable.rows.find((one) => one.kind === "PAYABLE" && one.id === id);
  if (!row) return "SupPayGone";
  if (row.disputedMinor > 0) return "SupPayDisputed";
  return { row, taxAllowed: payable.vatReclassAllowed === true, partPaid: payable.status === "PARTIALLY_PAID" };
}

/** Why no bank account can be chosen, or null when one can. */
function bankTrouble(banks: Banks | Error | undefined): string | null {
  if (banks === undefined) return "SupPayBankLoading";
  if (banks instanceof Error) return "SupPayBankFailed";
  if (banks.truncated) return "SupPayBankMany";
  return banks.banks.length === 0 ? "SupPayBankNone" : null;
}

/** Blank leaves it to the server, as on the Sourcing screen. Null is a text that is not an amount. */
function taxOf(typed: string, allowed: boolean): number | undefined | null {
  if (!allowed) return 0;
  if (typed.trim() === "") return undefined;
  const amount = Number(typed);
  return Number.isFinite(amount) && amount >= 0 ? amount : null;
}

/**
 * Pays one open amount, whole. The amount sent is the one in view: when the server's has moved by the time the button
 * is pressed, the window shows the new one and sends nothing until it is pressed again.
 */
export function SupplierPayDialog({ said, orgId, supplierId, name, opened, nowMs, mayPay, onClose }: Readonly<{
  said: Wording;
  orgId: Id<"organizations">;
  supplierId: Id<"suppliers">;
  name: string;
  /** The open account as it was when the button was pressed. */
  opened: StatementRow;
  nowMs: number;
  mayPay: boolean;
  onClose: () => void;
}>) {
  const { t, locale } = said;
  const payableId = opened.id as Id<"vehicleSupplierPayables">;
  const markPaid = useMutation(api.sourcingPayables.markPaid);
  const [way, setWay] = useState<Way>("CASH");
  const [bank, setBank] = useState("");
  const [tax, setTax] = useState("");
  const [note, setNote] = useState("");
  const [seenMinor, setSeenMinor] = useState(opened.outstandingMinor);
  const [problem, setProblem] = useState<{ at: "bank" | "tax" | "all"; text: string } | null>(null);
  /** While a payment is on its way the window keeps what was sent, whatever the reads say meanwhile. */
  const [sending, setSending] = useState<Open | null>(null);
  const key = useRef<string | null>(null);

  const queries = useMemo(
    (): RequestForQueries => (mayPay ? {
      statement: { query: api.supplierStatement.outstanding, args: { orgId, supplierId, nowMs } },
      payable: { query: api.sourcingPayables.get, args: { orgId, payableId } },
    } : {}),
    [mayPay, orgId, supplierId, nowMs, payableId],
  );
  const { statement, payable }: { statement?: SupplierStatementData | Error; payable?: Payable | Error } = useQueries(queries);
  const askBanks = mayPay && way === "BANK_TRANSFER";
  const bankQueries = useMemo(
    (): RequestForQueries => (askBanks ? { banks: { query: api.sourcingPayables.listPaymentBankOptions, args: { orgId, payableId } } } : {}),
    [askBanks, orgId, payableId],
  );
  const banks: Banks | Error | undefined = useQueries(bankQueries).banks;

  // A new hour asks for the account again. The form waits for that answer, and what was typed waits here with it.
  const standing = sending ?? (mayPay ? standingOf(opened.id, statement, payable) : "SupPayNoAccess");

  const title = interpolate(t("SupPayTitle"), { name });
  if (typeof standing === "string") {
    return (
      <WorkDialog title={title} onClose={onClose}>
        <p role="status" className="font-bold">{t(standing)}</p>
      </WorkDialog>
    );
  }
  const { row, taxAllowed, partPaid } = standing;
  const shown = minorText(seenMinor, row.currency, locale);
  const trouble = way === "BANK_TRANSFER" ? bankTrouble(banks) : null;
  const choices = banks && !(banks instanceof Error) ? banks.banks : [];

  async function pay(): Promise<boolean> {
    if (typeof standing === "string") return false;
    if (row.outstandingMinor !== seenMinor) {
      setSeenMinor(row.outstandingMinor);
      setProblem({ at: "all", text: interpolate(t("SupPayMoved"), { amount: minorText(row.outstandingMinor, row.currency, locale) }) });
      return false;
    }
    const chosen = choices.find(({ _id }) => _id === bank);
    if (way === "BANK_TRANSFER" && (trouble || !chosen)) {
      // Trouble with the list is already in view.
      setProblem(trouble ? null : { at: "bank", text: t("SupPayBankPick") });
      return false;
    }
    const taxAmount = taxOf(tax, taxAllowed);
    if (taxAmount === null) {
      setProblem({ at: "tax", text: t("SupPayTaxBad") });
      return false;
    }
    setProblem(null);
    setSending(standing);
    // One key for every try at this payment, so that a second press cannot pay twice.
    key.current ??= `mark-paid:${crypto.randomUUID()}`;
    try {
      await markPaid({
        orgId,
        payableId,
        expectedSettlementAmountMinor: seenMinor,
        paymentNotes: note.trim() || undefined,
        paymentMethod: way,
        bankAccountId: way === "BANK_TRANSFER" ? chosen?._id : undefined,
        taxAmount,
        idempotencyKey: key.current,
      });
      toast.success(t("SupPayDone"));
      return true;
    } catch (error) {
      setProblem({ at: "all", text: getLocalizedErrorMessage(error, t) });
      setSending(null);
      return false;
    }
  }

  return (
    <WorkDialog
      title={title}
      about={
        <>
          <p className="text-muted-foreground">{t("SupPayAmount")}</p>
          <p className="text-2xl font-extrabold"><bdi>{shown}</bdi></p>
          <p><bdi>{row.context?.source?.label || t(KIND_KEY[row.kind])}</bdi></p>
          {partPaid && <p>{t("SupPayRest")}</p>}
        </>
      }
      note={t("SupPayWhole")}
      ok={interpolate(t("SupPayDo"), { amount: shown })}
      onSubmit={pay}
      onClose={onClose}
    >
      <ChoiceField wide label={t("SupPayHow")} value={way} onChange={(next) => { setWay(next); setProblem(null); }}
        options={WAYS.map((one) => [one, t(`PaymentMethod_${one}`)] as const)} />
      {trouble && <p role="status" className="font-bold text-(--show-amber-text) sm:col-span-full">{t(trouble)}</p>}
      {way === "BANK_TRANSFER" && !trouble && (
        <SelectField wide label={t("SupPayBank")} value={bank} onChange={setBank} error={problem?.at === "bank" ? problem.text : undefined}
          options={[["", t("SupPayBankPick")], ...choices.map((one) => [one._id, `${one.name} (${one.currency})`] as const)]} />
      )}
      {taxAllowed && (
        <TextField wide optional label={t("SupPayTax")} inputMode="decimal" value={tax} onChange={setTax}
          error={problem?.at === "tax" ? problem.text : undefined} />
      )}
      <NoteField optional label={t("SupPayNote")} value={note} onChange={setNote} />
      {problem?.at === "all" && <p role="alert" className="font-bold text-(--show-accent-text) sm:col-span-full">{problem.text}</p>}
    </WorkDialog>
  );
}
