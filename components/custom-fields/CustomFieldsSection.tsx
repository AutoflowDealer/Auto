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
import { useEffect, useMemo, useState } from "react";
import { toast } from "@/components/ui/sonner";

type EntityType = "vehicle" | "customer" | "lead";

interface Props {
  orgId: string;
  entityType: EntityType;
  /** Pass the entity ID when editing an existing entity; undefined for new entities */
  entityId?: string;
  /** Callback to retrieve current values so parent can include them on save */
  onChange?: (values: Record<string, string>) => void;
  /**
   * What the person typed stays when the stored values change meanwhile, and `onChange` hears only of
   * the fields that now differ from what is stored. A field they emptied is there as "".
   */
  onlyEdits?: boolean;
}

export function CustomFieldsSection({ orgId, entityType, entityId, onChange, onlyEdits = false }: Props) {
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
  // Every value of the form, or with `onlyEdits` only the ones typed here.
  const [values, setValues] = useState<Record<string, string>>({});
  const shown = onlyEdits ? { ...stored, ...values } : values;

  // Load existing values when editing
  useEffect(() => {
    if (existingValues && !onlyEdits) setValues(stored);
  }, [existingValues, stored, onlyEdits]);

  const activeFields = useMemo(() => fields?.filter((f: Doc<"orgCustomFields">) => f.isActive) ?? [], [fields]);
  const reported = useMemo(() => {
    if (!onlyEdits) return values;
    // A field that was turned off or removed after it was typed in is not on the screen, so it is not reported.
    const edits = activeFields.flatMap(({ _id }) => {
      const value = values[_id];
      return value === undefined || value === (stored[_id] ?? "") ? [] : [[_id, value]];
    });
    return Object.fromEntries(edits) as Record<string, string>;
  }, [onlyEdits, values, stored, activeFields]);
  // Notify parent on every change
  useEffect(() => {
    onChange?.(reported);
  }, [reported]); // eslint-disable-line react-hooks/exhaustive-deps
  // Nor is anything on the screen once the whole section is gone.
  useEffect(() => () => {
    if (onlyEdits) onChange?.({});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (activeFields.length === 0) return null;

  const handleChange = (fieldId: string, value: string) => {
    setValues((prev) => ({ ...prev, [fieldId]: value }));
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
                onValueChange={(v) => handleChange(field._id, v)}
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
 * By default a failure is only shown, and empty values are left out. With `onlyEdits`, for values that
 * come from a section with the same prop, the caller gets the failure, and "" clears the field.
 */
export function useSaveCustomFieldValues({ onlyEdits = false }: { onlyEdits?: boolean } = {}) {
  const setValues = useMutation(api.orgCustomFields.setValues);

  return async (
    orgId: string,
    entityType: string,
    entityId: string,
    values: Record<string, string>
  ) => {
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
