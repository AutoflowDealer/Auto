"use client";

import Link from "../dealer-link";
import type { ThemeProps } from "./theme-props";
import { KineticBrand, useKineticStrings, waLink } from "./kinetic-shared";

export function KineticTopNav({ props }: Readonly<{ props: ThemeProps }>) {
  const { site, lang, showLangToggle, onToggleLang, t } = props;
  const profile = site.profile;
  const k = useKineticStrings(lang);
  const linkClass = (active?: boolean) =>
    active
      ? "text-secondary border-b-2 border-secondary font-bold pb-1 font-label-caps text-sm"
      : "text-on-surface-variant hover:text-primary transition-colors font-label-caps text-sm";
  return (
    <header className="bg-surface/90 backdrop-blur-xl docked full-width top-0 sticky z-50 shadow-sm">
      <nav className="flex flex-wrap justify-between gap-3 items-center px-4 lg:px-gutter py-3 w-full max-w-screen-2xl mx-auto">
        <div className="contents">
          <Link href="/" className="min-w-0 flex-1">
            <KineticBrand profile={profile} size="sm" className="max-w-full!" />
          </Link>
          <div className="flex order-last w-full flex-wrap justify-evenly md:order-none md:w-auto items-center gap-2 md:gap-4 lg:gap-6">
            <Link className={linkClass(props.page === "inventory")} href="/inventory">{t.nav.inventory}</Link>
            <Link className={linkClass(props.page === "finance")} href="/finance">{t.nav.finance}</Link>
            <Link className={linkClass(props.page === "branches")} href="/branches">{t.nav.branches}</Link>
            <Link className={linkClass(props.page === "contact")} href="/contact">{t.nav.contact}</Link>
          </div>
        </div>
        <div className="flex items-center gap-4 md:ms-auto">
          {profile.phone && (
            <a className="hidden lg:flex items-center gap-2 bg-whatsapp-green text-white px-4 py-2 rounded-lg font-bold hover:opacity-90 transition-opacity"
              href={waLink(profile.phone, lang === "ar" ? `مرحبًا ${profile.dealershipName}، لدي استفسار.` : `Hi ${profile.dealershipName}, I have a question.`)} target="_blank" rel="noopener noreferrer">
              <span className="material-symbols-outlined">whatshot</span>
              <span>{k.whatsappSupport}</span>
            </a>
          )}
          {showLangToggle && (
            <button onClick={onToggleLang} className="flex items-center gap-2 text-on-surface-variant">
              <span aria-hidden="true" className="material-symbols-outlined cursor-pointer hover:bg-surface-container-highest/50 p-2 rounded-full transition-colors">language</span>
              <span className="font-arabic-ui text-arabic-ui text-primary cursor-pointer" lang={lang === "en" ? "ar" : "en"}>{lang === "en" ? "العربية" : "English"}</span>
            </button>
          )}
        </div>
      </nav>
    </header>
  );
}
