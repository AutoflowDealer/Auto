"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Battery, Car, ClipboardCheck, Heart, MapPin, Menu, Phone, Plug, Search, ShieldCheck } from "lucide-react";
import type { PublicSite, PublicVehicle, ThemeProps } from "./theme-props";
import { estimateMonthlyInstallment, telLink, waLink } from "./kinetic-shared";
import { BloomDetail, BloomFinance, BloomLeadForm } from "./bloom-showroom-details";
import "./bloom-showroom.css";

type Condition = "" | "new" | "used";
type Payment = "cash" | "monthly";
type Filters = { condition: Condition; payment: Payment; make: string; fuel: string; budget: number; query: string; sort: string };
type Localize = (ar: string, en: string) => string;
type SiteHref = (path: string, filters?: Filters) => string;

const CONDITIONS = ["", "new", "used"] as const;
const FINANCE_DOWN_PAYMENT = 0.2;
const MAX_CASH_BUDGET = 400_000;
const MAX_MONTHLY_BUDGET = 5_000;

function conditionName(value: Condition, copy: Localize) {
  if (value === "new") return copy("جديدة", "New");
  if (value === "used") return copy("مستعملة", "Used");
  return copy("الكل", "All");
}

function readFilters(params: URLSearchParams): Filters {
  const condition = params.get("condition");
  const budget = Number(params.get("budget"));
  return {
    condition: condition === "new" || condition === "used" ? condition : "",
    payment: params.get("payment") === "monthly" ? "monthly" : "cash",
    make: params.get("make") ?? "",
    fuel: params.get("fuel") ?? "",
    query: params.get("q") ?? "",
    sort: params.get("sort") ?? "",
    budget: Number.isFinite(budget) && budget > 0 ? budget : 0,
  };
}

function normalize(value: string) {
  return value.toLowerCase().replace(/[\u064B-\u0652\u0640]/g, "")
    .replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/[\s-]+/g, "");
}

export function bloomMonthlyPrice(vehicle: PublicVehicle, financeCompany: PublicSite["financeCompany"]) {
  if (vehicle.price == null || vehicle.price <= 0) return null;
  const months = Math.min(financeCompany?.maxTermMonths ?? 60, 60);
  return estimateMonthlyInstallment({
    financeCompany,
    vehiclePrice: vehicle.price,
    downPayment: vehicle.price * FINANCE_DOWN_PAYMENT,
    termMonths: months,
  })?.monthlyInstallment ?? null;
}

function matchesFilters(vehicle: PublicVehicle, filters: Filters, company: PublicSite["financeCompany"]) {
  const text = normalize([vehicle.make, vehicle.model, vehicle.year, vehicle.trim].join(" "));
  if (filters.query && !text.includes(normalize(filters.query))) return false;
  if (filters.make && vehicle.make !== filters.make) return false;
  if (filters.fuel && vehicle.fuelType !== filters.fuel) return false;
  if (!filters.budget) return true;
  const amount = filters.payment === "cash" ? vehicle.price : bloomMonthlyPrice(vehicle, company);
  return amount != null && amount <= filters.budget;
}

function sortedVehicles(vehicles: PublicVehicle[], sort: string) {
  if (sort === "price") return [...vehicles].sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity));
  if (sort === "mileage") return [...vehicles].sort((a, b) => (a.mileage ?? Infinity) - (b.mileage ?? Infinity));
  return vehicles;
}

function VehicleCard({ vehicle, copy, href, props, saved, onSave }: {
  vehicle: PublicVehicle; copy: Localize; href: SiteHref; props: ThemeProps; saved: boolean; onSave: () => void;
}) {
  const title = [vehicle.make, vehicle.model, vehicle.year].join(" ");
  const image = vehicle.imageUrls?.[0];
  const monthly = props.site.sections?.["finance.calculator"] === true ? bloomMonthlyPrice(vehicle, props.site.financeCompany) : null;
  return <article className="card">
    <div className="ph">{image ? <img src={image} alt={title} loading="lazy" /> : <Car aria-hidden="true" />}</div>
    <div className="in">
      <h3><Link href={href("/inventory/" + encodeURIComponent(vehicle.slug))}><bdi>{title}</bdi></Link></h3>
      <p className="meta">
        {vehicle.websiteCondition && <span>{conditionName(vehicle.websiteCondition, copy)}</span>}
        {vehicle.mileage != null && <span><bdi>{vehicle.mileage.toLocaleString("en-US")}</bdi> {copy("كم", "km")}</span>}
        {vehicle.fuelType && <span>{vehicle.fuelType}</span>}
      </p>
      <div className="row">
        <div>
          <p className="price"><bdi>{props.formatPrice(vehicle.price)}</bdi></p>
          {monthly != null && <p className="per">{copy("تقديرياً", "About")} <bdi>{props.formatPrice(Math.round(monthly))}</bdi> {copy("شهرياً", "a month")}</p>}
        </div>
        <button type="button" className="fav" aria-label={copy("حفظ ", "Save ") + title} aria-pressed={saved} onClick={onSave}>
          <Heart className="i" fill={saved ? "currentColor" : "none"} />
        </button>
      </div>
    </div>
  </article>;
}

