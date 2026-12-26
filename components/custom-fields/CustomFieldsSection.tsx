"use client";

import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Doc, Id } from "@/convex/_generated/dataModel";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { useEffect, useMemo, useState, type Dispatch, type SetStateAction } from "react";
import { toast } from "@/components/ui/sonner";

type EntityType = "vehicle" | "customer" | "lead";

interface Props {
  orgId: string;
  entityType: EntityType;
  /** Pass the entity ID when editing an existing entity; undefined for new entities */
  entityId?: string;
  /** Callback to retrieve current values so parent can include them on save */
  onChange?: (values: Record<string, string>) => void;
  onActiveFieldIdsChange?: (ids: Id<"orgCustomFields">[]) => void;
  /** Instead of `onChange`: the form holds the draft, so that what was typed outlives this section. */
  draft?: OwnFieldsDraft;
  setDraft?: Dispatch<SetStateAction<OwnFieldsDraft>>;
}

type Values = Record<string, string>;
export type OwnFieldsDraft = Readonly<{
  /** Everything typed here, whatever was stored meanwhile. */
  typed: Values;
  /**
   * What there is to save: the fields on the screen that differ from what is stored, with "" for one that
   * was emptied. Null when something was typed but the fields cannot be read, so nobody knows.
   */
  edits: Values | null;
}>;
export const NO_OWN_FIELDS: OwnFieldsDraft = { typed: {}, edits: {} };

export function CustomFieldsSection({ orgId, entityType, entityId, onChange, onActiveFieldIdsChange, draft, setDraft }: Props) {
  const fields = useQuery(api.orgCustomFields.list, {
    orgId: orgId as Id<"organizations">,
    entityType,
  });
  const existingValues = useQuery(
    api.orgCustomFields.getValues,
    entityId
      ? { orgId: orgId as Id<"organizations">, entityType, entityId }
      : "skip"
  );

  const stored = useMemo(() => {
    const map: Record<string, string> = {};
    for (const v of existingValues ?? []) {
      map[v.fieldId] = v.value;
    }
    return map;
  }, [existingValues]);
  // Every value of the form, when it does not hold a draft.
  const [values, setValues] = useState<Values>({});
  const typed = draft?.typed;
  const shown = typed ? { ...stored, ...typed } : values;

  // Load existing values when editing
  useEffect(() => {
    if (existingValues) setValues(stored);
  }, [existingValues, stored]);

  const activeFields = useMemo(() => fields?.filter((f: Doc<"orgCustomFields">) => f.isActive) ?? [], [fields]);
  // Notify parent on every change
  useEffect(() => {
    onChange?.(values);
  }, [values]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    onActiveFieldIdsChange?.(activeFields.map((field: Doc<"orgCustomFields">) => field._id));
  }, [activeFields, onActiveFieldIdsChange]);

  const known = fields !== undefined && (!entityId || existingValues !== undefined);
  const edits = useMemo(() => {
    if (!typed) return undefined;
    if (!known) return Object.keys(typed).length > 0 ? null : {};
    // A field that was turned off or removed after it was typed in is not on the screen, so it is not saved.
    const changed = activeFields.flatMap(({ _id }) => {
      const value = typed[_id];
      return value === undefined || value === (stored[_id] ?? "") ? [] : [[_id, value]];
    });
    return Object.fromEntries(changed) as Values;
  }, [typed, known, stored, activeFields]);
  useEffect(() => {
    if (edits !== undefined) setDraft?.((held) => (sameEdits(held.edits, edits) ? held : { ...held, edits }));
  }, [edits, setDraft]);
  // Taken away by a failed read: what was still to be saved is not known until the fields are back.
  useEffect(
    () => () => setDraft?.((held) => (Object.keys(held.edits ?? {}).length > 0 ? { ...held, edits: null } : held)),
    [setDraft],
  );

  if (activeFields.length === 0) return null;

  const handleChange = (fieldId: string, value: string) => {
    if (setDraft) setDraft((held) => ({ ...held, typed: { ...held.typed, [fieldId]: value } }));
    else setValues((prev) => ({ ...prev, [fieldId]: value }));
  };

  return (
    <div className="space-y-4">
      <Separator />
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        Additional Fields
      </p>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {activeFields.map((field: Doc<"orgCustomFields">) => (
          <div key={field._id} className="space-y-1">
            <Label>
              {field.fieldName}
              {field.isRequired && <span className="text-red-500 ml-1">*</span>}
            </Label>
            {field.fieldType === "select" ? (
              <Select
                value={shown[field._id] ?? ""}
                // Radix sends "" by itself for a value with no item. No item can be "", so nobody chose it.
                onValueChange={(v) => v !== "" && handleChange(field._id, v)}
              >
                <SelectTrigger>
                  <SelectValue placeholder={`Select ${field.fieldName}`} />
                </SelectTrigger>
                <SelectContent>
                  {field.options?.map((opt: string) => (
                    <SelectItem key={opt} value={opt}>{opt}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <Input
                type={field.fieldType === "number" ? "number" : field.fieldType === "date" ? "date" : "text"}
                value={shown[field._id] ?? ""}
                onChange={(e) => handleChange(field._id, e.target.value)}
                placeholder={field.fieldName}
              />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Persist custom field values after saving an entity.
 * Call this once you have the entityId (after insert/update).
 *
 * By default a failure is only shown, and empty values are left out. With `onlyEdits`, for the `edits` of a
 * draft, the caller gets the failure, "" clears the field, and edits that are not known are a failure too.
 */
export function useSaveCustomFieldValues({ onlyEdits = false }: { onlyEdits?: boolean } = {}) {
  const setValues = useMutation(api.orgCustomFields.setValues);

  return async (
    orgId: string,
    entityType: string,
    entityId: string,
    values: Record<string, string> | null
  ) => {
    if (values === null) throw new Error("The custom fields could not be read, so what was typed was not saved.");
    const entries = Object.entries(values)
      .filter(([, v]) => onlyEdits || v !== "")
      .map(([fieldId, value]) => ({ fieldId: fieldId as Id<"orgCustomFields">, value }));

    if (entries.length === 0) return;

    try {
      await setValues({
        orgId: orgId as Id<"organizations">,
        entityType,
        entityId,
        values: entries,
      });
    } catch (err) {
      if (onlyEdits) throw err;
      toast.error(err);
    }
  };
}

/** The same edits again must not redraw the form: a read that answers with a new list each time would never settle. */
function sameEdits(held: Values | null, next: Values | null): boolean {
  if (held === null || next === null) return held === next;
  const ids = Object.keys(next);
  return ids.length === Object.keys(held).length && ids.every((id) => held[id] === next[id]);
}
