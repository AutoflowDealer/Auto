"use client";

import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { outlineButton, pageColours } from "@/components/page-kit/styles";
import { useReturnFocus } from "@/components/page-kit/useReturnFocus";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "@/components/ui/sonner";
import { getErrorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";

/**
 * Asks before a sale's record leaves the lists. `sales.softDelete` keeps the record, so the words
 * do not say "permanently"; the server refuses a completed sale, and its reason is shown.
 */
export function DeleteSaleDialog({ orgId, sale, onClose }: Readonly<{
  orgId: Id<"organizations">;
  sale: Readonly<{ _id: Id<"sales">; vehicleSummary: string; customerName: string }>;
  onClose: () => void;
}>) {
  const { t } = useLanguage();
  const returnFocus = useReturnFocus();
  const removeSale = useMutation(api.sales.softDelete);
  const [deleting, setDeleting] = useState(false);

  async function remove() {
    setDeleting(true);
    try {
      await removeSale({ orgId, saleId: sale._id });
      toast.success(t("SoldDeleted"));
      onClose();
    } catch (error) {
      toast.error(getErrorMessage(error));
      setDeleting(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent {...returnFocus} closeLabel={t("Close")} className={cn(pageColours, "rounded-[22px] sm:rounded-[22px]")}>
        <DialogHeader>
          <DialogTitle>{t("SoldDeleteTitle")}</DialogTitle>
          <DialogDescription className="text-base">
            <span className="block font-bold text-foreground"><bdi>{sale.vehicleSummary}</bdi></span>
            <span className="mb-2 block"><bdi>{sale.customerName}</bdi></span>
            {t("SoldDeleteBody")}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2">
          <button type="button" onClick={onClose} className={outlineButton}>{t("Cancel")}</button>
          <Button variant="destructive" disabled={deleting} onClick={remove} className="h-auto min-h-11 rounded-full px-5 text-base font-bold">
            {t("SoldDeleteConfirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