export function BloomShowroomTheme(props: ThemeProps) {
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
  const digits = dealerNumber?.replace(/\D/g, "") ?? "";
  const jordanMobile = /^07[789]\d{7}$/.test(digits) ? "962" + digits.slice(1) : "";
  const international = dealerNumber?.trim().startsWith("+") && /^[1-9]\d{7,14}$/.test(digits) ? digits : jordanMobile;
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

  const card = (vehicle: PublicVehicle) => <VehicleCard key={vehicle.id} vehicle={vehicle} copy={copy} href={href}
    props={props} saved={saved.includes(vehicle.id)} onSave={() => setSaved(current => current.includes(vehicle.id)
      ? current.filter(id => id !== vehicle.id) : [...current, vehicle.id])} />;

  const inventoryNav = <Link href={href("/inventory")}>{copy("السيارات", "Cars")}</Link>;
  const nav = <>{inventoryNav}{financeEnabled && <Link href={href("/finance")}>{copy("التمويل", "Finance")}</Link>}
    {tradeEnabled && <Link href={href("/#trade")}>{copy("استبدال سيارتك", "Trade in")}</Link>}
    <Link href={href("/branches")}>{copy("المعرض", "Showroom")}</Link></>;

  const logo = <Link className="logo" href={href("/")} aria-label={profile.dealershipName}>
    {profile.logoUrl ? <img src={profile.logoUrl} alt={profile.dealershipName} /> : <strong>{profile.dealershipName}</strong>}
  </Link>;

  const contact = whatsapp ? <a className="btn wa" href={waLink(whatsapp, copy("مرحباً، أستفسر عن سيارة", "Hello, I am asking about a car"))}
    target="_blank" rel="noopener noreferrer">{copy("اسأل عبر واتساب", "Ask on WhatsApp")}</a>
    : contactEnabled ? <Link className="btn pri" href={href("/contact")}>{t.contactSales}</Link> : null;

  function renderHome() {
    const maximum = payment === "cash" ? MAX_CASH_BUDGET : MAX_MONTHLY_BUDGET;
    const budget = effectiveFilters.budget > 0 ? Math.min(effectiveFilters.budget, maximum) : maximum;
    return <main>
      <section className={heroVehicle ? "hero" : "hero no-photo"}>
        {heroVehicle && <div className="pic"><img src={heroVehicle.imageUrls[0]} alt={[heroVehicle.make, heroVehicle.model].join(" ")} fetchPriority="high" /></div>}
        <div className="wrap"><h1>{profile.heroTitle && profile.heroTitle !== profile.dealershipName ? profile.heroTitle : copy("سيارتك القادمة، واضحة من أول نظرة", "Your next car, clear from the first look")}</h1>
          <p>{profile.heroSubtitle && profile.heroSubtitle !== "Browse public inventory and contact the dealership directly."
            ? profile.heroSubtitle : copy("تصفّح السيارات المتاحة واعرف تفاصيلها قبل زيارة المعرض.", "Explore available cars and see their details before you visit.")}</p></div>
      </section>
      <form className={"find wrap" + (publishedPrice ? financeEnabled ? "" : " cash-only" : " no-budget")} onSubmit={searchInventory}>
        {conditionControls}
        {publishedPrice && <>{financeEnabled && <div className="seg" role="group" aria-label={copy("طريقة الدفع", "Payment type")}>
          <button type="button" aria-pressed={filters.payment === "cash"} onClick={() => changeFilters({ payment: "cash", budget: 0 })}>{copy("كاش", "Cash")}</button>
          <button type="button" aria-pressed={filters.payment === "monthly"} onClick={() => changeFilters({ payment: "monthly", budget: 0 })}>{copy("شهرياً", "Monthly")}</button>
        </div>}<label className="fld bud"><span>{copy("الميزانية", "Budget")} <bdi>{effectiveFilters.budget ? props.formatPrice(budget) : copy("أي ميزانية", "Any budget")}</bdi></span>
          <input type="range" min={payment === "cash" ? 1000 : 50} max={maximum} step={payment === "cash" ? 500 : 10}
            value={budget} onChange={event => changeFilters({ payment, budget: event.currentTarget.valueAsNumber === maximum ? 0 : event.currentTarget.valueAsNumber })} />
        </label></>}
        {makeField}
        <label className="fld"><span>{copy("الوقود", "Fuel")}</span><select value={filters.fuel}
          onChange={event => changeFilters({ fuel: event.currentTarget.value })}>
          <option value="">{copy("كل الأنواع", "All types")}</option>
          {fuelOptions.map(fuel => <option key={fuel} value={fuel}>{fuel}</option>)}
        </select></label>
        <button className="btn pri" id="go" type="submit"><Search className="i" />{copy("اعرض السيارات", "Show cars")} <bdi>({results.length})</bdi></button>
      </form>
      <div className="wrap quick chips">{[...fuelOptions.map(fuel => ({ fuel })), ...makeOptions.map(make => ({ make }))].map(option => {
        const label = "fuel" in option ? option.fuel : option.make;
        return <Link className="chip" key={label} href={href("/inventory", { ...readFilters(new URLSearchParams()), ...option })}>{label}</Link>;
      })}</div>
      <section className="sec wrap"><div className="hd"><h2>{copy("وصلت حديثاً", "Just arrived")}</h2><Link className="link" href={href("/inventory")}>{copy("كل السيارات", "All cars")}</Link></div>
        {featured.length ? <div className="bento">{featured.map(card)}</div> : <p className="empty">{t.noVehicles}</p>}
      </section>
      {heroVehicle && <section className="clear"><figure><img src={heroVehicle.imageUrls[1] ?? heroVehicle.imageUrls[0]} alt="" loading="lazy" /></figure>
        <div className="txt"><h2>{copy("بطاقة وضوح مع كل سيارة", "A clear card with every car")}</h2>
          <p className="lead">{copy("راجع المعلومات المنشورة واتصل بالمعرض لتأكيد التفاصيل.", "Review the published information and contact the dealership to confirm the details.")}</p>
          <dl>{[
            [Battery, copy("صحة البطارية", "Battery health")],
            [ClipboardCheck, copy("الفحص والأوراق", "Inspection and papers")],
            [Plug, copy("منفذ الشحن", "Charging port")],
            [ShieldCheck, copy("الكفالة", "Warranty")],
          ].map(([Icon, label]) => { const InfoIcon = Icon as typeof Battery; return <div className="fact" key={String(label)}><dt><InfoIcon className="i" />{String(label)}</dt></div>; })}</dl>
          <Link className="btn pri" href={href("/inventory/" + encodeURIComponent(heroVehicle.slug))}>{copy("شاهد مثالاً", "See an example")}</Link>
        </div></section>}
      <section className="sec wrap"><h2>{copy("كيف تشتري من المعرض", "How buying works")}</h2>
        <ul className="steps">{[
          [copy("اختر", "Choose"), copy("تصفّح السيارات وقارن تفاصيلها.", "Browse cars and compare their details.")],
          [copy("عاين وجرّب", "See and drive"), copy("اسأل المعرض عن الفحص وتجربة القيادة.", "Ask the dealership about inspection and a test drive.")],
          [copy("استلم", "Take it home"), copy("اتفق مع المعرض على الدفع والاستلام.", "Arrange payment and collection with the dealership.")],
        ].map(([title, body]) => <li key={title}><h3>{title}</h3><p>{body}</p></li>)}</ul></section>
      {(financeEnabled || tradeEnabled) && <section className="sec tint"><div className="wrap money">
        {financeEnabled && <BloomFinance props={props} copy={copy} />}
        {tradeEnabled && <div className="panel" id="trade"><h2>{copy("استبدل سيارتك", "Trade in your car")}</h2><BloomLeadForm props={props} copy={copy} type="trade_in" /></div>}
      </div></section>}
      {renderShowroom()}
    </main>;
  }

  function renderShowroom() {
    return <section className="sec wrap show" id="showroom"><div><h2>{copy("زورونا في المعرض", "Visit the showroom")}</h2>
      <address>{site.sections?.["dealership.address"] !== false && profile.address && <div><MapPin className="i" />{profile.address}</div>}
        {phoneList.map(number => <div key={number}><Phone className="i" /><a href={telLink(number)}><bdi>{number}</bdi></a></div>)}
      </address>{contact}
      </div><div>{profile.branches?.map(branch => <details key={branch.id}><summary>{branch.name}</summary>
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
    </div><div id="menu" hidden={!props.mobileNavOpen} onClick={() => props.setMobileNavOpen(false)}>{nav}</div></header>
    {home ? renderHome()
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
