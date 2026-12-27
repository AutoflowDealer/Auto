"use client";

import { useState } from "react";
import { KineticTopNav } from "./kinetic-nav";
import { availability } from "./availability";
import { mileageText } from "./vehicle-copy";
import { KineticFilters, filterKineticInventory } from "./kinetic-filters";
import Link from "../dealer-link";
import type { PublicSite, PublicVehicle, ThemeProps } from "./theme-props";
import { kineticTermRange, KineticBrand, KineticVehicleImage, estimateMonthlyInstallment, telLink, useKineticStrings, vehicleTitle, waLink } from "./kinetic-shared";

function KineticFooter({ props }: { props: ThemeProps }) {
  const { site, t, lang } = props;
  const profile = site.profile;
  const k = useKineticStrings(lang);
  return (
    <footer className="bg-primary py-section-gap w-full px-margin-desktop text-on-primary">
      <div className="max-w-screen-2xl mx-auto grid grid-cols-1 md:grid-cols-4 gap-gutter">
        <div className="flex flex-col gap-4">
          <KineticBrand profile={profile} size="md" />
          <p className="text-on-primary-container text-sm leading-relaxed">{profile.slogan ?? k.inventoryFooterSloganDefault}</p>
        </div>
        <div>
          <h4 className="font-bold text-white mb-6 uppercase tracking-widest text-xs">{k.quickLinks}</h4>
          <ul className="flex flex-col gap-4 text-sm text-on-primary-container">
            <li><Link className="hover:text-white transition-colors" href="/inventory">{t.nav.inventory}</Link></li>
            <li><Link className="hover:text-white transition-colors" href="/finance">{t.nav.finance}</Link></li>
            <li><Link className="hover:text-white transition-colors" href="/contact">{t.nav.contact}</Link></li>
          </ul>
        </div>
        <div>
          <h4 className="font-bold text-white mb-6 uppercase tracking-widest text-xs">{k.policiesHeading}</h4>
          <ul className="flex flex-col gap-4 text-sm text-on-primary-container">
            <li><Link className="hover:text-white transition-colors" href="/privacy">{t.footerPrivacy}</Link></li>
            <li><Link className="hover:text-white transition-colors" href="/terms">{t.footerTerms}</Link></li>
          </ul>
        </div>
        <div>
          <h4 className="font-bold text-white mb-6 uppercase tracking-widest text-xs">{k.footerShowroom}</h4>
          {profile.address && (
            <p className="text-sm text-on-primary-container mb-2">
              {profile.address.startsWith("http") ? (
                <a href={profile.address} target="_blank" rel="noopener noreferrer" className="hover:underline">{t.viewOnMap}</a>
              ) : (
                profile.address
              )}
            </p>
          )}
          {profile.phones.map((phone) => (
            <a key={phone} href={`tel:${phone}`} className="block text-sm text-on-primary-container hover:underline">{phone}</a>
          ))}
        </div>
      </div>
      <div className="max-w-screen-2xl mx-auto border-t border-on-primary-fixed-variant mt-16 pt-8 text-center text-[10px] text-on-primary-container tracking-widest uppercase">
        © {new Date().getFullYear()} {profile.dealershipName}. {k.allRightsReserved}.
      </div>
    </footer>
  );
}

export function KineticInventoryList(props: ThemeProps) {
  const { site, t, lang, formatPrice, vehicles, isPreviewMode, dir } = props;
  const k = useKineticStrings(lang);

  const [search, setSearch] = useState("");
  const [make, setMake] = useState("all");
  const [maxPriceOverride, setMaxPriceOverride] = useState<number | null>(null);
  const {results: filtered, controls} = filterKineticInventory(vehicles, search, make, maxPriceOverride);

  return (
    <div className="theme-kinetic bg-background text-on-background font-body-md text-body-md overflow-x-hidden" dir={dir} lang={lang}>
      {isPreviewMode && (
        <div className="bg-secondary px-4 py-2 text-center text-sm font-bold text-white">{t.previewBanner}</div>
      )}
      <KineticTopNav props={props} />
      <main className="max-w-screen-2xl mx-auto flex flex-col lg:flex-row min-h-screen">
        <KineticFilters
          {...controls} k={k} search={search} setSearch={setSearch}
          setMake={setMake} setMaxPrice={setMaxPriceOverride}
        />
        <section className="min-w-0 flex-1 px-margin-mobile md:px-gutter py-8 bg-surface-container-low">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8">
            <div>
              <h2 className="font-headline-lg text-headline-lg text-primary">{t.inventoryTitle}</h2>
              <p className="text-on-surface-variant font-body-md">{t.inventorySub}</p>
            </div>
          </div>
          {filtered.length ? (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-8">
              {filtered.map((v) => (
                <KineticInventoryCard key={v.id} vehicle={v} lang={lang} formatPrice={formatPrice} profile={site.profile} k={k} />
              ))}
            </div>
          ) : (
            <div className="border-2 border-dashed border-outline-variant rounded-xl p-16 text-center text-on-surface-variant">{t.noVehicles}</div>
          )}
        </section>
      </main>
      <KineticFooter props={props} />
    </div>
  );
}

