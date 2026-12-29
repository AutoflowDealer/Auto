/**
 * The two buttons under a window that is a form. Confirming submits the form and nothing else. In the old window for
 * adding an item, the button called the handler itself as well, so one press sent the command twice (SCRUM-1207).
 * The form needs `noValidate`: its own messages are in the person's language, the browser's may not be.
 */
import { Loader2 } from "lucide-react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { Button } from "@/components/ui/button";
import { DialogFooter } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

export function WindowActions({ confirm, onCancel, submitting, className }: Readonly<{
  confirm: string;
  onCancel: () => void;
  submitting: boolean;
  className?: string;
}>) {
  const { t } = useLanguage();
  return (
    <DialogFooter>
      {/* Not while it is being sent: it cannot be called back, and closing would hide how it ended (SCRUM-571 S1). */}
      <Button type="button" variant="outline" onClick={onCancel} disabled={submitting}>{t("Cancel")}</Button>
      <Button type="submit" disabled={submitting} className={cn("gap-2", className)}>
        {submitting && <Loader2 aria-hidden className="size-4 animate-spin" />}
        {confirm}
      </Button>
    </DialogFooter>
  );
}
