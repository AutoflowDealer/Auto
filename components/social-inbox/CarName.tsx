"use client";
import { useLanguage } from "@/components/providers/LanguageProvider";

/** A car, and how many others there are. The Latin name is kept apart, so it does not turn the Arabic words around it. */
export function CarName({ car, others }: Readonly<{ car: string; others: number }>) {
  const { t } = useLanguage();
  if (others < 1) return <bdi>{car}</bdi>;
  const [before, after = ""] = t("SocMoreCars").split("{car}");
  return (
    <>
      {before}
      <bdi>{car}</bdi>
      {after.replace("{n}", String(others))}
    </>
  );
}
