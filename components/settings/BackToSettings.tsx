"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import { settingsEntry } from "@/lib/navigation";

/**
 * The way back to the doors, above every settings page and never on the Settings page itself.
 * <SettingsFrame> draws its own inside the page: right before one, the layout's hides.
 */
export function BackToSettings() {
  const { t } = useLanguage();
  const { activeOrgId } = useOrg();
  const pathname = usePathname();
  const href = `/${activeOrgId}${settingsEntry.href}`;
  if (!activeOrgId || pathname === href) return null;
  return (
    <div className="warm-shell has-[+[data-settings-frame]]:hidden">
      <Link
        href={href}
        className="inline-flex min-h-11 items-center gap-2 rounded-lg text-[0.9375rem] font-semibold text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden="true" />
        {t("BackToSettings")}
      </Link>
    </div>
  );
}
