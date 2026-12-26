import type { FormEvent, ReactNode } from "react";
import Link from "next/link";
import { Battery, ClipboardCheck, Plug, Search, ShieldCheck } from "lucide-react";
import type { PublicVehicle, ThemeProps } from "./theme-props";
import { BloomFinance, BloomLeadForm } from "./bloom-showroom-details";
import { MAX_CASH_BUDGET, MAX_MONTHLY_BUDGET, readFilters, type Filters, type Localize, type Payment, type SiteHref } from "./bloom-showroom-inventory";

export function BloomHome({ props, copy, payment, effectiveFilters, heroVehicle, publishedPrice, financeEnabled, searchInventory, conditionControls, filters, changeFilters, makeField, fuelOptions, results, makeOptions, href, featured, card, tradeEnabled, renderShowroom }: {
  props: ThemeProps; copy: Localize; payment: Payment; effectiveFilters: Filters;
  heroVehicle?: PublicVehicle; publishedPrice: boolean; financeEnabled: boolean;
  searchInventory: (event: FormEvent<HTMLFormElement>) => void;
  conditionControls: ReactNode; filters: Filters; changeFilters: (values: Partial<Filters>) => void;
  makeField: ReactNode; fuelOptions: string[]; results: PublicVehicle[]; makeOptions: string[];
  href: SiteHref; featured: PublicVehicle[]; card: (vehicle: PublicVehicle) => ReactNode;
  tradeEnabled: boolean; renderShowroom: () => ReactNode;
}) {
  const { site: { profile }, t } = props;
  const maximum = payment === "cash" ? MAX_CASH_BUDGET : MAX_MONTHLY_BUDGET;
  const budget = effectiveFilters.budget > 0 ? Math.min(effectiveFilters.budget, maximum) : maximum;
  return <main>
    <section className={heroVehicle ? "hero" : "hero no-photo"}>
      {heroVehicle && <div className="pic"><img src={heroVehicle.imageUrls[0]} alt={[heroVehicle.make, heroVehicle.model].join(" ")} fetchPriority="high" /></div>}
      <div className="wrap"><h1>{profile.heroTitle && profile.heroTitle !== profile.dealershipName ? profile.heroTitle : copy("سيارتك القادمة، واضحة من أول نظرة", "Your next car, clear from the first look")}</h1>
        <p>{profile.heroSubtitle != null && profile.heroSubtitle !== "Browse public inventory and contact the dealership directly."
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
