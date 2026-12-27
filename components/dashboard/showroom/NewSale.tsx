import Link from "next/link";
import { Plus } from "lucide-react";
import { mainButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { showroomLinks } from "./links";

/** Starts a sale; how they pay is asked inside. A dealership with no way to pay gets no button. */
export function NewSale({ orgId, enabledTypes }: Readonly<{ orgId: string; enabledTypes: readonly string[] }>) {
  const { t } = useLanguage();
  if (enabledTypes.length === 0) return null;
  return (
    <Link prefetch={false} href={showroomLinks.newSale(orgId)} className={mainButton}>
      <Plus aria-hidden className="size-[18px]" />
      {t("ShowNewSale")}
    </Link>
  );
}
