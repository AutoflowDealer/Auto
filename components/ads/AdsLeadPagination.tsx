"use client";

import { outlineButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";

export function AdsLeadPagination({ page, lastPage, onPageChange }: Readonly<{
  page: number;
  lastPage: number;
  onPageChange: (page: number) => void;
}>) {
  const { t } = useLanguage();
  if (lastPage === 0) return null;

  return (
    <div className="flex flex-wrap gap-2">
      <button type="button" className={outlineButton} disabled={page === 0} onClick={() => onPageChange(page - 1)}>
        {t("AdsPreviousPage")}
      </button>
      <button type="button" className={outlineButton} disabled={page >= lastPage} onClick={() => onPageChange(page + 1)}>
        {t("AdsNextPage")}
      </button>
    </div>
  );
}
