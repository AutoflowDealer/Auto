"use client";
import Link from "next/link";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { ChoiceField } from "@/components/tasks/TaskFields";
import type { Id } from "@/convex/_generated/dataModel";
import type { KindId, WhoAnswer } from "./companyTerms";

export type Kind = { id: KindId; name: string };

/** Whose work the company accepts: everyone's, or some kinds from the dealership's own list. */
export function WhoField({ orgId, value, kinds, error, onChange }: Readonly<{
  orgId: Id<"organizations">;
  value: WhoAnswer;
  /** The kinds of work shown now; undefined while they load. */
  kinds: readonly Kind[] | undefined;
  error?: string;
  onChange: (value: WhoAnswer) => void;
}>) {
  const { t } = useLanguage();
  const toggle = (id: KindId) =>
    onChange({ who: "some", kinds: value.kinds.includes(id) ? value.kinds.filter((one) => one !== id) : [...value.kinds, id] });
  return (
    <div className="space-y-3 sm:col-span-full">
      <ChoiceField
        label={t("FinCoWho")}
        value={value.who || null}
        onChange={(who) => onChange({ who, kinds: value.kinds })}
        options={[
          ["everyone", t("FinCoWhoEveryone")],
          ["some", t("FinCoWhoSome")],
        ]}
        error={error}
      />
      {value.who === "some" && !kinds && (
        <p role="status" className="text-muted-foreground">
          {t("FinCoKindsLoading")}
        </p>
      )}
      {value.who === "some" && kinds?.length === 0 && (
        <p>
          {t("FinCoNoKinds")}{" "}
          <Link href={`/${orgId}/settings/lead-sources`} className="font-bold underline underline-offset-4">
            {t("FinCoToKinds")}
          </Link>
        </p>
      )}
      {value.who === "some" && !!kinds?.length && (
        <fieldset className="min-w-0">
          <legend className="sr-only">{t("FinCoWho")}</legend>
          <div className="grid gap-x-4 sm:grid-cols-2">
            {kinds.map(({ id, name }) => (
              <label key={id} className="flex min-h-11 min-w-0 cursor-pointer items-center gap-3">
                <input
                  type="checkbox"
                  checked={value.kinds.includes(id)}
                  onChange={() => toggle(id)}
                  className="size-5 shrink-0 accent-(--show-button) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--show-accent-text)"
                />
                <bdi className="min-w-0">{name}</bdi>
              </label>
            ))}
          </div>
        </fieldset>
      )}
    </div>
  );
}
