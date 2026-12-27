"use client";

import { Checkbox } from "@/components/ui/checkbox";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { translateCustomerStatusLabel } from "@/lib/i18n/defaultLabels";
import type { Id } from "@/convex/_generated/dataModel";

/** The customer statuses a financed quote is checked against. */
export function CustomerStatusChecklist({
  options,
  selected,
  onToggle,
}: {
  /** Undefined while loading: "none configured" is only true once the list has loaded empty (SCRUM-628 F-12). */
  options: ReadonlyArray<{ _id: Id<"orgCustomerStatuses">; label: string }> | undefined;
  selected: string[];
  onToggle: (statusId: string) => void;
}) {
  const { t, locale } = useLanguage();

  return (
    <div className="space-y-3">
      <p className="font-bold">{t("CustomerStatusReqs")}</p>
      {options === undefined ? (
        <p className="text-sm text-muted-foreground" aria-busy="true">
          {t("CustomerStatusesLoading" as any)}
        </p>
      ) : !options?.length ? (
        <p className="text-sm text-muted-foreground">
          {t("NoCustomerStatusesConfigured" as any) ?? "No customer statuses configured yet — set them up in Finance Settings."}
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-3 @min-[480px]:grid-cols-2 @min-[640px]:grid-cols-3">
          {options.map((option) => (
            <label
              key={option._id}
              htmlFor={`status-${option._id}`}
              className="flex min-h-11 cursor-pointer select-none items-center gap-3 rounded-[12px] border px-4 py-3"
            >
              <Checkbox
                id={`status-${option._id}`}
                checked={selected.includes(option._id)}
                onCheckedChange={() => onToggle(option._id)}
              />
              {translateCustomerStatusLabel(option.label, locale)}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
