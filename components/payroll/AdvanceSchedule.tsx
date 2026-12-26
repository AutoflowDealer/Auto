import { useRef, useState } from "react";
import { useMutation } from "convex/react";
import { CalendarPlus, Plus, Trash2 } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/sonner";
import { parseTypedMajorAmount } from "@/lib/moneyDisplay";
import { isConvexError } from "@/lib/errors";
import { Confirm, Modal, Money } from "./PayrollUI";
import { dayLabel, dayText, repeatDates, todayText } from "./planDates";
import type { Advance, Payroll } from "./usePayroll";

type Draft = { key: number; day: string; amount: string };
type Props = { p: Payroll; advance: Advance; close: () => void };
const field = "grid min-w-0 gap-1.5 text-sm font-medium";
const dateStyle =
  "w-full min-w-0 max-w-full bg-background dark:[color-scheme:dark]";

export function AdvanceSchedule({ p, advance, close }: Props) {
  const { t } = p;
  const save = useMutation(api.payroll.setAdvancePlan);
  // Keep the original revision with the fields the dealer actually opened.
  const [original] = useState(advance);
  const saved = original.installments ?? [];
  const [rows, setRows] = useState<Draft[]>(() =>
    saved.map((i, key) => ({
      key,
      day: dayText(i.date),
      amount: String(i.amount),
    })),
  );
  const serial = useRef(rows.length);
  const [first, setFirst] = useState(todayText);
  const [months, setMonths] = useState("3");
  const [amount, setAmount] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const stale =
    original.planRevision !== advance.planRevision ||
    original.recoveredMinor !== advance.recoveredMinor ||
    original.status !== advance.status;
  const editable = advance.eligibleEmployee && advance.status === "OUTSTANDING";
  const dates = repeatDates(first, Number(months));
  const min = dayText(original.date);
  const conflict =
    new Set(rows.map((r) => r.day.slice(0, 7))).size !== rows.length;
  const invalidAmount = rows.find(
    (r) => r.amount && parseTypedMajorAmount(r.amount, original.currency) === null,
  );
  const invalid = rows.some(
    (r) =>
      !r.day ||
      dayText(Date.parse(r.day)) !== r.day ||
      r.day < min ||
      !(Number(r.amount) > 0) ||
      !Number.isFinite(Number(r.amount)),
  );
  const changed =
    JSON.stringify(rows.map((r) => [r.day, Number(r.amount)])) !==
    JSON.stringify(saved.map((i) => [dayText(i.date), i.amount]));
  const blocked =
    busy ||
    stale ||
    conflict ||
    !!invalidAmount ||
    invalid ||
    !changed ||
    (!editable && rows.length > 0);
  function append(days: string[], value: string) {
    const additions = days.map((day) => ({
      day,
      amount: value,
      key: serial.current++,
    }));
    setError("");
    setRows([...rows, ...additions]);
  }
  function update(
    index: number,
    patch: Partial<Pick<Draft, "day" | "amount">>,
  ) {
    setError("");
    setRows(rows.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  }
  const reviewed = rows.map((row) => ({
    date: Date.parse(row.day),
    amount: Number(row.amount),
  }));
  async function submit(installments: { date: number; amount: number }[]) {
    if (blocked || !p.activeOrgId || p.activeOrgId !== original.orgId) return;
    setBusy(true);
    try {
      await save({
        orgId: p.activeOrgId,
        advanceId: original._id,
        expectedRevision: original.planRevision ?? 0,
        expectedRecoveredMinor: original.recoveredMinor,
        installments,
      });
      toast.success(t("Saved"));
      close();
    } catch (err) {
      setError(t(isConvexError(err) ? "PayInvalidPlan" : "PayError"));
    } finally {
      setBusy(false);
    }
  }
  const cash = (value: number | string) => (
    <Money p={p} value={value} currency={original.currency} />
  );
  const warning = stale
    ? t("PayChanged")
    : conflict
      ? t("PayDuplicate")
      : invalidAmount
        ? t("PayExactAmount")
        : error;
  return (
    <Modal
      title={t("PayPlan")}
      description={
        <>
          {original.userName} · <bdi>{original._id.slice(-6)}</bdi>
        </>
      }
      close={() => {
        if (!busy) close();
      }}
      wide
    >
      <div className="flex flex-wrap justify-between gap-4 rounded-xl bg-muted/65 p-4 text-sm">
        <div>
          <p className="text-muted-foreground">{t("PayIssueDay")}</p>
          <strong>{dayLabel(original.date, p.locale)}</strong>
        </div>
        <div>
          <p className="text-muted-foreground">{t("PayAmount")}</p>
          <strong>{cash(original.amount)}</strong>
        </div>
        <div>
          <p className="text-muted-foreground">{t("PayBalance")}</p>
          <strong>{cash(original.outstanding)}</strong>
        </div>
      </div>
      <div className="space-y-1 text-sm">
        <p>{t("PayPlanHelp")}</p>
        <p className="text-muted-foreground">
          {t("PayMonthSkip")} {t("PayAllDates")}
        </p>
      </div>
      {editable ? (
        <fieldset
          disabled={busy || stale}
          className="grid min-w-0 grid-cols-2 items-end gap-3 rounded-xl border p-3 sm:grid-cols-[1.1fr_.8fr_.55fr_auto]"
        >
          <label className={field + " col-span-2 sm:col-span-1"}>
            {t("PayStart")}
            <Input
              type="date"
              dir="ltr"
              className={dateStyle}
              min={min}
              value={first}
              onChange={(e) => setFirst(e.target.value)}
            />
          </label>
          <label className={field}>
            {t("PayMonthly")} · {original.currency}
            <Input
              inputMode="decimal"
              dir="ltr"
              type="number"
              min="0"
              step="any"
              placeholder="0"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </label>
          <label className={field}>
            {t("PayMonths")}
            <Input
              dir="ltr"
              type="number"
              min="1"
              max="120"
              step="1"
              value={months}
              onChange={(e) => setMonths(e.target.value)}
            />
          </label>
          <Button
            variant="secondary"
            className="col-span-2 sm:col-span-1"
            disabled={
              !dates.length ||
              first < min ||
              !(Number(amount) > 0) ||
              rows.length + dates.length > 120
            }
            onClick={() => append(dates, amount)}
          >
            <CalendarPlus />
            {t("PayFill")}
          </Button>
        </fieldset>
      ) : (
        <p role="alert">{t("PayInactiveHint")}</p>
      )}
      <div className="space-y-3">
        {rows.map((row, index) => (
          <div
            key={row.key}
            className="grid grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_auto] items-end gap-2 max-[400px]:grid-cols-[minmax(0,1fr)_auto] max-[400px]:[&>label:first-child]:col-span-2 max-[400px]:border-b max-[400px]:pb-3"
          >
            <label className={field}>
              {t("PayScheduledDay")} {index + 1}
              <Input
                type="date"
                dir="ltr"
                className={dateStyle}
                min={min}
                value={row.day}
                disabled={busy || stale || !editable}
                onChange={(e) => update(index, { day: e.target.value })}
              />
            </label>
            <label className={field}>
              {t("PayDueLabel")} {index + 1}
              <Input
                type="number"
                inputMode="decimal"
                dir="ltr"
                min="0"
                step="any"
                aria-invalid={row === invalidAmount}
                value={row.amount}
                disabled={busy || stale || !editable}
                onChange={(e) => update(index, { amount: e.target.value })}
              />
            </label>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("PaySkip") + " " + (index + 1)}
              disabled={busy || stale}
              onClick={() => {
                setError("");
                setRows(rows.filter((r) => r.key !== row.key));
              }}
            >
              <Trash2 />
            </Button>
          </div>
        ))}
        {!rows.length && (
          <p className="rounded-xl border border-dashed p-4 text-center text-sm text-muted-foreground">
            {t("PayNoPlan")}
          </p>
        )}
        <div className="flex flex-wrap justify-between gap-2">
          {editable && (
            <Button
              variant="outline"
              disabled={busy || stale || rows.length >= 120}
              onClick={() => append([""], "")}
            >
              <Plus />
              {t("PayOne")}
            </Button>
          )}
          {rows.length > 0 && (
            <Button
              variant="ghost"
              className="text-destructive"
              disabled={busy || stale}
              onClick={() => {
                setError("");
                setRows([]);
              }}
            >
              {t("PayClear")}
            </Button>
          )}
        </div>
      </div>
      {warning && (
        <p role="alert" className="text-sm text-destructive">
          {warning}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2 border-t pt-4">
        <Button variant="outline" disabled={busy} onClick={close}>
          {t("Cancel")}
        </Button>
        <Confirm
          disabled={blocked}
          action={t("PaySave")}
          onConfirm={() => submit(reviewed)}
        >
          <strong>
            {original.userName} · {dayLabel(original.date, p.locale)} ·{" "}
            <bdi>{original._id.slice(-6)}</bdi>
          </strong>
          <p>
            {t("PayBalance")} · {cash(original.outstanding)}
          </p>
          {reviewed.length ? (
            reviewed.map((r) => (
              <p key={r.date} className="flex justify-between gap-2">
                <span>{dayLabel(r.date, p.locale)}</span>
                {cash(r.amount)}
              </p>
            ))
          ) : (
            <p>{t("PayPlanRemove")}</p>
          )}
          <p>{t("PayMonthSkip")}</p>
        </Confirm>
      </div>
    </Modal>
  );
}
