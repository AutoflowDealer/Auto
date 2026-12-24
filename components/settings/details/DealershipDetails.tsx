"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation } from "convex/react";
import { PageHead } from "@/components/page-kit/PageFrame";
import { mainButton, skeletonBar } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { CURRENCY_LOCKED, inOurWords } from "@/components/settings/serverSentences";
import { SettingsDialog, type SaveAnswer } from "@/components/settings/SettingsDialog";
import { inText, useRefusalWords } from "@/components/settings/settingsChange";
import { toast } from "@/components/ui/sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useOrgSettings } from "@/hooks/useOrgSettings";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { NameFields, PlaceFields, SellingFields } from "./DetailsFields";
import {
  changedFields, knowing, readChanges, shownForm, storedForm, withEdit,
  type Changes, type Edits, type Field, type Problem, type Settings,
} from "./detailsForm";
import { LogoField } from "./LogoField";
import { CURRENCIES } from "./places";

type OrgId = Id<"organizations">;

/** One page and one save. There is no form before the stored details arrive, so none can be overwritten by blanks. */
export function DealershipDetails({ orgId }: Readonly<{ orgId: OrgId }>) {
  const { t } = useLanguage();
  const settings = useOrgSettings();
  return (
    <>
      <PageHead title={t("SetDetTitle")} note={t("SetDetNote")} />
      {settings === undefined ? <FormBones /> : <DetailsForm orgId={orgId} settings={settings} />}
    </>
  );
}

function DetailsForm({ orgId, settings }: Readonly<{ orgId: OrgId; settings: Settings }>) {
  const { t } = useLanguage();
  const upsert = useMutation(api.orgSettings.upsert);
  const refusalWords = useRefusalWords();
  const [edits, setEdits] = useState<Edits>({});
  const [problems, setProblems] = useState<Partial<Record<Field, Problem>>>({});
  const [refused, setRefused] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [asked, setAsked] = useState<Changes | null>(null);
  const [failedTries, setFailedTries] = useState(0);
  const page = useRef<HTMLFormElement>(null);
  const stored = storedForm(settings);
  const form = shownForm(stored, edits);
  const isChanged = changedFields(stored, edits).length > 0;
  const hasProblems = Object.keys(problems).length > 0;

  // The keyboard goes to the first field that needs another answer, once its message is there.
  useEffect(() => {
    if (failedTries) page.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
  }, [failedTries]);

  function set(field: Field, text: string) {
    setEdits((now) => withEdit(now, field, text, stored));
    setProblems(({ [field]: _answered, ...others }) => others);
  }
  function problemWith(field: Field): string | undefined {
    const key = problems[field];
    if (key !== "SetDetMoved") return key && t(key);
    return interpolate(t(key), { value: inText(stored[field] || t("SetDetEmpty")) });
  }
  async function send(changes: Changes) {
    await upsert({ orgId, ...changes });
    setEdits({});
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (isSaving) return;
    setRefused(null);
    const read = readChanges(stored, edits);
    setProblems(read.problems);
    if (Object.keys(read.problems).length > 0) {
      setEdits((now) => knowing(now, stored));
      setFailedTries((count) => count + 1);
      return;
    }
    if (Object.keys(read.changes).length === 0) return;
    if (read.changes.currency !== undefined) {
      setAsked(read.changes);
      return;
    }
    setIsSaving(true);
    try {
      await send(read.changes);
      toast.success(t("SetDetSaved"));
    } catch (error) {
      setRefused(refusalWords(error));
    } finally {
      setIsSaving(false);
    }
  }
  const group = { stored, form, set, problemWith };
  return (
    <>
      <form ref={page} noValidate onSubmit={save}>
        <fieldset disabled={isSaving} className="min-w-0 space-y-9">
          <NameFields {...group} logo={<LogoField orgId={orgId} hasLogo={Boolean(settings?.logoStorageId)} />} />
          <PlaceFields {...group} />
          <SellingFields {...group} />
        </fieldset>
        <p className="mt-8 text-muted-foreground">{t("SetDetWhatsApp")}</p>
        {refused && (
          <p role="alert" className="mt-5 font-bold text-(--show-accent-text)">
            {refused}
          </p>
        )}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-x-5 gap-y-3 border-t pt-5">
          <p role="status" className={cn("font-semibold", !isChanged && "text-muted-foreground")}>
            {t(hasProblems ? "SetDetFix" : isChanged ? "SetDetDirty" : "SetDetSame")}
          </p>
          <button type="submit" disabled={isSaving} className={cn(mainButton, "min-w-32 disabled:opacity-70 max-sm:w-full")}>
            {t(isSaving ? "WorkSaving" : "SetDetSave")}
          </button>
        </div>
      </form>
      {asked && <CurrencyDialog from={stored.currency} changes={asked} onSend={send} onClose={() => setAsked(null)} />}
    </>
  );
}

/** The currency cannot be changed back once amounts are recorded, so it asks before the save goes out. */
function CurrencyDialog({ from, changes, onSend, onClose }: Readonly<{
  from: string;
  changes: Changes;
  onSend: (changes: Changes) => Promise<void>;
  onClose: () => void;
}>) {
  const { t } = useLanguage();
  // The page moves on to the new currency before the dialog closes.
  const [opened] = useState(from);
  const nameOf = (code: string | undefined) => {
    const offered = CURRENCIES.find((one) => one === code);
    return offered ? t(`SetDetCurrency_${offered}`) : (code ?? "");
  };
  const hasMore = Object.keys(changes).some((key) => key !== "currency" && key !== "currencySymbol");
  async function save(): Promise<SaveAnswer> {
    try {
      await onSend(changes);
    } catch (error) {
      throw inOurWords(error, { [CURRENCY_LOCKED]: t("SetDetCurrencyLocked") });
    }
    return t("SetDetSaved");
  }
  return (
    <SettingsDialog
      title={t("SetDetCurrencyTitle")}
      name={interpolate(t("SetDetCurrencyFromTo"), { from: nameOf(opened), to: nameOf(changes.currency) })}
      note={hasMore ? `${t("SetDetCurrencyAsk")} ${t("SetDetCurrencyAlso")}` : t("SetDetCurrencyAsk")}
      ok={t("SetDetCurrencyOk")}
      onSave={save}
      onClose={onClose}
    />
  );
}

function FormBones() {
  const { t } = useLanguage();
  return (
    <div>
      <p role="status" className="sr-only">
        {t("SetDetLoading")}
      </p>
      <div aria-hidden className="grid gap-x-5 gap-y-6 sm:grid-cols-2">
        {[0, 1, 2, 3, 4, 5].map((field) => (
          <div key={field} className="space-y-2.5">
            <div className={cn(skeletonBar, "h-4 w-2/5")} />
            <div className={cn(skeletonBar, "h-11 w-full rounded-xl")} />
          </div>
        ))}
      </div>
    </div>
  );
}
