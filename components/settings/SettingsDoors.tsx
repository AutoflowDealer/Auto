"use client";

import Link from "next/link";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { SETTINGS_SECTIONS, navLabelKey, type NavItem } from "@/lib/navigation";

/**
 * Settings as groups of doors: a name and a short line saying what is inside.
 * The caller passes the doors this member may open; nothing here decides access
 * or reads a value. The outer margins cancel the shell's padding on <main>, as
 * the dashboard's frame does, so the page colour reaches the edges.
 */
export function SettingsDoors({ orgId, doors }: Readonly<{ orgId: string; doors: readonly NavItem[] }>) {
  const { t } = useLanguage();
  const sections = SETTINGS_SECTIONS.map((section) => ({
    ...section,
    doors: doors.filter((item) => item.door?.section === section.id),
  })).filter((section) => section.doors.length > 0);

  return (
    <div className="warm-shell -mx-3 -mb-3 -mt-3 min-h-[calc(100%+1.5rem)] bg-(--shell-page) px-4 py-4 sm:-mx-4 sm:-mt-4 sm:min-h-[calc(100%+1.75rem)] md:-mx-6 md:-mb-8 md:-mt-6 md:min-h-[calc(100%+3.5rem)] md:px-7 md:py-7 lg:-mx-8 lg:-mt-8 lg:min-h-[calc(100%+4rem)] lg:px-9">
      <div className="@container mx-auto max-w-[1040px] pb-10">
        <h1 className="text-[1.375rem] font-extrabold leading-snug md:text-[1.625rem]">{t("Settings")}</h1>
        <p className="text-[0.9375rem] text-muted-foreground">{t("SettingsQuestion")}</p>
        {sections.map((section) => (
          <section key={section.id} aria-labelledby={`settings-${section.id}`} className="mt-8">
            <h2 id={`settings-${section.id}`} className="mb-2.5 text-[1.1875rem] font-extrabold leading-snug">
              {t(section.titleKey)}
            </h2>
            <ul className="grid gap-x-9 @min-[560px]:grid-cols-2 @min-[860px]:grid-cols-3">
              {section.doors.map((item) => (
                <li key={item.href}>
                  <Link
                    href={`/${orgId}${item.href}`}
                    className="group block h-full min-h-[76px] border-t py-3.5 outline-none focus-visible:rounded-lg focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="block text-[1.03rem] font-bold leading-normal underline-offset-4 group-hover:underline">
                      {t(navLabelKey(item))}
                    </span>
                    {item.door && (
                      <span className="block text-[0.90625rem] leading-normal text-muted-foreground">{t(item.door.hintKey)}</span>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
