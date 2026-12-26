"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { MapPin, Menu, Phone } from "lucide-react";
import type { PublicVehicle, ThemeProps } from "./theme-props";
import { telLink, waLink } from "./kinetic-shared";
import { BloomDetail, BloomFinance, BloomLeadForm } from "./bloom-showroom-details";
import "./bloom-showroom.css";

import { BloomHome } from "./bloom-showroom-home";
import { CONDITIONS, conditionName, matchesFilters, readFilters, sortedVehicles, VehicleCard, type Filters, type Localize, type Payment, type SiteHref } from "./bloom-showroom-inventory";

export function BloomShowroomTheme(props: Readonly<ThemeProps>) {
  const copy: Localize = (ar, en) => props.isArabic ? ar : en;
  const search = useSearchParams();
  const router = useRouter();
  const filterKey = search.toString();
  const [draft, setDraft] = useState<{ key: string; values: Filters }>();
  const filters = draft?.key === filterKey ? draft.values : readFilters(new URLSearchParams(filterKey));
  const [saved, setSaved] = useState<string[]>([]);
  const { site, page, t } = props;
  const inventory = props.vehicles ?? [];
  const profile = site.profile;
  const phoneList = site.sections?.["dealership.phone"] === false ? [] : profile.phones ?? [];
  const dealerNumber = profile.phone || profile.phones?.[0];
  const phone = site.sections?.["dealership.phone"] === false ? undefined : dealerNumber;
  const whatsappNumber = profile.whatsappNumber ?? dealerNumber;
  const digits = whatsappNumber?.replace(/\D/g, "") ?? "";
  const jordanMobile = /^07[789]\d{7}$/.test(digits) ? "962" + digits.slice(1) : "";
  const international = whatsappNumber?.trim().startsWith("+") && /^[1-9]\d{7,14}$/.test(digits) ? digits : jordanMobile;
  const whatsapp = site.sections?.["dealership.whatsapp"] !== false ? international : "";
  const publishedPrice = site.sections?.["vehicle.price"] === true;
  const financeEnabled = site.sections?.["finance.calculator"] === true;
  const payment: Payment = financeEnabled ? filters.payment : "cash";
  const home = page === "home";
  const makeOptions = [...new Set(inventory.map(vehicle => vehicle.make).filter(Boolean))];
  const fuelOptions = [...new Set(inventory.flatMap(vehicle => vehicle.fuelType ? [vehicle.fuelType] : []))];
  const budgetAllowed = publishedPrice && payment === filters.payment;
  const effectiveFilters = budgetAllowed ? filters : { ...filters, payment, budget: 0 };
  const candidates = inventory.filter(vehicle => matchesFilters(vehicle, effectiveFilters, site.financeCompany));
  const results = sortedVehicles(candidates.filter(vehicle => !filters.condition || vehicle.websiteCondition === filters.condition), filters.sort);
  const featured = (props.featuredVehicles?.length ? props.featuredVehicles : inventory).slice(0, 5);
  const heroVehicle = featured.find(vehicle => vehicle.imageUrls?.[0]);
  const detail = props.detailVehicle;
  const tradeEnabled = site.sections?.["forms.tradeIn"] === true;
  const driveEnabled = site.sections?.["forms.testDrive"] === true;
  const contactEnabled = site.sections?.["forms.contact"] !== false;

  const href: SiteHref = (path, next) => {
    const params = new URLSearchParams();
    for (const key of ["host", "previewOrgId"]) {
      const value = search.get(key);
      if (value) params.set(key, value);
    }
    if (next) {
      if (next.condition) params.set("condition", next.condition);
      if (next.payment === "monthly") params.set("payment", next.payment);
      if (next.make) params.set("make", next.make);
      if (next.fuel) params.set("fuel", next.fuel);
      if (next.budget) params.set("budget", String(next.budget));
      if (next.query) params.set("q", next.query);
      if (next.sort) params.set("sort", next.sort);
    }
    const prefix = search.has("host") || search.has("previewOrgId") ? "/dealer-site" : "";
    const query = params.toString();
    const [pathname, hash] = path.split("#", 2);
    return prefix + pathname + (query ? "?" + query : "") + (hash ? "#" + hash : "");
  };

  const changeFilters = (next: Partial<Filters>) => setDraft({ key: filterKey, values: { ...filters, ...next } });
  const searchInventory = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    router.push(href("/inventory", effectiveFilters));
  };

  const conditionControls = <div className="chips condition" role="group" aria-label={copy("حالة السيارة", "Vehicle condition")}>
    {CONDITIONS.map(condition => <button key={condition} type="button" className="chip"
      aria-pressed={condition === filters.condition} onClick={() => changeFilters({ condition })}>
      {conditionName(condition, copy)} <bdi dir="ltr">({condition ? candidates.filter(vehicle => vehicle.websiteCondition === condition).length : candidates.length})</bdi>
    </button>)}
  </div>;

  const makeField = <label className="fld">
    <span>{copy("الماركة", "Brand")}</span>
    <select value={filters.make} onChange={event => changeFilters({ make: event.currentTarget.value })}>
      <option value="">{copy("كل الماركات", "All brands")}</option>
      {makeOptions.map(make => <option key={make} value={make}>{make}</option>)}
    </select>
  </label>;

  const card = (vehicle: PublicVehicle) => <VehicleCard key={vehicle.id} vehicle={vehicle} copy={copy} href={path => href(path, home ? undefined : effectiveFilters)}
    props={props} saved={saved.includes(vehicle.id)} onSave={() => setSaved(current => current.includes(vehicle.id)
      ? current.filter(id => id !== vehicle.id) : [...current, vehicle.id])} />;

  const closeMenu = () => props.setMobileNavOpen(false);
  const inventoryNav = <Link onClick={closeMenu} href={href("/inventory")}>{copy("السيارات", "Cars")}</Link>;
  const nav = <>{inventoryNav}{financeEnabled && <Link onClick={closeMenu} href={href("/finance")}>{copy("التمويل", "Finance")}</Link>}
    {tradeEnabled && <Link onClick={closeMenu} href={href("/#trade")}>{copy("استبدال سيارتك", "Trade in")}</Link>}
    <Link onClick={closeMenu} href={href("/branches")}>{copy("المعرض", "Showroom")}</Link></>;

  const logo = <Link className="logo" href={href("/")} aria-label={profile.dealershipName}>
    {site.sections?.["dealership.logo"] !== false && profile.logoUrl ? <img src={profile.logoUrl} alt={profile.dealershipName} /> : <strong>{profile.dealershipName}</strong>}
  </Link>;

  const contact = whatsapp ? <a className="btn wa" href={waLink(whatsapp, copy("مرحباً، أستفسر عن سيارة", "Hello, I am asking about a car"))}
    target="_blank" rel="noopener noreferrer">{copy("اسأل عبر واتساب", "Ask on WhatsApp")}</a>
    : contactEnabled ? <Link className="btn pri" href={href("/contact")}>{t.contactSales}</Link> : null;

  function renderShowroom() {
    return <section className="sec wrap show" id="showroom"><div><h2>{copy("زورونا في المعرض", "Visit the showroom")}</h2>
      <address>{site.sections?.["dealership.address"] !== false && profile.address && <div><MapPin className="i" />{profile.address}</div>}
        {phoneList.map(number => <div key={number}><Phone className="i" /><a href={telLink(number)}><bdi>{number}</bdi></a></div>)}
      </address>{contact}
      </div><div>{site.sections?.["dealership.branches"] === true && profile.branches?.map(branch => <details key={branch.id}><summary>{branch.name}</summary>
        {site.sections?.["dealership.address"] !== false && branch.address && <p>{branch.address}</p>}{site.sections?.["dealership.phone"] !== false && branch.phone && <a href={telLink(branch.phone)}><bdi>{branch.phone}</bdi></a>}
      </details>)}</div></section>;
  }

  function renderList() {
    return <main className="wrap bloom-list"><h1>{copy("السيارات", "Cars")}</h1>
      <div className="filters">{conditionControls}<div className="r1">
        <label className="fld"><span>{copy("ابحث بالاسم", "Search by name")}</span><input type="search" value={filters.query}
          onChange={event => changeFilters({ query: event.currentTarget.value })} /></label>
        {makeField}
        <label className="fld"><span>{copy("الترتيب", "Sort by")}</span><select value={filters.sort} onChange={event => changeFilters({ sort: event.currentTarget.value })}>
          <option value="">{copy("الأحدث", "Newest")}</option>
          {publishedPrice && <option value="price">{copy("الأقل سعراً", "Lowest price")}</option>}
          <option value="mileage">{copy("الأقل عداداً", "Lowest km")}</option>
        </select></label>
      </div><div className="chips" role="group" aria-label={copy("الفلاتر", "Filters")}>
        {fuelOptions.map(fuel => <button key={fuel} type="button" className="chip" aria-pressed={filters.fuel === fuel}
          onClick={() => changeFilters({ fuel: filters.fuel === fuel ? "" : fuel })}>{fuel}</button>)}
        {effectiveFilters.budget > 0 && <button type="button" className="chip" aria-pressed="true" onClick={() => changeFilters({ budget: 0 })}>
          {copy("حتى", "Up to")} <bdi>{props.formatPrice(filters.budget)}</bdi> {filters.payment === "monthly" && copy("شهرياً", "a month")} ×
        </button>}
      </div></div>
      <p className="meta bloom-results" role="status">{results.length > 0 ? <><bdi>{results.length}</bdi> {copy("نتيجة", results.length === 1 ? "result" : "results")}</> : t.noVehicles}</p>
      {results.length > 0 ? <div className="cars">{results.map(card)}</div> : <div className="empty">
        <button className="btn pri" type="button" onClick={() => setDraft({ key: filterKey, values: readFilters(new URLSearchParams()) })}>{copy("امسح التصفية", "Clear filters")}</button>{contact}
      </div>}
    </main>;
  }

  const legal = page === "privacy" ? [t.privacyTitle, site.legal?.privacyPolicy] : page === "terms" ? [t.termsTitle, site.legal?.terms]
    : page === "data-deletion" ? [t.dataDeletionTitle, site.legal?.dataDeletion] : null;

  return <div className="bloom-showroom" dir={props.dir} lang={props.lang}>
    {props.isPreviewMode && <p className="note">{t.previewBanner}</p>}
    <header className="top"><div className="wrap">{logo}<nav aria-label={copy("الرئيسية", "Main")}>{nav}</nav>
      {phone && <a className="tel" href={telLink(phone)}><Phone className="i" /><bdi>{phone}</bdi></a>}
      {props.showLangToggle && <button type="button" className="icon" onClick={props.onToggleLang} lang={props.isArabic ? "en" : "ar"}>{copy("English", "العربية")}</button>}
      <button type="button" className="icon" id="menuBtn" aria-controls="menu" aria-expanded={props.mobileNavOpen} aria-label={copy("القائمة", "Menu")}
        onClick={() => props.setMobileNavOpen(!props.mobileNavOpen)}><Menu className="i" /></button>
    </div><div id="menu" hidden={!props.mobileNavOpen}>{nav}</div></header>
    {home ? <BloomHome {...{ props, copy, payment, effectiveFilters, heroVehicle, publishedPrice, financeEnabled, searchInventory, conditionControls, filters, changeFilters, makeField, fuelOptions, results, makeOptions, href, featured, card, tradeEnabled, renderShowroom }} />
      : page === "inventory" ? detail ? <BloomDetail key={detail.id} props={props} copy={copy} vehicle={detail} contact={contact}
        listHref={href("/inventory", filters)} financeHref={href("/finance")} driveEnabled={driveEnabled}
        related={inventory.filter(vehicle => vehicle.id !== detail.id).slice(0, 3).map(card)} /> : renderList()
      : page === "finance" ? <main className="sec wrap">{financeEnabled ? <BloomFinance props={props} copy={copy} /> : <p className="empty">{copy("حاسبة التمويل غير متاحة", "The finance calculator is unavailable")}</p>}</main>
      : page === "branches" ? <main>{renderShowroom()}</main>
      : <main className="sec wrap">{legal ? <><h1>{legal[0]}</h1><p className="lead">{legal[1]}</p></>
        : <><h1>{t.contactTitle}</h1>{contactEnabled && <BloomLeadForm props={props} copy={copy} type="contact" />}</>}</main>}
    <footer><div className="wrap">{logo}<ul><li>{inventoryNav}</li><li><Link href={href("/privacy")}>{t.footerPrivacy}</Link></li>
      <li><Link href={href("/terms")}>{t.footerTerms}</Link></li><li><Link href={href("/data-deletion")}>{t.footerDataDeletion}</Link></li></ul>
      <ul>{phoneList.map(number => <li key={number}><a href={telLink(number)}><bdi>{number}</bdi></a></li>)}</ul>
    </div></footer>
    {(contact || phone) && <div className="bar">{contact}{phone && <a className="btn out" href={telLink(phone)}>{copy("اتصل", "Call")}</a>}</div>}
  </div>;
}
