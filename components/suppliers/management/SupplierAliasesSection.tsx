"use client";

/**
 * Aliases of one supplier: list (active and retired), add, retire. An alias helps find a supplier
 * and spot duplicates; it never replaces the display name and is never matched into money paths.
 */
import { useEffect, useId, useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { outlineButton } from "@/components/page-kit/styles";
import { toast } from "@/components/ui/sonner";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { describeSupplierError } from "../useSupplierCreateFlow";
import { SupplierField, useTranslate } from "./shared";

export interface AliasRow {
  _id: Id<"supplierAliases">;
  alias: string;
  status: "ACTIVE" | "RETIRED";
}

export function SupplierAliasesSection({
  orgId,
  supplierId,
  aliases,
  canManage,
  onEditStateChange,
}: Readonly<{ orgId: Id<"organizations">; supplierId: Id<"suppliers">; aliases: AliasRow[]; canManage: boolean; onEditStateChange?: (state: { dirty: boolean; busy: boolean }) => void }>) {
  const translate = useTranslate();
  const addAlias = useMutation(api.suppliers.addAlias);
  const retireAlias = useMutation(api.suppliers.retireAlias);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const titleId = useId();
  const fieldId = useId();
  useEffect(() => { onEditStateChange?.({ dirty: text !== "", busy }); }, [text, busy, onEditStateChange]);

  async function run(action: () => Promise<unknown>, success: string): Promise<boolean> {
    if (busy) return false;
    setBusy(true);
    setError(null);
    try {
      await action();
      toast.success(translate(success));
      return true;
    } catch (caught) {
      setError(describeSupplierError(caught, translate));
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby={titleId} className="space-y-3 border-t pt-5">
      <div>
        <h3 id={titleId} className="text-lg font-extrabold">{translate("SuppliersAliasesTitle")}</h3>
        <p className="text-muted-foreground">{translate("SuppliersAliasesHint")}</p>
      </div>
      {aliases.length === 0 ? (
        <p>{translate("SuppliersAliasEmpty")}</p>
      ) : (
        <ul>
          {aliases.map((alias) => (
            <li key={alias._id} className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b py-2">
              <bdi className={alias.status === "RETIRED" ? "min-w-0 text-muted-foreground line-through" : "min-w-0 font-bold"}>
                {alias.alias}
              </bdi>
              {alias.status === "RETIRED" ? (
                <span className="text-muted-foreground">{translate("SuppliersAliasRetired")}</span>
              ) : (
                canManage && (
                  <button
                    type="button"
                    className={cn(outlineButton, "disabled:opacity-60")}
                    disabled={busy}
                    aria-label={interpolate(translate("SuppliersAliasRetireLabel"), { alias: alias.alias })}
                    onClick={() => void run(() => retireAlias({ orgId, aliasId: alias._id }), "SuppliersAliasRetiredToast")}
                  >
                    {translate("SuppliersAliasRetire")}
                  </button>
                )
              )}
            </li>
          ))}
        </ul>
      )}
      {canManage && (
        <form
          className="grid items-end gap-3 sm:grid-cols-[1fr_auto]"
          onSubmit={(event) => {
            event.preventDefault();
            if (text.trim() === "") return;
            void run(() => addAlias({ orgId, supplierId, alias: text.trim() }), "SuppliersAliasAdded").then((ok) => {
              if (ok) setText("");
            });
          }}
        >
          <SupplierField
            id={fieldId}
            label={translate("SuppliersAliasLabel")}
            value={text}
            onChange={(event) => setText(event.target.value)}
            maxLength={200}
            disabled={busy}
          />
          <button type="submit" disabled={busy || text.trim() === ""} className={cn(outlineButton, "disabled:opacity-60")}>
            {translate("SuppliersAliasAdd")}
          </button>
        </form>
      )}
      {error && <p role="alert" className="font-bold text-(--show-accent-text)">{error}</p>}
    </section>
  );
}
