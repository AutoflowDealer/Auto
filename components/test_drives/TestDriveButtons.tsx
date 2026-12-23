"use client";

import { useLanguage } from "@/components/providers/LanguageProvider";
import { Button } from "@/components/ui/button";
import { useTestDriveAccess } from "@/hooks/useTestDriveAccess";

export function LogTestDriveButton({ onClick }: { onClick: () => void }) {
  const { t } = useLanguage();
  const { canLog } = useTestDriveAccess();
  if (!canLog) return null;
  return <Button size="sm" onClick={onClick}>{t("LogTestDrive")}</Button>;
}

export function CompleteDriveButton({ onClick }: { onClick: () => void }) {
  const { t } = useLanguage();
  const { canComplete } = useTestDriveAccess();
  if (!canComplete) return null;
  return (
    <div className="mt-3 flex justify-end">
      <Button variant="outline" size="sm" className="h-7 text-xs" onClick={onClick}>
        {t("CompleteDrive")}
      </Button>
    </div>
  );
}
