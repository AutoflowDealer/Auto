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
      <label className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70">
        {t("CustomerStatusReqs")}
      </label>
      {options === undefined ? (
        <p className="text-sm text-muted-foreground" aria-busy="true">
          {t("CustomerStatusesLoading" as any)}
        </p>
      ) : !options?.length ? (
        <p className="text-sm text-muted-foreground">
          {t("NoCustomerStatusesConfigured" as any) ?? "No customer statuses configured yet — set them up in Finance Settings."}
        </p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-4">
          {options.map((option) => (
            <div key={option._id} className="flex items-center gap-2 rounded-md border p-4">
              <Checkbox
                id={`status-${option._id}`}
                checked={selected.includes(option._id)}
                onCheckedChange={() => onToggle(option._id)}
              />
              <label
                htmlFor={`status-${option._id}`}
                className="font-normal text-sm cursor-pointer select-none leading-none"
              >
                {translateCustomerStatusLabel(option.label, locale)}
              </label>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
