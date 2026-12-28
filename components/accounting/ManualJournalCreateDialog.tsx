"use client";

import { useMemo, useState } from "react";
import { useForm, useFieldArray } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { LoadBoundary } from "@/components/page-kit/LoadBoundary";
import { mainButton, outlineButton } from "@/components/page-kit/styles";
import { toast } from "@/components/ui/sonner";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { dateInputToUtcMs } from "@/lib/dateInput";
import { cn } from "@/lib/utils";
import { BooksWindow, useSameKey, useSend } from "./journal/BooksWindow";
import { field as fieldLook, figures, quietAction, Refusal } from "./journal/bits";
import { localizedAccountName } from "./journalEntryDisplay";
import { createManualJournalSchema, type ManualJournalFormValues } from "./manualJournal.schema";
import { formatMinorExact, parseAmountToMinor, sumMinor, type AmountParse } from "./manualJournalAmount";
import { displayedJournalCurrency, journalCurrencyErrorKey, resolveJournalCurrency } from "./manualJournalCurrency";
import { CurrencyDriftNotice, useEnteredCurrency } from "./manualJournalCurrencyDrift";
import { BANK_CONTROL_KEY, ManualJournalLine } from "./ManualJournalLine";
import { ManualJournalTotals } from "./ManualJournalTotals";
import { useManualJournalLookups } from "./useManualJournalLookups";

const label = "block text-base font-bold leading-normal";
const problem = "text-[0.9375rem] font-bold text-(--show-accent-text)";

function emptyLine() {
  return { id: crypto.randomUUID(), accountId: "", side: "DEBIT" as const, amount: "", bankAccountId: undefined as string | undefined };
}

/** The window that writes a manual entry. Render it only while it is open: what is typed lives and ends with it. */
export function ManualJournalCreateDialog({ orgId, onClose }: Readonly<{ orgId: Id<"organizations">; onClose: () => void }>) {
  const { t } = useLanguage();
  const sending = useSend();
  const typed = useTypedEntry();
  return (
    <BooksWindow wide title={t("ManWrite")} note={t("ManWriteNote")} busy={sending.busy} onClose={onClose}>
      <LoadBoundary failed={t("ManWriteUnread")}>
        <EntryForm orgId={orgId} sending={sending} typed={typed} onClose={onClose} />
      </LoadBoundary>
    </BooksWindow>
  );
}

/**
 * What the person has typed, the currency it was typed in and the key it is sent with. The window holds them, over the
 * reads of the accounts and the banks: when one of those fails, the form goes until it is read again, and these stay.
 */
function useTypedEntry() {
  const { t } = useLanguage();
  const schema = useMemo(
    () =>
      createManualJournalSchema({
        accountRequired: t("ManualJournalAccountRequired"),
        amountPositive: t("ManualJournalAmountPositive"),
        memoRequired: t("ManualJournalMemoRequired"),
        dateRequired: t("ManualJournalDateRequired"),
        minLines: t("ManWriteTwoLines"),
      }),
    [t]
  );
  const form = useForm<ManualJournalFormValues, unknown, ManualJournalFormValues>({
    resolver: zodResolver(schema) as never,
    // No pre-filled accounting date (D8): the user chooses the date the entry belongs to.
    defaultValues: { memo: "", accountingDate: "", lines: [emptyLine(), emptyLine()] },
  });
  const [currency, keepCurrency] = useState<string | null>(null);
  return { form, sameKey: useSameKey(), currency, keepCurrency };
}

/**
 * The form of a manual entry (SCRUM-1057 D8). It builds a request and calls createManualJournal; it decides no money rule.
 *  - the memo is the reason (trimmed, required); the accounting date has no default and no cap at today;
 *  - every active account is listed; an account that is not for manual posting gets a warning, never a refusal;
 *  - a line on the bank control account names a bank (any active bank, whatever its currency);
 *  - the journal currency is the one the server resolves (accounts' currencyRestriction, bank currency, else the
 *    organization currency): amounts are scaled with that currency's minor-unit scale, and a mix the server would
 *    refuse is refused here first (manualJournalCurrency.ts, pinned to the server by a parity test).
 * Arrow-key and typeahead behaviour of the pickers is the shared SearchableSelect combobox (WAI-ARIA combobox + listbox).
 */