function KineticInventoryCard({
  vehicle: v,
  lang,
  formatPrice,
  profile,
  k,
}: {
  vehicle: PublicVehicle;
  lang: ThemeProps["lang"];
  formatPrice: (p: number | null) => string;
  profile: ThemeProps["site"]["profile"];
  k: ReturnType<typeof useKineticStrings>;
}) {
  const specChips = [
    v.mileage != null ? { icon: "speed", value: mileageText(v.mileage, lang === "ar") ?? "" } : null,
    v.fuelType ? { icon: "local_gas_station", value: v.fuelType } : null,
    v.transmission ? { icon: "settings_input_component", value: v.transmission } : null,
  ].filter((chip): chip is { icon: string; value: string } => chip !== null);

  return (
    <div className="group bg-surface-container-lowest rounded-xl overflow-hidden shadow-sm hover:shadow-xl transition-all duration-300 transform hover:-translate-y-1 border border-outline-variant/30 flex flex-col">
      <Link href={`/inventory/${v.slug}`} className="relative aspect-[16/9] overflow-hidden block">
        <KineticVehicleImage vehicle={v} className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-110" />
        <div className="absolute top-4 left-4 flex gap-2">
          <span className="bg-secondary text-white px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider">{availability(v.status, lang === "ar")}</span>
        </div>
      </Link>
      <div className="p-6 flex flex-col flex-1">
        <Link href={`/inventory/${v.slug}`}>
          <h3 className="font-headline-lg text-xl text-primary mb-2 hover:text-secondary transition-colors">{vehicleTitle(v)}</h3>
        </Link>
        {specChips.length > 0 && (
          <div className="grid grid-cols-3 gap-2 mb-6">
            {specChips.map((chip) => (
              <div className="flex flex-col items-center p-2 bg-surface-container-low rounded-lg" key={chip.icon}>
                <span className="material-symbols-outlined text-luxury-gold text-lg">{chip.icon}</span>
                <span className="text-[10px] font-bold text-outline">{chip.value}</span>
              </div>
            ))}
          </div>
        )}
        <div className="mt-auto">
          <p className="text-2xl font-extrabold text-primary mb-4">{formatPrice(v.price)}</p>
          <div className="grid grid-cols-2 gap-3">
            <Link href={`/inventory/${v.slug}`} className="py-3 px-4 bg-primary text-white rounded-lg font-bold text-sm hover:bg-primary/90 transition-colors text-center">{k.viewDetails}</Link>
            {profile.phone && (
              <a
                href={waLink(profile.phone, lang === "ar" ? `مرحبًا، أودّ الاستفسار عن ${vehicleTitle(v)}.` : `Hi, I'm interested in the ${vehicleTitle(v)}.`)}
                target="_blank" rel="noopener noreferrer"
                className="py-3 px-4 bg-whatsapp-green text-white rounded-lg font-bold text-sm flex items-center justify-center gap-2 hover:opacity-90 transition-opacity"
              >
                <span className="material-symbols-outlined text-sm">whatshot</span>
                {k.chat}
              </a>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function KineticVehicleDetail(props: ThemeProps) {
  const { site, detailVehicle, t, lang, formatPrice, vehicles, isPreviewMode, dir } = props;
  const k = useKineticStrings(lang);
  const [activeImage, setActiveImage] = useState(0);

  if (!detailVehicle) return null;
  const v = detailVehicle;
  const profile = site.profile;
  const images = v.imageUrls ?? [];
  const similar = vehicles.filter((other) => other.id !== v.id).slice(0, 4);

  const specs: Array<[string, string, string]> = [
    ["calendar_month", k.yearSpecLabel, String(v.year)],
    ...(v.mileage != null ? [["speed", t.mileage, mileageText(v.mileage, lang === "ar") ?? ""] as [string, string, string]] : []),
    ...(v.fuelType ? [["gas_meter", t.fuelType, v.fuelType] as [string, string, string]] : []),
    ...(v.transmission ? [["settings_input_component", t.transmission, v.transmission] as [string, string, string]] : []),
    ...(v.exteriorColor ? [["palette", t.color, v.exteriorColor] as [string, string, string]] : []),
    ...(v.trim ? [["style", t.trim, v.trim] as [string, string, string]] : []),
  ];

  const descriptionParts = [
    v.mileage != null ? k.vehicleDescriptionMileage.replace("{mileage}", v.mileage.toLocaleString()) : null,
    v.transmission ? k.vehicleDescriptionTransmission.replace("{transmission}", v.transmission.toLowerCase()) : null,
    v.fuelType ? k.vehicleDescriptionFuel.replace("{fuel}", v.fuelType.toLowerCase()) : null,
  ].filter((part): part is string => part !== null);

  return (
    <div className="theme-kinetic bg-background text-on-background font-body-md antialiased" dir={dir} lang={lang}>
      {isPreviewMode && (
        <div className="bg-secondary px-4 py-2 text-center text-sm font-bold text-white">{t.previewBanner}</div>
      )}
      <KineticTopNav props={props} />
      <main className="max-w-screen-2xl mx-auto px-4 lg:px-gutter py-8">
        <nav className="mb-6 flex items-center gap-2 text-on-surface-variant font-label-caps text-label-caps">
          <Link className="hover:text-primary" href="/">{k.homeBreadcrumb}</Link>
          <span className="material-symbols-outlined text-sm">chevron_right</span>
          <Link className="hover:text-primary" href="/inventory">{t.nav.inventory}</Link>
          <span className="material-symbols-outlined text-sm">chevron_right</span>
          <span className="text-primary font-bold">{vehicleTitle(v)}</span>
        </nav>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter">
          <div className="lg:col-span-8 space-y-8">
            <section className="space-y-4">
              <div className="relative aspect-[16/9] overflow-hidden rounded-xl bg-surface-container shadow-lg">
                {images.length > 0 ? (
                  <img className="w-full h-full object-cover" src={images[activeImage] ?? images[0]} alt={vehicleTitle(v)} />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-outline-variant">
                    <span className="material-symbols-outlined text-6xl">directions_car</span>
                  </div>
                )}
              </div>
              {images.length > 1 && (
                <div className="flex gap-4 overflow-x-auto no-scrollbar pb-2">
                  {images.map((url, i) => (
                    <button
                      key={url}
                      aria-label={`${vehicleTitle(v)} · ${i + 1} / ${images.length}`}
                      aria-pressed={i === activeImage}
                      onClick={() => setActiveImage(i)}
                      className={`min-w-[140px] aspect-video rounded-lg overflow-hidden border-2 transition-colors ${
                        i === activeImage ? "border-secondary" : "border-outline-variant hover:border-secondary"
                      }`}
                    >
                      <img className="w-full h-full object-cover" src={url} alt="" />
                    </button>
                  ))}
                </div>
              )}
            </section>
            <section className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-outline-variant pb-8">
              <div>
                <div className="flex items-center gap-3 mb-2">
                  <span className="bg-secondary-fixed text-on-secondary-fixed font-label-caps text-label-caps px-3 py-1 rounded-full">{availability(v.status, lang === "ar")}</span>
                </div>
                <h1 className="font-headline-lg text-headline-lg text-primary mb-1">{vehicleTitle(v)}</h1>
                {profile.address && (
                  <p className="text-on-surface-variant flex items-center gap-2">
                    <span className="material-symbols-outlined text-base">location_on</span>
                    {profile.address}
                  </p>
                )}
              </div>
              <div className="text-left md:text-right">
                <p className="font-display-luxury text-3xl text-primary">{formatPrice(v.price)}</p>
              </div>
            </section>
            {specs.length > 0 && (
              <section>
                <h2 className="font-headline-lg text-xl mb-6">{k.keySpecifications}</h2>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
                  {specs.map(([icon, label, value]) => (
                    <div className="bg-surface-container-low p-4 rounded-xl flex items-center gap-4" key={label}>
                      <div className="w-10 h-10 rounded-full bg-white flex items-center justify-center text-primary shadow-sm">
                        <span className="material-symbols-outlined">{icon}</span>
                      </div>
                      <div>
                        <p className="text-on-surface-variant text-xs uppercase tracking-wider font-semibold">{label}</p>
                        <p className="font-bold text-sm">{value}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
            <section className="space-y-6">
              <div className="bg-white p-6 rounded-2xl shadow-sm border border-outline-variant">
                <h2 className="font-headline-lg text-xl mb-4">{k.vehicleDescriptionHeading}</h2>
                <p className="text-on-surface-variant leading-relaxed">
                  {vehicleTitle(v)} {v.status === "AVAILABLE" ? k.vehicleDescriptionAvailable : availability(v.status, lang === "ar")}
                  {descriptionParts.length > 0 ? `, ${descriptionParts.join(", ")}` : ""}. {k.vehicleDescriptionContact}
                </p>
              </div>
            </section>
          </div>
          <aside className="lg:col-span-4">
            <div className="sticky top-24 space-y-6">
              <div className="bg-white p-6 rounded-2xl shadow-xl border border-outline-variant space-y-4">
                <h3 className="font-bold text-xl">{k.interestedInCar}</h3>
                <p className="text-on-surface-variant text-sm">{k.speakWithSalesTeam}</p>
                {!profile.phone && <Link className="underline" href="/contact">{t.nav.contact}</Link>}
                {profile.phone && (
                  <a
                    className="w-full bg-whatsapp-green text-white py-4 rounded-xl flex items-center justify-center gap-3 font-bold text-lg hover:brightness-95 transition-all shadow-lg"
                    href={waLink(profile.phone, lang === "ar" ? `مرحبًا، أودّ الاستفسار عن ${vehicleTitle(v)}.` : `Hi, I'm interested in the ${vehicleTitle(v)}.`)} target="_blank" rel="noopener noreferrer"
                  >
                    <span className="material-symbols-outlined">whatshot</span>
                    {k.whatsappSalesAdvisor}
                  </a>
                )}
                {profile.phone && (
                  <a className="w-full bg-surface-container-highest text-primary py-4 rounded-xl flex items-center justify-center gap-3 font-bold text-lg hover:bg-outline-variant transition-all" href={telLink(profile.phone)}>
                    <span className="material-symbols-outlined">call</span>
                    {k.callShowroom}
                  </a>
                )}
              </div>
              {v.status === "AVAILABLE" && v.price != null && v.price > 0 && (
                <KineticFinanceMiniCalculator startingPrice={v.price} k={k} financeCompany={site.financeCompany} />
              )}
              {profile.address && (
                <div className="bg-surface-container-low p-4 rounded-2xl border border-outline-variant">
                  <h3 className="font-bold mb-3 flex items-center gap-2">
                    <span className="material-symbols-outlined text-secondary">map</span>
                    {k.ourLocation}
                  </h3>
                  <p className="text-sm font-semibold">{profile.dealershipName}</p>
                  {profile.address.startsWith("http") ? (
                    <a href={profile.address} target="_blank" rel="noopener noreferrer" className="text-xs text-secondary hover:underline flex items-center gap-1 mt-1">
                      <span className="material-symbols-outlined text-sm">location_on</span>
                      {t.viewOnMap}
                    </a>
                  ) : (
                    <p className="text-xs text-on-surface-variant">{profile.address}</p>
                  )}
                </div>
              )}
            </div>
          </aside>
        </div>
        {similar.length > 0 && (
          <section className="mt-section-gap">
            <h2 className="font-headline-lg text-headline-lg mb-8">{k.similarInventory}</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter">
              {similar.map((sv) => (
                <Link key={sv.id} href={`/inventory/${sv.slug}`} className="group bg-white rounded-xl overflow-hidden border border-outline-variant hover:shadow-2xl transition-all duration-300 block">
                  <div className="aspect-[16/9] relative overflow-hidden">
                    <KineticVehicleImage vehicle={sv} className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-500" />
                  </div>
                  <div className="p-4 space-y-2">
                    <h4 className="font-bold text-primary group-hover:text-secondary transition-colors">{vehicleTitle(sv)}</h4>
                    <div className="flex justify-between items-center text-sm">
                      <span className="text-on-surface-variant">{sv.status === "AVAILABLE" && sv.mileage != null ? mileageText(sv.mileage, lang === "ar") : availability(sv.status, lang === "ar")}</span>
                      <span className="font-bold text-primary">{formatPrice(sv.price)}</span>
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          </section>
        )}
      </main>
      <KineticFooter props={props} />
      <div className="md:hidden empty:hidden fixed bottom-0 left-0 right-0 glass-panel border-t border-outline-variant p-4 z-[100] flex gap-3">
        {profile.phone && (
          <>
            <a className="flex-1 bg-whatsapp-green text-white py-3 rounded-lg flex items-center justify-center gap-2 font-bold text-sm" href={waLink(profile.phone, lang === "ar" ? `مرحبًا، أودّ الاستفسار عن ${vehicleTitle(v)}.` : `Hi, I'm interested in the ${vehicleTitle(v)}.`)} target="_blank" rel="noopener noreferrer">
              <span className="material-symbols-outlined">whatshot</span>
              {k.whatsapp}
            </a>
            <a className="flex-1 bg-primary text-white py-3 rounded-lg flex items-center justify-center gap-2 font-bold text-sm" href={telLink(profile.phone)}>
              <span className="material-symbols-outlined">call</span>
              {k.callNow}
            </a>
          </>
        )}
      </div>
    </div>
  );
}

function KineticFinanceMiniCalculator({
  startingPrice,
  k,
  financeCompany,
}: {
  startingPrice: number;
  k: ReturnType<typeof useKineticStrings>;
  financeCompany: PublicSite["financeCompany"];
}) {
  const [downPercent, setDownPercent] = useState(20);
  const [termMonths, setTermMonths] = useState(60);
  const termRange = kineticTermRange(financeCompany, termMonths);
  const clampedTermMonths = termRange.value;

  const downAmount = Math.round(startingPrice * (downPercent / 100));
  const estimate = estimateMonthlyInstallment({
    financeCompany,
    vehiclePrice: startingPrice,
    downPayment: downAmount,
    termMonths: clampedTermMonths,
  });
  const monthly =
    estimate && Number.isFinite(estimate.monthlyInstallment)
      ? Math.round(estimate.monthlyInstallment)
      : null;

  return (
    <div className="bg-primary text-white p-6 rounded-2xl shadow-xl space-y-6 overflow-hidden relative">
      <h3 className="font-bold text-xl relative z-10">{k.financeCalculatorLabel}</h3>
      <div className="space-y-4 relative z-10">
        <div>
          <label className="text-xs text-on-primary-container font-semibold uppercase tracking-wider">{k.downPaymentSuffix}</label>
          <div className="mt-1 flex items-center justify-between gap-3">
            <span className="font-bold whitespace-nowrap">{downAmount.toLocaleString()} JOD</span>
            <input className="w-1/2 accent-secondary" aria-label={k.downPaymentSuffix} max={80} min={10} step={5} type="range" value={downPercent} onChange={(e) => setDownPercent(Number(e.target.value))} />
          </div>
        </div>
        <div>
          <label className="text-xs text-on-primary-container font-semibold uppercase tracking-wider">{k.termSuffix} ({clampedTermMonths} {k.monthsUnit})</label>
          <div className="mt-1 flex items-center justify-between gap-3">
            <span className="font-bold whitespace-nowrap">{clampedTermMonths % 12 === 0
                ? `${clampedTermMonths / 12} ${k.yearsUnit}`
                : `${clampedTermMonths} ${k.monthsUnit}`}</span>
            <input className="w-1/2 accent-secondary" aria-label={k.termSuffix} type="range" {...termRange} aria-valuetext={`${clampedTermMonths} ${k.monthsUnit}`} onChange={(e) => setTermMonths(Number(e.target.value))} />
          </div>
        </div>
        <div className="pt-4 border-t border-white/10 flex items-center justify-between">
          <p className="text-sm">{k.monthlyInstallment}</p>
          {monthly != null && Number.isFinite(monthly) ? (
            <p className="text-2xl font-bold text-luxury-gold">{monthly.toLocaleString()} JOD</p>
          ) : (
            <p className="text-sm font-bold text-luxury-gold">{k.estimateUnavailable}</p>
          )}
        </div>
      </div>
      <Link href="/finance" className="w-full bg-secondary text-white py-3 rounded-xl font-bold hover:brightness-110 transition-all z-10 relative block text-center">{k.applyForFinance}</Link>
    </div>
  );
}
