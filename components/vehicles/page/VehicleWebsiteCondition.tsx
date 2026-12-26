"use client";

import { useState, type FormEvent } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import type { CarPageProps } from "./carPage";

type Condition = NonNullable<CarPageProps["car"]["websiteCondition"]>;

export function VehicleWebsiteCondition({ orgId, access, car, said }: Pick<CarPageProps, "orgId" | "access" | "car" | "said">) {
  const saveVehicle = useMutation(api.vehicles.update);
  const requestEdit = useMutation(api.vehicleEdits.requestUpdate);
  const [choice, setChoice] = useState<Condition | null>(null);
  const [saving, setSaving] = useState(false);
  const copy = (ar: string, en: string) => said.locale === "ar" ? ar : en;
  const stored = car.websiteCondition ?? "unspecified";
  const value = choice ?? stored;
  const label = {
    unspecified: copy("غير محددة", "Unspecified"),
    new: copy("جديدة", "New"),
    used: copy("مستعملة", "Used"),
  };
  const name = copy("حالة السيارة في الموقع", "Website vehicle condition");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || value === stored) return;
    setSaving(true);
    try {
      if (access.edit) {
        await saveVehicle({ orgId, vehicleId: car._id, websiteCondition: value });
        setChoice(null);
        toast.success(copy("تم الحفظ. أعد نشر الموقع لعرض التغيير.", "Saved. Republish the website to show the change."));
      } else if (access.askEdit) {
        await requestEdit({ orgId, vehicleId: car._id, payload: { websiteCondition: value } });
        toast.success(copy("تم إرسال طلب التعديل", "Edit request submitted"));
        setChoice(null);
      }
    } catch {
      toast.error(copy("تعذّر حفظ حالة السيارة. حاول مرة أخرى.", "Could not save the vehicle condition. Please try again."));
    } finally {
      setSaving(false);
    }
  }

  if (!access.edit && !access.askEdit) return <dl><dt>{name}</dt><dd>{label[stored]}</dd></dl>;

  return <form className="flex flex-wrap items-end gap-3" onSubmit={submit}>
    <label className="grid gap-1 text-sm">
      {name}
      <select className="rounded-md border bg-background px-3 py-2" value={value} disabled={saving}
        onChange={event => {
          const next = event.currentTarget.value;
          if (next === "new" || next === "used" || next === "unspecified") setChoice(next);
        }}>
        <option value="unspecified">{label.unspecified}</option>
        <option value="new">{label.new}</option>
        <option value="used">{label.used}</option>
      </select>
    </label>
    <Button type="submit" variant="outline" disabled={saving || value === stored}>
      {access.edit ? copy("حفظ", "Save") : copy("طلب تعديل", "Request edit")}
    </Button>
  </form>;
}
