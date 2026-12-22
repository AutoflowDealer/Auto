"use client";

import { ShowroomSkeleton } from "@/components/dashboard/showroom/Frame";
import { useLanguage } from "@/components/providers/LanguageProvider";

export default function Loading() {
  const { t } = useLanguage();
  return <ShowroomSkeleton label={t("Loading")} />;
}
