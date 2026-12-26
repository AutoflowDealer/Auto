"use client";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { equipment, type DraftItems } from "@/lib/carIntake/fields";

export function VehicleIntakeReview({ items }: { items?: DraftItems }) {
  const { isRtl: ar } = useLanguage();
  if (!items?.length) return null;
  return (
    <section className="space-y-2 rounded-lg border p-3 text-sm">
      <p className="font-medium">
        {ar
          ? "اعتماد السيارة والحقول معًا"
          : "Approve vehicle and fields together"}
      </p>
      <ul className="space-y-1">
        {items.map((item, index) => (
          <li key={index} className="flex flex-wrap items-center gap-2">
            <span className="text-muted-foreground">
              {item.existing
                ? ar
                  ? "حقل موجود"
                  : "Existing field"
                : ar
                  ? "إنشاء حقل للمعرض"
                  : "New dealership field"}
            </span>
            <bdi>{item.name}</bdi>
            {!item.existing && ar && <span>{equipment[item.code]?.[1]}</span>}
            <bdi>{item.value === "Yes" && ar ? "نعم" : item.value}</bdi>
          </li>
        ))}
      </ul>
    </section>
  );
}
