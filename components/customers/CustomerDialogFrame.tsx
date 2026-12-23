import type { ReactNode } from "react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { DialogContent } from "@/components/ui/dialog";
import { useReturnFocus } from "@/components/page-kit/useReturnFocus";

/** Around the customer's details. Opened from a task, the whole dialog scrolls as one and closing it returns the keyboard. */
export function CustomerDialogFrame({ fromTask, children }: Readonly<{ fromTask: boolean; children: ReactNode }>) {
  const { t } = useLanguage();
  const returnFocus = useReturnFocus();
  if (!fromTask) return <DialogContent className="max-w-4xl max-h-[90vh] flex flex-col p-0">{children}</DialogContent>;
  return (
    <DialogContent
      {...returnFocus}
      tall
      closeLabel={t("Close")}
      className="flex max-w-3xl flex-col gap-0 rounded-2xl bg-card p-0 [overflow-wrap:anywhere] sm:rounded-2xl [&_[role=tab]]:px-3"
    >
      {children}
    </DialogContent>
  );
}