function EntryForm({ orgId, sending, typed, onClose }: Readonly<{
  orgId: Id<"organizations">;
  sending: ReturnType<typeof useSend>;
  typed: ReturnType<typeof useTypedEntry>;
  onClose: () => void;
}>) {
  const { t, locale } = useLanguage();
  const lookups = useManualJournalLookups(orgId);
  const createDraft = useMutation(api.financialAudit.createManualJournal);
  const { form, sameKey } = typed;
  const { busy, refusal, setRefusal, send } = sending;

  const accountsById = new Map(lookups.accounts.map((a) => [a._id as string, a]));
  const banksById = new Map(lookups.banks.map((b) => [b._id as string, b]));
  const choices = {
    ...lookups,
    accountsById,
    accountOptions: lookups.activeAccounts.map((a) => ({
      value: a._id as string,
      label: localizedAccountName(a, locale),
      subLabel: a.allowManualPosting ? a.code : `${a.code} · ${t("ManualJournalSystemPostedTag")}`,
    })),
    // Any active bank: its currency may be the journal's currency (the server resolves it, see manualJournalCurrency.ts).
    bankOptions: lookups.banks
      .filter((b) => b.isActive)
      .map((b) => ({ value: b._id as string, label: b.name, subLabel: [b.bankName, b.currency].filter(Boolean).join(" · ") })),
  };

  const { fields, append, remove } = useFieldArray({ control: form.control, name: "lines" });
  const watchLines = form.watch("lines") ?? [];

  // The journal currency exactly as the server resolves it; a bank counts only on a bank-control line.
  const resolution = resolveJournalCurrency({
    lines: watchLines.map((l) => ({
      accountId: l?.accountId ?? "",
      bankAccountId: accountsById.get(l?.accountId ?? "")?.systemKey === BANK_CONTROL_KEY ? l?.bankAccountId : undefined,
    })),
    accountsById,
    banksById,
    // The organization's real currency or null: never a guess (useCurrency would assume JOD for a role without view:settings).
    orgCurrency: lookups.orgCurrency,
  });
  // The amounts keep the currency they were entered in (manualJournalCurrencyDrift.tsx).
  const journalCurrency = displayedJournalCurrency(resolution);
  const drift = useEnteredCurrency({ lines: watchLines, displayed: journalCurrency, kept: typed.currency, onKept: typed.keepCurrency });
  const scale = resolution.ok ? resolution.scale : 0;
  const errorKey = journalCurrencyErrorKey(resolution, lookups.orgCurrencyLoading || lookups.permissionsLoading);

  // Every amount is parsed from its typed text by exact string arithmetic (manualJournalAmount.ts): no floating point
  // touches the money path, and the totals and the balance check use the same integer minor units that are sent.
  const parsedLines: Array<{ side: "DEBIT" | "CREDIT"; parse: AmountParse | null }> = watchLines.map((l) => ({
    side: l?.side === "CREDIT" ? "CREDIT" : "DEBIT",
    parse: resolution.ok ? parseAmountToMinor(String(l?.amount ?? ""), scale) : null,
  }));
  const minorOf = (parse: AmountParse | null) => (parse?.ok ? parse.minor : 0);
  const totalOf = (side: "DEBIT" | "CREDIT") => sumMinor(parsedLines.filter((p) => p.side === side).map((p) => minorOf(p.parse)));
  const debitTotal = totalOf("DEBIT");
  const creditTotal = totalOf("CREDIT");
  const amountMessage = (parse: AmountParse | null): string | null => {
    if (!parse || parse.ok || parse.reason === "EMPTY") return null;
    if (parse.reason === "PRECISION") return t("ManualJournalAmountPrecision");
    if (parse.reason === "TOO_LARGE") return t("ManualJournalAmountTooLarge");
    if (parse.reason === "NOT_POSITIVE") return t("ManualJournalAmountPositive");
    return t("ManualJournalAmountInvalid");
  };
  const allAmountsValid = parsedLines.every((p) => p.parse?.ok === true);
  const balanced =
    resolution.ok && allAmountsValid && debitTotal.ok && creditTotal.ok && debitTotal.minor > 0 && debitTotal.minor === creditTotal.minor;
  const shownTotal = (total: { ok: true; minor: number } | { ok: false }) =>
    total.ok && resolution.ok ? formatMinorExact(total.minor, scale, resolution.currency, figures(locale)) : "-";

  // The accounts and the banks are read again after a failed read, and they do not answer together. Until the chosen ones
  // are here, a line on the bank control account cannot be told from another, and its bank would be left out.
  const choicesRead = watchLines.every((l) => {
    if (!l?.accountId) return true; // not chosen yet: the form asks for it
    const account = accountsById.get(l.accountId);
    if (account?.systemKey !== BANK_CONTROL_KEY) return account !== undefined;
    return l.bankAccountId ? banksById.has(l.bankAccountId) : !lookups.banksLoading;
  });

  function onSubmit(values: ManualJournalFormValues) {
    if (!resolution.ok || !choicesRead) return;
    // Never send amounts scaled in a currency other than the one they were entered in.
    if (drift.drifted) return;
    if (!balanced) return setRefusal(t("ManWriteUneven"));
    // A bank-control line must name its bank; ask for it here so the user is not refused after submitting.
    let missingBank = false;
    values.lines.forEach((l, i) => {
      if (accountsById.get(l.accountId)?.systemKey === BANK_CONTROL_KEY && !l.bankAccountId) {
        missingBank = true;
        form.setError(`lines.${i}.bankAccountId`, { type: "required", message: t("ManualJournalBankRequired") });
      }
    });
    if (missingBank) return;
    void send(
      () =>
        createDraft({
          orgId,
          memo: values.memo,
          accountingDate: dateInputToUtcMs(values.accountingDate),
          lines: values.lines.map((l) => {
            const isBank = accountsById.get(l.accountId)?.systemKey === BANK_CONTROL_KEY;
            return {
              accountId: l.accountId as Id<"chartOfAccounts">,
              ...(isBank && l.bankAccountId ? { bankAccountId: l.bankAccountId as Id<"bankAccounts"> } : {}),
              debitMinor: l.side === "DEBIT" ? minorOf(parseAmountToMinor(String(l.amount), scale)) : 0,
              creditMinor: l.side === "CREDIT" ? minorOf(parseAmountToMinor(String(l.amount), scale)) : 0,
            };
          }),
          // The currency the amounts above were scaled with: the server refuses the create if it resolves another one.
          expectedCurrency: resolution.currency,
          idempotencyKey: sameKey(JSON.stringify([values, resolution.currency])),
        }),
      () => {
        toast.success(t("ManWritten"));
        onClose();
      },
    );
  }

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-6">
        <div className="grid gap-5 @min-[640px]:grid-cols-[minmax(0,1fr)_16rem]">
          <FormField
            control={form.control}
            name="memo"
            render={({ field }) => (
              <FormItem className="min-w-0 space-y-1.5">
                <FormLabel className={label}>{t("ManWriteWhat")}</FormLabel>
                <FormControl>
                  <textarea
                    data-testid="manual-journal-memo"
                    rows={2}
                    dir={field.value ? "auto" : undefined}
                    className={cn(fieldLook, "[field-sizing:content] min-h-[4.5rem]")}
                    {...field}
                  />
                </FormControl>
                <FormMessage className={problem} />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="accountingDate"
            render={({ field }) => (
              <FormItem className="min-w-0 space-y-1.5">
                <FormLabel className={label}>{t("ManWriteWhen")}</FormLabel>
                <FormControl>
                  <input data-testid="manual-journal-accounting-date" type="date" dir="ltr" className={fieldLook} {...field} />
                </FormControl>
                <p className="text-[0.9375rem] text-muted-foreground">{t("ManualJournalDateHint")}</p>
                <FormMessage className={problem} />
              </FormItem>
            )}
          />
        </div>

        <fieldset className="min-w-0 space-y-3">
          <legend className="mb-2 text-[1.1875rem] font-extrabold">{t("ManWriteLines")}</legend>
          {fields.map((field, index) => (
            <ManualJournalLine
              key={field.id}
              form={form}
              index={index}
              choices={choices}
              amountMessage={amountMessage(parsedLines[index]?.parse ?? null)}
              locked={drift.drifted}
              onRemove={fields.length > 2 ? () => remove(index) : undefined}
            />
          ))}
          <button
            type="button"
            data-testid="add-line-btn"
            disabled={drift.drifted}
            onClick={() => append(emptyLine())}
            className={cn(outlineButton, "disabled:opacity-50")}
          >
            {t("ManWriteAnotherLine")}
          </button>
        </fieldset>

        <ManualJournalTotals
          currency={journalCurrency}
          debits={shownTotal(debitTotal)}
          credits={shownTotal(creditTotal)}
          balanced={balanced}
          totalTooLarge={!debitTotal.ok || !creditTotal.ok}
          currencyError={errorKey ? t(errorKey) : null}
        />

        <CurrencyDriftNotice
          drift={drift}
          displayed={journalCurrency}
          onClear={() => form.setValue("lines", watchLines.map((l) => ({ ...l, amount: "" })))}
          t={t}
        />

        <Refusal>{refusal}</Refusal>
        <button
          type="submit"
          data-testid="submit-manual-journal-btn"
          disabled={busy || !choicesRead || !balanced || !resolution.ok || drift.drifted}
          className={cn(mainButton, "disabled:opacity-50")}
        >
          {t("ManWriteSend")}
        </button>
        <button type="button" disabled={busy} onClick={onClose} className={cn(quietAction, "ms-4 disabled:opacity-50")}>
          {t("ManBack")}
        </button>
      </form>
    </Form>
  );
}
